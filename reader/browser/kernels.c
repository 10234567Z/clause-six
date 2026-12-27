// Small FP32 runtime for the published Patram 1.5 MLX Q4 checkpoint.
// Layouts and dimensions are checked by the TypeScript reader before entry.
#include <wasm_simd128.h>

typedef unsigned short bf16;
typedef unsigned char byte;
typedef v128_t vec;
#define export __attribute__((visibility("default")))
#define load wasm_v128_load
#define store wasm_v128_store
#define splat wasm_f32x4_splat
#define add wasm_f32x4_add
#define sub wasm_f32x4_sub
#define mul wasm_f32x4_mul
#ifdef __wasm_relaxed_simd__
#define madd wasm_f32x4_relaxed_madd
#else
#define madd(a,b,c) add(mul(a,b),c)
#endif

static inline float bits(unsigned v) {
    union { unsigned n; float f; } word = {v};
    return word.f;
}
static inline float bf(bf16 v) { return bits((unsigned)v << 16); }
static inline float sum(vec v) {
    return (wasm_f32x4_extract_lane(v, 0) + wasm_f32x4_extract_lane(v, 2))
        + (wasm_f32x4_extract_lane(v, 1) + wasm_f32x4_extract_lane(v, 3));
}
// Softmax and gates only need normal-range exponentials. Reduce to [-ln2/2,ln2/2].
static inline float exponential(float x) {
    x = __builtin_fmaxf(-80, __builtin_fminf(x, 80));
    int n = (int)__builtin_nearbyintf(x * 1.44269504088896f);
    float y = x - n * 0.69314718055995f;
    return bits((unsigned)(n + 127) << 23)
        * (1 + y * (1 + y * (0.5f + y * (0.16666667f + y * (0.04166667f
        + y * (0.00833333f + y * 0.00138889f))))));
}
static inline float dot(const float *x, const float *w, int size) {
    vec a = splat(0), b = a;
    for (int i = 0; i < size; i += 8) {
        a = madd(load(x+i), load(w+i), a);
        b = madd(load(x+i+4), load(w+i+4), b);
    }
    return sum(add(a, b));
}
export void expand(float *dst, const bf16 *src, int size) {
    for (int i = 0; i < size; ++i) dst[i] = bf(src[i]);
}
export void accumulate(float *dst, const float *src, int size) {
    for (int i = 0; i < size; i += 4) store(dst+i, add(load(dst+i), load(src+i)));
}

// Read 32 unsigned nibbles in little-endian order. Each group of 64 has
// its own scale and additive offset; unpack only the tile in active use.
#define FLOATS(u) wasm_f32x4_convert_i32x4(u)
#define LOW(u) wasm_u32x4_extend_low_u16x8(u)
#define HIGH(u) wasm_u32x4_extend_high_u16x8(u)
#define UNPACK_32(source, APPLY) { \
    vec packed = load(source); \
    vec mask = wasm_i8x16_splat(15); \
    vec lo = wasm_v128_and(packed, mask); \
    vec hi = wasm_v128_and(wasm_u16x8_shr(packed,4), mask); \
    vec q0 = wasm_i8x16_shuffle(lo,hi,0,16,1,17,2,18,3,19,4,20,5,21,6,22,7,23); \
    vec q1 = wasm_i8x16_shuffle(lo,hi,8,24,9,25,10,26,11,27,12,28,13,29,14,30,15,31); \
    vec a = wasm_u16x8_extend_low_u8x16(q0), b = wasm_u16x8_extend_high_u8x16(q0); \
    vec c = wasm_u16x8_extend_low_u8x16(q1), d = wasm_u16x8_extend_high_u8x16(q1); \
    APPLY(0,LOW(a)); APPLY(4,HIGH(a)); APPLY(8,LOW(b)); APPLY(12,HIGH(b)); \
    APPLY(16,LOW(c)); APPLY(20,HIGH(c)); APPLY(24,LOW(d)); APPLY(28,HIGH(d)); \
}
static inline void unfold(float *out, const byte *w, float scale, float bias) {
    vec s = splat(scale), b0 = splat(bias);
    for (int i = 0; i < 64; i += 32) {
        #define WRITE(j,q) store(out+i+j, madd(FLOATS(q),s,b0))
        UNPACK_32(w+i/2, WRITE)
        #undef WRITE
    }
}
export void embedding(float *out, const byte *w, const bf16 *s, const bf16 *b) {
    for (int i = 0; i < 64; ++i) unfold(out+64*i, w+32*i, bf(s[i]), bf(b[i]));
}
// Autoregressive decode. Fuse dequantization with the reduction instead of
// writing a 28 GB expanded copy of the language model for every token.
static void gemv(float *out, const float *x, int width, int cols,
                 const byte *weights, const bf16 *scales, const bf16 *zeros, const bf16 *bias) {
    for (int j = 0; j < cols; ++j) {
        vec z[8] = {0};
        for (int k = 0; k < width; k += 64) {
            int g = (j*width+k)/64;
            vec scale = splat(bf(scales[g])), offset = splat(bf(zeros[g]));
            for (int i = 0; i < 64; i += 32) {
                #define MAC(t,q) z[t/4] = madd(load(x+k+i+t),madd(FLOATS(q),scale,offset),z[t/4])
                UNPACK_32(weights + g*32 + i/2, MAC)
                #undef MAC
            }
        }
        vec l = add(add(z[0],z[1]),add(z[2],z[3])), r = add(add(z[4],z[5]),add(z[6],z[7]));
        out[j] = sum(add(l,r)) + (bias ? bf(bias[j]) : 0);
    }
}

