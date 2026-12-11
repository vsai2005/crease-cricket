"""Validate the published bowler and recover its clips onto a compatible MakeHuman GLB."""

import argparse
from functools import cache
import json
from pathlib import Path
import struct
import subprocess

CLIPS = {"Bowl", "Bowl_Spin", "RunUp"}
TEXTURED_MATERIALS = {"Bowler_Skin", "Bowler_KitWhite", "Bowler_Trousers", "Bowler_Shoes"}
MAX_BYTES = 12 * 1024**2  # Graphics V3 quality-first (was 2.5 MB)
KTX2_MAGIC = bytes.fromhex("ab4b5458203230bb0d0a1a0a")


def unpack_glb(data):
    magic, version, total, size, kind = struct.unpack_from("<4sIII4s", data)
    if (magic, version, total, kind) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError("Invalid GLB header")
    offset = 20 + size
    bin_size, kind = struct.unpack_from("<I4s", data, offset)
    if kind != b"BIN\x00" or offset + 8 + bin_size != total:
        raise ValueError("Invalid GLB BIN chunk")
    return json.loads(data[20:offset]), data[offset + 8:]


def read_glb(path):
    return unpack_glb(path.read_bytes())[0]


def scene_nodes(doc):
    nodes = doc.get("nodes", [])
    scenes = doc.get("scenes", [])
    pending = list(scenes[doc.get("scene", 0)].get("nodes", [])) if scenes else []
    reachable = set()
    while pending:
        index = pending.pop()
        if index not in reachable:
            reachable.add(index)
            pending.extend(nodes[index].get("children", []))
    return reachable


def bowler_skin(doc):
    nodes = doc["nodes"]
    reachable = scene_nodes(doc)
    used = {nodes[i]["skin"] for i in reachable if "skin" in nodes[i] and "mesh" in nodes[i]}
    if len(used) != 1:
        raise ValueError("Expected a single bowler skin in the default scene")
    skin = doc["skins"][used.pop()]
    names = {nodes[i]["name"]: i for i in skin["joints"] if i in reachable}
    if len(names) != len(skin["joints"]):
        raise ValueError("Bowler joints must be reachable and uniquely named")
    return skin, names


def is_makehuman_bowler(doc):
    nodes = doc.get("nodes", [])
    meshes = {nodes[i]["mesh"] for i in scene_nodes(doc) if "skin" in nodes[i] and "mesh" in nodes[i]}
    materials = {p["material"] for i in meshes for p in doc["meshes"][i]["primitives"] if "material" in p}
    textured = {mat.get("name") for mat in (doc["materials"][i] for i in materials)
                if "baseColorTexture" in mat.get("pbrMetallicRoughness", {})}
    return TEXTURED_MATERIALS <= textured


def validate_clips(doc):
    _, joints = bowler_skin(doc)
    indices = set(joints.values())
    animations = doc.get("animations", [])
    if len(animations) != len(CLIPS) or {clip["name"] for clip in animations} != CLIPS:
        raise ValueError(f"Expected bowler clips {', '.join(sorted(CLIPS))}")
    for clip in animations:
        targets = {channel["target"].get("node") for channel in clip["channels"]}
        if not targets or not targets <= indices:
            raise ValueError(f"{clip['name']} targets nodes outside the rendered bowler skin")


def validate_bowler(data):
    doc, binary = unpack_glb(data)
    if not is_makehuman_bowler(doc):
        raise ValueError("Expected the textured MakeHuman bowler in cricket whites")
    if len(data) > MAX_BYTES:
        raise ValueError(f"Bowler exceeds the {MAX_BYTES}-byte budget ({len(data)} bytes)")
    images = doc.get("images", [])
    textures = doc.get("textures", [])
    if ("KHR_texture_basisu" not in doc.get("extensionsRequired", [])
            or not images or not textures
            or any(i.get("mimeType") != "image/ktx2" or "bufferView" not in i for i in images)
            or any(t.get("source") is not None
                   or not 0 <= t.get("extensions", {}).get("KHR_texture_basisu", {}).get("source", -1) < len(images)
                   for t in textures)):
        raise ValueError("Bowler textures must use embedded KTX2 via KHR_texture_basisu")
    for image in images:
        view = doc["bufferViews"][image["bufferView"]]
        start = view.get("byteOffset", 0)
        if binary[start:start + len(KTX2_MAGIC)] != KTX2_MAGIC:
            raise ValueError("Bowler image has an invalid KTX2 header")
    validate_clips(doc)


