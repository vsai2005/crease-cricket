"""Inspect GLB JSON without decoding meshopt buffers or KTX2 mip chains."""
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
        size = struct.unpack_from("<II", raw, offset + 20) if kind == "image/ktx2" else struct.unpack_from(">II", raw, offset + 16)
        textures.append([im.get("name", kind), *size, view["byteLength"]])
    return dict(bytes=len(raw), triangles=sum(counts.values()), meshes=counts, textures=textures,
                clips=[a["name"] for a in doc.get("animations", [])])


if __name__ == "__main__":
    print(json.dumps({name: inspect(Path("public/assets") / (name + ".glb"))
                      for name in ("equipment", "batter", "bowler", "fielder", "fielder_lod", "umpire", "stadium")}, indent=2))
