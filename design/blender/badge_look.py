"""The badge's pictures, taken from Tripo's own badge, for the badge that
assemble.py builds anew (`lanyard`). Tripo's shape came out crumpled, but its
look is the one the other parts share (Álvaro, 2026-12-20: the plain-coloured
badge "doesn't look with the textures" of the rest). Writes into <out dir>:

  holder.png   the card holder seen from the front: its pearly frame and the card
  clip.png     the metal clip
  strap.png    a stretch of the strap, mirrored end to end so it repeats without a seam

    blender -b -P badge_look.py -- <Tripo's badge.glb> <out dir>

The places below are where the holder and the strap sit in that one badge.glb;
another badge would need them found again (render it from above with a flat light).
"""
import bpy, sys, os
import numpy as np

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
# the texture's own colours, no light or shade on them
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'FLAT'
sc.display.shading.color_type = 'TEXTURE'
sc.view_settings.view_transform = 'Standard'
sc.render.film_transparent = True
R = 1024
sc.render.resolution_x = sc.render.resolution_y = R
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 0.40
sc.collection.objects.link(cam)
sc.camera = cam
cam.location = (0.354, 0, 5)   # straight down on the holder; the badge lies flat
tmp = os.path.join(out, 'above.png')
sc.render.filepath = tmp
bpy.ops.render.render(write_still=True)


def load(path):
    im = bpy.data.images.load(path)
    a = np.array(im.pixels[:], dtype=np.float32).reshape(im.size[1], im.size[0], 4)[::-1]   # row 0 at the top
    bpy.data.images.remove(im)
    return a


def save(a, name):
    a = np.ascontiguousarray(a[::-1])
    im = bpy.data.images.new(name, a.shape[1], a.shape[0], alpha=True)
    im.pixels = a.ravel()
    im.filepath_raw = os.path.join(out, name)
    im.file_format = 'PNG'
    im.save()
    print('wrote', name, a.shape[1], 'x', a.shape[0])


above = load(tmp)
os.remove(tmp)
# seen from above the strap comes in on the left: turned a quarter clockwise,
# that edge (with the slot the clip goes through) is the holder's top
save(np.rot90(above[60:960, 170:860], k=-1), 'holder.png')
save(np.rot90(above[425:585, 110:245], k=-1), 'clip.png')
# the strap's face, a straight stretch of it in Tripo's texture
mat = bpy.data.objects[[o.name for o in bpy.data.objects if o.type == 'MESH'][0]].active_material
img = next(n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'Normal' not in n.image.name
           and n.outputs['Color'].links and n.outputs['Color'].links[0].to_socket.name == 'Base Color')
s = img.size[0] / 4096
tex = np.array(img.pixels[:], dtype=np.float32).reshape(img.size[1], img.size[0], 4)[::-1]
y0, y1, x0, x1 = (int(v * s) for v in (2130, 2497, 1540, 2373))
piece = tex[y0:y1, x0:x1].copy()
# darker, nearer the deep blue the strap shows on Tripo's badge, its shine kept
piece[..., :3] **= 1.8
save(np.concatenate([piece, piece[:, ::-1]], 1), 'strap.png')