def joint_hierarchy(doc, binary):
    """Describe each joint's bind transform and the chain above it for safe clip reuse."""
    skin, names = bowler_skin(doc)
    nodes = doc["nodes"]
    parents = {child: i for i, node in enumerate(nodes) for child in node.get("children", [])}
    accessor = doc["accessors"][skin["inverseBindMatrices"]]
    view = doc["bufferViews"][accessor["bufferView"]]
    offset = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    stride = view.get("byteStride", 64)
    bind = {i: struct.unpack_from("<16f", binary, offset + k * stride) for k, i in enumerate(skin["joints"])}

    @cache
    def chain(i):
        node = nodes[i]
        if "matrix" in node:
            raise ValueError("Clip repair expects TRS nodes")
        rotation = node.get("rotation", [0, 0, 0, 1])
        sign = -1 if max(rotation, key=abs) < 0 else 1
        trs = (*node.get("translation", [0, 0, 0]), *(sign * q for q in rotation),
               *node.get("scale", [1, 1, 1]))
        return (*chain(parents[i]), (node["name"], trs)) if i in parents else ((node["name"], trs),)

    return names, {name: (*chain(i), ("inverseBind", bind[i])) for name, i in names.items()}


def restore_bowler(model, baked):
    """Copy only baked animation data. The original skin, meshes, images and materials stay intact."""
    dst, dst_bin = unpack_glb(model)
    src, src_bin = unpack_glb(baked)
    validate_clips(src)
    dst_joints, dst_rig = joint_hierarchy(dst, dst_bin)
    src_joints, src_rig = joint_hierarchy(src, src_bin)
    if dst_rig.keys() != src_rig.keys():
        raise ValueError("Bowler skin joint names differ")
    for name, dst_chain in dst_rig.items():
        src_chain = src_rig[name]
        if len(dst_chain) != len(src_chain) or any(
            dst_name != src_name or any(abs(a - b) > 2e-5 for a, b in zip(dst_trs, src_trs))
            for (dst_name, dst_trs), (src_name, src_trs) in zip(dst_chain, src_chain)
        ):
            raise ValueError(f"Incompatible bowler bind pose or hierarchy at {name}")

    binary = bytearray(dst_bin)

    @cache
    def copy_view(index):
        view = src["bufferViews"][index].copy()
        if view["buffer"] != 0 or view.get("extensions"):
            raise ValueError("Clip repair expects uncompressed animation buffers")
        start = view.get("byteOffset", 0)
        binary.extend(bytes(-len(binary) % 4))
        view["byteOffset"] = len(binary)
        binary.extend(src_bin[start:start + view["byteLength"]])
        dst["bufferViews"].append(view)
        return len(dst["bufferViews"]) - 1

    @cache
    def copy_accessor(index):
        accessor = src["accessors"][index].copy()
        if accessor.get("sparse") or accessor.get("extensions"):
            raise ValueError("Clip repair expects dense animation accessors")
        accessor["bufferView"] = copy_view(accessor["bufferView"])
        dst["accessors"].append(accessor)
        return len(dst["accessors"]) - 1

    remap = {index: dst_joints[name] for name, index in src_joints.items()}
    dst["animations"] = src["animations"]
    for clip in dst["animations"]:
        for channel in clip["channels"]:
            target = channel["target"]
            target["node"] = remap[target["node"]]
        for sampler in clip["samplers"]:
            sampler["input"] = copy_accessor(sampler["input"])
            sampler["output"] = copy_accessor(sampler["output"])

    dst["buffers"][0]["byteLength"] = len(binary)
    binary.extend(bytes(-len(binary) % 4))
    encoded = json.dumps(dst, separators=(",", ":")).encode()
    encoded += b" " * (-len(encoded) % 4)
    result = (struct.pack("<4sIII4s", b"glTF", 2, 28 + len(encoded) + len(binary), len(encoded), b"JSON")
              + encoded + struct.pack("<I4s", len(binary), b"BIN\x00") + binary)
    validate_bowler(result)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model_revision", help="Git revision containing the textured MakeHuman bowler")
    parser.add_argument("baked", type=Path, help="GLB containing the new bowling clips")
    parser.add_argument("output", type=Path, help="Write a new GLB here")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    model = subprocess.check_output(["git", "show", f"{args.model_revision}:public/assets/bowler.glb"], cwd=root)
    result = restore_bowler(model, args.baked.read_bytes())
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("xb") as output:
        output.write(result)
    print(f"{args.output}: {len(result)} bytes, {', '.join(sorted(CLIPS))}")
