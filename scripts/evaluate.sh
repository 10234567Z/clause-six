#!/bin/sh
# A clean end-to-end run, an individual set, or a single field.
set -eu
umask 077
cd "$(dirname "$0")/.."
usage() {
    echo "Usage: npm run evaluate -- [--prepare-only | --prepared DIR] [--spot ID] [public|chart|stress|holdout|filing|dates|records|all]" >&2
    echo "       npm run evaluate -- --check" >&2
    exit 2
}
prepare_only=0
prepared=""
spot=""
scope=""
check_only=0
if [ "${1:-}" = "--check" ]; then
    [ "$#" = 1 ] || usage
    check_only=1
    shift
fi
while [ "$#" -gt 0 ]; do
    case "$1" in
        --prepare-only) [ "$prepare_only" = 0 ] || usage; prepare_only=1 ;;
        --prepared) [ -z "$prepared" ] && [ -n "${2:-}" ] || usage; shift; prepared=$1 ;;
        --spot) [ -z "$spot" ] && [ -n "${2:-}" ] || usage; shift; spot=$1 ;;
        all|public|chart|stress|holdout|filing|dates|records) [ -z "$scope" ] || usage; scope=$1 ;;
        *) usage ;;
    esac
    shift
done
scope=${scope:-all}
if [ "$prepare_only" = 1 ] && [ -n "$prepared$spot" ]; then usage; fi
if [ "$scope" = all ] && [ -n "$spot" ]; then usage; fi
node -e '
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 24 || (major === 24 && minor < 14)) {
  console.error("Use Node.js 24.14.0 or newer");
  process.exit(1);
}'
if [ -n "$spot" ]; then node scripts/spot.ts --reference "$scope" "$spot"; fi
cache=${XDG_CACHE_HOME:-$HOME/.cache}/clause-six
export PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}"
private_path() {
    case "$1" in /*) ;; *) echo "Use an absolute path for $2" >&2; exit 1 ;; esac
    resolved=$(realpath -m "$1") || { echo "Check $2 and GNU realpath" >&2; exit 1; }
    case "$resolved/" in "$(pwd -P)/"*) echo "Keep $2 outside the checkout" >&2; exit 1 ;; esac
    # Check the existing parent without creating a cache on --check.
    parent=$resolved
    while [ ! -e "$parent" ] && [ "$parent" != "/" ]; do parent=${parent%/*}; parent=${parent:-/}; done
    if [ ! -d "$parent" ] || [ ! -x "$parent" ] || [ ! -r "$parent" ]; then
        echo "Use an accessible directory for $2: $parent" >&2; exit 1
    fi
    if [ "${3:-write}" = write ] && [ ! -w "$parent" ]; then
        echo "Use a writable directory for $2: $parent" >&2; exit 1
    fi
}
private_path "$PYTHONPATH" "native dependencies" read
if [ "$prepare_only" = 0 ]; then
    private_path "$HOME/.cache/clause-six-model" "the model cache"
fi
if [ -n "$prepared" ]; then
    private_path "$prepared" "prepared inputs"
    run=$(realpath -e "$prepared")
    sh reader/native/setup.sh --offline-check
    echo "Using prepared inputs offline: $run"
    python3 -B reader/native/fetch.py --offline
else
    private_path "$cache" "downloaded inputs"
    if [ "$check_only" = 1 ]; then exec sh reader/native/setup.sh --check; fi
    sh reader/native/setup.sh --evaluation
    mkdir -p "$cache"
    run=$(mktemp -d "$cache/eval.XXXXXXXX")
    echo "New evaluation directory: $run"
    if [ "$scope" = all ] || [ "$scope" = public ]; then
        python3 -Bs evaluation/public/prepare.py --out "$run/public" --cache "$cache/parquets"
    fi
    if [ "$scope" = all ] || [ "$scope" = chart ]; then
        python3 -Bs evaluation/chart/prepare.py --out "$run/chart" --cache "$cache/chartqa"
    fi
    for name in stress holdout; do
        if [ "$scope" = all ] || [ "$scope" = "$name" ]; then
            python3 -Bs "evaluation/$name/prepare.py" --out "$run/$name"
            python3 -Bs "evaluation/$name/check.py" "$run/$name"
        fi
    done
    for name in filing dates records; do
        if [ "$scope" != "$name" ] && { [ "$scope" != all ] || [ "$name" = records ]; }; then continue; fi
        script="evaluation/$name/prepare.py"
        if [ "$name" = records ]; then script=scripts/sources.py; fi
        if [ -n "${CLAUSE_SIX_RECORDS:-}" ]; then
            python3 -Bs "$script" --out "$run/$name" --supplied "$CLAUSE_SIX_RECORDS"
        else
            python3 -Bs "$script" --out "$run/$name"
        fi
    done
    # Finish source reconstruction and verify the whole selection before
    # downloading weights. The reader rechecks inputs immediately before use.
    node scripts/spot.ts "$run" "$scope"
    if [ "$prepare_only" = 1 ]; then exit 0; fi
    python3 -B reader/native/fetch.py
fi
# Parse the exit before inference so edits during a long run cannot add commands.
{
    if [ -n "$spot" ]; then
        node scripts/spot.ts "$run" "$scope" "$spot"
    elif [ "$scope" = records ]; then
        node scripts/read-sources.ts "$run/records"
        node scripts/check-sources.ts "$run/records"
    else
        node scripts/benchmark.ts "$run" "$scope"
        node scripts/score.ts "$run" "$scope"
    fi
    exit
}
