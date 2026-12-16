#!/usr/bin/env bash
# Graphics V2: ONE reusable Colab VM ("gfx") for all Blender jobs (the player asked not to stop and re-install Blender
# every time). Blender never runs on this laptop.
#   tools/colab/gfx.sh up                      create the VM if it is gone, upload the source assets once, install
#                                              Blender 5.3 + gltf-transform + toktx (idempotent: reuses them)
#   tools/colab/gfx.sh job <job.py> <out dir>  send the current tools/ scripts, run the job detached, poll, download
#                                              the files listed in /content/out/files.txt
#   tools/colab/gfx.sh stop                    release the VM (at the end of the work)
# A CPU VM idles at a fraction of a compute unit per hour; Colab may still recycle it, so `job` re-runs `up` when the
# VM is gone. Git Bash: MSYS_NO_PATHCONV keeps /content paths intact; Windows paths (pwd -W) for the colab CLI.
set -euo pipefail
export MSYS_NO_PATHCONV=1 PYTHONIOENCODING=utf-8
S="${GFX_SESSION:-gfx}"  # GFX_SESSION=bake GFX_GPU=L4 tools/colab/gfx.sh ... for a GPU VM (Cycles bakes)
ROOT="$(cd "$(dirname "$0")/../.." && pwd -W)"
TMP="${TMPDIR:-/tmp}"; TMPW="$(cd "$TMP" && pwd -W)"
q() { grep -v "new version\|pip install --upgrade\|silence this check\|colab update\|^\s*$" || true; }
alive() { colab sessions 2>/dev/null | grep -q "^\[$S\]"; }
remote() { colab exec -s "$S" 2>&1 | q; }  # python code on stdin, short calls only
detached() { # run a shell command detached on the VM, log to $2, poll until it ends
  echo "import subprocess;subprocess.Popen('($1) > $2 2>&1; echo EXIT \$? >> $2',shell=True);print('launched')" | remote
  for i in $(seq 1 360); do
    sleep 20
    echo "print(open('$2').read()[-350:])" | remote || true
    st=$(echo "import os;l=open('$2').read() if os.path.exists('$2') else '';print('STATE', 'DONE' if 'EXIT 0' in l else 'FAIL' if 'EXIT ' in l else 'RUN')" | colab exec -s "$S" 2>/dev/null | grep -o "STATE [A-Z]*" || true)
    [ "$st" = "STATE DONE" ] && return 0
    [ "$st" = "STATE FAIL" ] && { echo "print(open('$2').read()[-4000:])" | remote; return 1; }
  done
  return 1
}
upload() {
  for attempt in 1 2 3; do
    colab upload -s "$S" "$@" 2>&1 | q && return 0
    sleep 3
  done
  return 1
}
up() {
  alive && { echo "[gfx] VM is running"; return 0; }
  colab new -s "$S" ${GFX_GPU:+--gpu "$GFX_GPU"} 2>&1 | q
  tar --force-local --exclude='__pycache__' --exclude='assets/processing' --exclude='*.log' -czf "$TMPW/gfx_assets.tgz" -C "$ROOT" assets public/assets/textures
  upload "$TMPW/gfx_assets.tgz" /content/game.tgz 2>&1 | q; rm -f "$TMPW/gfx_assets.tgz"
  upload "$ROOT/tools/colab/vm_setup.py" /content/setup.py 2>&1 | q
  detached "python3 /content/setup.py" /content/setup.log
  echo "print(open('/content/setup.log').read()[-1200:])" | remote
}
job() {
  local JOB="$1" OUT="$2"; mkdir -p "$OUT"
  alive || up
  tar --force-local --exclude='__pycache__' -czf "$TMPW/gfx_tools.tgz" -C "$ROOT" tools
  upload "$TMPW/gfx_tools.tgz" /content/tools.tgz 2>&1 | q; rm -f "$TMPW/gfx_tools.tgz"
  upload "$JOB" /content/job.py 2>&1 | q
  detached "rm -rf /content/out /content/game/tools && tar -xzf /content/tools.tgz -C /content/game && python3 /content/job.py" /content/job.log
  echo "print(open('/content/job.log').read()[-3000:])" | remote
  colab download -s "$S" /content/out/files.txt "$OUT/files.txt" 2>&1 | q
  tr -d '\r' < "$OUT/files.txt" | while read -r f; do [ -n "$f" ] && colab download -s "$S" "/content/out/$f" "$OUT/$f" 2>&1 | q; done
  echo "[gfx] done -> $OUT (VM kept running)"
}
case "${1:-}" in
  up) up ;;
  job) shift; job "$@" ;;
  stop) colab stop -s "$S" 2>&1 | q ;;
  *) echo "usage: $0 up | job <job.py> <out dir> | stop"; exit 2 ;;
esac
