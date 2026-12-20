"""The agent's name on its badge and pocket: the letters, and where they go.

    blender -b -P design/blender/letters.py -- <parts dir> [font.ttf]

Reads badge.glb and pocket.glb in <parts dir> (creator.sh's `<out>/parts`) and writes beside them:

  letters.glb      one flat mesh per character of Rubik Bold (the app's font), named `glyph-<code point>`, at
                   size 1 with its pen at the origin and its baseline on y = 0, lying in the glTF XY plane facing +Z
  name-tags.json   each glyph's advance and ink box, the font's line step and letter-spacing unit (all measured
                   here, as Blender lays text out), and the two spots a name goes: centre, right, up, normal in the
                   app's model space, the size, spacing, widest and tallest it may be, the ink colour

The app lays the name out with these (apps/mobile/lib/team/nameTag.ts) and draws the letters as real 3D meshes, so
they sway with the badge. The look is the one Álvaro chose (2026-12-20): Rubik Bold in capitals; on the card navy,
size 0.046; on the pocket's plate dark ink, size 0.026; a long two-word name on two tight lines.
"""
import bpy, json, math, os, sys
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from assemble import AGENTS  # noqa: E402  (the pocket's turn, as the creator placed it)

args = sys.argv[sys.argv.index('--') + 1:]
PARTS = os.path.abspath(args[0])
FONT = args[1] if len(args) > 1 else os.path.join(
    HERE, '..', '..', 'apps', 'mobile', 'node_modules', '@expo-google-fonts', 'rubik', '700Bold', 'Rubik_700Bold.ttf')

# Every character a name may need, in capitals: Spanish and its neighbours' accents, digits, a few marks.
CHARS = (
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    'ÁÉÍÓÚÜÑÇÀÈÌÒÙÂÊÎÔÛÄËÏÖÃÕ'
    '0123456789'
    " -.'’&!¡?¿·()"
)

# The look (namesD3.py, option D; Álvaro, 2026-12-20). Sizes and widths in model units (the ghost is 1 tall).
BADGE = {'size': 0.046, 'spacing': 0.98, 'maxWidth': 0.100, 'maxHeight': 0.036, 'color': [0.02, 0.06, 0.28]}
POCKET = {'size': 0.026, 'spacing': 1.05, 'maxWidth': 0.062, 'maxHeight': 0.023, 'color': [0.07, 0.02, 0.02]}
# A name that would shrink below wrapBelow of its size, and has a space, goes on two lines lineSpacing apart
# (Blender's space_line), as big as the wider fits, and smaller still if the two would be too tall.
FIT = {'wrapBelow': 0.62, 'lineSpacing': 0.62}
CARD_TEXT_AT = 0.35   # the card's white, from its bottom
GAP = 0.0006          # the letters stand this far in front of the card
PLATE_DOWN = 0.025    # the pocket's plate, below the pocket's centre
PLATE_LEFT = 0.00075  # and this much to the ghost's right along the plate
PLATE_GAP = 0.0008    # the letters stand this far out of the plate

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
font = bpy.data.fonts.load(FONT)


def text(body, spacing=1.0, space_line=1.0):
    cu = bpy.data.curves.new('t', 'FONT')
    cu.body = body
    cu.font = font
    cu.size = 1.0
    cu.space_character = spacing
    cu.space_line = space_line
    cu.align_x = 'LEFT'
    cu.align_y = 'TOP_BASELINE'
    cu.resolution_u = 4
    cu.fill_mode = 'BOTH'
    o = bpy.data.objects.new('t', cu)
    sc.collection.objects.link(o)
    return o


