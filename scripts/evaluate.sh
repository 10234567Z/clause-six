#!/bin/sh
# A clean end-to-end run. A unique directory prevents stale predictions being scored.
set -eu
umask 077
cd "$(dirname "$0")/.."
cache=${XDG_CACHE_HOME:-$HOME/.cache}/clause-six
mkdir -p "$cache"
run=$(mktemp -d "$cache/eval.XXXXXXXX")
echo "New evaluation directory: $run"
reader/native/setup.sh --evaluation
python3 -B reader/native/fetch.py
export PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}"
python3 -Bs evaluation/public/prepare.py --out "$run/public" --cache "$cache/parquets"
python3 -Bs evaluation/chart/prepare.py --out "$run/chart" --cache "$cache/chartqa"
python3 -Bs evaluation/stress/prepare.py --out "$run/stress"
python3 -Bs evaluation/stress/check.py "$run/stress"
node scripts/benchmark.ts "$run"
node scripts/score.ts "$run"
