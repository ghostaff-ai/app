"""Each part of the creator's light ghost as its own file, in place on the body.

    blender -b -P design/blender/split_parts.py -- <creator.glb> <out dir>

base.glb is the body with its arm nodes (empty once body and arms are one
surface); a jacket's sleeves go with the jacket.
"""
import bpy, sys, os

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in meshes:   # every part stands alone, where it sits on the body
    mw = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw
groups = {}
for o in meshes:
    n = o.name.split('.')[0]
    groups.setdefault('base' if n in ('body', 'arm_L', 'arm_R') else n.split('-sleeve')[0], []).append(o)
for part, objs in sorted(groups.items()):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    if part == 'base':
        for n in ('arm_L', 'arm_R'):
            e = bpy.data.objects.get(n)
            if e is not None and e.type == 'EMPTY':
                e.select_set(True)
    path = os.path.join(out, part + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_image_format='JPEG',
                              export_jpeg_quality=85, export_apply=True, export_extras=True)
    tris = sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)
    print('PART', part, tris, 'tris', os.path.getsize(path) // 1024, 'KB')