// Prefill: pack a panel of twelve tokens and compute four features together.
// Each decoded tile is reused across the entire page before moving on.
enum { K = 128, M = 12, N = 4, SEQ = 792, BLOCK = 128 };
static float inputs[SEQ*K], panel[BLOCK*K], tile[SEQ*BLOCK];
static inline void micro(float *dst, const float *a, const float *w, int k) {
    #define INIT(r,t) vec y##r##t = load(dst + r*SEQ + t*4)
    #define ALL(F) F(0,0); F(0,1); F(0,2); F(1,0); F(1,1); F(1,2); \
        F(2,0); F(2,1); F(2,2); F(3,0); F(3,1); F(3,2)
    ALL(INIT);
    for (int i = 0; i < k; ++i) {
        vec x0 = load(a), x1 = load(a+4), x2 = load(a+8);
        vec f0 = splat(w[i]), f1 = splat(w[K+i]), f2 = splat(w[2*K+i]), f3 = splat(w[3*K+i]);
        #define STEP(r,t) y##r##t = madd(x##t,f##r,y##r##t)
        ALL(STEP);
        a += M;
    }
    #define SAVE(r,t) store(dst + r*SEQ + t*4, y##r##t)
    ALL(SAVE);
    #undef ALL
    #undef INIT
    #undef SAVE
    #undef STEP
}

export void linear(float *out, const float *x, int rows, int width, int cols,
                   const byte *weights, const bf16 *scales, const bf16 *zeros, const bf16 *bias) {
    if (rows == 1 && scales) {
        gemv(out, x, width, cols, weights, scales, zeros, bias);
        return;
    }
    const int padded = (rows + M - 1) / M * M;
    for (int off = 0; off < cols; off += BLOCK) {
        const int count = cols-off < BLOCK ? cols-off : BLOCK;
        for (int j = 0; j < count; ++j) {
            float init = bias ? bf(bias[off+j]) : 0;
            for (int i = 0; i < padded; ++i) tile[j*SEQ+i] = init;
        }
        for (int start = 0; start < width; start += K) {
            int size = width-start < K ? width-start : K;
            for (int i = 0; i < rows; i += M) {
                for (int r = 0; r < M && r+i < rows; ++r)
                    for (int k = 0; k < size; ++k)
                        inputs[i*K+k*M+r] = x[(i+r)*width+start+k];
            }
            for (int j = 0; j < count; ++j) {
                int base = (j+off)*width + start;
                if (scales) {
                    for (int k = 0; k < size; k += 64) {
                        int g = (base + k)/64;
                        unfold(panel+j*K+k, weights+g*32, bf(scales[g]), bf(zeros[g]));
                    }
                } else {
                    expand(panel+j*K, ((const bf16*)weights)+base, size);
                }
            }
            for (int j = 0; j < count; j += N)
                for (int i = 0; i < padded; i += M)
                    micro(tile+j*SEQ+i, inputs+i*K, panel+j*K, size);
        }
        for (int i = 0; i < rows; ++i)
            for (int j = 0; j < count; ++j)
                out[i*cols+off+j] = tile[j*SEQ+i];
    }
}

// Layer normalization in the vision tower and RMS normalization over all
// heads for the decoder. Passing a null bias selects RMS normalization.
export void norm(float *out, const float *x, int rows, int width, const bf16 *weight, const bf16 *bias) {
    for (int r = 0; r < rows; ++r) {
        float mean = 0;
        if (bias) {
            vec z = splat(0);
            for (int i = 0; i < width; i += 4) z = add(z,load(x+i));
            mean = sum(z)/width;
        }
        vec z = splat(0), center = splat(mean);
        for (int i = 0; i < width; i += 4) {
            vec v = sub(load(x+i),center);
            z = madd(v,v,z);
        }
        float inv = 1 / __builtin_sqrtf(sum(z)/width + 1e-6f);
        for (int i = 0; i < width; ++i)
            out[i] = (x[i]-mean) * inv * bf(weight[i]) + (bias ? bf(bias[i]) : 0);
        x += width;
        out += width;
    }
}
export void gelu(float *x, int size) {
    for (int i = 0; i < size; ++i) {
        float f = x[i];
        x[i] = f/(1+exponential(-1.59576912160573f*f*(1+0.044715f*f*f)));
    }
}
// Two different layouts: a separate gate in the adapter, fused up/gate in the decoder.
export void gated(float *out, const float *up, const float *gate, int rows, int stride) {
    for (int r = 0; r < rows; ++r)
        for (int i = 0; i < 11008; ++i) {
            float v = gate[r*stride+i];
            out[r*11008+i] = up[r*stride+i] * v / (1+exponential(-v));
        }
}

