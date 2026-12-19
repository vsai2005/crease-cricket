"""CPU-only structural and provenance checks for the project's glTF/GLB files."""

import argparse
import base64
import hashlib
import json
import struct
from pathlib import Path
from urllib.parse import unquote, urlsplit


class AssetError(ValueError):
    """An asset did not meet the project file checks."""


HEADER = struct.Struct('<4sII')
CHUNK = struct.Struct('<I4s')
COMPONENTS = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
DIMENSIONS = {'SCALAR': (1, 1), 'VEC2': (2, 1), 'VEC3': (3, 1), 'VEC4': (4, 1),
              'MAT2': (2, 2), 'MAT3': (3, 3), 'MAT4': (4, 4)}
INDEX_TYPES = {5121: 'B', 5123: 'H', 5125: 'I'}


def require(condition, message):
    if not condition:
        raise AssetError(message)


def integer(value, label, minimum=0):
    require(type(value) is int and value >= minimum, f'Invalid {label}: {value!r}')
    return value


def reference(sequence, index, label):
    index = integer(index, label)
    require(index < len(sequence), f'Invalid {label} index: {index}')
    return sequence[index]


def collection(document, key):
    value = document.get(key, [])
    require(isinstance(value, list) and all(isinstance(entry, dict) for entry in value),
            f'{key} must be an array of objects')
    return value


def decode_json(payload):
    def reject_constant(value):
        raise AssetError(f'Invalid JSON constant: {value}')

    data = json.loads(payload, parse_constant=reject_constant)
    require(isinstance(data, dict), 'glTF document must be an object')
    return data


def read_document(path):
    data = path.read_bytes()
    if path.suffix.lower() == '.gltf':
        return decode_json(data), None
    require(path.suffix.lower() == '.glb', f'Unsupported asset extension: {path.suffix}')
    require(len(data) >= HEADER.size + CHUNK.size, 'Truncated GLB header')
    magic, version, length = HEADER.unpack_from(data)
    require(magic == b'glTF' and version == 2, 'Expected a GLB 2 header')
    require(length == len(data), 'GLB header length does not match file length')
    offset, document, binary = HEADER.size, None, None
    while offset < length:
        require(offset + CHUNK.size <= length, 'Truncated GLB chunk header')
        size, kind = CHUNK.unpack_from(data, offset)
        start = offset + CHUNK.size
        end = start + size
        require(size % 4 == 0 and end <= length, 'Invalid GLB chunk size or alignment')
        if document is None:
            require(kind == b'JSON', 'GLB JSON must be the first chunk')
            document = decode_json(data[start:end])
        elif kind == b'BIN\0':
            require(binary is None and offset == HEADER.size + CHUNK.size + first_size,
                    'GLB BIN must occur once, directly after JSON')
            binary = data[start:end]
        else:
            require(kind != b'JSON', 'Duplicate GLB JSON chunk')
        if offset == HEADER.size:
            first_size = size
        offset = end
    return document, binary


def contained(root, relative):
    require(isinstance(relative, str) and relative, 'Expected a relative file path')
    require(not Path(relative).is_absolute() and '\\' not in relative and ':' not in relative,
            f'Expected a portable relative path: {relative}')
    resolved = (root / relative).resolve()
    require(resolved.is_relative_to(root.resolve()), f'Asset path escapes its folder: {relative}')
    require(resolved.is_file(), f'Missing asset file: {relative}')
    return resolved


def uri_data(parent, uri, dependencies, allow_external):
    require(isinstance(uri, str) and uri, 'Invalid asset URI')
    if uri.startswith('data:'):
        header, separator, payload = uri.partition(',')
        require(separator and header.endswith(';base64'), 'Expected a base64 embedded URI')
        return base64.b64decode(payload, validate=True)
    require(allow_external, f'Runtime GLB has an external dependency: {uri}')
    parts = urlsplit(uri)
    require(not (parts.scheme or parts.netloc or parts.query or parts.fragment),
            f'Expected a local dependency: {uri}')
    path = contained(parent, unquote(parts.path))
    dependencies.add(path.relative_to(parent.resolve()).as_posix())
    return path.read_bytes()


