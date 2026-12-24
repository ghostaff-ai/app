"""Each slot's space on the creator ghost, and a check that every part stays in its own
(Álvaro, 2026-12-21: «be more careful with the limits and boundaries to make sure that
every combination works»). One part per slot is worn at once, so any head part and any
body part must go together: they meet at the neck, and neither may cross it.

    blender -b --python-exit-code 1 -P design/blender/zones.py -- <parts dir> [part,...] [--picture <png>]

Reads <parts dir>/base.glb and each part's glb (creator.sh's `<out>/parts`), measures
how much of each part is outside its slot's space and fails (exit 1) when any part is
over its slot's tolerance, or when a part has no slot. `--picture` draws the spaces on
the ghost. Heights are in the ghost's frame (1 tall, standing on z=0, looking along -y).

Two slots (Álvaro, 2026-12-21: «the neck is also the body»), split at the top of the
neck, where the ghost is narrowest:
  head  everything above it. A head part may not reach down into the neck.
  body  everything below it: the neck, the chest, the back. A body part may not reach
        up onto the head.
"""
import bpy, sys, os, glob
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from slots import slots  # noqa: E402

# The top of the neck: just above every collar, below the headphones' cups and a
# party hat's brim.
NECK_TOP = 0.64
# The share of a part's own surface that may be outside its slot's space.
TOLERANCE = {'head': 0.02, 'body': 0.01}
COLOURS = {'head': (0.35, 0.55, 1.0), 'body': (0.15, 0.7, 0.3)}
# Named exceptions: a part's surface in front of the face (y below `front`) may reach down
# to `down` without counting as outside its space. The headset's microphone arm comes round
# the cheek to the mouth, below the eyes by design: kept at its full size and lowered clear
# of the eye, it reaches 1.5 cm into the neck in front of the face (Álvaro, 2026-12-23: «make
# the microphone lower without changing the overall shape»), and 3 cm lower again, to 0.595
# (2026-12-24: «could you still move lower the mic»). Shrinking it to fit was round 15.
FRONT_ALLOWED = {'headset': {'front': -0.15, 'down': 0.59}}


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before and o.type == 'MESH']


def triangles(objs):
    out = []
    for o in objs:
        m = np.array(o.matrix_world)
        me = o.data
        me.calc_loop_triangles()
        V = np.array([v.co[:] for v in me.vertices]) @ m[:3, :3].T + m[:3, 3]
        T = np.array([t.vertices[:] for t in me.loop_triangles], dtype=int).reshape(-1, 3)
        out.append(V[T])
    return np.concatenate(out)


def tree_of(T):
    return BVHTree.FromPolygons([Vector(v) for v in T.reshape(-1, 3)], [[3 * i, 3 * i + 1, 3 * i + 2] for i in range(len(T))])


def outside(slot, c, a, allowed=None):
    """The share of a part (triangle centres c, areas a) outside its slot's space;
    `allowed` (FRONT_ALLOWED's entry) lets its front reach lower."""
    z = c[:, 2]
    if slot != 'head':
        return a[z >= NECK_TOP].sum() / a.sum()
    out = z < NECK_TOP
    if allowed:
        out &= ~((c[:, 1] < allowed['front']) & (z >= allowed['down']))
    return a[out].sum() / a.sum()


