#!/usr/bin/env bash
# Graphics V2: run a Blender build on a Colab VM and download the results (Blender never runs on this laptop).
# Usage: tools/colab/run_job.sh <remote python job file> <local out dir> [gpu e.g. T4]
# The job file runs ON the VM after vm_setup.py; it writes results to /content/out (listed in /content/out/files.txt).
# Always stops the VM at the end (also on failure). Git Bash: MSYS_NO_PATHCONV keeps /content paths intact.
set -euo pipefail
export MSYS_NO_PATHCONV=1 PYTHONIOENCODING=utf-8
JOB="$1"; OUT="$2"; GPU="${3:-}"; S="gfx$$"
ROOT="$(cd "$(dirname "$0")/../.." && pwd -W)"
mkdir -p "$OUT"
BUNDLE="$OUT/game.tgz"
tar --force-local --exclude='__pycache__' --exclude='assets/processing' --exclude='*.log' -czf "$BUNDLE" -C "$ROOT" tools assets public/assets/textures
trap 'colab stop -s "$S" >/dev/null 2>&1 || true' EXIT
if [ -n "$GPU" ]; then colab new -s "$S" --gpu "$GPU"; else colab new -s "$S"; fi
colab upload -s "$S" "$BUNDLE" /content/game.tgz
colab upload -s "$S" "$ROOT/tools/colab/vm_setup.py" /content/setup.py
# Setup + build run DETACHED on the VM and are polled: a long `colab exec` lost its connection mid-job, and one
# silent for 30 s (the Blender download) timed out (2026-12-06).
colab upload -s "$S" "$JOB" /content/job.py
echo 'import subprocess;subprocess.Popen("(nohup python3 /content/setup.py && python3 /content/job.py) > /content/job.log 2>&1; echo EXIT $? >> /content/job.log",shell=True);print("launched")' | colab exec -s "$S"
for i in $(seq 1 360); do
  sleep 20
  st=$(echo 'import os;l=open("/content/job.log").read() if os.path.exists("/content/job.log") else "";print("STATE", "DONE" if "EXIT 0" in l else "FAIL" if "EXIT " in l else "RUN")' | colab exec -s "$S" 2>/dev/null | grep -o "STATE [A-Z]*" || true)
  [ "$st" = "STATE DONE" ] && break
  if [ "$st" = "STATE FAIL" ]; then echo 'print(open("/content/job.log").read()[-4000:])' | colab exec -s "$S"; exit 1; fi
done
echo 'print(open("/content/job.log").read()[-3000:])' | colab exec -s "$S"
colab download -s "$S" /content/out/files.txt "$OUT/files.txt"
tr -d '\r' < "$OUT/files.txt" | while read -r f; do [ -n "$f" ] && colab download -s "$S" "/content/out/$f" "$OUT/$f"; done
rm -f "$BUNDLE"
echo "[run_job] done -> $OUT"
