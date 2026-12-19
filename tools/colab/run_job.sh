#!/usr/bin/env bash
# Usage: run_job.sh <job.py> <output directory> [GPU for Cycles, e.g. T4]
set -euo pipefail
gfx="$(dirname "$0")/gfx.sh"
export GFX_SESSION="gfx$$$RANDOM" GFX_GPU="${3:-}"
trap 'bash "$gfx" stop' EXIT
bash "$gfx" job "$1" "$2"