def buffer_payloads(document, binary, parent, dependencies, allow_external):
    payloads = []
    for index, buffer in enumerate(collection(document, 'buffers')):
        length = integer(buffer.get('byteLength'), f'buffer {index} byteLength', 1)
        if buffer.get('extensions', {}).get('EXT_meshopt_compression', {}).get('fallback'):
            # Decoded at load time (EXT_meshopt_compression): no stored bytes. Views into it carry the compressed data.
            require('uri' not in buffer, f'Fallback buffer {index} must not have data')
            payloads.append(None)
            continue
        if 'uri' in buffer:
            payload = uri_data(parent, buffer['uri'], dependencies, allow_external)
            require(len(payload) == length, f'Buffer {index} byteLength does not match the dependency')
        else:
            require(index == 0 and binary is not None, f'Buffer {index} has no binary data')
            require(length <= len(binary) <= length + 3 and not any(binary[length:]), 'Invalid GLB binary length/padding')
            payload = binary[:length]
        payloads.append(payload)
    if binary is not None:
        require(payloads and payloads[0] is not None and 'uri' not in document['buffers'][0], 'GLB has an unreferenced BIN chunk')
    return payloads


class Compressed:
    """An EXT_meshopt_compression bufferView: its decoded size is known (ranges can be checked) but its bytes are
    not decoded here, so index contents are not read."""
    def __init__(self, length):
        self.length = length

    def __len__(self):
        return self.length


def buffer_views(document, payloads):
    views = []
    for index, view in enumerate(collection(document, 'bufferViews')):
        meshopt = view.get('extensions', {}).get('EXT_meshopt_compression')
        if meshopt is not None:
            # Compressed view: check the compressed range in its real buffer; the decoded view (byteLength) is sized
            # but holds no bytes here (Compressed: index contents are not read).
            source = reference(payloads, meshopt.get('buffer'), f'bufferView {index} meshopt buffer')
            require(source is not None, f'bufferView {index} meshopt data is in a fallback buffer')
            start = integer(meshopt.get('byteOffset', 0), f'bufferView {index} meshopt offset')
            size = integer(meshopt.get('byteLength'), f'bufferView {index} meshopt byteLength', 1)
            require(start + size <= len(source), f'Buffer view {index} meshopt data overflows its buffer')
            length = integer(view.get('byteLength'), f'bufferView {index} byteLength', 1)
            views.append((Compressed(length), view.get('byteStride')))
            continue
        payload = reference(payloads, view.get('buffer'), f'bufferView {index} buffer')
        offset = integer(view.get('byteOffset', 0), f'bufferView {index} offset')
        length = integer(view.get('byteLength'), f'bufferView {index} byteLength', 1)
        require(offset + length <= len(payload), f'Buffer view {index} overflows its buffer')
        stride = view.get('byteStride')
        if stride is not None:
            require(type(stride) is int and 4 <= stride <= 252 and stride % 4 == 0, f'Invalid buffer view {index} stride')
        views.append((memoryview(payload)[offset:offset + length], stride))
    return views


def accessor_range(views, index, offset, count, width, label, *, packed=False):
    payload, stride = reference(views, index, f'{label} bufferView')
    offset = integer(offset, f'{label} byteOffset')
    if packed:
        require(stride is None, f'{label} must be tightly packed')
    stride = stride or width
    require(stride >= width and offset + (count - 1) * stride + width <= len(payload), f'{label} overflows bufferView')
    return payload, offset, stride


def accessor_metadata(document, views):
    entries = collection(document, 'accessors')
    for index, accessor in enumerate(entries):
        label = f'Accessor {index}'
        kind, component = accessor.get('type'), accessor.get('componentType')
        require(kind in DIMENSIONS and component in COMPONENTS, f'{label} has an invalid type')
        count = integer(accessor.get('count'), f'{label} count', 1)
        rows, columns = DIMENSIONS[kind]
        column_size = rows * COMPONENTS[component]
        column_width = (column_size + 3) // 4 * 4 if columns > 1 else column_size
        width = column_width * columns
        if 'bufferView' in accessor:
            accessor_range(views, accessor['bufferView'], accessor.get('byteOffset', 0), count, width, label)
        if 'sparse' in accessor:
            sparse = accessor['sparse']
            require(isinstance(sparse, dict), f'{label} sparse data must be an object')
            changed = integer(sparse.get('count'), f'{label} sparse count', 1)
            require(changed <= count, f'{label} sparse count exceeds accessor count')
            indices, values = sparse.get('indices', {}), sparse.get('values', {})
            index_type = indices.get('componentType')
            require(index_type in INDEX_TYPES, f'{label} has invalid sparse index type')
            accessor_range(views, indices.get('bufferView'), indices.get('byteOffset', 0), changed,
                           COMPONENTS[index_type], f'{label} sparse indices', packed=True)
            accessor_range(views, values.get('bufferView'), values.get('byteOffset', 0), changed, width,
                           f'{label} sparse values', packed=True)
    return entries


