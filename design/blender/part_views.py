"""Each part on the base ghost from four sides, one picture per part, to judge
by eye before it goes anywhere.

    blender -b -P design/blender/part_views.py -- <parts dir> <out dir> [part]

With a part, only its picture (creator.sh's ONLY).
"""
import bpy, sys, os, math, glob
import numpy as np
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
src, out = args[:2]
only = args[2] if len(args) > 2 else None
os.makedirs(out, exist_ok=True)
RES = 400


def scene():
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
    cam.data.ortho_scale = 1.3   # tall enough for a top hat
    cam.data.clip_end = 20
    sc.collection.objects.link(cam)
    sc.camera = cam
    return sc, cam


for path in sorted(glob.glob(os.path.join(src, '*.glb'))):
    part = os.path.basename(path)[:-4]
    if only and part != only:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(src, 'base.glb'))
    if part != 'base':
        bpy.ops.import_scene.gltf(filepath=path)
    sc, cam = scene()
    tiles = []
    for az in (0, 60, 180, 300):
        t = Vector((0, 0, 0.6))
        d = Vector((math.sin(math.radians(az)), -math.cos(math.radians(az)), 0.12)).normalized()
        cam.location = t + d * 4
        cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
        tmp = os.path.join(out, f'.{part}-{az}.png')
        sc.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(tmp)
        tiles.append(np.array(im.pixels[:]).reshape(RES, RES, 4))
        bpy.data.images.remove(im)
        os.remove(tmp)
    sheet = np.concatenate(tiles, 1)
    im = bpy.data.images.new('sheet', sheet.shape[1], sheet.shape[0])
    im.pixels = sheet.ravel()
    im.filepath_raw = os.path.join(out, part + '.png')
    im.file_format = 'PNG'
    im.save()
    print('VIEW', part)
