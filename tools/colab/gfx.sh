#!/usr/bin/env bash
# Run Blender only on Colab. Use run_job.sh for a single job with automatic teardown.
# For a batch: gfx.sh up, gfx.sh job <job.py> <output directory>, gfx.sh stop.
set -euo pipefail
export PYTHONIOENCODING=utf-8 COPYFILE_DISABLE=1
S="${GFX_SESSION:-gfx}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/crease-gfx.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# Let Bash and tar use POSIX paths. Only the native Windows CLI needs drive letters.
native_path() {
  case "$OSTYPE" in
    msys*|cygwin*) cygpath -am "$1" ;;
    *) printf '%s\n' "$1" ;;
  esac
}
cli() { MSYS_NO_PATHCONV=1 colab "$@"; }
alive() { cli sessions | grep -F "[$S]" >/dev/null; }
remote() { cli exec -s "$S"; }
detached() {
  # Detach long, silent Blender jobs from the CLI's connection timeout.
  local log="$2" state i
  echo "import subprocess; subprocess.Popen('($1) > $log 2>&1; echo EXIT \$? >> $log',shell=True); print('launched')" | remote
  for ((i=0; i<360; i++)); do
    sleep 15
    state=$(echo "from pathlib import Path; print(Path('$log').read_text(errors='replace')[-500:])" | remote) || continue
    echo "$state"
    if grep -qx 'EXIT 0' <<< "$state"; then return 0; fi
    if grep -q '^EXIT ' <<< "$state"; then
      echo "print(open('$log').read()[-4000:])" | remote
      return 1
    fi
  done
  echo "Timed out waiting for $log" >&2
  return 1
}
upload() {
  local attempt
  for attempt in 1 2 3; do
    cli upload -s "$S" "$(native_path "$1")" "$2" && return 0
    sleep 3
  done
  return 1
}
bundle() {
  local dest="$1"; shift
  # Streaming to stdout works with both BSD and GNU tar, even with a colon in TMPDIR.
  tar --exclude='__pycache__' --exclude='assets/processing' --exclude='*.log' --exclude='.DS_Store' \
    -czf - -C "$ROOT" "$@" > "$WORK/bundle.tgz"
  # The CLI base64-encodes each PUT. Large requests time out on slower uplinks.
  if (( $(wc -c < "$WORK/bundle.tgz") <= 4194304 )); then
    upload "$WORK/bundle.tgz" "$dest"
    return
  fi
  local part parts=""
  split -b 4194304 "$WORK/bundle.tgz" "$WORK/part-"
  for part in "$WORK"/part-*; do
    upload "$part" "$dest.${part##*-}"
    parts="$parts '$dest.${part##*-}',"
    rm "$part"
  done
  remote <<PY
from pathlib import Path
with open('$dest','wb') as output:
    for name in [$parts]:
        output.write(Path(name).read_bytes())
        Path(name).unlink()
print('assembled', Path('$dest').stat().st_size)
PY
}
up() {
  if alive; then echo "[gfx] $S already running"; return; fi
  cli usage
  cli new -s "$S" ${GFX_GPU:+--gpu "$GFX_GPU"}
  if [[ "${GFX_BATTER_ONLY:-0}" == 1 ]]; then
    # Pin the self-contained releases from before runtime texture sharing (job_premium.py checks their hashes).
    local release=094bcbcca68e143ab2e27b7fa5f659b5b5336818
    mkdir -p "$WORK/public/assets" "$WORK/sources"
    git -C "$ROOT" show $release:public/assets/batter.glb > "$WORK/public/assets/batter.glb"
    git -C "$ROOT" show $release:public/assets/bowler.glb > "$WORK/sources/hair.glb"
    git -C "$ROOT" show babd69cff86fe9d8305fcc4f89c577575a84aca9:public/assets/batter.glb > "$WORK/sources/head.glb"
    git -C "$ROOT" show $release:public/assets/stadium.glb > "$WORK/public/assets/stadium.glb"   # job_stadium_sun.py
    cp "$ROOT/public/assets/stadium_seats.bin" "$WORK/public/assets/"
    bundle /content/game.tgz -C "$WORK" public/assets sources
  else
    bundle /content/game.tgz assets public/assets/textures public/assets/players public/assets/batter.glb
  fi
  upload "$ROOT/tools/colab/vm_setup.py" /content/setup.py
  detached "python3 /content/setup.py" /content/setup.log
}
job() {
  local script="$1" out="$2" file
  mkdir -p "$out"
  alive || up
  bundle /content/tools.tgz tools
  upload "$script" /content/job.py
  detached "rm -rf /content/out /content/game/tools && tar -xzf /content/tools.tgz -C /content/game && python3 /content/job.py" /content/job.log
  cli download -s "$S" /content/out/files.txt "$(native_path "$out/files.txt")"
  while IFS= read -r file || [[ -n "$file" ]]; do
    file="${file%$'\r'}"
    [[ -n "$file" ]] || continue
    [[ "$file" != /* && "/$file/" != */../* && "$file" != *\\* && "$file" != *:* ]] || return 1
    mkdir -p "$(dirname "$out/$file")"
    cli download -s "$S" "/content/out/$file" "$(native_path "$out/$file")" </dev/null
  done < "$out/files.txt"
  echo "[gfx] done -> $out (stop $S after the session)"
}
case "${1:-}" in
  up) up ;;
  job) job "$2" "$3" ;;
  stop) cli stop -s "$S" ;;
  *) echo "usage: $0 up | job <job.py> <out dir> | stop"; exit 2 ;;
esac
