"""One part fitted on the ghost, quickly, to look at before a full run: see preview.sh.

    blender -b -P design/blender/preview.py -- <originals> <out dir> <part> [spec.py]

Fits <part> as its line in AGENTS['creator'] says (or as spec.py's PROPS, a list of
lines in the same form, says: a try), with no bake: the part keeps Tripo's own
picture. Writes <out>/parts/<part>.glb in the frame and form of creator.sh's
parts (the creator page and page_part.py take it as it is), <out>/parts/base.glb
(the ghost it was fitted on, for zones.py) and <out>/views/<part>.png, four sides.
"""
import bpy, sys, os, math
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import assemble as A  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
src, out, part = args[:3]
spec = args[3] if len(args) > 3 else None
if spec:
    ns = {}
    exec(open(spec).read(), ns)
    A.FIX.update(ns.get('FIX', {}))
    props = ns['PROPS']
else:
    props = [p for p in A.AGENTS['creator']['props'] if p[1] == part]
if not props:
    raise SystemExit(f'{part} is not in AGENTS["creator"] (assemble.py), and no spec gave it')
A.AGENTS['preview'] = {'arms': [(0, 0), (0, 0)], 'props': props}
g = A.build(src, 'preview')
for o in [o for o in bpy.context.scene.objects if o.type != 'MESH']:
    bpy.data.objects.remove(o)
mine = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.split('.')[0] not in ('body', 'arm_L', 'arm_R')]
for o in mine:   # each stands alone where it sits on the body, as split_parts.py leaves it
    mw = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw
    for slot in o.material_slots:
        if slot.material:   # both sides drawn, as light_agent.py does for parts it only cuts
            slot.material.use_backface_culling = False
for img in bpy.data.images:
    if img.size[0] > 1024:
        img.scale(1024, 1024 * img.size[1] // img.size[0])
        img.pack()
os.makedirs(os.path.join(out, 'parts'), exist_ok=True)


def export(objs, path):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_image_format='JPEG',
                              export_jpeg_quality=85, export_apply=True, export_extras=True)
    print('PART', os.path.basename(path)[:-4], sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons), 'tris',
          os.path.getsize(path) // 1024, 'KB')


export(mine, os.path.join(out, 'parts', part + '.glb'))
export([g['body'], g['arm_L'], g['arm_R']], os.path.join(out, 'parts', 'base.glb'))

# four sides, as part_views.py
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
R = 400
sc.render.resolution_x = sc.render.resolution_y = R
sc.view_settings.view_transform = 'Standard'
sc.world = bpy.data.worlds.new('w')
sc.world.use_nodes = True
sc.world.node_tree.nodes['Background'].inputs[0].default_value = (0.9, 0.9, 0.92, 1)
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 2.5
sun.rotation_euler = (math.radians(40), 0, math.radians(-30))
sc.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 1.3   # tall enough for a top hat
cam.data.clip_end = 20
sc.collection.objects.link(cam)
sc.camera = cam
os.makedirs(os.path.join(out, 'views'), exist_ok=True)
tiles = []
for az in (0, 60, 180, 300):
    t = Vector((0, 0, 0.6))
    d = Vector((math.sin(math.radians(az)), -math.cos(math.radians(az)), 0.12)).normalized()
    cam.location = t + d * 4
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    tmp = os.path.join(out, 'views', f'.{part}-{az}.png')
    sc.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(tmp)
    tiles.append(np.array(im.pixels[:]).reshape(R, R, 4))
    bpy.data.images.remove(im)
    os.remove(tmp)
sheet = np.concatenate(tiles, 1)
im = bpy.data.images.new('sheet', sheet.shape[1], sheet.shape[0])
im.pixels = sheet.ravel()
im.filepath_raw = os.path.join(out, 'views', part + '.png')
im.file_format = 'PNG'
im.save()
print('VIEW', part)
