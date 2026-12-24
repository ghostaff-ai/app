"""Light copy of an agent put together by assemble.py: every part (body, arms,
each worn or held object) cut to a few thousand triangles with its own detail
baked onto it, keeping the parts as separate nodes, so the arms still swing and
the character creator can switch each worn part on and off.

  blender -b -P design/blender/light_agent.py -- <assembled.glb> <out.glb> [<light assembly.glb>]

With a light assembly (the same agent from assemble.py with few triangles, e.g.
ASSEMBLE_BODY_TRIS=8000 ASSEMBLE_ARM_TRIS=1200 ASSEMBLE_PROP_TRIS=3000), its parts
are the shells: they were cut before being fitted and pushed onto the body. A
part that was pushed (a bun, a beret) cannot be cut afterwards: the crushed
points stop the cut long before its target.

Bake from a finely assembled agent, not the app's copy:
  ASSEMBLE_OUT=<dir> ASSEMBLE_BODY_TRIS=600000 ASSEMBLE_ARM_TRIS=80000 \\
  ASSEMBLE_PROP_TRIS=300000 blender -b -P design/blender/assemble.py -- <originals> <agent>
Printed letters (label-*) are kept as they are.

LIGHT_BASE=<a previous run's parts/base.glb>: the body and arms are not cut and baked
again, that light body stands in for them (creator.sh's one-part rebuild, ONLY).
"""
import bpy, bmesh, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from normalise import only
from shell import unwrap, bake_onto, soften
from assemble import push_out, lift, HEM
from fuse import fuse, arm_nodes, flatten_corners

# Triangles and texture size per part; anything not named gets DEFAULT.
TRIS = {'body': (8000, 2048), 'arm_L': (1200, 1024), 'arm_R': (1200, 1024),
        'jacket': (4000, 1024), 'headphones': (3000, 1024), 'scarf': (3000, 1024),
        'collar-tie': (2500, 1024), 'pocket': (3000, 1024), 'cape': (3000, 1024)}
DEFAULT = (2000, 1024)
# Thin worn things (a collar is two sheets close together, pushed onto the body;
# a beret's brim; headphones' rims; a badge's card)
# come out smeared when baked, whatever the rays' reach: they are only cut,
# keeping Tripo's own texture coordinates and picture (shrunk to their size).
CUT_ONLY = {'collar-tie': 20000, 'scarf': 20000, 'jacket': 20000, 'beret': 20000, 'headphones': 8000, 'badge': 6000,
            'jacket-sleeve_L': 6000, 'jacket-sleeve_R': 6000, 'cape': 20000,
            # a camera on the badge's strap: the strap keeps its picture as the badge's does
            'camera': 12000,
            # 2026-12-21, the head's second batch: hats with thin brims, a crown's points,
            # a headset's band, a sprout's leaves, and hair, whose locks and curls smear when baked
            'crown': 8000, 'hard-hat': 8000, 'top-hat': 16000, 'propeller-cap': 8000, 'mortarboard': 16000,
            'visor': 8000, 'headset': 8000, 'lightbulb': 6000, 'sprout': 6000,
            'hair-bob': 12000, 'hair-curls': 16000, 'hair-pigtails': 12000,
            'hair-quiff': 12000, 'hair-spiky': 16000, 'hair-ponytail': 12000,
            # 2026-12-22, the body's third batch: an apron and a sash, only cut
            'apron': 12000, 'sash': 12000,
            # 2026-12-22, the rest of the picks: two on straps in their own colours, as the camera; a
            # string of pearls, wraps, a bag with its straps, a mug; the lab coat and its sleeves as the jacket's
            'medal': 12000, 'glasses-chain': 12000, 'pearls': 12000, 'stethoscope': 12000, 'travel-pillow': 12000,
            'backpack': 12000, 'coffee-mug': 6000,
            'lab-coat': 20000, 'lab-coat-sleeve_L': 6000, 'lab-coat-sleeve_R': 6000}
