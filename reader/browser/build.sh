#!/bin/sh
# Freestanding, no Emscripten runtime. Use clang and wasm-ld 21 (or set CC).
set -eu
cd "$(dirname "$0")"
mkdir -p ../../public/cpu
build() {
  name=$1
  shift
  # LLVM 21's automatic contraction can permute operands in relaxed SIMD.
  # Only the explicitly ordered intrinsics in kernels.c may fuse operations.
  "${CC:-clang}" --target=wasm32 -O3 -ffp-contract=off -ffinite-math-only -fno-signed-zeros -msimd128 \
    -ffreestanding -fno-builtin -fvisibility=hidden -nostdlib \
    -Wl,--no-entry,--export-dynamic,--export=__heap_base,--strip-all \
    -Wl,-z,stack-size=131072 "$@" kernels.c -o "../../public/cpu/$name.wasm"
}
build simd
build fused -mrelaxed-simd
