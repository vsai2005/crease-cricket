"""Install downloaded Colab GLBs and update their manifest records.

Usage: python tools/colab/install_assets.py <download dir>
"""
import hashlib
import json
from pathlib import Path
import struct
import sys

from bowler_asset import validate_bowler

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "tools"))
from validate_assets import inspect_asset

src = Path(sys.argv[1])
manifest = root / "assets" / "manifest.json"
entries = json.loads(manifest.read_text(encoding="utf-8"))
by_path = {entry["path"]: entry for entry in entries}

# Validate the whole batch before touching the installed files.
pending = []
for glb in sorted(src.glob("*.glb")):
    data = glb.read_bytes()
    magic, version, total, length, chunk_type = struct.unpack_from("<4sIII4s", data)
    if (magic, version, total, chunk_type) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError(f"Invalid GLB: {glb}")
    document = json.loads(data[20:20 + length])
    rel = f"public/assets/{glb.name}"
    entry = by_path.get(rel)
    if glb.name == "bowler.glb":
        validate_bowler(data)
        if entry is not None:
            entry["statistics"] = inspect_asset(glb)
    if entry is not None:
        entry["bytes"] = len(data)
        entry["sha256"] = hashlib.sha256(data).hexdigest()
        if "animations" in entry.get("statistics", {}):
            entry["statistics"]["animations"] = len(document.get("animations", []))
    else:
        print("no manifest entry for", rel)
    pending.append((rel, data))

for rel, data in pending:
    (root / rel).write_bytes(data)
    print("installed", Path(rel).name, len(data) // 1024, "KB")
manifest.write_bytes((json.dumps(entries, indent=2) + "\n").encode("utf-8"))