def to_mesh(o):
    """The text as a mesh object (its own data), the curve gone."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    m = bpy.data.objects.new(o.name, me)
    sc.collection.objects.link(m)
    bpy.data.objects.remove(o)
    return m


def ink(body, spacing=1.0, space_line=1.0):
    """The ink box of `body` laid out by Blender at size 1: (minx, maxx, miny, maxy), or None for no ink."""
    m = to_mesh(text(body, spacing, space_line))
    vs = np.array([v.co[:] for v in m.data.vertices])
    bpy.data.objects.remove(m)
    if not len(vs):
        return None
    return float(vs[:, 0].min()), float(vs[:, 0].max()), float(vs[:, 1].min()), float(vs[:, 1].max())


# Advances: the ink of «IcI» less that of «II» is c's advance (the I's own ink cancels out).
ii = ink('II')
glyphs = {}
for c in CHARS:
    b = ink(f'I{c}I')
    box = ink(c)
    glyphs[c] = {'advance': round((b[1] - b[0]) - (ii[1] - ii[0]), 5),
                 'ink': None if box is None else [round(v, 5) for v in box]}


def pen_step(spacing):
    """How Blender moves the pen at a letter spacing, as advance * scale + extra: measured on two letters of
    different widths (below 1 it scales the advance, above 1 it adds to it)."""
    gap = {c: ((lambda b: b[1] - b[0])(ink(c * 4, spacing)) - (lambda b: b[1] - b[0])(ink(c))) / 3 for c in 'IM'}
    scale = (gap['M'] - gap['I']) / (glyphs['M']['advance'] - glyphs['I']['advance'])
    return {'advanceScale': round(scale, 5), 'advanceExtra': round(gap['I'] - scale * glyphs['I']['advance'], 5)}


one = ink('I')
line_step = (ink('I\nI')[3] - ink('I\nI')[2]) - (one[3] - one[2])
cap = ink('H')[3]

BADGE.update(pen_step(BADGE['spacing']))
POCKET.update(pen_step(POCKET['spacing']))

# The glyph meshes, turned so that in glTF (x, z, -y) they lie in XY facing +Z.
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
font = bpy.data.fonts.load(FONT)
for c in CHARS:
    if glyphs[c]['ink'] is None:
        continue
    m = to_mesh(text(c))
    m.name = f'glyph-{ord(c)}'
    m.data.name = m.name
    m.data.transform(Matrix.Rotation(math.pi / 2, 4, 'X'))
for o in list(sc.objects):
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(PARTS, 'letters.glb'), export_format='GLB', use_selection=True,
                          export_texcoords=False, export_normals=False, export_materials='NONE', export_yup=True)


# The spots, from the parts themselves.
def app(v):
    """Blender's Z-up world to the app's (glTF) model space."""
    return [round(v[0], 5), round(v[2], 5), round(-v[1], 5)]


bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
for p in ('badge', 'pocket'):
    bpy.ops.import_scene.gltf(filepath=os.path.join(PARTS, f'{p}.glb'))


def verts(obj, material=None):
    W = obj.matrix_world
    idx = obj.data.materials.find(material) if material else -1
    keep = {v for f in obj.data.polygons if idx < 0 or f.material_index == idx for v in f.vertices}
    return np.array([(W @ obj.data.vertices[i].co)[:] for i in keep])


def mesh_with(material):
    return next(o for o in sc.objects if o.type == 'MESH' and material in [m.name for m in o.data.materials])


holder = verts(mesh_with('badge-holder'), 'badge-holder')
lo, hi = holder.min(0), holder.max(0)
badge_centre = Vector(((lo[0] + hi[0]) / 2, lo[1] - GAP, lo[2] + CARD_TEXT_AT * (hi[2] - lo[2])))

pocket_obj = next(o for o in sc.objects if o.type == 'MESH' and o.name.startswith('pocket'))
pv = verts(pocket_obj)
pc = Vector(((pv.min(0) + pv.max(0)) / 2).tolist())
turn = next((s[2]['turn'][2] for s in AGENTS['creator']['props'] if s[1] == 'pocket'), None)
if turn is None:
    raise SystemExit("no pocket in AGENTS['creator']: where its turn should be")
t = math.radians(turn)
n = Vector((math.sin(t), -math.cos(t), 0))
r = Vector((math.cos(t), math.sin(t), 0))
plate = pc - r * PLATE_LEFT - Vector((0, 0, PLATE_DOWN))
dg = bpy.context.evaluated_depsgraph_get()
hit, at, *_ = sc.ray_cast(dg, plate + n * 0.2, -n)
if not hit:
    raise SystemExit('the pocket is not where its plate should be: the ray from its front hit nothing')
pocket_centre = at + n * PLATE_GAP

Z = Vector((0, 0, 1))
spots = {
    'badge': {'center': app(badge_centre), 'right': app(Vector((1, 0, 0))), 'up': app(Z), 'normal': app(Vector((0, -1, 0))), **BADGE},
    'pocket': {'center': app(pocket_centre), 'right': app(r), 'up': app(Z), 'normal': app(n), **POCKET},
}
out = {
    'font': {'file': os.path.basename(FONT), 'lineStep': round(line_step, 5), 
             'capHeight': round(cap, 5), 'glyphs': glyphs},
    'fit': FIT,
    'spots': spots,
}
with open(os.path.join(PARTS, 'name-tags.json'), 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print('NAMETAGS', len(glyphs), 'glyphs, line step', round(line_step, 4))
print('NAMETAGS badge', spots['badge']['center'], 'pocket', spots['pocket']['center'])
