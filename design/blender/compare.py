"""Measure light copies against Tripo's original: the same views of each under the
same light, a picture of where they differ, and a score per view.

  blender -b -P design/blender/compare.py -- <out dir> <tripo original.glb> <label>=<copy.glb> ...

Writes, in <out dir>:
  renders/<label>/<view>.png   each model from 8 sides and 2 close-ups
  diff/<label>/<view>.png      where the copy differs from the original (red = more)
  sheet-<label>.png            original, copy and difference, a column per view
  scores.json                  per label and view: the mean difference (0-255) over the
                               pixels the model covers, and its 98th percentile, which
                               catches a small bad spot (a spiky collar) the mean hides
The original's renders are kept between runs (delete renders/original to redo them).
The copies are expected as retopo.py and tripo.py leave them: facing the front,
1 unit tall, standing on the ground, centred.
"""
import bpy, sys, os, json, math
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from normalise import load_normalised

SIZE = 512
# (name, yaw degrees from the front, elevation degrees, centre, ortho size)
VIEWS = [(f'side{a:03d}', a, 10, (0, 0, 0.5), 1.15) for a in range(0, 360, 45)] + [
    ('face', 0, 0, (0, 0, 0.64), 0.42),
    ('collar', 35, 15, (0, 0, 0.55), 0.42),
]
BG = 0.12

args = sys.argv[sys.argv.index('--') + 1:]
out, original = args[0], args[1]
copies = [a.split('=', 1) for a in args[2:]]


def stage():
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = sc.render.resolution_y = SIZE
    sc.render.image_settings.file_format = 'PNG'
    sc.view_settings.view_transform = 'Standard'
    sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value = (BG, BG, BG, 1)
    sc.world.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    for nm, energy, rot in (('key', 3.0, (50, 0, -35)), ('fill', 1.2, (65, 0, 60)), ('rim', 2.0, (110, 0, 180))):
        sun = bpy.data.objects.new(nm, bpy.data.lights.new(nm, 'SUN'))
        sun.data.energy = energy
        sun.rotation_euler = [math.radians(r) for r in rot]
        sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.clip_end = 20
    sc.collection.objects.link(cam)
    sc.camera = cam
    return sc, cam


# Only some parts, by node name (COMPARE_ONLY=body,arm_L,arm_R,beret): one worn
# part at a time, on both the original and the copy. Their printed labels stay;
# another part hanging from a named one (a jacket's sleeve on an arm) goes unless named.
ONLY = set(filter(None, os.environ.get('COMPARE_ONLY', '').split(',')))


def keep_only():
    if not ONLY:
        return
    for o in list(bpy.context.scene.objects):
        if o.type == 'MESH' and o.name not in ONLY and not (o.parent and o.parent.name in ONLY and o.name.startswith('label-')):
            bpy.data.objects.remove(o)


def render_all(label, load):
    folder = os.path.join(out, 'renders', label)
    if label == 'original' and os.path.exists(os.path.join(folder, VIEWS[-1][0] + '.png')):
        return
    os.makedirs(folder, exist_ok=True)
    load()
    keep_only()
    sc, cam = stage()
    for name, yaw, elev, centre, size in VIEWS:
        c = Vector(centre)
        y, e = math.radians(yaw), math.radians(elev)
        # yaw 0 looks from the front (-Y), turning round to the model's left
        d = Vector((math.sin(y) * math.cos(e), -math.cos(y) * math.cos(e), math.sin(e)))
        cam.location = c + d * 5
        cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
        cam.data.ortho_scale = size
        sc.render.filepath = os.path.join(folder, name + '.png')
        bpy.ops.render.render(write_still=True)


def load_copy(path):
    def go():
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=path)
    return go


def pixels(path):
    img = bpy.data.images.load(path, check_existing=False)
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(SIZE, SIZE, 4)[:, :, :3]


def save(arr, path):
    h, w = arr.shape[:2]
    img = bpy.data.images.new('tmp', w, h, alpha=False)
    rgba = np.concatenate([arr, np.ones((h, w, 1), np.float32)], axis=2)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


# A Tripo original is turned and scaled first; an agent assembled by assemble.py
# already faces the front (COMPARE_REF_AS_IS=1).
if os.environ.get('COMPARE_REF_AS_IS'):
    render_all('original', load_copy(original))
else:
    render_all('original', lambda: load_normalised(original, os.path.splitext(os.path.basename(original))[0]))
scores_path = os.path.join(out, 'scores.json')
scores = json.load(open(scores_path)) if os.path.exists(scores_path) else {}
for label, path in copies:
    render_all(label, load_copy(path))
    os.makedirs(os.path.join(out, 'diff', label), exist_ok=True)
    scores[label] = {'file': path, 'kb': os.path.getsize(path) // 1024}
    cols = []
    for name, *_ in VIEWS:
        a = pixels(os.path.join(out, 'renders', 'original', name + '.png'))
        b = pixels(os.path.join(out, 'renders', label, name + '.png'))
        d = np.abs(a - b).max(axis=2)
        covered = (np.abs(a - BG).max(axis=2) > 0.02) | (np.abs(b - BG).max(axis=2) > 0.02)
        v = d[covered] * 255
        scores[label][name] = {'mean': round(float(v.mean()), 2), 'p98': round(float(np.percentile(v, 98)), 1)}
        # heat: dark where equal, red to yellow where they differ (x4 so small gaps show)
        t = np.clip(d * 4, 0, 1)
        heat = np.stack([np.clip(t * 2, 0, 1), np.clip(t * 2 - 1, 0, 1), np.zeros_like(t)], axis=2)
        heat = np.where(covered[..., None], heat * 0.85 + 0.15 * b.mean(axis=2, keepdims=True), BG)
        save(heat, os.path.join(out, 'diff', label, name + '.png'))
        cols.append(np.concatenate([heat, b, a], axis=0))   # bottom-up: original on top
    save(np.concatenate(cols, axis=1), os.path.join(out, f'sheet-{label}.png'))
    s = scores[label]
    print('SCORE', label, s['kb'], 'KB', 'mean', round(np.mean([s[n]['mean'] for n, *_ in VIEWS]), 2),
          'face', s['face'], 'collar', s['collar'])
json.dump(scores, open(scores_path, 'w'), indent=1)