def check_indices(accessor, views, vertex_count):
    component = accessor['componentType']
    require(accessor['type'] == 'SCALAR' and component in INDEX_TYPES, 'Invalid primitive index accessor')
    require('sparse' not in accessor, 'Sparse geometry indices require separate validation')
    if 'bufferView' not in accessor:
        return
    width = COMPONENTS[component]
    payload, offset, _ = accessor_range(views, accessor['bufferView'], accessor.get('byteOffset', 0),
                                        accessor['count'], width, 'Primitive indices', packed=True)
    if isinstance(payload, Compressed):
        return  # meshopt-compressed indices: range checked above, contents are validated by the decoder at load
    section = payload[offset:offset + accessor['count'] * width]
    require(all(index < vertex_count for index, in struct.iter_unpack('<' + INDEX_TYPES[component], section)),
            'Primitive index points outside its POSITION accessor')


def mesh_metrics(document, accessors, views, materials):
    mesh_triangles, uv_count, weighted_count = [], 0, 0
    for mesh in collection(document, 'meshes'):
        triangles = 0
        primitives = collection(mesh, 'primitives')
        require(primitives, 'Mesh has no primitives')
        for primitive in primitives:
            attributes = primitive.get('attributes', {})
            require(isinstance(attributes, dict) and 'POSITION' in attributes, 'Primitive has no POSITION attribute')
            position = reference(accessors, attributes['POSITION'], 'POSITION')
            require(position['type'] == 'VEC3', 'POSITION must be a VEC3 accessor')
            vertex_count = position['count']
            for attribute, index in attributes.items():
                accessor = reference(accessors, index, attribute)
                require(accessor['count'] == vertex_count, f'{attribute} count differs from POSITION')
            if 'indices' in primitive:
                accessor = reference(accessors, primitive['indices'], 'primitive indices')
                check_indices(accessor, views, vertex_count)
                count = accessor['count']
            else:
                count = vertex_count
            mode = primitive.get('mode', 4)
            require(type(mode) is int and 0 <= mode <= 6, f'Invalid primitive mode: {mode}')
            if mode == 4:
                require(count % 3 == 0, 'TRIANGLES index/vertex count is not divisible by three')
                triangles += count // 3
            elif mode in (5, 6):
                require(count >= 3, 'Triangle strip/fan needs at least three indices/vertices')
                triangles += count - 2
            if 'material' in primitive:
                reference(materials, primitive['material'], 'primitive material')
            uv_count += int('TEXCOORD_0' in attributes)
            require(('JOINTS_0' in attributes) == ('WEIGHTS_0' in attributes), 'Primitive has incomplete skin attributes')
            weighted_count += int('JOINTS_0' in attributes)
        mesh_triangles.append(triangles)
    return mesh_triangles, uv_count, weighted_count


def inspect_asset(path, *, allow_external=False):
    """Validate a file and count declared primitives, triangles, mapped geometry, and joints."""
    path = Path(path).resolve()
    document, binary = read_document(path)
    require(document.get('asset', {}).get('version') == '2.0', 'Expected a glTF 2.0 document')
    unsupported = {'KHR_draco_mesh_compression'}
    require(not unsupported.intersection(document.get('extensionsRequired', [])), 'Compressed geometry requires a decoder')
    dependencies = set()
    payloads = buffer_payloads(document, binary, path.parent, dependencies, allow_external)
    views = buffer_views(document, payloads)
    accessors = accessor_metadata(document, views)
    materials = collection(document, 'materials')
    images = collection(document, 'images')
    textures = collection(document, 'textures')
    for image in images:
        require(('uri' in image) != ('bufferView' in image), 'Image must have exactly one data source')
        if 'uri' in image:
            require(uri_data(path.parent, image['uri'], dependencies, allow_external), 'Empty image URI')
        else:
            reference(views, image['bufferView'], 'image bufferView')
            require(image.get('mimeType'), 'Embedded image has no media type')
    for texture in textures:
        if 'source' in texture:
            reference(images, texture['source'], 'texture image')
    for material in materials:
        pbr = material.get('pbrMetallicRoughness', {})
        texture_infos = [pbr.get(key) for key in ('baseColorTexture', 'metallicRoughnessTexture')]
        texture_infos.extend(material.get(key) for key in ('normalTexture', 'occlusionTexture', 'emissiveTexture'))
        for texture_info in texture_infos:
            if texture_info is not None:
                reference(textures, texture_info.get('index'), 'material texture')

    nodes, skins = collection(document, 'nodes'), collection(document, 'skins')
    mesh_triangles, uv_count, weighted_count = mesh_metrics(document, accessors, views, materials)
    node_triangles = sum(reference(mesh_triangles, node['mesh'], 'node mesh') for node in nodes if 'mesh' in node)
    joint_nodes = set()
    for skin in skins:
        joints = skin.get('joints', [])
        require(isinstance(joints, list) and joints, 'Skin has no joints')
        for joint in joints:
            reference(nodes, joint, 'skin joint')
            joint_nodes.add(joint)
        require(len(set(joints)) == len(joints), 'Skin repeats joint indices')
        if 'inverseBindMatrices' in skin:
            matrices = reference(accessors, skin['inverseBindMatrices'], 'inverse bind matrices')
            require(matrices['type'] == 'MAT4' and matrices['count'] >= len(joints), 'Invalid inverse bind matrix accessor')
    for node in nodes:
        for child in node.get('children', []):
            reference(nodes, child, 'child node')
        if 'skin' in node:
            require('mesh' in node, 'A skinned node must also reference a mesh')
            reference(skins, node['skin'], 'node skin')

    return {
        'nodes': len(nodes), 'meshes': len(mesh_triangles), 'triangles': sum(mesh_triangles),
        'node_triangles': node_triangles, 'materials': len(materials), 'images': len(images),
        'skins': len(skins), 'joints': len(joint_nodes), 'uv_primitives': uv_count,
        'weighted_primitives': weighted_count, 'animations': len(collection(document, 'animations')),
        'external_files': sorted(dependencies),
    }


