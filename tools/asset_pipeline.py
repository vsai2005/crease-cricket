"""Inspect or prepare local glTF assets in headless Blender, with CPU-only GLB validation."""

import argparse
import json
import math
import re
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from validate_assets import inspect_asset


def load_asset(path):
    file_metrics = inspect_asset(path, allow_external=path.suffix.lower() == '.gltf')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    result = bpy.ops.import_scene.gltf(filepath=str(path))
    if result != {'FINISHED'}:
        raise ValueError(f'Blender import failed: {path}')
    return file_metrics


def meshes():
    return [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']


def world_bounds(objects):
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = [obj.evaluated_get(depsgraph) for obj in objects]
    corners = [obj.matrix_world @ Vector(point) for obj in evaluated for point in obj.bound_box]
    if not corners:
        raise ValueError('Asset contains no mesh geometry')
    lower = Vector(tuple(min(point[axis] for point in corners) for axis in range(3)))
    upper = Vector(tuple(max(point[axis] for point in corners) for axis in range(3)))
    return lower, upper


def audit_scene():
    objects = meshes()
    low, high = world_bounds(objects)
    geometry = []
    for obj in objects:
        mesh = obj.data
        mesh.calc_loop_triangles()
        geometry.append({
            'name': obj.name, 'vertices': len(mesh.vertices), 'triangles': len(mesh.loop_triangles),
            'uv_layers': [uv.name for uv in mesh.uv_layers],
            'materials': [slot.material.name if slot.material else None for slot in obj.material_slots],
            'armature_modifiers': [mod.object.name for mod in obj.modifiers if mod.type == 'ARMATURE' and mod.object],
            'vertex_groups': len(obj.vertex_groups), 'shape_keys': len(mesh.shape_keys.key_blocks) if mesh.shape_keys else 0,
        })
    return {
        'blender_version': bpy.app.version_string, 'local_up_axis': 'Z', 'export_up_axis': 'Y',
        'bounds_min': list(low), 'bounds_max': list(high), 'dimensions': list(high - low),
        'meshes': geometry,
        'armatures': [{'name': obj.name, 'bones': [bone.name for bone in obj.data.bones]}
                      for obj in bpy.context.scene.objects if obj.type == 'ARMATURE'],
        'images': [{'name': image.name, 'size': list(image.size)} for image in bpy.data.images if image.users],
        'actions': [action.name for action in bpy.data.actions],
    }


def normalize_scene(arguments):
    objects = list(bpy.context.scene.objects)
    root = bpy.data.objects.new(arguments.label or 'AssetRoot', None)
    bpy.context.scene.collection.objects.link(root)
    for obj in objects:
        if obj.parent is None:
            obj.parent = root
    root.rotation_euler.z = math.radians(arguments.yaw_degrees)
    if arguments.target_height is not None:
        low, high = world_bounds(meshes())
        if high.z - low.z < 1e-6:
            raise ValueError('Cannot scale an asset with zero height')
        factor = arguments.target_height / (high.z - low.z)
        root.scale = (factor,) * 3
    if arguments.center_ground:
        low, high = world_bounds(meshes())
        root.location = (-(low.x + high.x) / 2, -(low.y + high.y) / 2, -low.z)
    bpy.context.scene.unit_settings.system = 'METRIC'
    bpy.context.scene.unit_settings.scale_length = 1


def tint_material(assignment):
    name, _, color = assignment.partition('=')
    material = bpy.data.materials.get(name)
    if material is None or not re.fullmatch(r'#[0-9a-fA-F]{6}', color):
        raise ValueError(f'Expected an existing material and #RRGGBB: {assignment}')
    rgb = [int(color[index:index + 2], 16) / 255 for index in (1, 3, 5)]
    linear = [channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4 for channel in rgb]
    factor = (*linear, 1.0)
    node_tree = material.node_tree
    shader = next((node for node in node_tree.nodes if node.type == 'BSDF_PRINCIPLED'), None) if node_tree else None
    if shader is None:
        raise ValueError(f'Material has no Principled BSDF: {name}')
    color_input = shader.inputs['Base Color']
    if color_input.is_linked:
        texture = color_input.links[0].from_socket
        multiply = node_tree.nodes.new('ShaderNodeMix')
        multiply.data_type = 'RGBA'
        multiply.blend_type = 'MULTIPLY'
        multiply.inputs[0].default_value = 1
        left = next(socket for socket in multiply.inputs if socket.identifier == 'A_Color')
        right = next(socket for socket in multiply.inputs if socket.identifier == 'B_Color')
        result = next(socket for socket in multiply.outputs if socket.identifier == 'Result_Color')
        right.default_value = factor
        node_tree.links.new(texture, left)
        node_tree.links.new(result, color_input)
    else:
        color_input.default_value = factor
    material.diffuse_color = factor


def cap_textures(limit):
    resized = []
    for image in bpy.data.images:
        width, height = image.size
        longest = max(width, height)
        if not image.users or longest <= limit:
            continue
        target = (max(1, round(width * limit / longest)), max(1, round(height * limit / longest)))
        image.scale(*target)
        resized.append({'name': image.name, 'original': [width, height], 'resized': list(target)})
    return resized


def static_meshes():
    result = meshes()
    for obj in result:
        if obj.data.shape_keys or obj.vertex_groups or obj.find_armature():
            raise ValueError(f'Static mesh operation cannot alter skin weights or shape keys: {obj.name}')
    return result


def unwrap_missing():
    candidates = [obj for obj in meshes() if not obj.data.uv_layers]
    for obj in candidates:
        if obj.data.shape_keys or obj.vertex_groups or obj.find_armature():
            raise ValueError(f'Author UVs explicitly for rigged or morphed mesh: {obj.name}')
    for obj in candidates:
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project()
        bpy.ops.object.mode_set(mode='OBJECT')
    return [obj.name for obj in candidates]


def export_glb(path):
    if path.suffix.lower() != '.glb' or path.exists():
        raise ValueError(f'Output must be a new .glb path: {path}')
    path.parent.mkdir(parents=True, exist_ok=True)
    status = bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_yup=True,
                                        export_animations=True, export_texcoords=True, export_normals=True,
                                        export_image_format='AUTO', export_keep_originals=False)
    if status != {'FINISHED'}:
        raise ValueError(f'Blender export failed: {path}')
    return inspect_asset(path)


