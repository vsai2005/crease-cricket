"""Inspect GLB JSON without decoding meshopt buffers or KTX2 mip chains."""
import hashlib
import json
import struct
from pathlib import Path


def inspect(path):
    raw = path.read_bytes()
    length = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:20 + length])
    counts = {}
    for mesh in doc["meshes"]:
        counts[mesh["name"]] = sum(doc["accessors"][p.get("indices", p["attributes"]["POSITION"])]["count"] // 3
                                   for p in mesh["primitives"])
    textures = []
    for im in doc.get("images", []):
        view = doc["bufferViews"][im["bufferView"]]
        offset = 28 + length + view.get("byteOffset", 0)
        kind = im["mimeType"]
        if kind != "image/ktx2" or raw[offset:offset + 12] != b"\xabKTX 20\xbb\r\n\x1a\n":
            raise ValueError(f"{path}: expected a KTX2 surface map")
        size = struct.unpack_from("<II", raw, offset + 20)
        levels = struct.unpack_from("<I", raw, offset + 40)[0]
        if levels != max(size).bit_length():
            raise ValueError(f"{path}: incomplete mip chain for {size} ({levels} levels)")
        textures.append([im.get("name", kind), *size, view["byteLength"]])
    return dict(bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest(),
                extensions=doc.get("extensionsRequired", []),
                triangles=sum(counts.values()), meshes=counts, textures=textures,
                clips=[a["name"] for a in doc.get("animations", [])])


if __name__ == "__main__":
    manifest = {e["path"]: e for e in json.loads(Path("assets/manifest.json").read_bytes())}
    report = {}
    for name in ("equipment", "batter", "bowler", "fielder", "fielder_lod", "umpire", "stadium"):
        path = Path("public/assets") / (name + ".glb")
        entry = manifest[path.as_posix()]
        item = report[name] = inspect(path)
        if any(item[k] != entry[k] for k in ("bytes", "sha256")):
            raise ValueError(f"Manifest mismatch for {name}")
        if not {"KHR_texture_basisu", "EXT_meshopt_compression"}.issubset(item["extensions"]):
            raise ValueError(f"Missing compression on {name}")
        limit = {"equipment": 2_000_000, "stadium": 40_000_000}.get(name, 12_000_000)
        if item["bytes"] > limit:
            raise ValueError(f"{name} exceeds {limit} bytes")
    if not 2000 <= report["equipment"]["meshes"]["Bat"] <= 6000:
        raise ValueError("Bat outside triangle budget")
    print(json.dumps(report, indent=2))