def check(parts_dir, only=None):
    """Measure every part in parts_dir (or those in `only`); returns [(part, slot, share outside)]."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    names = sorted(os.path.basename(f)[:-4] for f in glob.glob(os.path.join(parts_dir, '*.glb')))
    names = [n for n in names if n not in ('base', 'letters') and (not only or n in only)]
    missing = sorted(set(only or []) - set(names))
    if missing:
        raise SystemExit(f'no {missing} in {parts_dir}')
    if not names:
        raise SystemExit(f'no parts in {parts_dir}')
    slot_of = slots(names)
    results = []
    for n in names:
        if slot_of[n] not in TOLERANCE:
            raise SystemExit(f'{n}: no space for slot {slot_of[n]} (zones.py has {sorted(TOLERANCE)})')
        objs = load(os.path.join(parts_dir, n + '.glb'))
        T = triangles(objs)
        a = 0.5 * np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1)
        results.append((n, slot_of[n], outside(slot_of[n], T.mean(1), a, FRONT_ALLOWED.get(n))))
        for o in objs:
            bpy.data.objects.remove(o)
    return results


def report(results):
    bad = []
    for n, slot, share in results:
        over = share > TOLERANCE[slot]
        bad += [n] if over else []
        print(f'ZONE {n:12s} {slot:5s} outside {share * 100:4.1f}% (max {TOLERANCE[slot] * 100:.0f}%)'
              + ('  OUT OF ITS SPACE' if over else '  ok'))
    return bad


def picture(parts_dir, path):
    """The ghost with each slot's space as a see-through shell, head blue and body
    green, from the front, three-quarters, the side and behind."""
    import bmesh, math
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = load(os.path.join(parts_dir, 'base.glb'))

    tree = tree_of(triangles(body))
    for o in body:
        o.hide_render = False
    cx, cy = 0.0, 0.0
    NT = 96

    def skin(z, th):
        """The body's surface at height z and angle th, from its middle outward (so
        the arms, outside it, are not in the way)."""
        d = Vector((math.cos(th), math.sin(th), 0))
        hit = tree.ray_cast(Vector((cx, cy, z)), d, 2)
        return hit[3] if hit[0] is not None else None

    def shell(name, z0, z1, offset, colour, alpha, arc=None, cap=False):
        """A see-through skin `offset(z, th)` out from the body, from z0 to z1 (around,
        or over `arc`, (from, to) in radians)."""
        nz = max(2, int((z1 - z0) / 0.01))
        ths = np.linspace(*(arc or (-math.pi, math.pi)), NT + 1 if arc else NT, endpoint=bool(arc))
        rows = []
        for z in np.linspace(z0, z1, nz):
            row = []
            for th in ths:
                r = skin(z, th)
                row.append(None if r is None else ((r + offset(z, th)) * math.cos(th) + cx, (r + offset(z, th)) * math.sin(th) + cy, z))
            rows.append(row)
        bm = bmesh.new()
        vs = [[bm.verts.new(p) if p else None for p in row] for row in rows]
        n = len(ths)
        for i in range(nz - 1):
            for j in range(n if not arc else n - 1):
                q = [vs[i][j], vs[i][(j + 1) % n], vs[i + 1][(j + 1) % n], vs[i + 1][j]]
                if all(q):
                    bm.faces.new(q)
        if cap:
            top = bm.verts.new((cx, cy, z1 + 0.015))
            for j in range(n):
                if vs[-1][j] and vs[-1][(j + 1) % n]:
                    bm.faces.new([vs[-1][j], vs[-1][(j + 1) % n], top])
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for f in me.polygons:
            f.use_smooth = True
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes['Principled BSDF']
        bsdf.inputs['Base Color'].default_value = (*colour, 1)
        bsdf.inputs['Alpha'].default_value = alpha
        mat.surface_render_method = 'BLENDED'
        me.materials.append(mat)

    shell('head', NECK_TOP, 0.985, lambda z, th: 0.05, COLOURS['head'], 0.3, cap=True)
    shell('body', 0.03, NECK_TOP, lambda z, th: 0.04, COLOURS['body'], 0.35)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    R = 500
    sc.render.resolution_x = sc.render.resolution_y = R
    sc.view_settings.view_transform = 'Standard'
    sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value = (0.95, 0.95, 0.97, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 2.5
    sun.rotation_euler = (math.radians(40), 0, math.radians(-30))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 1.3
    cam.data.clip_end = 20
    sc.collection.objects.link(cam)
    sc.camera = cam
    tiles = []
    for az in (0, 40, 90, 180):
        t = Vector((0, 0, 0.55))
        d = Vector((math.sin(math.radians(az)), -math.cos(math.radians(az)), 0.15)).normalized()
        cam.location = t + d * 4
        cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
        tmp = path + f'.{az}.png'
        sc.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(tmp)
        tiles.append(np.array(im.pixels[:]).reshape(R, R, 4))
        bpy.data.images.remove(im)
        os.remove(tmp)
    sheet = np.concatenate(tiles, 1)
    im = bpy.data.images.new('sheet', sheet.shape[1], sheet.shape[0])
    im.pixels = sheet.ravel()
    im.filepath_raw = path
    im.file_format = 'PNG'
    im.save()
    print('PICTURE', path)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:]
    pic = None
    if '--picture' in args:
        i = args.index('--picture')
        pic = args[i + 1]
        del args[i:i + 2]
    parts_dir = args[0]
    only = args[1].split(',') if len(args) > 1 and args[1] else None
    if pic:
        picture(parts_dir, pic)
    else:
        bad = report(check(parts_dir, only))
        if bad:
            print('ZONES FAILED:', ', '.join(bad), '(design/blender/zones.py)')
            sys.exit(1)
        print('ZONES OK')
