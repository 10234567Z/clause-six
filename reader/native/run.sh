#!/bin/sh
set -eu
export PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}"
export OPENBLAS_NUM_THREADS="${PATRAM_THREADS:-6}"
export TOKENIZERS_PARALLELISM=false
exec python3 -Bs "$(dirname "$0")/reader.py" "$@"