static float keys[SEQ*128], vals[SEQ*128], scores[SEQ];
static void weighted(float *dst, const float *query, const float *k, const float *v,
                     int count, int dim, int stride) {
    float scale = 1 / __builtin_sqrtf((float)dim), high = -1e30f, total = 0;
    for (int j = 0; j < count; ++j) {
        scores[j] = dot(query,k + j*stride,dim)*scale;
        high = __builtin_fmaxf(high,scores[j]);
    }
    for (int j = 0; j < count; ++j) {
        scores[j] = exponential(scores[j]-high);
        total += scores[j];
    }
    for (int i = 0; i < dim; i += 4) store(dst+i, splat(0));
    for (int j = 0; j < count; ++j) {
        vec p = splat(scores[j]/total);
        for (int i = 0; i < dim; i += 4)
            store(dst+i, madd(p, load(v+j*stride+i), load(dst+i)));
    }
}
// mode: 0 all visual patches, 1 visual tokens with BOS causal, 2 prompt/generation causal.
export void attend(float *out, const float *q, const float *k, const float *v,
                   int rows, int context, int heads, int dim, int mode) {
    int width = heads*dim;
    for (int h = 0; h < width; h += dim) {
        for (int i = 0; i < context; ++i)
            for (int d = 0; d < dim; d += 4) {
                store(keys+i*dim+d, load(k+i*width+h+d));
                store(vals+i*dim+d, load(v+i*width+h+d));
            }
        for (int i = 0; i < rows; ++i) {
            int n = mode == 2 ? context-rows+i+1 : (mode == 1 && i == 0 ? 1 : context);
            weighted(out+i*width+h, q+i*width+h, keys, vals, n, dim, dim);
        }
    }
}
static int windowSize[196];
export void windows(float *means, float *features, const float *deep, const float *mid) {
    for (int pos = 0; pos < 196; ++pos) {
        float *mean = means + pos*2304;
        for (int t = 0; t < 2304; ++t) mean[t] = 0;
        int valid = 0;
        for (int i = 0; i < 4; ++i) {
            int row = pos/14*2+i/2, col = pos%14*2+i%2;
            if (row >= 27 || col >= 27) continue;
            float *dst = features + (pos*4+valid)*2304;
            int start = (row*27+col)*1152;
            for (int j = 0; j < 1152; ++j) {
                dst[j] = deep[start+j];
                dst[j+1152] = mid[start+j];
            }
            for (int j = 0; j < 2304; ++j) mean[j] += dst[j];
            ++valid;
        }
        windowSize[pos] = valid;
        for (int j = 0; j < 2304; ++j) mean[j] /= valid;
    }
}
export void pool(float *out, const float *q, const float *k, const float *v) {
    for (int i = 0; i < 196; ++i)
        for (int h = 0; h < 1152; h += 72)
            weighted(out+i*1152+h, q+i*1152+h, k+i*4608+h, v+i*4608+h, windowSize[i],72,1152);
}

// Rotate the normalized Q and K half-heads with precomputed cos/sin values.
static void rotary(float *dst, const float *src, const float *angles, const bf16 *scale) {
    norm(dst, src, 1, 4096, scale, 0);
    for (int i = 0; i < 4096; i += 128)
        for (int d = 0; d < 64; d += 4) {
            vec co = load(angles+d), si = load(angles+d+64);
            vec a = load(dst+i+d), b = load(dst+i+d+64);
            store(dst+i+d, sub(mul(a,co), mul(b,si)));
            store(dst+i+d+64, add(mul(a,si), mul(b,co)));
        }
}
export void position(float *q, float *k, float *v, const float *qkv, const float *angles,
                     const bf16 *qnorm, const bf16 *knorm, int rows) {
    for (int i = 0; i < rows; ++i) {
        rotary(q+i*4096, qkv, angles, qnorm);
        rotary(k+i*4096, qkv+4096, angles, knorm);
        for (int d = 0; d < 4096; d += 4) store(v+i*4096+d, load(qkv+8192+d));
        angles += 128;
        qkv += 12288;
    }
}