def file_record(path, root):
    path, root = Path(path).resolve(), Path(root).resolve()
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    return {'path': path.relative_to(root).as_posix(), 'bytes': path.stat().st_size, 'sha256': digest}


def verify_manifest(manifest, root):
    entries = json.loads(Path(manifest).read_text(encoding='utf-8'))
    require(isinstance(entries, list) and entries, 'Expected a nonempty manifest array')
    shared = {e['path'] for e in entries if isinstance(e, dict) and e.get('format') == 'KTX2'
              and str(e.get('path', '')).startswith('public/assets/players/')}
    identifiers = set()
    for entry in entries:
        require(isinstance(entry, dict), 'Manifest entry must be an object')
        for field in ('asset_id', 'category', 'author', 'license', 'source_url', 'modifications', 'status'):
            require(isinstance(entry.get(field), str) and entry[field].strip(), f'Manifest missing {field}')
        require(entry['asset_id'] not in identifiers, f'Duplicate asset id: {entry["asset_id"]}')
        identifiers.add(entry['asset_id'])
        if 'license_path' in entry:
            contained(root, entry['license_path'])
        for record in [entry, *entry.get('originals', []), *entry.get('local_copies', [])]:
            path = contained(root, record.get('path'))
            actual = file_record(path, root)
            require(actual['bytes'] == record.get('bytes'), f'Wrong byte length: {record["path"]}')
            require(actual['sha256'] == record.get('sha256'), f'Wrong SHA-256: {record["path"]}')
        for record in entry.get('local_copies', []):
            require(record['sha256'] == entry['sha256'], f'Local copy differs from asset: {record["path"]}')
        path = contained(root, entry['path'])
        if path.suffix.lower() in ('.glb', '.gltf'):
            player = entry['path'] in {f'public/assets/{role}.glb' for role in
                                       ('batter', 'bowler', 'fielder', 'fielder_lod', 'umpire')}
            metrics = inspect_asset(path, allow_external=player or path.suffix.lower() == '.gltf')
            require(metrics == entry.get('statistics'), f'Wrong statistics: {entry["path"]}')
            source_files = {record['path'] for record in entry.get('originals', [])}
            for relative in metrics['external_files']:
                dependency = (path.parent / relative).resolve().relative_to(root.resolve()).as_posix()
                if player:
                    require(dependency in shared, f'Unregistered player texture: {dependency}')
                else:
                    require(dependency in source_files, f'Missing source record: {dependency}')
    return len(entries)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='*', type=Path, help='Read local glTF or GLB files')
    parser.add_argument('--allow-external', action='store_true', help='Permit local sibling dependencies while inspecting originals')
    parser.add_argument('--manifest', type=Path, help='Check file hashes, lengths, and metrics in an asset manifest')
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    arguments = parser.parse_args()
    if not arguments.files and arguments.manifest is None:
        parser.error('Provide a glTF/GLB file or a manifest')
    try:
        for path in arguments.files:
            print(json.dumps({'file': str(path), **inspect_asset(path, allow_external=arguments.allow_external)}))
        if arguments.manifest:
            print(f'Checked {verify_manifest(arguments.manifest, arguments.root)} manifest entries')
    except (ValueError, OSError, TypeError, AttributeError, KeyError) as error:
        parser.exit(1, f'Asset validation failed: {error}\n')


if __name__ == '__main__':
    main()
