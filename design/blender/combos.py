"""Every pair of parts that can be worn together, on the ghost, to check by eye
that they get along (Álvaro, 2026-12-20: «make sure all combinations work»).

    blender -b -P design/blender/combos.py -- <parts dir> <out dir> [part]

The slots come from slots.py (public.ghost_parts, or PART_SLOTS for a part not in a
migration yet). Two parts in different slots can be worn together; a part with no
slot stops the run. With a part, only the pairs it is in (creator.sh's ONLY). One picture per pair,
<out>/<a>+<b>.png, from the front, three-quarters and the side, close on the
chest. Head parts with each other's slot only touch at the neck, so every pair
is drawn, not only the ones that look risky.
"""
import bpy, sys, os, math, itertools
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from slots import slots  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
src, out = args[:2]
only = args[2] if len(args) > 2 else None
os.makedirs(out, exist_ok=True)
here_parts = sorted(os.path.basename(f)[:-4] for f in os.listdir(src) if f.endswith('.glb') and f not in ('base.glb', 'letters.glb'))
slot_of = slots(here_parts)
pairs = [(a, b) for a, b in itertools.combinations(slot_of, 2) if slot_of[a] != slot_of[b] and only in (None, a, b)]
RES = 320

for a, b in pairs:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for p in ('base', a, b):
        bpy.ops.import_scene.gltf(filepath=os.path.join(src, p + '.glb'))
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = sc.render.resolution_y = RES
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
    cam.data.ortho_scale = 0.9
    sc.collection.objects.link(cam)
    sc.camera = cam
    tiles = []
    for az in (0, 40, 90):
        t = Vector((0, 0, 0.6))
        d = Vector((math.sin(math.radians(az)), -math.cos(math.radians(az)), 0.1)).normalized()
        cam.location = t + d * 4
        cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
        tmp = os.path.join(out, '.tile.png')
        sc.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(tmp)
        tiles.append(np.array(im.pixels[:]).reshape(RES, RES, 4))
        bpy.data.images.remove(im)
        os.remove(tmp)
    sheet = np.concatenate(tiles, 1)
    im = bpy.data.images.new('sheet', sheet.shape[1], sheet.shape[0])
    im.pixels = sheet.ravel()
    im.filepath_raw = os.path.join(out, f'{a}+{b}.png')
    im.file_format = 'PNG'
    im.save()
    print('PAIR', a, b)