def export_lod(path, objects, ratio):
    for obj in objects:
        bpy.context.view_layer.objects.active = obj
        modifier = obj.modifiers.new('Static decimation', 'DECIMATE')
        modifier.ratio = ratio
        status = bpy.ops.object.modifier_apply(modifier=modifier.name)
        if status != {'FINISHED'}:
            raise ValueError(f'Could not decimate {obj.name}')
    return export_glb(path)


def parse(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest='command', required=True)
    for name in ('inspect', 'export'):
        command = subcommands.add_parser(name)
        command.add_argument('source', type=Path)
        command.add_argument('--report', type=Path)
    export = subcommands.choices['export']
    export.add_argument('output', type=Path)
    export.add_argument('--label', help='Name for the enclosing transform node')
    export.add_argument('--target-height', type=float, help='Scale uniformly to the requested Blender Z height in metres')
    export.add_argument('--yaw-degrees', default=0, type=float, help='Rotate about Blender Z before exporting')
    export.add_argument('--center-ground', action='store_true')
    export.add_argument('--clean-meshes', action='store_true', help='Fix invalid mesh data without clearing custom layers')
    export.add_argument('--unwrap-missing', action='store_true', help='Smart-project static meshes that lack any UVs')
    export.add_argument('--tint', action='append', default=[], metavar='MATERIAL=#RRGGBB')
    export.add_argument('--texture-limit', type=int, help='Resize textures above this max edge dimension')
    export.add_argument('--lod-ratio', type=float, help='Also export a separate static _lod1.glb at this decimation ratio')
    arguments = parser.parse_args(argv)
    if arguments.command == 'export':
        if arguments.target_height is not None and (not math.isfinite(arguments.target_height) or arguments.target_height <= 0):
            parser.error('--target-height must be positive and finite')
        if not math.isfinite(arguments.yaw_degrees):
            parser.error('--yaw-degrees must be finite')
        if arguments.texture_limit is not None and arguments.texture_limit < 16:
            parser.error('--texture-limit must be at least 16')
        if arguments.lod_ratio is not None and not 0 < arguments.lod_ratio < 1:
            parser.error('--lod-ratio must be between 0 and 1')
    return arguments


def main(argv):
    arguments = parse(argv)
    source = arguments.source.resolve()
    if arguments.report and arguments.report.suffix.lower() != '.json':
        raise ValueError('Report must use a .json file extension')
    report = {'source': arguments.source.as_posix(), 'source_metrics': load_asset(source), 'before': audit_scene()}
    if arguments.command == 'export':
        output = arguments.output.resolve()
        lod_objects = static_meshes() if arguments.lod_ratio else []
        lod_path = output.with_name(output.stem + '_lod1.glb')
        if output.exists() or (arguments.lod_ratio and lod_path.exists()):
            raise ValueError('Output files already exist')
        normalize_scene(arguments)
        cleaned = []
        if arguments.clean_meshes:
            for obj in meshes():
                if obj.data.validate(clean_customdata=False):
                    cleaned.append(obj.name)
        unwrapped = unwrap_missing() if arguments.unwrap_missing else []
        for tint in arguments.tint:
            tint_material(tint)
        resized = cap_textures(arguments.texture_limit) if arguments.texture_limit else []
        report.update({'cleaned_meshes': cleaned, 'unwrapped_meshes': unwrapped, 'resized_images': resized,
                       'tints': arguments.tint, 'after': audit_scene(), 'output': arguments.output.as_posix(),
                       'output_metrics': export_glb(output)})
        if arguments.lod_ratio:
            report['lod_metrics'] = export_lod(lod_path, lod_objects, arguments.lod_ratio)
    formatted = json.dumps(report, indent=2)
    if arguments.report:
        with arguments.report.open('x', encoding='utf-8') as destination:
            destination.write(formatted + '\n')
    else:
        print(formatted)


if __name__ == '__main__':
    main(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