# Worn things that wrap the body (a jacket, a scarf) are cut after being fitted, never
# taken from the light assembly: cut first, too few points are pushed onto the
# body and it shows through.
# Headphones too: the band is bent into a clean curve on the fine points, and the
# light assembly's few points bent the same way showed as a wobbly path
# (Álvaro, 2026-12-19).
NO_SHELL = {'jacket', 'jacket-sleeve_L', 'jacket-sleeve_R', 'scarf', 'headphones', 'cape',
            # the head's second batch, fitted on the fine points and cut after, to CUT_ONLY's counts:
            # the light assembly's 3,000 triangles are too few for hair's locks and a brim's edge (2026-12-21)
            'crown', 'hard-hat', 'top-hat', 'propeller-cap', 'mortarboard', 'visor', 'headset', 'lightbulb', 'sprout',
            'hair-bob', 'hair-curls', 'hair-pigtails', 'hair-quiff', 'hair-spiky', 'hair-ponytail',
            'apron', 'sash',
            'pearls', 'stethoscope', 'travel-pillow', 'backpack', 'coffee-mug', 'lab-coat', 'lab-coat-sleeve_L', 'lab-coat-sleeve_R'}
# Parts cut from one: their shared open edge is kept point for point.
KEEP_EDGES = {'jacket', 'jacket-sleeve_L', 'jacket-sleeve_R', 'lab-coat', 'lab-coat-sleeve_L', 'lab-coat-sleeve_R'}
# Tripo paints highlights into the base ghost's colour, one with a hard edge
# across the head that reads as a line (Álvaro, 2026-12-18): smoothed away.
SOFTEN = {'body'}
# The jacket was wrapped round the fine body: the light body's surface is a little
# different, and its bumps came through the jacket's hem (Álvaro, 2026-12-18).
# Pushed out of the light body once every part is cut; the jacket's points
# where it meets its sleeves stay, or a crack opens between them.
# Only below the hem line: higher up, pushing points one by one roughs the shoulders.
seam = lambda p: p.z > HEM or abs(abs(p.x) - 0.3) < 0.012
WRAPPED = {'jacket': seam, 'jacket-sleeve_L': seam, 'jacket-sleeve_R': seam,
           # the lab coat is fitted as the jacket since 2026-12-22
           'lab-coat': seam, 'lab-coat-sleeve_L': seam, 'lab-coat-sleeve_R': seam}
# Thinned wraps are lifted whole instead, or their inner face pokes through (assemble.py's `lift`),
# and only below the arms: the light body has its arms fused on, and lifting off
# them threw a waistcoat (since taken out) out in spikes (2026-12-21).
LIFTED = {'cape'}
LIFT_BELOW = 0.23   # the arms hang down to about 0.235

args = sys.argv[sys.argv.index('--') + 1:]
src, out = args[:2]
lights = args[2] if len(args) > 2 else None
t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
shells = {}
if lights:
    bpy.ops.import_scene.gltf(filepath=lights)
    for o in list(bpy.context.scene.objects):
        if o.type == 'MESH' and not o.name.startswith('label-'):
            shells[o.name] = o
            o.name = o.name + '-shell'
        else:
            bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=src)


def centre(o):
    from mathutils import Vector
    ps = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return sum(ps, Vector()) / 8


ARMS = ('arm_L', 'arm_R')
if os.environ.get('LIGHT_BASE'):
    for n in ('body',) + ARMS:
        o = bpy.data.objects.get(n)
        for child in list(o.children):   # a jacket's sleeves hang from the arms
            mw = child.matrix_world.copy()
            child.parent = None
            child.matrix_world = mw
        bpy.data.objects.remove(o)
        if n in shells:
            bpy.data.objects.remove(shells.pop(n))
    bpy.ops.import_scene.gltf(filepath=os.environ['LIGHT_BASE'])
    print('part body+arms from', os.environ['LIGHT_BASE'])
parts = [o for o in bpy.context.scene.objects if o.type == 'MESH' and not o.name.startswith('label-') and not o.name.endswith('-shell')
         and not (os.environ.get('LIGHT_BASE') and o.name in ('body',) + ARMS)]
# The body and arms become one surface (fuse.py): baked apart, a line showed
# where each arm goes in (Álvaro, 2026-12-19).
at_rest = lambda n: bpy.data.objects[n].matrix_world.to_quaternion().angle < 0.02
if 'body' in [o.name for o in parts] and all(a in [o.name for o in parts] and at_rest(a) for a in ARMS):
    body = bpy.data.objects['body']
    arms = [bpy.data.objects[a] for a in ARMS]
    for n in ('body',) + ARMS:
        if n in shells:
            bpy.data.objects.remove(shells.pop(n))
    low = fuse(body, arms, TRIS['body'][0] + sum(TRIS[a][0] for a in ARMS))
    # fewer, wider pieces in its picture: many small ones round the arms left
    # specks along their edges
    unwrap(low, angle=80, margin=0.012)
    os.environ['RETOPO_MARGIN'] = '24'
    bake_onto([body] + arms, low, TRIS['body'][1])
    del os.environ['RETOPO_MARGIN']
    flatten_corners(low, body, arms)
    soften(low)
    nodes = arm_nodes(arms)
    parts = [o for o in parts if o.name not in ('body',) + ARMS]
    for o in [body] + arms:
        bpy.data.objects.remove(o)
    low.name = 'body'
    for e in nodes:
        e.name = e.name[:-len('-node')]
    print('part body+arms', round(time.time() - t0), 's')
