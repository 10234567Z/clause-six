// Patram MLX affine Q4, 64 weights per pair of BF16 coefficients.
// Build for AVX2 + FMA. No intermediate expanded model on disk.
#include <immintrin.h>
#include <stdint.h>
#include <string.h>

// Some shards start their tensor region on an odd byte boundary.
typedef uint16_t half_word __attribute__((aligned(1)));
typedef uint32_t packed_word __attribute__((aligned(1)));

static inline __m256 bf(uint16_t x) {
    return _mm256_castsi256_ps(_mm256_set1_epi32((uint32_t)x << 16));
}

static inline __m256 eight(const packed_word *src, __m256 scale, __m256 offset) {
    uint32_t word;
    memcpy(&word, src, sizeof word);
    __m256i q = _mm256_srlv_epi32(_mm256_set1_epi32(word),
                                  _mm256_setr_epi32(0,4,8,12,16,20,24,28));
    q = _mm256_and_si256(q, _mm256_set1_epi32(15));
    return _mm256_fmadd_ps(_mm256_cvtepi32_ps(q), scale, offset);
}

// x == NULL: materialize one block for SGEMM. Otherwise fuse the dot product
// into unpacking, keeping the entire weight row out of scratch memory.
void affine(const packed_word *w, const half_word *s, const half_word *b,
            const float *x, float *out, int groups, int first, int end) {
    for (int i = first; i < end; ++i) {
        __m256 a[8] = {0};
        for (int g = 0; g < groups; ++g) {
            int t = i * groups + g;
            __m256 scale = bf(s[t]), offset = bf(b[t]);
            #pragma GCC unroll 8
            for (int j = 0; j < 8; ++j) {
                __m256 f = eight(w + 8*t + j, scale, offset);
                if (x)
                    a[j] = _mm256_fmadd_ps(f, _mm256_loadu_ps(x + 64*g + 8*j), a[j]);
                else
                    _mm256_storeu_ps(out + 64*t + 8*j, f);
            }
        }
        if (x) {
            __m256 sum = ((a[0]+a[1])+(a[2]+a[3])) + ((a[4]+a[5])+(a[6]+a[7]));
            __m128 h = _mm256_castps256_ps128(sum) + _mm256_extractf128_ps(sum, 1);
            h = _mm_hadd_ps(h,h);
            out[i] = _mm_cvtss_f32(_mm_hadd_ps(h,h));
        }
    }
}
