#!/bin/sh
# Install only into a private dependency directory; no root, venv or system pip.
set -eu
cd "$(dirname "$0")"
umask 077
deps=${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}
case "$deps" in /*) ;; *) echo "PATRAM_DEPS must be absolute" >&2; exit 1 ;; esac
case "${1:-}" in
    --offline-check) tools="python3 grep" ;;
    ""|--evaluation|--check) tools="python3 grep curl sha256sum mktemp mkdir mv rm" ;;
    *) echo "Usage: reader/native/setup.sh [--check | --offline-check | --evaluation]" >&2; exit 2 ;;
esac
for tool in $tools; do
    command -v "$tool" >/dev/null || { echo "Required command not found: $tool" >&2; exit 1; }
done
# Check the ABI of the pinned wheels before downloading anything. Python -O
# disables input assertions in the evaluation generators.
python3 -Bs - <<'PY'
import os, sys, sysconfig
if sys.implementation.name != "cpython" or sys.version_info[:2] != (3, 14) or sysconfig.get_config_var("Py_GIL_DISABLED"):
    sys.exit("Use standard GIL CPython 3.14 as python3")
if sys.flags.optimize:
    sys.exit("Enable Python assertions: unset PYTHONOPTIMIZE")
if sys.platform != "linux" or os.uname().machine != "x86_64" or sys.maxsize < 2**32:
    sys.exit("Use 64-bit x86 Linux")
try:
    family, version = (os.confstr("CS_GNU_LIBC_VERSION") or "").split()
    supported = family == "glibc" and tuple(map(int, version.split("."))) >= (2, 28)
except (AttributeError, OSError, ValueError):
    supported = False
if not supported:
    sys.exit("The pinned wheels require glibc 2.28 or newer")
PY
grep -qw avx2 /proc/cpuinfo && grep -qw fma /proc/cpuinfo || { echo "Requires AVX2 and FMA" >&2; exit 1; }
case "${1:-}" in --check|--offline-check) echo "Native CPU and Python prerequisites passed."; exit 0 ;; esac
mkdir -p "$deps"
tmp=$(mktemp -d "$deps/build.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
export TMPDIR="$tmp"
export PYTHONPATH="$tmp/pip.whl"
curl -fsSL --retry 3 https://files.pythonhosted.org/packages/81/58/267b69da183283de67d6f1567dca30b7725f556a5a96451a096e426097e4/pip-26.3.1-py3-none-any.whl -o "$PYTHONPATH"
echo "5a08f47025d7d2502ca1434017098ba9ad26ab253cbfde8065aa4accc0d22afb  $PYTHONPATH" | sha256sum -c -

install_wheels() {
    python3 -Bs -m pip --isolated install --disable-pip-version-check --no-cache-dir \
        --only-binary=:all: --no-deps --no-compile --upgrade --target "$1" --require-hashes -r /dev/stdin
}
# Only the local Rust tokenizer API is used; no Hub client needed.
install_wheels "$deps" <<'EOF'
numpy==2.5.5 --hash=sha256:c48960d420e90cf305cb1fde0d4e6082cc90512cda87a9acf0b6e04e91cf4abe
pillow==13.0.0 --hash=sha256:e91c2b1cbeae768c98752e67e717e283d68dae45717b41f2d91eaee648e37b7d
tokenizers==0.22.2 --hash=sha256:369cc9fc8cc10cb24143873a0d95438bb8ee257bb80c71989e3ee290e8d72c67
EOF
if [ "${1:-}" = "--evaluation" ]; then
    install_wheels "$deps" <<'EOF'
duckdb==2.0.1 --hash=sha256:39ffeb136abed770a496e5592a464f18a07b1543e7ddb1ff6453215e179f1647
pypdfium2==5.16.1 --hash=sha256:d0267f03985910f8e43e7b59047a8e89a26c64d842c7f30e3328f560edcb2f98
EOF
fi
install_wheels "$tmp/compiler" <<'EOF'
ziglang==0.14.1 --hash=sha256:6eb9d4d759b292c83810dbee2e9e8e3fbfbf01d864e6e9811bae711fd74e1c2f
EOF
export ZIG_GLOBAL_CACHE_DIR="$tmp/cache"
"$tmp/compiler/ziglang/zig" cc -O3 -mavx2 -mfma -fPIC -shared affine.c -o "$tmp/affine.so"
mv "$tmp/affine.so" "$deps/affine.so"