for high in parts:
    name = high.name
    kind = name.split('--')[0]   # a try of a part (bun--smaller) is cut like the part
    tris, tex = TRIS.get(kind, DEFAULT)
    if kind in CUT_ONLY:
        tris = CUT_ONLY[kind]
    if kind in NO_SHELL and name in shells:
        bpy.data.objects.remove(shells.pop(name))
    if kind in ('arm_L', 'arm_R') and name in shells and (centre(shells[name]) - centre(high)).length > 0.005:
        # a raised arm: its shoulder is found on each copy's own points, a little
        # apart, so the turned shell misses the original and bakes black
        print('shell off by', round((centre(shells[name]) - centre(high)).length, 4), name)
        shell = shells.pop(name)
        for child in list(shell.children):   # the held object's shell stays where it is
            mw = child.matrix_world.copy()
            child.parent = None
            child.matrix_world = mw
        bpy.data.objects.remove(shell)
    if name in shells:
        low = shells[name]   # already in place: its own pivot, same spot in the world
        mw = low.matrix_world.copy()
        low.parent = high.parent
        low.matrix_world = mw
    else:
        only(high)
        bpy.ops.object.duplicate()
        low = bpy.context.view_layer.objects.active
    # Tripo splits every point on a texture seam; welded, the cut can work there too
    bm = bmesh.new()
    bm.from_mesh(low.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bm.to_mesh(low.data)
    bm.free()
    n = sum(len(p.vertices) - 2 for p in low.data.polygons)
    if n > tris:
        m = low.modifiers.new('cut', 'DECIMATE')
        m.ratio = tris / n
        m.use_collapse_triangulate = True
        if kind in KEEP_EDGES:
            # the open edge where a sleeve meets its jacket stays exactly as it
            # was on both, or the two cuts leave a crack between them
            bm = bmesh.new()
            bm.from_mesh(low.data)
            edge = [v.index for v in bm.verts if v.is_boundary]
            bm.free()
            vg = low.vertex_groups.new(name='edge')
            vg.add(edge, 1.0, 'REPLACE')
            m.vertex_group = 'edge'
            m.invert_vertex_group = True
            m.vertex_group_factor = 1000
        only(low)   # the shell is not the active object, and apply works on that one
        bpy.ops.object.modifier_apply(modifier='cut')
    low.name = name + '-light'
    if kind in CUT_ONLY:
        for slot in low.material_slots:
            # both sides drawn: a few of Tripo's faces point inward, and the app
            # would show holes there (Álvaro saw the ghost through the beret)
            slot.material.use_backface_culling = False
            for node in slot.material.node_tree.nodes:
                if node.type == 'TEX_IMAGE' and node.image and node.image.size[0] > tex:
                    node.image.scale(tex, tex * node.image.size[1] // node.image.size[0])
                    node.image.pack()
    else:
        unwrap(low)
        bake_onto(high, low, tex)
        if kind in SOFTEN:
            soften(low)
    for child in list(high.children):   # labels, objects held by an arm
        mw = child.matrix_world.copy()
        child.parent = low
        child.matrix_world = mw
    bpy.data.objects.remove(high)
    low.name = name
    print('part', name, n, '->', sum(len(p.vertices) - 2 for p in low.data.polygons), 'tris', round(time.time() - t0), 's')
for o in list(bpy.context.scene.objects):
    kind = o.name.split('--')[0]
    if o.type == 'MESH' and kind in WRAPPED:
        print('pushed', o.name, push_out(o, bpy.data.objects['body'], 0.004, WRAPPED[kind]))
    if o.type == 'MESH' and kind in LIFTED:
        print('lifted', o.name, lift(o, bpy.data.objects['body'], 0.004, LIFT_BELOW))
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='JPEG',
                          export_jpeg_quality=85, export_apply=True, export_extras=True)
tris = sum(len(p.vertices) - 2 for o in bpy.context.scene.objects if o.type == 'MESH' for p in o.data.polygons)
print('RESULT', os.path.basename(out), tris, 'tris', os.path.getsize(out) // 1024, 'KB', round(time.time() - t0), 's')
