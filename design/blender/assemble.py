"""Put each agent together from Tripo's parts.

    blender -b -P design/blender/assemble.py -- <folder with Tripo's originals> [agent,...]

The originals are in the Ghostaff Drive, ghosts/tripo/ (rclone copy
drive-ghostaff:ghosts/tripo <folder>). Every agent is the same base ghost
(base-parts.glb: Tripo's Segment tool cut it into body and two arms, Fill Parts
closed the cuts) plus its objects, each made alone by Tripo. An object held in a
hand hangs from that arm, so it moves with it; a worn one sits on the body.

Writes design/tripo/agents/<agent>.glb, with nodes `body`, `arm_L` (the ghost's
left, +x) and `arm_R`, each arm's origin at its shoulder and its pose in the
node's rotation, so the app can swing it from there. Plus a render per agent in
design/tripo/agents/renders/.
"""
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get('ASSEMBLE_OUT', os.path.join(HERE, '..', 'tripo', 'agents'))
TEX = 2048
# Below this height the ghost's hem has bumps that smoothed wraps must clear.
HEM = 0.42
# How finely each part is kept. The defaults make the app-ready copies; light.py
# and light_agent.py bake from a finer one (ASSEMBLE_BODY_TRIS=500000 and so on).
BODY_TRIS = int(os.environ.get('ASSEMBLE_BODY_TRIS', 120000))
ARM_TRIS = int(os.environ.get('ASSEMBLE_ARM_TRIS', 15000))
PROP_TRIS = int(os.environ.get('ASSEMBLE_PROP_TRIS', 30000))
# per object, over PROP_TRIS: ASSEMBLE_PROP_TRIS_EACH=jacket:12000,scarf:8000
PROP_TRIS_EACH = {k: int(v) for k, v in (kv.split(':') for kv in filter(None, os.environ.get('ASSEMBLE_PROP_TRIS_EACH', '').split(',')))}
# Only these parts, e.g. ASSEMBLE_ONLY=cape: creator.sh's one-part rebuild (ONLY=cape)
ONLY = set(filter(None, os.environ.get('ASSEMBLE_ONLY', '').split(',')))

# Tripo's single-object exports look along +X; the segmented base looks along -Y.
TURN = Matrix.Rotation(-math.pi / 2, 4, 'Z')

# How each object sits once squared up (see `square`): extra turn in degrees,
# found by looking at design/tripo/agents/renders/props.png.
FIX = {
    'badge': (0, 180, 0),
    'beret': (90, 0, 0),
    'bun': (90, 0, 0),
    'calculator': (180, 0, 0),
    'clipboard': (180, 0, 0),
    # Tripo tipped it back, its opening toward the camera
    'party-hat': (45, 0, 0),
    # drawn from behind: its clasps and drape face the camera
    'cape-back': (0, 0, 180),
    # its handle to the ghost's side
    'coffee-mug': (0, 0, 90),
}

# Each agent: arm poses (raise, forward) in degrees for arm_L, arm_R, and its
# objects: (name, on, size, where, turn). `on` is 'body', 'arm_L' or 'arm_R';
# size is the object's longest side; where is its centre, in the ghost's frame
# (1 tall, standing on z=0, looking along -y) for 'body', or relative to the
# hand for an arm, with the arm already posed; turn is XYZ degrees after FIX.
INK = (0.06, 0.07, 0.16, 1)
INK_WHITE = (0.95, 0.96, 1, 1)
INK_GOLD = (0.35, 0.18, 0.12, 1)

AGENTS = {
    'base': {'arms': [(0, 0), (0, 0)], 'props': []},
    'secretaria': {
        'arms': [(20, 60), (105, 25)],
        'props': [
            ('put', 'bun', {'size': 0.24, 'at': (0.0, 0.04, 1.0), 'turn': (0, 0, 0)}),
            ('wear', 'scarf', {'top': 0.62, 'fit': 1.0, 'sz': 0.8, 'ring': 0.4}),
            ('hold', 'phone', {'arm': 'arm_R', 'size': 0.34, 'at': (0.05, 0.0, 0.02), 'turn': (0, 0, -15)}),
            ('hold', 'notepad', {'arm': 'arm_L', 'size': 0.26, 'at': (-0.04, 0.03, 0.12), 'turn': (0, 0, 8)}),
        ],
    },
    'redes': {
        'arms': [(80, 15), (110, 35)],
        'props': [
            ('put', 'beret', {'size': 0.44, 'at': (0.03, 0.02, 0.95), 'turn': (0, -12, 0)}),
            ('hold', 'selfie-phone', {'arm': 'arm_R', 'size': 0.26, 'at': (0.02, -0.01, 0.1), 'turn': (0, 0, 10)}),
        ],
    },
    'incorporacion': {
        'arms': [(10, 25), (125, 10)],
        'props': [
            ('wear', 'collar-tie', {'top': 0.63, 'fit': 1.0, 'sz': 0.6}),
            ('put', 'badge', {'size': 0.2, 'at': (0.1, None, 0.38), 'turn': (0, 0, 4), 'keep_below': 0.34,
                              'labels': [('HOLA', 0.5, 0.6, 0.032, INK_WHITE), ('Soy Gus', 0.5, 0.33, 0.036, INK)]}),
        ],
    },
    'productor': {
        'arms': [(25, 55), (30, 55)],
        'props': [
            ('wear', 'jacket', {'top': 0.6, 'fit': 1.08, 'sz': 1.0, 'ring': 0.3, 'sleeveless': 0.3}),
            ('wear', 'headphones', {'top': 0.6, 'fit': 0.98, 'sz': 0.7, 'ring': 1.0, 'turn': (-90, 0, 0)}),
            ('hold', 'walkie', {'arm': 'arm_R', 'size': 0.24, 'at': (0.02, 0.03, 0.1), 'turn': (0, 0, -10)}),
            ('hold', 'clapperboard', {'arm': 'arm_L', 'size': 0.32, 'at': (-0.05, 0.03, 0.13), 'turn': (0, 0, 8)}),
        ],
    },
    # The character creator's test (Álvaro, 2026-12-17): the base ghost with every
    # worn part at once, each its own node for the page to switch on and off. Only
    # worn things, no objects in the hands: those need hand poses and animation.
    # Worn parts hug the body (`hug`) instead of being pushed out of it: pushing
    # crushed them (2026-12-18). A jacket's sleeves hang from the arms, as
    # jacket-sleeve_L and jacket-sleeve_R, so they swing with them.
    'creator': {
        'arms': [(0, 0), (0, 0)],
        'props': [
            # perched as on Secretaría, then moved by hand by Álvaro on the creator
            # page (2026-12-19)
            ('perch', 'bun', {'size': 0.19, 'toward': (0.35, 0.45, 0.85), 'sink': 0.3,
                              'place': [0.79301, 0.56461, 0.22881, 0, -0.56273, 0.53499, 0.63017, 0, 0.2334, -0.62849, 0.74198, 0, 0.53739, 0.34012, -0.58898, 1]}),
            # drooping to one side, its band hugging the crown above the eyes
            ('cap', 'beret', {'size': 0.5, 'at': (0.03, 0.04), 'bottom': 0.80, 'turn': (0, -8, 0), 'spin': 90}),
            # each cup then placed by hand by Álvaro on the creator page (2026-12-19;
            # he moved the one on the ghost's left); the band follows (`cups`)
            ('ears', 'headphones', {'size': 0.55, 'at': 0.70, 'shrink': 0.85, 'band_gap': 0.006, 'cups': {'L': [0.95300, 0.30291, -0.00572, 0, -0.30296, 0.95270, -0.02385, 0, -0.00177, 0.02446, 0.99970, 0, 0.19093, -0.02400, 0.01923, 1],
                # Álvaro placed the left cup; the right is its mirror (2026-12-19)
                'R': [0.95300, -0.30291, 0.00572, 0, 0.30296, 0.95270, -0.02385, 0, 0.00177, 0.02446, 0.99970, 0, -0.19093, -0.02400, 0.01923, 1]}}),
            ('wear', 'collar-tie', {'top': 0.6, 'fit': 1.0, 'sz': 0.6, 'hug': 0.006, 'smooth': 8, 'tie': 'drape', 'tie_len': 1.25}),
            ('wear', 'scarf', {'top': 0.6, 'fit': 1.0, 'sz': 0.8, 'ring': 0.4, 'hug': 0.006, 'smooth': 8}),
            ('wear', 'jacket', {'top': 0.62, 'fit': 1.08, 'sz': 1.0, 'ring': 0.3, 'hug': 0.008, 'smooth': 8, 'hem': True, 'sleeves': 0.3}),
            # 2026-12-20: the card on its strap, made anew round the body in
            # Tripo's look (`lanyard`; at the neck in the app), and a pocket with
            # a calculator and a pen on the ghost's left (on the body). Álvaro:
            # the card hung too low, the pocket too high; both clear each other
            # and a jacket
            ('lanyard', 'badge', {'size': 0.13, 'card': 0.42, 'ring': 0.60}),
            ('put', 'pocket', {'size': 0.2, 'at': (0.17, None, 0.36), 'turn': (0, 0, 24)}),
            # 2026-12-21, Álvaro's first picks from the parts review page.
            # A small cone on the crown, its chin elastic cut off
            ('perch', 'party-hat', {'size': 0.28, 'toward': (0.15, 0.0, 1.0), 'sink': 0.12, 'lean': 0.6, 'keep_above': 0.8}),
            # the bow alone at the collar: Tripo's band round the back, cut off,
            # would make the bow far too big if fitted to the ghost's width. Lower
            # than first put (0.56), where a collar's bow sits (Álvaro, 2026-12-21)
            ('put', 'bow-tie', {'size': 0.19, 'at': (0, None, 0.50), 'turn': (0, 0, 0), 'keep_front': 0.2}),
            # as the jacket, shorter and thinned (a thick slab, its top stood off the back)
            ('wear', 'waistcoat', {'top': 0.6, 'fit': 1.0, 'sz': 0.62, 'ring': 0.3, 'hug': 0.008, 'smooth': 8, 'hem': 'lift', 'depth': 0.3,
                                        # Tripo's armhole moved onto the arm, the shoulder closed (fit_armholes),
                                        # the sharp points beside the arms settled (despike)
                                        'armholes': {'fit': 0.1, 'snug': 0.004}, 'despike': 0.004}),
            # tied at the neck with its knot in front, hanging down the back to above
            # the hem: as first fitted, which Álvaro liked best once the neck became
            # part of the body slot (2026-12-21); a little shorter than then, its hem
            # above the ground (0.78 reached 8 mm below it)
            ('wear', 'cape', {'top': 0.62, 'fit': 0.95, 'sz': 0.765, 'ring': 0.2, 'hug': 0.008, 'smooth': 3, 'hem': 'lift', 'depth': 0.6}),
            # on a strap round the neck like the badge's: Tripo's loop cut off,
            # the strap leaving from what is left of it
            ('put', 'camera', {'size': 0.16, 'at': (-0.02, None, 0.44), 'turn': (0, 0, 0), 'keep_below': 0.5, 'keep_within': 0.82, 'gap': 0.025, 'strap': 0.6, 'strap_width': 0.016, 'lug': 0.008, 'strap_reach': 0.8}),
            # 2026-12-21, the head's second batch, so the head has as many parts as the body.
            # The crown rests on the head keeping its shape, upright on the head's axis
            # (x 0.027, y 0.037): hugged, its rim spread out where it met the head
            # (Álvaro, 2026-12-22: «crown is weird, specially the part touching the head»)
            ('cap', 'crown', {'size': 0.42, 'at': (0.027, 0.037), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.0}),
            # all of it in its band's blue, resting over the head so none of the head
            # shows through it (Álvaro, 2026-12-22), centred by its band
            ('cap', 'visor', {'size': 0.6, 'at': (0.027, 0.039), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.004,
                              'centre': (0.6, 1.0), 'recolour': (0.2, 0.55)}),
            # rigid hats keep their shape and come down onto the head (`rest`): hugged,
            # their brims rippled and the head showed through the hard hat
            ('cap', 'hard-hat', {'size': 0.56, 'at': (0.025, 0.01), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.004}),
            # upright on the head's axis and bigger: tilted and off it, it looked unbalanced (2026-12-22)
            ('cap', 'top-hat', {'size': 0.52, 'at': (0.027, 0.039), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.004}),
            ('cap', 'propeller-cap', {'size': 0.50, 'at': (0.025, 0.02), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.004}),
            # centred by its board on the head's axis, not with its tassel (2026-12-22)
            ('cap', 'mortarboard', {'size': 0.56, 'at': (0.027, 0.039), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.004, 'centre': (0.75, 1.0)}),
            # a small idea above the head, straight up and not touching it (2026-12-22)
            ('perch', 'lightbulb', {'size': 0.22, 'toward': (0.0, 0.0, 1.0), 'sink': -0.12, 'lean': 0.0}),
            ('perch', 'sprout', {'size': 0.26, 'toward': (0.05, 0.0, 1.0), 'sink': 0.12, 'lean': 0.2}),
            # as the headphones' first fitting; its microphone arm is not a cup (`cup_min`)
            ('ears', 'headset', {'size': 0.48, 'at': 0.74, 'cup_min': 0.3}),
            # hair: a cap over the whole head down to the cheeks, its fringe above the eyes;
            # lower, a little flatter and hugging more of the head than first fitted, which
            # sat too high (Álvaro, 2026-12-22)
            ('cap', 'hair-bob', {'size': 0.56, 'at': (0.025, 0.02), 'bottom': 0.67, 'turn': (0, 0, 0), 'spin': 0, 'squash': 0.88, 'hug_to': 0.6}),
            ('cap', 'hair-curls', {'size': 0.56, 'at': (0.025, 0.02), 'bottom': 0.68, 'turn': (0, 0, 0), 'spin': 0, 'squash': 0.88, 'hug_to': 0.6}),
            ('cap', 'hair-quiff', {'size': 0.58, 'at': (0.025, 0.02), 'bottom': 0.64, 'turn': (0, 0, 0), 'spin': 0, 'squash': 0.88, 'hug_to': 0.6}),
            ('cap', 'hair-spiky', {'size': 0.60, 'at': (0.025, 0.02), 'bottom': 0.64, 'turn': (0, 0, 0), 'spin': 0, 'squash': 0.88, 'hug_to': 0.6}),
            # Tripo's second pigtails (2026-12-22), from a new picture: a cap with strands and
            # longer tails. The first, a smooth hood with short bunches, laid on as a shell,
            # still read as «a bit bad compared to the image» (Álvaro). The cap hugs the whole
            # head keeping its strands, its fringe above the eyes; the tails are cut off and
            # hung at the sides below it, angled out so they show above the neck
            ('cap', 'hair-pigtails', {'size': 0.68, 'at': (0.027, 0.04), 'bottom': 0.74, 'turn': (0, 0, 0), 'spin': 0, 'squash': 0.85, 'hug_to': 1.0,
                                      'pieces': [{'box': ((-1, -0.15), (-1, 1), (-1, -0.06)), 'z': 0.78, 'toward': (-1, 0.35, 0), 'hang': (-0.55, 0.2, -1), 'out': 0.015, 'size': 0.65},
                                                 {'box': ((0.15, 1), (-1, 1), (-1, -0.06)), 'z': 0.78, 'toward': (1, 0.35, 0), 'hang': (0.55, 0.2, -1), 'out': 0.015, 'size': 0.65}]}),
            # the high ponytail, left out on 2026-12-21 (a hood whose rim crossed the eyes):
            # the hood cut on a slant above the forehead and laid on as a shell, the tail
            # cut off first and put back where Tripo had it, at half its size (2026-12-22)
            ('cap', 'hair-ponytail', {'size': 0.72, 'at': (0.027, 0.06), 'bottom': 0.64, 'turn': (0, 0, 0), 'spin': 0,
                                      'slice': ((0, -0.5, 0.15), (0, 0.6, 0.8)), 'shell': (0.004, 0.014),
                                      'pieces': [{'box': ((-1, 1), (0.1, 1), (-1, 1)), 'stay': True, 'out': 0.008, 'size': 0.5}]}),
            # 2026-12-22, the body's third batch, Álvaro's picks. A sash across the body,
            # over the ghost's right shoulder, its rosette on the left
            ('wear', 'sash', {'top': 0.62, 'fit': 1.0, 'sz': 0.8, 'ring': 1.0, 'hug': 0.006, 'smooth': 4}),
            # a bib apron on the front only (`front`), thinned and hugged; Tripo's neck loop,
            # which stood up over the head, replaced by a strap round the back of the neck
            # in the apron's colour, and its waist ties cut off
            ('wear', 'apron', {'top': 0.58, 'fit': 0.85, 'sz': 0.68, 'ring': 1.0, 'hug': 0.006, 'smooth': 8, 'depth': 0.12,
                               'keep_below': 0.76, 'keep_within': 0.62, 'neck_strap': 0.63, 'front': True}),
            # over the shoulders, the clips at the waist front and back; hugged with little
            # smoothing so the straps lie on the body
            ('wear', 'suspenders', {'top': 0.58, 'fit': 0.7, 'sz': 0.62, 'ring': 0.3, 'hug': 0.004, 'smooth': 1}),
            # 2026-12-22, the rest of Álvaro's picks. Things that hang on the chest hang from a
            # strap round the neck: the medal's in its ribbon's colour, from what is left of
            # Tripo's ribbon; the glasses' a thin cord from their hinges, their legs and
            # Tripo's chain cut off
            ('put', 'medal', {'size': 0.24, 'at': (0.0, None, 0.43), 'turn': (0, 0, 0), 'keep_below': 0.75, 'gap': 0.02,
                              'strap': 0.6, 'strap_width': 0.03, 'strap_reach': 0.8, 'strap_own': True}),
            ('put', 'glasses-chain', {'size': 0.42, 'at': (0.0, None, 0.45), 'turn': (0, 0, 0), 'keep_above': 0.5, 'keep_front': 0.45, 'gap': 0.02,
                                      'strap': 0.6, 'strap_width': 0.008, 'strap_reach': 0.8, 'strap_own': True}),
            # one of Tripo's pearls set round the neck, lower at the front (`beads`): wrapped,
            # the pearls came out as flat lozenges
            ('beads', 'pearls', {'count': 22, 'front': 0.47, 'back': 0.6, 'gap': 0.003, 'made': 16}),
            # round the neck, tipped a little so the chest piece hangs at the front, the ear
            # pieces at the back
            ('wear', 'stethoscope', {'turn': (10, 0, 0), 'top': 0.61, 'fit': 0.92, 'sz': 1.0, 'ring': 0.5, 'hug': 0.005, 'smooth': 8}),
            # its opening turned to the front, thinned, hugged, then pushed out where it still dipped in
            ('wear', 'travel-pillow', {'turn': (12, 0, 75), 'top': 0.63, 'fit': 1.0, 'sz': 1.0, 'ring': 1.0, 'hug': 0.006, 'smooth': 4,
                                       'depth': 0.5, 'push': 0.006}),
            # on the back, Tripo's straps cut off and new ones laid round the neck into the
            # front and back of each arm (`straps`): the arms are joined to the body, so
            # nothing can pass under them
            ('put', 'backpack', {'size': 0.42, 'at': (0.0, None, 0.40), 'turn': (0, 0, 180), 'keep_front': 0.5, 'back': True, 'gap': 0.004,
                                 'straps': (0.05, 0.008, 0.004)}),
            # the lab coat again (Álvaro's pick of round 12), from a new picture with its sleeves
            # held out: Tripo's sleeves cut off and the coat's sides closed (`cut_sleeves`), the coat
            # fitted as the waistcoat, and new sleeves made from the arms in its colour
            # (`shell_sleeves`): Tripo's, turned and wrapped onto the arms, crumpled behind them
            ('wear', 'lab-coat', {'top': 0.62, 'fit': 1.05, 'sz': 0.62, 'ring': 0.3, 'hug': 0.008, 'smooth': 8, 'hem': 'lift', 'depth': 0.4,
                                  'shell_sleeves': (0.28, 0.014, 0.75, 0.01), 'despike': 0.004}),
            # a tiny mug standing on top of the head, its handle to the side (FIX)
            ('perch', 'coffee-mug', {'size': 0.2, 'toward': (0.0, 0.0, 1.0), 'sink': 0.02, 'lean': 0.0}),
        ],
    },
    # Other tries of the creator's parts, for Álvaro to compare on the page
    # (2026-12-18); each node is named <part>--<try>.
    'creator-tries': {
        'arms': [(0, 0), (0, 0)],
        'props': [
            ('ears', 'headphones', {'as': 'headphones--lower', 'size': 0.55, 'at': 0.64}),
        ],
    },
    # Things held in the hands, to see on the creator page how they look
    # (Álvaro, 2026-12-19): the base ghost, arms posed, nothing worn.
    'hands-phone': {
        'arms': [(20, 60), (105, 25)],
        'props': [
            ('hold', 'phone', {'arm': 'arm_R', 'size': 0.34, 'at': (0.05, 0.0, 0.02), 'turn': (0, 0, -15)}),
            ('hold', 'notepad', {'arm': 'arm_L', 'size': 0.26, 'at': (-0.04, 0.03, 0.12), 'turn': (0, 0, 8)}),
        ],
    },
    'hands-calculator': {
        'arms': [(25, 55), (25, 55)],
        'props': [
            ('hold', 'calculator', {'arm': 'arm_R', 'size': 0.28, 'at': (0.04, 0.03, 0.12), 'turn': (0, 0, -12)}),
            ('hold', 'clipboard', {'arm': 'arm_L', 'size': 0.34, 'at': (-0.05, 0.03, 0.15), 'turn': (0, 0, 10)}),
        ],
    },
    'hands-walkie': {
        'arms': [(25, 55), (30, 55)],
        'props': [
            ('hold', 'walkie', {'arm': 'arm_R', 'size': 0.24, 'at': (0.02, 0.03, 0.1), 'turn': (0, 0, -10)}),
            ('hold', 'clapperboard', {'arm': 'arm_L', 'size': 0.32, 'at': (-0.05, 0.03, 0.13), 'turn': (0, 0, 8)}),
        ],
    },
    'hands-selfie': {
        'arms': [(80, 15), (110, 35)],
        'props': [
            ('hold', 'selfie-phone', {'arm': 'arm_R', 'size': 0.26, 'at': (0.02, -0.01, 0.1), 'turn': (0, 0, 10)}),
        ],
    },
    'finanzas': {
        'arms': [(25, 55), (25, 55)],
        'props': [
            ('wear', 'collar-tie', {'top': 0.63, 'fit': 1.0, 'sz': 0.6}),
            ('hold', 'calculator', {'arm': 'arm_R', 'size': 0.28, 'at': (0.04, 0.03, 0.12), 'turn': (0, 0, -12), 'labels': [('1.250,00', 0.5, 0.83, 0.09, INK)]}),
            ('hold', 'clipboard', {'arm': 'arm_L', 'size': 0.34, 'at': (-0.05, 0.03, 0.15), 'turn': (0, 0, 10)}),
            ('put', 'pocket', {'size': 0.17, 'at': (0.13, None, 0.4), 'turn': (0, 0, 0), 'labels': [('FINANZAS', 0.47, 0.46, 0.028, INK_GOLD)]}),
        ],
    },
}


def sm(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_meshes(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in new:
        if o.type != 'MESH':
            bpy.data.objects.remove(o)
    for o in meshes:
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix()
    return meshes


def weld(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bm.to_mesh(o.data)
    bm.free()


def cut(o, tris):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n > tris:
        weld(o)
        bpy.context.view_layer.objects.active = o
        m = o.modifiers.new('cut', 'DECIMATE')
        m.ratio = tris / n
        with bpy.context.temp_override(object=o):
            bpy.ops.object.modifier_apply(modifier='cut')


def bounds(objs):
    pts = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
    a = np.array([p[:] for p in pts])
    return Vector(a.min(0)), Vector(a.max(0))


def square(o):
    """Turn an object so its thinnest side faces the front (-y) and its longest
    stands up (z), from the spread of its points."""
    a = np.array([v.co[:] for v in o.data.vertices])
    c = a.mean(0)
    w, v = np.linalg.eigh(np.cov((a - c).T))  # ascending spread
    thin, mid, long = v[:, 0], v[:, 1], v[:, 2]
    # rows: where each of the object's axes goes: long -> z, thin -> y, mid -> x
    R = np.array([mid, thin, long])
    if np.linalg.det(R) < 0:
        R[0] = -R[0]
    M = Matrix([list(R[0]) + [0], list(R[1]) + [0], list(R[2]) + [0], [0, 0, 0, 1]])
    o.data.transform(M @ Matrix.Translation(-Vector(c)))


def load_prop(src, name, tris=None):
    ms = import_meshes(os.path.join(src, name + '.glb'))
    for o in ms:
        o.data.transform(TURN)
    if len(ms) > 1:
        with bpy.context.temp_override(active_object=ms[0], selected_editable_objects=ms):
            bpy.ops.object.join()
    o = ms[0]
    o.name = name
    cut(o, tris or PROP_TRIS_EACH.get(name, PROP_TRIS))
    if name in SQUARE:
        square(o)
    lo, hi = bounds([o])
    o.data.transform(Matrix.Scale(1 / max(hi - lo), 4) @ Matrix.Translation(-(lo + hi) / 2))
    e = FIX.get(name)
    if e:
        o.data.transform(Euler([math.radians(x) for x in e]).to_matrix().to_4x4())
    return o


# Flat or long things squared up from their own shape; round or worn ones
# (bun, beret, scarf, collar, jacket, headphones) keep Tripo's turn.
SQUARE = {'calculator', 'clipboard', 'phone', 'selfie-phone', 'walkie', 'notepad', 'badge'}


def load_ghost(src):
    """The base ghost as body, arm_L and arm_R: 1 tall, standing on z=0, centred,
    looking along -y, each arm's origin at its shoulder."""
    ms = import_meshes(os.path.join(src, 'base-parts.glb'))
    lo, hi = bounds(ms)
    k = 1 / (hi.z - lo.z)
    T = Matrix.Scale(k, 4) @ Matrix.Translation(-Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z)))
    for o in ms:
        o.data.transform(T)
    ms.sort(key=lambda o: len(o.data.vertices), reverse=True)
    body, arms = ms[0], ms[1:]
    body.name = 'body'
    cut(body, BODY_TRIS)
    out = {'body': body}
    for o in arms:
        a, b = bounds([o])
        side = 1 if (a.x + b.x) > 0 else -1
        o.name = 'arm_L' if side > 0 else 'arm_R'
        cut(o, ARM_TRIS)
        # Shoulder: the arm's inner end, at the height of its top, a little inside.
        pts = np.array([v.co[:] for v in o.data.vertices])
        inner = pts[np.argsort(side * pts[:, 0])[:200]].mean(0)
        pivot = Vector(inner) + Vector((-side * 0.02, 0, 0.0))
        o.data.transform(Matrix.Translation(-pivot))
        o.location = pivot
        far = pts[np.argmax(((pts - np.array(pivot[:])) ** 2).sum(1))]
        o['hand'] = list(Vector(far) - pivot)  # hand tip, in the arm's rest frame
        out[o.name] = o
    return out


def section(body, z, dz=0.012):
    """The body's extent at height z: (xmin, xmax, ymin, ymax)."""
    a = np.array([v.co[:] for v in body.data.vertices])
    a = a[np.abs(a[:, 2] - z) < dz]
    return a[:, 0].min(), a[:, 0].max(), a[:, 1].min(), a[:, 1].max()


def push_out(o, body, gap=0.006, skip=None):
    """Move every point of `o` that is inside the body out to just above its
    surface: worn things lie on the ghost instead of passing through it.
    Points for which `skip(world point)` is true stay put."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    M = o.matrix_world
    Mi = M.inverted()
    moved = 0
    for v in o.data.vertices:
        p = M @ v.co
        if skip and skip(p):
            continue
        hit, n, _, d = tree.find_nearest(p)
        if hit is None:
            continue
        if (p - hit).dot(n) < gap:
            v.co = Mi @ (hit + n * gap)
            moved += 1
    return moved


def lift(o, body, gap=0.006, below=HEM, rounds=4, nth=90, nt=30):
    """Lift a thin wrap off the body's hem bumps whole: `push_out` moves points
    one by one, so on a thin part (`depth`) the inner face went out past the
    outer and showed as dark specks, and on the cape the body came through
    (2026-12-21). Here every point below `below` moves out from the body's axis
    by the most any point at its height and angle needs, inner and outer faces
    together."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    M = o.matrix_world
    Mi = M.inverted()
    co = np.array([(M @ v.co)[:] for v in o.data.vertices])
    cx, cy, _ = body_axis(body, 0.3)
    low = co[:, 2] < below
    if not low.any():
        return 0
    z0, z1 = co[low, 2].min(), below
    w = sm_array(below, below - 0.04, co[:, 2])   # none at `below`, full 4 cm under it
    moved = 0
    for _ in range(rounds):
        need = np.zeros(len(co))
        for i in np.flatnonzero(low):
            q = Vector(co[i])
            hit, n, _, _ = tree.find_nearest(q)
            # only the body's outer skin facing away from its axis counts: the
            # full-detail ghost has faces inside it (where the arms were cut
            # off), and pushing away from those threw the waistcoat out in spikes
            out = Vector((co[i][0] - cx, co[i][1] - cy, 0))
            if hit is not None and out.length > 1e-6 and n.dot(out.normalized()) > 0.3:
                need[i] = min(0.03, max(0.0, gap - (q - hit).dot(n)))
        if need.max() < 1e-4:
            break
        th = np.arctan2(co[:, 1] - cy, co[:, 0] - cx)
        tf = (co[:, 2] - z0) / (z1 - z0 + 1e-9) * nt
        hf = (th + np.pi) / (2 * np.pi) * nth
        ti = np.clip(tf.astype(int), 0, nt - 1)
        hi = hf.astype(int) % nth
        grid = np.zeros((nt, nth))
        np.maximum.at(grid, (ti[low], hi[low]), need[low] * 1.3)
        # each bin takes its neighbours' most too, then the whole is blurred and
        # read between bin centres: moved bin by bin, a dense part showed steps
        for _ in range(2):
            g = grid.copy()
            for di in (-1, 0, 1):
                for dj in (-1, 0, 1):
                    g = np.maximum(g, np.roll(np.roll(grid, dj, 1), di, 0))
            grid = g
        for _ in range(2):
            grid = (grid + np.roll(grid, 1, 1) + np.roll(grid, -1, 1) +
                    np.vstack([grid[:1], grid[:-1]]) + np.vstack([grid[1:], grid[-1:]])) / 5
        tf = np.clip(tf - 0.5, 0, nt - 1)
        hf = hf - 0.5
        i0 = np.minimum(np.floor(tf).astype(int), nt - 2)
        j0 = np.floor(hf).astype(int)
        u, v = tf - i0, hf - j0
        j0, j1 = j0 % nth, (j0 + 1) % nth
        g = ((1 - u) * ((1 - v) * grid[i0, j0] + v * grid[i0, j1]) +
             u * ((1 - v) * grid[i0 + 1, j0] + v * grid[i0 + 1, j1]))
        d = g * w * low
        r = np.hypot(co[:, 0] - cx, co[:, 1] - cy)
        k = (r + d) / np.maximum(r, 1e-6)
        co[:, 0] = cx + (co[:, 0] - cx) * k
        co[:, 1] = cy + (co[:, 1] - cy) * k
        moved = max(moved, int((d > 0).sum()))
    for v, q in zip(o.data.vertices, co):
        v.co = Mi @ Vector(q)
    o.data.update()
    return moved


def wear(o, body, top, fit, sz=1.0, ringfrac=0.18, height=None):
    """Fit a ring-shaped thing (collar, scarf, lanyard, jacket) round the body:
    its top at height `top`, its ring a little wider than the body there."""
    a = np.array([v.co[:] for v in o.data.vertices])
    h = a[:, 2].max() - a[:, 2].min()
    ring = a[a[:, 2] > a[:, 2].max() - ringfrac * h]
    x0, x1, y0, y1 = section(body, top - 0.05)
    sx = fit * (x1 - x0) / (ring[:, 0].max() - ring[:, 0].min())
    sy = fit * (y1 - y0) / (ring[:, 1].max() - ring[:, 1].min())
    s = (sx + sy) / 2
    if height:  # a set overall height (a lanyard's card hangs at a set depth)
        sz = height / (h * s)
    cx = (ring[:, 0].max() + ring[:, 0].min()) / 2
    cy = (ring[:, 1].max() + ring[:, 1].min()) / 2
    M = (Matrix.Translation(Vector(((x0 + x1) / 2, (y0 + y1) / 2, top))) @
         Matrix.Diagonal(Vector((sx, sy, s * sz, 1))) @
         Matrix.Translation(Vector((-cx, -cy, -a[:, 2].max()))))
    o.data.transform(M)


def sm_array(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def hug(o, body, centre, axis, gap=0.006, keep=1.0, smooth=2, nth=72, nt=40, depth=1.0):
    """Wrap a worn part round the body. In cylinder coordinates about the line
    through `centre` along `axis`, every point keeps its angle, its height and
    its depth within the part, and the part's inner face moves onto the body's
    surface plus `gap`. `keep` (a number, or a function of the points) says how
    much each point follows: 0 leaves it where it is. `depth` thins the part:
    Tripo's waistcoat is a thick slab whose top edge stood off the back like a
    shelf (2026-12-21)."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    c = np.array(centre, float)
    ax = np.array(axis, float)
    ax /= np.linalg.norm(ax)
    ref = np.array([0, 0, 1.]) if abs(ax[2]) < 0.9 else np.array([0, -1., 0])
    e1 = ref - ax * ax.dot(ref)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(ax, e1)
    me = o.data
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    d = co - c
    t, x, y = d @ ax, d @ e1, d @ e2
    r = np.hypot(x, y)
    th = np.arctan2(y, x)
    t0, t1 = t.min(), t.max()
    ti = np.clip(((t - t0) / (t1 - t0 + 1e-9) * nt).astype(int), 0, nt - 1)
    hi = ((th + np.pi) / (2 * np.pi) * nth).astype(int) % nth
    inner = np.full((nt, nth), np.inf)   # the part's inner face, per bin
    np.minimum.at(inner, (ti, hi), r)
    surf = np.full((nt, nth), np.inf)    # the body's outer surface, per bin
    for i in range(nt):
        p = c + ax * (t0 + (i + 0.5) / nt * (t1 - t0))
        for j in range(nth):
            a = -np.pi + (j + 0.5) / nth * 2 * np.pi
            dv = np.cos(a) * e1 + np.sin(a) * e2
            hit = tree.ray_cast(Vector(p + dv * 2), Vector(-dv), 2)
            if hit[0] is not None:
                surf[i, j] = 2 - hit[3]

    def fill(g):   # empty bins take their neighbours' mean
        g = g.copy()
        for _ in range(200):
            bad = ~np.isfinite(g)
            if not bad.any():
                break
            s, k = np.zeros_like(g), np.zeros_like(g)
            for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                h = np.roll(np.roll(g, di, 0), dj, 1)
                ok = np.isfinite(h)
                ok[0 if di == 1 else -1, :] &= di == 0
                s += np.where(ok, h, 0)
                k += ok
            new = bad & (k > 0)
            g[new] = s[new] / k[new]
        return g

    def soften(g):
        for _ in range(smooth):
            g = (g + np.roll(g, 1, 1) + np.roll(g, -1, 1) +
                 np.vstack([g[:1], g[:-1]]) + np.vstack([g[1:], g[-1:]])) / 5
        return g

    inner = soften(fill(inner))
    shift = soften(fill(surf)) + gap - inner
    # read between bin centres: a whole bin moving as one leaves steps (2026-12-18)
    tf = np.clip((t - t0) / (t1 - t0 + 1e-9) * nt - 0.5, 0, nt - 1)
    hf = (th + np.pi) / (2 * np.pi) * nth - 0.5
    i0 = np.minimum(np.floor(tf).astype(int), nt - 2) if nt > 1 else np.zeros(len(tf), int)
    j0 = np.floor(hf).astype(int)
    u, v = tf - i0, hf - j0
    j0, j1 = j0 % nth, (j0 + 1) % nth
    at = lambda g: ((1 - u) * ((1 - v) * g[i0, j0] + v * g[i0, j1]) +
                    u * ((1 - v) * g[i0 + 1, j0] + v * g[i0 + 1, j1]))
    move = at(shift)
    k = keep(co) if callable(keep) else keep
    thin = (1 - depth) * np.maximum(r - at(inner), 0)
    nr = np.maximum(r + (move - thin) * k, 1e-4)
    co = c + ax * t[:, None] + (np.cos(th) * nr)[:, None] * e1 + (np.sin(th) * nr)[:, None] * e2
    me.vertices.foreach_set('co', co.ravel())
    me.update()


def cut_out(p):
    """Cut the faces `trim` marked: those whose middle, where the part was before it
    was fitted, is inside its `cut_out` box. Returns how many."""
    own = p.data.attributes['own']
    pts = np.zeros(len(p.data.vertices) * 3)
    own.data.foreach_get('vector', pts)
    pts = pts.reshape(-1, 3)
    box = np.array(list(p['cut_out']))
    lo, hi = box[0::2], box[1::2]
    b = bmesh.new()
    b.from_mesh(p.data)
    gone = [f for f in b.faces if np.all((lo <= (c := pts[[v.index for v in f.verts]].mean(0))) & (c <= hi))]
    bmesh.ops.delete(b, geom=gone, context='FACES')
    bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context='VERTS')
    b.to_mesh(p.data)
    b.free()
    p.data.attributes.remove(p.data.attributes['own'])
    del p['cut_out']
    p.data.update()
    return len(gone)


def untie(o, body, below, length):
    """The tie as long as Tripo made it: `wear` squashes the whole part to the
    collar's height, which left the tie short and stubby. Its length below the
    collar is set back to `length` times the squashed one. (Smoothing its
    surface was tried too: it bends the stripes, 2026-12-18.)"""
    cy = body_axis(body, below)[1]
    for v in o.data.vertices:
        if v.co.z < below and v.co.y < cy:
            v.co.z = below - (below - v.co.z) * length
    o.data.update()


def drape(o, body, below, gap, mode):
    """A tie hanging below the collar (points under `below`), kept flat and
    whole instead of wrapped: wrapped, it creased across its width and read as
    paper (Álvaro, 2026-12-18). 'drape' bends it along the belly as one strip,
    each height moved forward or back by the same amount; 'rigid' keeps it
    straight, tilted to rest on the belly. Both blend into the knot above."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    co = np.zeros(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    # the tie: in front, below the collar (the collar's back may dip that low too)
    w = sm_array(below, below - 0.04, co[:, 2]) * (co[:, 1] < body_axis(body, below)[1])
    tie = w > 0

    def front(p):   # the body's front (smallest y) at each point's x, z
        out = np.full(len(p), np.nan)
        for i, (x, _, z) in enumerate(p):
            hit = tree.ray_cast(Vector((x, -2, z)), Vector((0, 1, 0)), 4)
            if hit[0] is not None:
                out[i] = hit[0].y
        return out

    p = co[tie]
    if mode == 'rigid':
        pivot = np.array([0, p[:, 1][p[:, 2] > below - 0.05].mean(), below])
        best = None
        for deg in np.arange(-30, 31, 1.0):
            a = math.radians(deg)
            R = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
            q = (p - pivot) @ R.T + pivot
            room = front(q) - gap - q[:, 1]   # how far each point may move back
            ok = np.isfinite(room)
            dy = room[ok].min()
            score = (room[ok] - dy).mean()   # how far the tie stands off the body
            if best is None or score < best[0]:
                best = (score, deg, R, dy)
        _, deg, R, dy = best
        q = (p - pivot) @ R.T + pivot + [0, dy, 0]
        print('drape rigid', deg, 'deg, moved', round(dy, 4))
    else:
        room = front(p) - gap - p[:, 1]
        zs = np.arange(p[:, 2].min(), p[:, 2].max() + 0.01, 0.01)
        need = np.full(len(zs), np.nan)
        bin_ = np.clip(((p[:, 2] - zs[0]) / 0.01).astype(int), 0, len(zs) - 1)
        for i in range(len(zs)):
            r = room[(bin_ == i) & np.isfinite(room)]
            if len(r):
                need[i] = r.min()
        ok = np.isfinite(need)
        need = np.interp(np.arange(len(zs)), np.flatnonzero(ok), need[ok])
        for _ in range(6):   # bent smoothly along its length, never creased
            need = np.convolve(np.pad(need, 2, mode='edge'), np.ones(5) / 5, 'valid')
        # the smoothing lifts some points into the body: move it all out by that much
        lift = np.interp(p[:, 2], zs, need)
        dy = lift + min(0, (room - lift)[np.isfinite(room)].min())
        q = p + np.c_[np.zeros(len(p)), dy, np.zeros(len(p))]
        print('drape bent, moved', round(dy.min(), 4), round(dy.max(), 4))
    co[tie] = p + (q - p) * w[tie, None]
    o.data.vertices.foreach_set('co', co.ravel())
    o.data.update()


def body_axis(body, z):
    """Centre of the body's section at height z."""
    x0, x1, y0, y1 = section(body, z)
    return ((x0 + x1) / 2, (y0 + y1) / 2, z)


def flat_material(name, colour, metal=0.0, rough=0.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = colour
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Roughness'].default_value = rough
    return m


def rounded_rect(w, h, r, n=6):
    """The outline of a w x h rectangle with corners rounded by r, centred."""
    pts = []
    for cx, cz, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for k in range(n + 1):
            t = math.radians(a0 + 90 * k / n)
            pts.append((cx + r * math.cos(t), cz + r * math.sin(t)))
    return pts


def plate(b, outline, y0, y1, centre, mat):
    """A flat plate: `outline` (x, z pairs round `centre`) from depth y0 to y1."""
    cx, cz = centre
    front = [b.verts.new((cx + x, y0, cz + z)) for x, z in outline]
    back = [b.verts.new((cx + x, y1, cz + z)) for x, z in outline]
    faces = [b.faces.new(front[::-1]), b.faces.new(back)]
    n = len(outline)
    faces += [b.faces.new((front[i], front[(i + 1) % n], back[(i + 1) % n], back[i])) for i in range(n)]
    for f in faces:
        f.material_index = mat
    return faces


def image_material(name, path, metal=0.0, rough=0.5):
    """A material showing the picture at `path` (one of badge_look.py's)."""
    if not os.path.exists(path):
        raise FileNotFoundError(f'{path}: make it with badge_look.py (creator.sh does)')
    m = flat_material(name, (1, 1, 1, 1), metal, rough)
    t = m.node_tree.nodes.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(path)
    t.image.pack()
    m.node_tree.links.new(t.outputs['Color'], m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
    return m


def lanyard(o, body, size, card_z, ring_z, look, gap=0.004, width=0.024, thick=0.003):
    """A badge on its strap, its shape made here rather than taken from Tripo
    (Álvaro, 2026-12-20: it should be smooth and well defined; Tripo's card
    came out crumpled and its strap, a loop drawn flat, in stripes once bent),
    its look Tripo's own: the pictures in `look`, from badge_look.py (Álvaro,
    the same day: in plain colours it "doesn't look with the textures" of the
    other parts). A card holder `size` wide hangs on the front of the chest,
    its centre at `card_z`, a metal clip at its top. Its strap goes from the
    clip up the chest and round the back at `ring_z`, lying on the body."""
    mats = [image_material('badge-holder', os.path.join(look, 'holder.png'), 0.1, 0.2),
            image_material('badge-clip', os.path.join(look, 'clip.png'), 0.8, 0.3),
            image_material('badge-strap', os.path.join(look, 'strap.png'), 0.1, 0.35)]
    o.data.clear_geometry()
    o.data.materials.clear()
    for m in mats:
        o.data.materials.append(m)
    b = bmesh.new()
    uv = b.loops.layers.uv.new('UVMap')

    def picture(faces, w, h, centre, edge_uv):
        """The front (facing -y) shows the whole picture; the rest one spot of it."""
        for f in faces:
            front = f.normal.y < -0.5
            for l in f.loops:
                p = l.vert.co
                l[uv].uv = ((p.x - centre[0]) / w + 0.5, (p.z - centre[1]) / h + 0.5) if front else edge_uv
    W, H = size, size * 690 / 900   # the picture's own proportions
    front_y = min(surface_y(body, x, z) for x in (-W / 2, 0, W / 2) for z in (card_z - H / 2, card_z + H / 2))
    y_back = front_y - gap
    faces = plate(b, rounded_rect(W, H, 0.045 * W), y_back - 0.006, y_back, (0, card_z), 0)
    bmesh.ops.recalc_face_normals(b, faces=faces)
    picture(faces, W, H, (0, card_z), (0.5, 0.02))
    # the clip, over the one in the holder's picture
    top = card_z + H / 2
    cw = 0.16 * W
    ch = cw * 135 / 160
    faces = plate(b, rounded_rect(cw, ch, 0.15 * cw), y_back - 0.008, y_back + 0.001, (0, top + 0.002), 1)
    bmesh.ops.recalc_face_normals(b, faces=faces)
    picture(faces, cw, ch, (0, top + 0.002), (0.5, 0.5))
    clip = Vector((0.0, y_back - 0.0035, top + 0.002 + ch / 2 - 0.002))
    # the strap comes down into the clip, each side to its own edge
    strap = strap_faces(b, uv, body, (clip - Vector((0.006, 0, 0)), clip + Vector((0.006, 0, 0))), ring_z, 2,
                        gap, width, thick)
    bmesh.ops.recalc_face_normals(b, faces=strap)
    b.to_mesh(o.data)
    b.free()
    o.data.update()
    print('lanyard card at', round(card_z, 3), size, 'wide; clip', [round(x, 3) for x in clip], 'ring', ring_z)


def strap_faces(b, uv, body, ends, ring_z, mat, gap=0.004, width=0.024, thick=0.003, split=False, reach=0.3):
    """A strap round the body, added to bmesh `b`: from `ends[0]` (on the ghost's
    right, -x) up the chest, round the back at height `ring_z`, lying on the body,
    and down to `ends[1]`, in strap.png's look (material `mat`). Ends close
    together (a badge's clip) are joined through the middle; `split` ends far
    apart (a camera's two lugs) are two straps meeting at the back."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    allv = np.array([v.co[:] for v in body.data.vertices])
    n = 481
    P, Nr = [], []
    for j in range(n):
        phi = math.pi * (2 * j / (n - 1) - 1)   # round the body, 0 at the front
        end = ends[1] if phi >= 0 else ends[0]
        z = end.z + (ring_z - end.z) * sm(0.0, 1.2, abs(phi))
        a_ = allv[np.abs(allv[:, 2] - z) < 0.012]
        c = Vector(((a_[:, 0].min() + a_[:, 0].max()) / 2, (a_[:, 1].min() + a_[:, 1].max()) / 2, z))
        d = Vector((math.sin(phi), -math.cos(phi), 0))
        hit = tree.ray_cast(c + d, -d)[0]
        r = (hit - c).length if hit else 0.3
        # near the ends the strap leaves the body and comes down into them
        P.append((c + d * (r + gap + thick / 2)).lerp(end, 1 - sm(0.0, reach, abs(phi))))
        Nr.append(d)
    fixed = {0, n - 1}
    if split:   # the two halves end exactly at their ends, and are smoothed apart
        k = next(j for j in range(n) if math.pi * (2 * j / (n - 1) - 1) >= 0)
        P[k - 1], P[k] = ends[0].copy(), ends[1].copy()
        fixed |= {k - 1, k}
    # smoothed a few times so its curve is even where the body's outline is not
    for _ in range(6):
        P = [P[j] if j in fixed else (P[j - 1] + P[j] * 2 + P[j + 1]) / 4 for j in range(n)]
    ring = [(math.cos(2 * math.pi * k_ / 10), math.sin(2 * math.pi * k_ / 10)) for k_ in range(10)]
    rings = []
    for j in range(n):
        lo, hi = max(0, j - 1), min(n - 1, j + 1)
        if split and j == k - 1:
            hi = j
        if split and j == k:
            lo = j
        t = (P[hi] - P[lo]).normalized()
        w = Nr[j].cross(t).normalized()
        # the strap's width keeps its side from one step to the next, so it
        # turns smoothly where it twists, never flips over in one step: a
        # camera's strap looked broken where it came down into its rings
        # (Álvaro, 2026-12-21: «rotate it but never break the continuity»)
        if j == 0:
            w = w if w.z >= 0 else -w
        elif w.dot(prev_w) < 0:
            w = -w
        prev_w = w
        nn = t.cross(w).normalized()
        rings.append([b.verts.new(P[j] + w * cx * width / 2 + nn * cz * thick / 2) for cx, cz in ring])
    # along the strap the picture repeats every `tile`, stretched three times
    # its own proportions so its shine changes slowly, not in stripes; across,
    # its width maps onto the strap's
    tile = 3 * width * 1666 / 367
    s_ = [0.0]
    for j in range(1, n):
        s_.append(s_[-1] + (P[j] - P[j - 1]).length)
    strap = []
    for j in range(n - 1):
        if split and j == k - 1:
            continue
        for k_ in range(10):
            f = b.faces.new((rings[j][k_], rings[j][(k_ + 1) % 10], rings[j + 1][(k_ + 1) % 10], rings[j + 1][k_]))
            f.material_index = mat
            f.smooth = True
            strap.append(f)
            for l, (jj, kk) in zip(f.loops, ((j, k_), (j, k_ + 1), (j + 1, k_ + 1), (j + 1, k_))):
                l[uv].uv = (s_[jj] / tile, (ring[kk % 10][0] + 1) / 2)
    return strap


def neck_strap(p, body, ring_z, width=0.02, thick=0.006):
    """A bib apron's strap round the back of the neck: Tripo made it a loop
    standing up over the bib, which a ghost has no neck for, so `trim` cuts it
    off (`keep_below`) and this lays a strap from the tops of its two stubs up
    and round the back at `ring_z` (as a camera's, `strap_faces`), in the
    apron's own colour: every point of it takes the picture's colour at the
    top of the stub on the ghost's right."""
    p.data.transform(p.matrix_world)
    p.matrix_world = Matrix()
    co = np.array([v.co[:] for v in p.data.vertices])
    cx = (co[:, 0].min() + co[:, 0].max()) / 2
    ends, tops = [], []
    for side in (-1, 1):
        mine = np.where(side * (co[:, 0] - cx) > 0)[0]
        top = mine[np.argmax(co[mine, 2])]
        q = co[mine][co[mine, 2] > co[top, 2] - 0.01]
        ends.append(Vector((q[:, 0].mean(), q[:, 1].mean(), co[top, 2] - 0.003)))
        tops.append(int(top))
    b = bmesh.new()
    b.from_mesh(p.data)
    uv = b.loops.layers.uv.active
    b.verts.ensure_lookup_table()
    look = b.verts[tops[0]].link_loops[0][uv].uv.copy()
    faces = strap_faces(b, uv, body, ends, ring_z, 0, width=width, thick=thick, split=True)
    for f in faces:
        for l in f.loops:
            l[uv].uv = look
    bmesh.ops.recalc_face_normals(b, faces=faces)
    b.to_mesh(p.data)
    b.free()
    p.data.update()
    print('neck strap', p.name, 'ends', [[round(x, 3) for x in e] for e in ends], 'ring', ring_z)


def pack_straps(p, body, width=0.03, thick=0.006, gap=0.004):
    """A backpack's two straps (`straps`), in its own colour: Tripo's lie flat on
    the back of the bag, made for a person's shoulders. The ghost has no shoulders
    and its arms are joined to its sides from z 0.3 to 0.46, so nothing can pass
    under them: each strap leaves the top of the bag, comes round the side of the
    neck just below the head's space, down the chest and into the front of the arm,
    and a lower one leaves the bag's bottom corner into the back of the arm, as if
    the two met under it. Each lies `gap` off the body, a flat band `width` wide."""
    from mathutils.bvhtree import BVHTree
    p.data.transform(p.matrix_world)
    p.matrix_world = Matrix()
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    allv = np.array([v.co[:] for v in body.data.vertices])
    co = np.array([v.co[:] for v in p.data.vertices])
    lo, hi = co.min(0), co.max(0)
    w, h = hi[0] - lo[0], hi[2] - lo[2]
    cx = (lo[0] + hi[0]) / 2

    def on_body(phi, z):
        """The point on the body's outside at angle `phi` (degrees, 0 at the front,
        90 the ghost's left) and height z."""
        a_ = allv[np.abs(allv[:, 2] - z) < 0.012]
        c = Vector(((a_[:, 0].min() + a_[:, 0].max()) / 2, (a_[:, 1].min() + a_[:, 1].max()) / 2, z))
        d = Vector((math.sin(math.radians(phi)), -math.cos(math.radians(phi)), 0))
        return tree.ray_cast(c + d, -d, 2)[0]

    def attach(sx, z):
        # the bag's side facing the body, at fraction sx of its width and height z
        m = (np.abs(co[:, 0] - (cx + sx * w / 2)) < 0.1 * w) & (np.abs(co[:, 2] - z) < 0.08 * h)
        return Vector((cx + sx * w / 2, co[m, 1].min() + 0.25 * (co[m, 1].max() - co[m, 1].min()), z))

    b = bmesh.new()
    b.from_mesh(p.data)
    uv = b.loops.layers.uv.active
    b.verts.ensure_lookup_table()
    top = int(np.argmax(co[:, 2]))
    look = b.verts[top].link_loops[0][uv].uv.copy() if uv and b.verts[top].link_loops else None
    faces = []
    for s in (-1, 1):
        for start, path in ((attach(0.55 * s, hi[2] - 0.12 * h), [(150, 0.595), (110, 0.612), (70, 0.60), (45, 0.555), (40, 0.5), (48, 0.445)]),
                            (attach(0.75 * s, lo[2] + 0.15 * h), [(140, 0.35), (118, 0.385), (104, 0.405)])):
            ctrl = [start] + [on_body(s * ph, z) for ph, z in path]
            # an even curve through the control points (Catmull-Rom), each point then
            # laid back on the body; the first stretch leaves the bag through the air
            P = []
            pts = [ctrl[0]] + ctrl + [ctrl[-1]]
            for i in range(1, len(pts) - 2):
                for t in np.linspace(0, 1, 24, endpoint=False):
                    p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
                    P.append(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
            P.append(ctrl[-1])
            N = []
            for j, q in enumerate(P):
                loc, n, _, _ = tree.find_nearest(q)
                k = sm(0.0, 0.15, j / (len(P) - 1))   # 0 at the bag, 1 from a sixth of the way
                q2 = loc + n * (gap + thick / 2)
                P[j] = q.lerp(q2, k)
                N.append(n)
            for _ in range(4):
                P = [P[j] if j in (0, len(P) - 1) else (P[j - 1] + 2 * P[j] + P[j + 1]) / 4 for j in range(len(P))]
                for j in range(1, len(P) - 1):
                    loc, n, _, _ = tree.find_nearest(P[j])
                    if (P[j] - loc).dot(n) < gap + thick / 2:
                        P[j] = loc + n * (gap + thick / 2)
                    N[j] = n
            sec = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
            rings = []
            prev = None
            for j, q in enumerate(P):
                t = (P[min(j + 1, len(P) - 1)] - P[max(j - 1, 0)]).normalized()
                n = (N[j] - t * N[j].dot(t)).normalized()
                wv = t.cross(n).normalized()
                if prev is not None and wv.dot(prev) < 0:
                    wv = -wv
                prev = wv
                rings.append([b.verts.new(q + wv * cx_ * width / 2 + n * cz * thick / 2) for cx_, cz in sec])
            for j in range(len(rings) - 1):
                for k in range(4):
                    f = b.faces.new((rings[j][k], rings[j][(k + 1) % 4], rings[j + 1][(k + 1) % 4], rings[j + 1][k]))
                    f.smooth = True
                    faces.append(f)
            for r in (rings[0], rings[-1]):
                faces.append(b.faces.new(r))
    if look is not None:
        for f in faces:
            for l in f.loops:
                l[uv].uv = look
    bmesh.ops.recalc_face_normals(b, faces=faces)
    b.to_mesh(p.data)
    b.free()
    p.data.update()
    print('straps', p.name)


def beads(p, body, count, front_z, back_z, gap=0.003, made=16):
    """A string of beads round the neck (pearls), each bead keeping its round
    shape: wrapped (`hug`), the pearls came out as flat lozenges, pushed out of
    the body they sank into it. One of Tripo's beads (`made`: how many its
    ring has) is cut out of the ring and set `count` times along a line round
    the body, from `front_z` at the front to `back_z` at the back, each `gap`
    off the body and sized so neighbours just touch."""
    from mathutils.bvhtree import BVHTree
    co = np.array([v.co[:] for v in p.data.vertices])
    c0 = (co.min(0) + co.max(0)) / 2
    # the bead at the front of Tripo's ring, cut out between two planes through its axis
    half = math.pi / made
    b = bmesh.new()
    b.from_mesh(p.data)
    for sign in (1, -1):
        # each plane's normal points away from the front wedge, which stays
        no = Vector((sign * math.cos(half), math.sin(half), 0))
        bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], dist=1e-6, plane_co=Vector(c0), plane_no=no, clear_outer=True)
    b.to_mesh(p.data)
    b.free()
    one = np.array([v.co[:] for v in p.data.vertices])
    lo, hi = one.min(0), one.max(0)
    r0 = (hi - lo).max() / 2
    centre = Vector((lo + hi) / 2)
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    allv = np.array([v.co[:] for v in body.data.vertices])

    def path(r, n=720):
        pts = []
        for j in range(n):
            phi = 2 * math.pi * j / n - math.pi
            z = front_z + (back_z - front_z) * sm(0.0, math.pi, abs(phi))
            a_ = allv[np.abs(allv[:, 2] - z) < 0.012]
            c = Vector(((a_[:, 0].min() + a_[:, 0].max()) / 2, (a_[:, 1].min() + a_[:, 1].max()) / 2, z))
            d = Vector((math.sin(phi), -math.cos(phi), 0))
            hit, nrm, _, _ = tree.ray_cast(c + d, -d, 2)
            pts.append(hit + nrm * (r + gap))
        return pts
    # the bead's size and the line depend on each other: settle them in a few rounds
    r = r0
    for _ in range(4):
        pts = path(r)
        length = sum((pts[j] - pts[j - 1]).length for j in range(len(pts)))
        r = length / count / 2
    seg = [0.0]
    for j in range(1, len(pts) + 1):
        seg.append(seg[-1] + (pts[j % len(pts)] - pts[j - 1]).length)
    src = p.data.copy()
    b = bmesh.new()
    for k in range(count):
        s = seg[-1] * (k + 0.5) / count
        j = max(i for i in range(len(seg) - 1) if seg[i] <= s)
        q = pts[j].lerp(pts[(j + 1) % len(pts)], (s - seg[j]) / max(seg[j + 1] - seg[j], 1e-9))
        m = src.copy()
        m.transform(Matrix.Translation(q) @ Matrix.Scale(r / r0 * 0.98, 4) @ Matrix.Translation(-centre))
        b.from_mesh(m)
        bpy.data.meshes.remove(m)
    b.to_mesh(p.data)
    b.free()
    bpy.data.meshes.remove(src)
    p.data.update()
    print('beads', p.name, count, 'radius', round(r, 4))


def trim(p, o):
    """Drop what a part keeps from Tripo but can't wear, as fractions of its
    size: `keep_below` a badge's card without its strap, or a camera without
    its loop (and `keep_within` its width, without the loop's ends down its
    sides); `keep_above` a party hat without its chin elastic; `keep_front`
    a bow without the band round the back; `keep_back` a cape without the
    front Tripo closed it with. Then sized back to 1. For `cut_out`,
    a box ((x0, x1), (y0, y1), (z0, z1)) in the part's own frame as it is here
    (each side -0.5 to 0.5, front at -y; a cape's knot), each point's place here
    is kept, and `cut_out` cuts once the part is fitted: cut now, the part would
    be fitted to a different width."""
    cuts = [(2, 1, o['keep_below']) if 'keep_below' in o else None,
            (2, -1, o['keep_above']) if 'keep_above' in o else None,
            (1, 1, o['keep_front']) if 'keep_front' in o else None,
            (1, -1, o['keep_back']) if 'keep_back' in o else None]
    cuts = [c for c in cuts if c]
    if 'cut_out' in o:
        own = p.data.attributes.new('own', 'FLOAT_VECTOR', 'POINT')
        own.data.foreach_set('vector', [c for v in p.data.vertices for c in v.co])
        p['cut_out'] = [x for side in o['cut_out'] for x in side]
    if 'slice' in o:
        # hair laid on as a `shell` gets its edge from its thickness, not a bridge
        sliced(p, *o['slice'])
    if not cuts and 'keep_within' not in o:
        if 'slice' not in o:
            return Matrix()
        lo, hi = bounds([p])
        N = Matrix.Scale(1 / max(hi - lo), 4) @ Matrix.Translation(-(lo + hi) / 2)
        p.data.transform(N)
        return N
    b = bmesh.new()
    b.from_mesh(p.data)
    if 'keep_within' in o:
        # `keep_within`: only the middle of its width, as a fraction of it: a
        # camera without the ends of its loop coming down its sides
        xs = [v.co.x for v in b.verts]
        mid, half = (min(xs) + max(xs)) / 2, (max(xs) - min(xs)) / 2
        bmesh.ops.delete(b, geom=[f for f in b.faces if abs(f.calc_center_median().x - mid) > o['keep_within'] * half], context='FACES')
    for axis, sign, frac in cuts:
        cs = [v.co[axis] for v in b.verts]
        lo, hi = min(cs), max(cs)
        at = lo + frac * (hi - lo) if sign > 0 else hi - frac * (hi - lo)
        bmesh.ops.delete(b, geom=[f for f in b.faces if sign * (f.calc_center_median()[axis] - at) > 0], context='FACES')
    b.to_mesh(p.data)
    b.free()
    lo, hi = bounds([p])
    N = Matrix.Scale(1 / max(hi - lo), 4) @ Matrix.Translation(-(lo + hi) / 2)
    p.data.transform(N)
    return N


def sliced(p, point, normal):
    """Cut the part clean along a plane (`slice`: a point and the normal of the
    side kept, in the part's own frame as `trim` has it). A straight cut, not faces
    dropped one by one, which left ragged flaps (the ponytail's hood, 2026-12-21).
    The cut is left open: `shell` closes it (bridging Tripo's outer and inner
    loops left a ragged band at the fold)."""
    b = bmesh.new()
    b.from_mesh(p.data)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-6)
    geom = b.verts[:] + b.edges[:] + b.faces[:]
    bmesh.ops.bisect_plane(b, geom=geom, dist=1e-6, plane_co=Vector(point), plane_no=-Vector(normal), clear_outer=True)
    b.to_mesh(p.data)
    b.free()
    p.data.update()


def hang(p, body, ring_z, look, width=0.024, lug=0.0, reach=0.3, own=False):
    """A strap for a thing hanging on the chest (a camera), in the badge's
    strap look: from the tops of the two stubs `trim` left of Tripo's loop,
    up the chest and round the back at `ring_z`. `own` (`strap_own`): in the
    colour of the stub's top instead, so a medal's ribbon goes on round the neck."""
    p.data.transform(p.matrix_world)
    p.matrix_world = Matrix()
    co = np.array([v.co[:] for v in p.data.vertices])
    cx, cy = (co[:, 0].min() + co[:, 0].max()) / 2, (co[:, 1].min() + co[:, 1].max()) / 2
    w = co[:, 0].max() - co[:, 0].min()
    ends = []
    for side in (-1, 1):
        # each stub's own top: on a cut copy the two stop at different heights
        q = co[side * (co[:, 0] - cx) > 0.3 * w]
        q = q[q[:, 2] > q[:, 2].max() - 0.02 * w]
        ends.append(Vector((q[:, 0].mean(), cy, q[:, 2].max() - 0.004)))
    if not own:
        p.data.materials.append(image_material(p.name + '-strap', os.path.join(look, 'strap.png'), 0.1, 0.35))
    b = bmesh.new()
    b.from_mesh(p.data)
    uv = b.loops.layers.uv.active or b.loops.layers.uv.new('UVMap')
    if own:
        b.verts.ensure_lookup_table()
        top = int(np.argmax(co[:, 2]))
        own = (b.verts[top].link_loops[0][uv].uv.copy(), b.verts[top].link_faces[0].material_index)
    if lug:
        # `lug`: a small metal ring on each top corner, the strap's end through
        # it, as on a real camera, instead of growing out of the cut loop
        p.data.materials.append(image_material(p.name + '-lug', os.path.join(look, 'clip.png'), 0.8, 0.3))
        for i, e in enumerate(ends):
            ring_c = e + Vector((0, 0, lug * 0.6))
            rr = lug * 0.28
            tube = []
            for k_ in range(16):
                a = 2 * math.pi * k_ / 16
                rad = Vector((0, math.cos(a), math.sin(a)))
                tube.append([b.verts.new(ring_c + rad * (lug + rr * math.cos(2 * math.pi * m / 8)) + Vector((rr * math.sin(2 * math.pi * m / 8), 0, 0))) for m in range(8)])
            for k_ in range(16):
                for m in range(8):
                    f = b.faces.new((tube[k_][m], tube[k_][(m + 1) % 8], tube[(k_ + 1) % 16][(m + 1) % 8], tube[(k_ + 1) % 16][m]))
                    f.material_index = len(p.data.materials) - 1
                    f.smooth = True
            ends[i] = ring_c + Vector((0, 0, lug))
    faces = strap_faces(b, uv, body, ends, ring_z, 0 if own else len(p.data.materials) - (2 if lug else 1), width=width, split=True, reach=reach)
    if own:
        for f in faces:
            f.material_index = own[1]
            for l in f.loops:
                l[uv].uv = own[0]
    bmesh.ops.recalc_face_normals(b, faces=faces)
    b.to_mesh(p.data)
    b.free()
    p.data.update()
    print('hang', p.name, 'ends', [[round(x, 3) for x in e] for e in ends], 'ring', ring_z)


def rgb_hsv(c):
    """Hue, saturation, value of an (n, 3) array of colours, each 0-1."""
    mx, mn = c.max(1), c.min(1)
    d = np.where(mx > mn, mx - mn, 1)
    r, g, b = c[:, 0], c[:, 1], c[:, 2]
    h = np.where(mx == r, (g - b) / d % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    return np.where(mx > mn, h, 0), np.where(mx > 0, (mx - mn) / np.where(mx > 0, mx, 1), 0), mx


def hsv_rgb(h, s, v):
    i = np.floor(h * 6) % 6
    f = h * 6 - np.floor(h * 6)
    p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
    return np.stack([np.choose(i.astype(int), c) for c in ((v, q, p, p, t, v), (t, v, v, q, p, p), (p, p, t, v, v, q))], 1)


def recolour(p, hues):
    """Paint the part's colours whose hue is within `hues` (lo, hi, 0-1) in the
    look of the rest of it: their hue, saturation and brightness moved to the
    rest's, keeping their own variation (a visor's green shade in its band's
    blue, Álvaro 2026-12-22). In the picture, so the light copies bake it too."""
    imgs = {n.image for m in p.data.materials for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and n.image.name.startswith('Color')}
    if not imgs:
        raise SystemExit(f'{p.name}: `recolour` found no Color picture to paint')
    for img in imgs:
        px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        h, s, v = rgb_hsv(px[:, :3])
        mine = (h >= hues[0]) & (h <= hues[1]) & (s > 0.12)
        rest = ~mine & (s > 0.12)
        if mine.sum() < 100 or rest.sum() < 100:
            raise SystemExit(f'{p.name}: `recolour` {hues} found {mine.sum()} pixels to paint and {rest.sum()} to copy')
        hm, hr = np.median(h[mine]), np.median(h[rest])
        nh = (hr + (h[mine] - hm)) % 1
        ns = np.clip(s[mine] * np.median(s[rest]) / np.median(s[mine]), 0, 1)
        nv = np.clip(v[mine] * np.median(v[rest]) / np.median(v[mine]), 0, 1)
        px[mine, :3] = hsv_rgb(nh, ns, nv)
        img.pixels.foreach_set(px.ravel())
        img.pack()
        print('recoloured', p.name, img.name, int(mine.sum()), 'pixels, hue', round(float(hm), 3), '->', round(float(hr), 3))


def split_pieces(p, boxes):
    """Cut pieces off a part to place on their own (`pieces`): the faces whose
    middle is inside each box ((x0, x1), (y0, y1), (z0, z1), in the part's frame
    as `load_prop` gives it, before `trim`), each its own object; the rest stays in `p`."""
    out = []
    for i, box in enumerate(boxes):
        def inside(f):
            c = f.calc_center_median()
            return all(lo <= c[k] <= hi for k, (lo, hi) in enumerate(box))
        q = p.copy()
        q.data = p.data.copy()
        q.name = f'{p.name}-piece{i}'
        bpy.context.scene.collection.objects.link(q)
        # the piece is cut clean along the box's sides (faces dropped one by one left
        # its end ragged); the rest only loses the faces inside it
        b = bmesh.new()
        b.from_mesh(q.data)
        for k, (lo, hi) in enumerate(box):
            for at, sign in ((lo, 1), (hi, -1)):
                if -0.9 < at < 0.9:
                    co, no = Vector((0, 0, 0)), Vector((0, 0, 0))
                    co[k], no[k] = at, -sign
                    bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], dist=1e-6, plane_co=co, plane_no=no, clear_outer=True)
        b.to_mesh(q.data)
        b.free()
        b = bmesh.new()
        b.from_mesh(p.data)
        bmesh.ops.delete(b, geom=[f for f in b.faces if inside(f)], context='FACES')
        b.to_mesh(p.data)
        b.free()
        if not q.data.polygons:
            raise SystemExit(f'{p.name}: piece {i} box {box} holds nothing')
        out.append(q)
    return out


def place_piece(q, body, size, z, toward, hang, out):
    """A piece cut off by `split_pieces` (a pigtail's bunch), scaled by the
    part's `size` times its own (not by `trim`'s or `squash`'s scaling),
    hung from the head: its cut end (where it joined the part) goes to where a
    line from the head's middle at height `z` in direction `toward` meets the
    surface, `out` metres outside it (over the hair), and it turns so the line
    from that end to its farthest point runs along `hang`."""
    from mathutils.bvhtree import BVHTree
    q.data.transform(Matrix.Scale(size, 4))
    b = bmesh.new()
    b.from_mesh(q.data)
    edge = [v.co.copy() for v in b.verts if v.is_boundary]
    b.free()
    if not edge:
        raise SystemExit(f'{q.name}: a piece needs an open end where it was cut')
    end = sum(edge, Vector()) / len(edge)
    tip = max((v.co for v in q.data.vertices), key=lambda c: (c - end).length)
    turn = (tip - end).rotation_difference(Vector(hang)).to_matrix().to_4x4()
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    c = Vector(body_axis(body, z))
    d = Vector(toward).normalized()
    hit, n, _, _ = tree.ray_cast(c + d * 2, -d, 2)
    q.data.transform(Matrix.Translation(hit + n * out) @ turn @ Matrix.Translation(-end))


def stay_piece(q, body, M, out, size=1.0):
    """A piece cut off by `split_pieces` that keeps its place on its part (a
    ponytail's tail, in Tripo's own shape and turn): moved, turned and sized as
    the part was (`M`), then brought in until its cut end sits `out` off the
    head, where the part, laid on as a `shell`, now lies; `size` scales it
    about that end."""
    from mathutils.bvhtree import BVHTree
    q.data.transform(M)
    b = bmesh.new()
    b.from_mesh(q.data)
    edge = [v.co.copy() for v in b.verts if v.is_boundary]
    b.free()
    if not edge:
        raise SystemExit(f'{q.name}: a piece needs an open end where it was cut')
    end = sum(edge, Vector()) / len(edge)
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    loc, n, _, _ = tree.find_nearest(end)
    # `size`: smaller about its cut end, which stays where it was
    q.data.transform(Matrix.Translation(loc + n * out) @ Matrix.Scale(size, 4) @ Matrix.Translation(-end))


def cap(o, body, size, at, bottom, turn, spin, hug_to=0.45, squash=1.0, rest=None, centre=None, shell=None):
    """A hat on the crown: turned, its lowest point at `bottom`, and its lower
    part (the band, up to `hug_to` of its height) hugging the head while the top
    keeps its shape. `squash` makes it lower for its width (hair whose cap is
    small for the ghost's wide head). A rigid hat with a brim (`rest`, a gap in
    metres, below 0 to sink a little) isn't hugged, which rippled the brim: it
    keeps its shape and comes down from above until it rests on the head.
    `centre` (lo, hi, fractions of its height) puts the middle of that slice of
    it at `at` instead of the middle of the whole: a mortarboard by its board and
    cap, not with its tassel hanging at one side."""
    M = (Euler([math.radians(x) for x in turn]).to_matrix().to_4x4() @
         Matrix.Rotation(math.radians(spin), 4, 'Z') @ Matrix.Scale(size, 4) @
         Matrix.Diagonal((1, 1, squash, 1)))
    o.data.transform(M)
    lo, hi = bounds([o])
    mid = Vector((0, 0, 0))   # load_prop leaves it centred on 0
    if centre:
        a = np.array([v.co[:] for v in o.data.vertices])
        z = (a[:, 2] - lo.z) / (hi.z - lo.z)
        s = a[(z >= centre[0]) & (z <= centre[1])]
        mid = Vector((s.min(0) + s.max(0)) / 2)
    T = Matrix.Translation((at[0] - mid.x, at[1] - mid.y, bottom - lo.z))
    o.data.transform(T)
    M = T @ M   # returned: how it was sized and placed, for pieces that keep their place on it
    if rest is not None:
        # Tripo closes a hat's underside, which would sit on the crown like a lid:
        # only the faces that don't look down (the outside, the inner walls) must
        # stay clear of the head; the closed underside ends up inside it, unseen.
        # Inside is read from the first face met going up, so the body must be one closed mesh
        from mathutils.bvhtree import BVHTree
        tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
        up = Vector((0, 0, 1))
        pts = [v.co.copy() for v in o.data.vertices if v.normal.z > -0.3]
        pts = pts[::max(1, len(pts) // 20000)]

        def clear(d):
            for q in pts:
                h = tree.ray_cast(q - up * d, up, 3)
                if h[0] is not None and h[1].dot(up) > 0:
                    return False
            return True
        lo_d, hi_d = 0.0, 0.6
        # fail closed: the hat starts clear above the head (`bottom` high) and 0.6 lower is in it
        if not pts or not clear(lo_d) or clear(hi_d):
            raise SystemExit(f'{o.name}: `rest` needs the hat to start above the head (bottom 1.3) and reach it within {hi_d}')
        for _ in range(14):
            mid = (lo_d + hi_d) / 2
            lo_d, hi_d = (mid, hi_d) if clear(mid) else (lo_d, mid)
        o.data.transform(Matrix.Translation((0, 0, -lo_d + rest)))
        print('rests', o.name, 'lowered', round(lo_d - rest, 3))
        return Matrix.Translation((0, 0, -lo_d + rest)) @ M
    if shell:
        # `shell` (gap, thickness): hair laid on the head as one even layer. Tripo's
        # hair caps are hoods, a shell with an inside, made for a person's narrow
        # head: hugged, their rims stood off the ghost's and their insides showed
        # (the pigtails and the ponytail, 2026-12-22). The outer face alone is
        # wrapped onto the head `gap` off it, then given its `thickness` back
        c = Vector(body_axis(body, 0.85))
        b = bmesh.new()
        b.from_mesh(o.data)
        b.normal_update()
        inner = [f for f in b.faces if f.normal.dot(f.calc_center_median() - Vector((c.x, c.y, min(f.calc_center_median().z, c.z)))) < 0]
        bmesh.ops.delete(b, geom=inner, context='FACES')
        b.to_mesh(o.data)
        b.free()
        bpy.context.view_layer.objects.active = o
        m = o.modifiers.new('wrap', 'SHRINKWRAP')
        m.target, m.wrap_method, m.wrap_mode, m.offset = body, 'NEAREST_SURFACEPOINT', 'OUTSIDE_SURFACE', shell[0] + shell[1]
        s_ = o.modifiers.new('smooth', 'SMOOTH')
        s_.factor, s_.iterations = 0.5, 4
        m2 = o.modifiers.new('wrap2', 'SHRINKWRAP')
        m2.target, m2.wrap_method, m2.wrap_mode, m2.offset = body, 'NEAREST_SURFACEPOINT', 'OUTSIDE_SURFACE', shell[0] + shell[1]
        t = o.modifiers.new('thick', 'SOLIDIFY')
        t.thickness, t.offset, t.use_rim, t.use_even_offset = shell[1], -1.0, True, False
        for mod in ('wrap', 'smooth', 'wrap2', 'thick'):
            with bpy.context.temp_override(object=o):
                bpy.ops.object.modifier_apply(modifier=mod)
        print('shell', o.name, 'inner faces dropped', len(inner))
        return M
    zb, zt = bottom, hi.z - lo.z + bottom
    hug(o, body, body_axis(body, 0.9), (0, 0, 1), gap=0.004,
        keep=lambda c: 1 - sm_array(zb + 0.02, zb + hug_to * (zt - zb), c[:, 2]))
    return M


def ears(o, body, size, at, cup_min=0.0):
    """Headphones: each cup moved sideways onto the head at height `at`, the
    band brought down to rest on its top. Tripo's headphones are made for a
    narrow, tall head; the ghost's is wide and low. `cup_min`: the cups are only
    what is that far out from the middle, as a fraction of the width, so a
    headset's microphone arm, which hangs towards the middle, isn't taken for one."""
    a = np.array([v.co[:] for v in o.data.vertices])
    z0, z1 = a[:, 2].min(), a[:, 2].max()
    cup = a[(a[:, 2] < z0 + 0.4 * (z1 - z0)) & (np.abs(a[:, 0]) > cup_min * (a[:, 0].max() - a[:, 0].min()))]
    cz = (cup[:, 2].min() + cup[:, 2].max()) / 2
    cy = (cup[:, 1].min() + cup[:, 1].max()) / 2
    x0, x1, y0, y1 = section(body, at)
    hx, hy = (x0 + x1) / 2, (y0 + y1) / 2
    in_r = cup[cup[:, 0] > 0][:, 0].min() * size
    in_l = cup[cup[:, 0] < 0][:, 0].max() * size
    co = (a - [0, cy, cz]) * size
    d_r, d_l = (x1 - hx + 0.004) - in_r, (x0 - hx - 0.004) - in_l
    co[:, 0] += np.where(co[:, 0] > 0, d_r, d_l) * sm_array(0, 0.08, np.abs(co[:, 0]))
    co += [hx, hy, at]
    # the widest section can sit at another depth than the cups: each cup is
    # brought in until its nearest point touches the head (Álvaro, 2026-12-18:
    # "closer to the ears")
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    top = (cup[:, 2].max() - cz) * size + at
    for side in (1, -1):
        w = sm_array(0, 0.08, side * (co[:, 0] - hx))
        # tilted to lie along the head, which narrows going up
        xa = section(body, at + 0.05)[0 if side < 0 else 1]
        xb = section(body, at - 0.05)[0 if side < 0 else 1]
        th = math.atan2(side * (xb - xa), 0.1)
        px = co[w > 0.5][:, 0].min() if side > 0 else co[w > 0.5][:, 0].max()
        dx, dz = co[:, 0] - px, co[:, 2] - at
        nx = px + dx * math.cos(th) - side * dz * math.sin(th)
        nz = at + side * dx * math.sin(th) + dz * math.cos(th)
        co[:, 0] += (nx - co[:, 0]) * w
        co[:, 2] += (nz - co[:, 2]) * w
        # then in until the cushion sinks a little into the head
        on = (side * (co[:, 0] - hx) > 0.05) & (co[:, 2] < top)
        gaps = [h[3] for h in (tree.ray_cast(Vector(q), Vector((-side, 0, 0)), 0.3) for q in co[on]) if h[0] is not None]
        if gaps:
            co[:, 0] -= side * (min(gaps) + 0.006) * w
    # the band's underside over the middle of the head (above the cups, not a microphone below them)
    under = co[(np.abs(co[:, 0] - hx) < 0.03) & (co[:, 2] > top)][:, 2].min()
    head = tree.ray_cast(Vector((hx, hy, 2)), Vector((0, 0, -1)), 3)[0].z
    k = (head + 0.006 - top) / (under - top)
    print('ears', round(size, 3), 'cups', round(in_l, 3), round(in_r, 3), 'head', round(x0, 3), round(x1, 3), 'band', round(top, 3), round(under, 3), round(k, 3))
    w = sm_array(top - 0.05, top + 0.02, co[:, 2])
    co[:, 2] += np.where(co[:, 2] > top - 0.05, (1 - k) * (top - co[:, 2]) * w, 0)
    o.data.vertices.foreach_set('co', co.ravel())
    o.data.update()


def perch(o, body, size, toward, sink, lean=1.0):
    """Sit a small thing on the head where a line from the head's middle in
    direction `toward` meets the surface, sunk into it by `sink` of its height,
    standing between straight up (`lean` 0) and along the surface (`lean` 1)."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    c = Vector(body_axis(body, 0.72))
    d = Vector(toward).normalized()
    hit, n, _, _ = tree.ray_cast(c + d * 2, -d, 2)
    up = Vector((0, 0, 1)).lerp(n, lean).normalized()
    o.data.transform(Matrix.Scale(size, 4))
    lo, hi = bounds([o])
    o.data.transform(Matrix.Translation((0, 0, -lo.z - sink * (hi.z - lo.z))))
    o.data.transform(Matrix.Translation(hit) @ up.to_track_quat('Z', 'Y').to_matrix().to_4x4())


def placed(o, m):
    """Move, turn and size a part as Álvaro placed it by hand on the creator
    page ("Place a part yourself"): `m` is the change he made, the 16 numbers
    the page saves (column by column, in glTF's axes, y up)."""
    G = Matrix([m[0:4], m[4:8], m[8:12], m[12:16]]).transposed()
    C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # glTF to Blender
    bpy.context.view_layer.update()
    o.matrix_world = C @ G @ C.inverted() @ o.matrix_world


def cups(o, moves, shrink=1.0, rise=0.0, hug=0.0):
    """Headphones with each cup moved by hand (`moves`: 'L' and/or 'R', the 16
    numbers the creator page saves for that cup, as for `placed`). Each cup moves
    as one piece; the band only slides, by a mix of the two cups' moves, so it
    stays a smooth arch, and bends into each cup over a short stretch above it.
    The page bends it the same way while he drags."""
    C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    D = {}
    for s in ('L', 'R'):
        m = moves.get(s)
        D[s] = C @ Matrix([m[0:4], m[4:8], m[8:12], m[12:16]]).transposed() @ C.inverted() if m else Matrix()
    bpy.context.view_layer.update()
    W = o.matrix_world
    pts = [W @ v.co for v in o.data.vertices]
    a = 0.55 * max(abs(p.x) for p in pts)
    c, r, t = {}, {}, {}
    for s, sgn in (('L', 1), ('R', -1)):
        side = [p for p in pts if sgn * p.x > a]
        c[s] = sum(side, Vector()) / len(side)
        r[s] = 0.3 * (max(p.z for p in side) - min(p.z for p in side))
        t[s] = D[s] @ c[s] - c[s]
    Wi = W.inverted()
    for v, p in zip(o.data.vertices, pts):
        s = 'L' if p.x > 0 else 'R'
        w = sm(-a, a, p.x)
        k = 1 - sm(r[s], r[s] * 1.8, (p - c[s]).length)
        q = p + t['L'] * w + t['R'] * (1 - w)
        v.co = Wi @ q.lerp(D[s] @ p, k)
    o.data.update()
    round_band(o, shrink, rise, hug)


def seg_dist(q, a, b):
    d = b - a
    u = max(0.0, min(1.0, (q - a).dot(d) / d.length_squared))
    return (a + d * u - q).length


def round_band(o, shrink, rise=0.0, hug=0.0):
    """Each cup made `shrink` times its size, about the face it presses on the
    head, and the band between them bent into a circle's arc (Álvaro,
    2026-12-19: the cups looked big, the band a boxy shape)."""
    bpy.context.view_layer.update()
    W, Wi = o.matrix_world, o.matrix_world.inverted()
    pts = [W @ v.co for v in o.data.vertices]
    a = 0.55 * max(abs(p.x) for p in pts)
    weight = [0.0] * len(pts)
    cs, rs, tops = {}, {}, {}
    for sgn in (1, -1):
        side = [i for i, p in enumerate(pts) if sgn * p.x > a]
        c = sum((pts[i] for i in side), Vector()) / len(side)
        r = 0.3 * (max(pts[i].z for i in side) - min(pts[i].z for i in side))
        pivot = c.copy()
        pivot.x = sgn * min(sgn * pts[i].x for i in side)
        cs[sgn], rs[sgn] = pivot + (c - pivot) * shrink, r * shrink
        # where the cup ends and the band's post begins: the first slice above
        # the middle that is under half as wide (across x) as the middle
        def wide(z):
            xs = [pts[i].x for i in side if z <= pts[i].z < z + 0.01]
            return max(xs) - min(xs) if len(xs) > 2 else 0.0
        z = c.z
        while z < c.z + 0.4 and wide(z) > 0.5 * wide(c.z):
            z += 0.005
        tops[sgn] = c.z + (z - c.z) * shrink
        for i, p in enumerate(pts):
            if sgn * p.x <= 0:
                continue
            k = 1 - sm(r, r * 1.8, (p - c).length)
            weight[i] = k
            pts[i] = p.lerp(pivot + (p - pivot) * shrink, k)
    # the band's middle line, seen from the front: one point per slice of angle
    # round the point between the cups. Each point of the band is then carried
    # from that line to an arch that leaves each cup straight up and is round
    # over the top, at the same share of the way along and the same distance
    # off the line, so its own detail and picture go with it
    zc = sum(cs[s].z for s in cs) / 2
    xa = sum(abs(cs[s].x) for s in cs) / 2
    za = max(tops.values())
    band = [i for i, p in enumerate(pts) if p.z > za]
    ang = lambda p: math.atan2(p.x, p.z - zc)
    lo, hi = min(ang(pts[i]) for i in band), max(ang(pts[i]) for i in band)
    bins = 60
    acc = [[Vector((0, 0)), 0] for _ in range(bins)]
    for i in band:
        e = acc[min(bins - 1, int((ang(pts[i]) - lo) / (hi - lo) * bins))]
        e[0] += Vector((pts[i].x, pts[i].z))
        e[1] += 1
    line = [e[0] / e[1] for e in acc if e[1]]
    for _ in range(12):
        line = [line[0]] + [(line[j - 1] + line[j] * 2 + line[j + 1]) / 4 for j in range(1, len(line) - 1)] + [line[-1]]
    er, el = line[0], line[-1]
    top = max(q.y for q in line)
    B = max(top - max(er.y, el.y), rise * (el.x - er.x) / 2)
    apex = max(er.y, el.y) + B

    def arch(t):  # t from 0 (right cup) to 1 (left cup)
        th = (t - 0.5) * math.pi
        e = el if th > 0 else er
        return Vector((abs(e.x) * math.sin(th), e.y + (apex - e.y) * math.cos(th)))

    def lengths(f, n):
        ps = [f(j / (n - 1)) for j in range(n)]
        acc = [0.0]
        for j in range(1, n):
            acc.append(acc[-1] + (ps[j] - ps[j - 1]).length)
        return ps, [d / acc[-1] for d in acc]

    new, ns = lengths(arch, 400)
    head = bpy.data.objects.get('body')
    if head is not None and hug:
        # a band worn on a head lies on it (Álvaro, 2026-12-19): the arch is the
        # head's own outline, seen from the front, just outside it, joined to the
        # cups by the arch above where the head is narrower
        yb = sum(pts[i].y for i in band) / len(band)
        mid = [pts[i] for i in band if abs(pts[i].x) < 0.03]
        half = (max(q.z for q in mid) - min(q.z for q in mid)) / 2
        zo = max(er.y, el.y)
        hw = head.matrix_world
        rim = [hw @ v.co for v in head.data.vertices]
        rim = [Vector((q.x, q.z - zo)) for q in rim if abs(q.y - yb) < 0.05 and q.z > zo]
        # a clean curve, not the head's own bumps (Álvaro, 2026-12-19: the path
        # was not regular, so not credible): an ellipse round the head's outline,
        # just outside it, met by a smooth bend from each cup's post
        n = 36
        out = [0.0] * n
        for q in rim:
            k = min(n - 1, int((math.atan2(q.x, q.y) + math.pi / 2) / math.pi * n))
            out[k] = max(out[k], q.length)
        env = [Vector((math.sin(th), math.cos(th))) * out[k]
               for k in range(n) if out[k] > 0 and abs(th := (k + 0.5) / n * math.pi - math.pi / 2) < math.radians(70)]
        M = np.array([[q.x ** 2, q.y ** 2] for q in env])
        u, w = np.linalg.lstsq(M, np.ones(len(env)), rcond=None)[0]
        ax, bz = 1 / math.sqrt(u) + half + hug, 1 / math.sqrt(w) + half + hug
        reach = max((q.x / (ax - half - hug)) ** 2 + (q.y / (bz - half - hug)) ** 2 for q in env)
        ax, bz = ax + (math.sqrt(reach) - 1) * (ax - half - hug), bz + (math.sqrt(reach) - 1) * (bz - half - hug)
        E = lambda th: Vector((ax * math.sin(th), zo + bz * math.cos(th)))
        dE = lambda th: Vector((ax * math.cos(th), -bz * math.sin(th)))
        th0 = math.radians(55)

        def bend(p0, th):  # from the post, straight up, into the ellipse at th
            p3, d3 = E(th), dE(th).normalized() * (1 if th < 0 else -1)
            L = (p3 - p0).length / 2.5
            p1, p2 = p0 + Vector((0, L)), p3 - d3 * L
            return lambda t: p0 * (1 - t) ** 3 + p1 * 3 * t * (1 - t) ** 2 + p2 * 3 * t * t * (1 - t) + p3 * t ** 3

        br, bl = bend(er, -th0), bend(el, th0)
        ps = [br(j / 99) for j in range(100)] + [E(-th0 + 2 * th0 * j / 199) for j in range(1, 199)] + [bl(1 - j / 99) for j in range(100)]
        new, ns = lengths(lambda t: ps[min(len(ps) - 1, int(round(t * (len(ps) - 1))))], len(ps))
        print('band hugs the head: ellipse', round(ax, 3), 'by', round(bz, 3), 'from', round(zo, 3), 'half', round(half, 3))
    old_s = [0.0]
    for j in range(1, len(line)):
        old_s.append(old_s[-1] + (line[j] - line[j - 1]).length)
    old_s = [d / old_s[-1] for d in old_s]

    def at(ps, ss, t):
        j = max(1, min(len(ps) - 1, next((k for k, v in enumerate(ss) if v >= t), len(ps) - 1)))
        u = (t - ss[j - 1]) / max(1e-9, ss[j] - ss[j - 1])
        q = ps[j - 1].lerp(ps[j], u)
        d = (ps[j] - ps[j - 1]).normalized()
        return q, Vector((d.y, -d.x))  # the side away from the head

    where = {}
    for i in band:
        q2 = Vector((pts[i].x, pts[i].z))
        j = min(range(len(line) - 1), key=lambda k: seg_dist(q2, line[k], line[k + 1]))
        seg = line[j + 1] - line[j]
        u = max(0.0, min(1.0, (q2 - line[j]).dot(seg) / seg.length_squared))
        t = old_s[j] + (old_s[j + 1] - old_s[j]) * u
        base, nrm = at(line, old_s, t)
        where[i] = (t, (q2 - base).dot(nrm))
    # the band made as even as a made thing (Álvaro, 2026-12-19: not regular,
    # not credible): each point put on one rounded cross-section, the same all
    # the way along, at its own angle round the band's middle, so Tripo's lumps
    # and wobbles don't come along; its picture goes with each point
    nb_ = 40
    def along(vals):
        acc = [[0.0, 0] for _ in range(nb_)]
        for t, v in vals:
            e = acc[min(nb_ - 1, int(t * nb_))]
            e[0] += v
            e[1] += 1
        have = [k for k in range(nb_) if acc[k][1]]
        m = [float(np.interp(k, have, [acc[h][0] / acc[h][1] for h in have])) for k in range(nb_)]
        for _ in range(8):
            m = [m[0]] + [(m[k - 1] + m[k] * 2 + m[k + 1]) / 4 for k in range(1, nb_ - 1)] + [m[-1]]
        return lambda t: float(np.interp(t * nb_ - 0.5, range(nb_), m))
    inner = [i for i in band if 0.12 < where[i][0] < 0.88]
    mo = along([(where[i][0], where[i][1]) for i in inner])
    my = along([(where[i][0], pts[i].y) for i in inner])
    sz = lambda vs: sorted(vs)[int(len(vs) * 0.97)]
    thick = sz([abs(where[i][1] - mo(where[i][0])) for i in inner])
    depth = sz([abs(pts[i].y - my(where[i][0])) for i in inner])
    for i in band:
        p = pts[i]
        t, off = where[i]
        k = sm(0.04, 0.14, min(t, 1 - t))
        a = math.atan2((off - mo(t)) / thick, (p.y - my(t)) / depth)
        c, s_ = math.cos(a), math.sin(a)
        r = (abs(c) ** 4 + abs(s_) ** 4) ** -0.25  # a rounded box
        off += (mo(t) + thick * r * s_ - off) * k
        y = p.y + (my(t) + depth * r * c - p.y) * k
        nb, nn = at(new, ns, t)
        w = sm(za, za + 0.02, p.z)
        dst = nb + nn * off
        pts[i] = Vector((p.x + (dst.x - p.x) * w, p.y + (y - p.y) * w, p.z + (dst.y - p.z) * w))
    A = (el.x - er.x) / 2
    for v, p in zip(o.data.vertices, pts):
        v.co = Wi @ p
    o.data.update()
    # the two sides made one shape: Tripo's band meets each cup a little
    # differently, and the join on the ghost's left (the right seen from the
    # front) came out bent (Álvaro, 2026-12-20); the side on the ghost's right
    # is kept and mirrored, about the middle of the head, not of the world: the
    # ghost's head is a little off to its left, and mirrored about the world's
    # middle that cup sank into it (Álvaro, the same day)
    hx = sum(section(head, zc)[:2]) / 2 if head is not None else 0.0
    o.data.transform(Matrix.Translation((-hx, 0, 0)) @ W)
    o.matrix_world = Matrix()
    b = bmesh.new()
    b.from_mesh(o.data)
    geom = b.verts[:] + b.edges[:] + b.faces[:]
    bmesh.ops.bisect_plane(b, geom=geom, plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_outer=True)
    bmesh.ops.mirror(b, geom=b.verts[:] + b.edges[:] + b.faces[:], matrix=Matrix(), axis='X', merge_dist=1e-5)
    b.to_mesh(o.data)
    b.free()
    o.data.transform(Matrix.Translation((hx, 0, 0)))
    o.data.update()
    print('mirrored about the head\'s middle, x', round(hx, 4))
    print('band', 'leaves the cups at', round(za, 3), 'arch', round(A, 3), 'wide', round(B, 3), 'tall')


def fit_armholes(p, g, width, snug, contact, nbin=72, cell=0.01):
    """Tripo's armhole, cut high for a person's arm, moved and shrunk onto the
    ghost's (Álvaro, 2026-12-21: «the shoulder is open, it should be closed, and
    the hole should be more into the arm»). On the body's surface unrolled (arc
    length round the axis, and height): the hole is the largest patch the cloth
    encloses near the arm; the cloth within `width` of its edge is drawn so the edge
    lands `snug` outside the arm's footprint (where the arm is within `contact`
    of the skin: its root and the length that lies along the body), and cloth
    that lay over the arm is pushed off it. Each point keeps its distance from
    the skin. Hole and arm are measured from one middle inside both, so each ray
    from it is a plain stretch or squeeze and the cloth never folds over itself."""
    from mathutils.bvhtree import BVHTree
    from collections import deque
    body = g['body']
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    cx, cy, _ = body_axis(body, 0.45)

    def skin(t, z):
        d = Vector((math.cos(t), math.sin(t), 0))
        hit = tree.ray_cast(Vector((cx, cy, z)) + d * 2, -d, 2)
        return 2 - hit[3] if hit[0] is not None else None

    M, Mi = p.matrix_world, p.matrix_world.inverted()
    co = np.array([(M @ v.co)[:] for v in p.data.vertices])
    th = np.arctan2(co[:, 1] - cy, co[:, 0] - cx)
    r = np.hypot(co[:, 0] - cx, co[:, 1] - cy)
    r0 = float(np.median(r))
    ang = lambda V: (np.arctan2(V[:, 1], V[:, 0]) + np.pi) / (2 * np.pi) * nbin
    moved = 0
    for side in ('arm_L', 'arm_R'):
        arm = g[side]
        ac = np.array([(arm.matrix_world @ v.co)[:] for v in arm.data.vertices])
        ath = np.arctan2(ac[:, 1] - cy, ac[:, 0] - cx)
        ar = np.hypot(ac[:, 0] - cx, ac[:, 1] - cy)
        sk = np.array([skin(t, z) or np.nan for t, z in zip(ath, ac[:, 2])])
        foot = np.abs(ar - sk) < contact
        if foot.sum() < 10:
            continue
        t0 = math.atan2(np.sin(ath[foot]).mean(), np.cos(ath[foot]).mean())
        unroll = lambda t, z: np.stack([((t - t0 + np.pi) % (2 * np.pi) - np.pi) * r0, z], 1)
        F = unroll(ath[foot], ac[foot, 2])
        c = F.mean(0)
        P = unroll(th, co[:, 2])
        # the hole: empty cells of a grid round the arm that the cloth encloses
        n = int(0.6 / cell)
        lo = c - 0.3
        ij = np.floor((P - lo) / cell).astype(int)
        inwin = (ij >= 0).all(1) & (ij < n).all(1)
        full = np.zeros((n, n), bool)
        full[ij[inwin, 0], ij[inwin, 1]] = True
        full = full | np.roll(full, 1, 0) | np.roll(full, -1, 0) | np.roll(full, 1, 1) | np.roll(full, -1, 1)
        seen = np.zeros_like(full)
        best = None
        for i0 in range(n):
            for j0 in range(n):
                if full[i0, j0] or seen[i0, j0]:
                    continue
                comp, edge, q = [], False, deque([(i0, j0)])
                seen[i0, j0] = True
                while q:
                    i, j = q.popleft()
                    comp.append((i, j))
                    edge |= i in (0, n - 1) or j in (0, n - 1)
                    for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                        if 0 <= a < n and 0 <= b < n and not full[a, b] and not seen[a, b]:
                            seen[a, b] = True
                            q.append((a, b))
                # the largest enclosed one: the rest are gaps between the cloth's points
                if not edge and (best is None or len(comp) > best[2]):
                    best = (lo + (np.array(comp) + 0.5) * cell, lo + (np.array(comp).mean(0) + 0.5) * cell, len(comp))
        if best is None:
            print('fit armholes: no hole near', side)
            continue
        h = best[1]
        # One middle for the hole and the arm both, inside each: the point of the
        # hole nearest the arm's middle that is clear of the cloth. Measured from
        # two middles (the hole's and the arm's, which sits at the hole's lower
        # edge), the cloth under the hole was pushed down over itself in pleats
        # that showed as spikes round the arm (Álvaro, 2026-12-21: «a few spikes
        # next to the arms … more straight and smooth»).
        cells = best[0]
        near = np.hypot(*(P - h).T) < 0.3
        clear = np.array([np.hypot(*(P[near] - q).T).min() for q in cells])
        ok = clear >= min(0.02, clear.max() * 0.5)
        o_ = cells[ok][np.argmin(np.hypot(*(cells[ok] - c).T))]
        C = P - o_
        d = np.hypot(C[:, 0], C[:, 1])
        bins = ang(C).astype(int) % nbin
        near = d < 0.3
        rh = np.full(nbin, np.inf)
        np.minimum.at(rh, bins[near], d[near])
        ro = np.zeros(nbin)   # the cloth's far edge (the waistcoat's top, above the hole)
        np.maximum.at(ro, bins[near], d[near])
        # the footprint's reach from that middle, in each direction
        Fc = F - o_
        ra = np.zeros(nbin)
        np.maximum.at(ra, ang(Fc).astype(int) % nbin, np.hypot(Fc[:, 0], Fc[:, 1]))
        for _ in range(3):   # neighbours agree, so the edge stays smooth
            ra = np.maximum(ra, (np.roll(ra, 1) + np.roll(ra, -1)) / 2)
            rh = np.minimum(rh, np.maximum(np.roll(rh, 1), np.roll(rh, -1)))
        for k in range(6):   # the arm's edge smoothed more: it is the line people see
            ra = (np.roll(ra, 1) + 2 * ra + np.roll(ra, -1)) / 4
            if k < 2:
                rh = (np.roll(rh, 1) + 2 * rh + np.roll(rh, -1)) / 4
        ra += snug
        # the band the edge moves through is wide enough that the cloth in it is
        # squeezed to no less than 0.4 of its width, never folded, and stretched
        # to no more than 1.6, so the rim's own bumps aren't drawn out into teeth
        wb = np.maximum(width, np.abs(ra - rh) / 0.6)
        # where the hole closes in toward the arm, the band ends at the cloth's
        # far edge at the latest: the strip over the shoulder is stretched down
        # to the arm and the waistcoat's top edge stays straight (pulled down
        # with it, it rose in a horn where the band ended)
        ro = np.minimum(ro, np.minimum(np.roll(ro, 1), np.roll(ro, -1)))
        wb = np.where(ra < rh, np.minimum(wb, np.maximum(ro - rh, 1e-3)), wb)
        # read between bins, not bin by bin: a step from one bin to the next
        # would fray the edge into teeth
        f = ang(C) - 0.5
        i0 = np.floor(f).astype(int)
        f -= i0
        i0, i1 = i0 % nbin, (i0 + 1) % nbin
        Rh = (1 - f) * rh[i0] + f * rh[i1]
        Ra = (1 - f) * ra[i0] + f * ra[i1]
        Wb = (1 - f) * wb[i0] + f * wb[i1]
        # along each ray from the middle, the cloth from the hole's edge out to
        # the band's end is laid evenly from the arm's edge out to the same end
        w = np.isfinite(Rh) & (d < Rh + Wb)
        u = C / np.maximum(d, 1e-9)[:, None]
        # Tripo's rim (the cloth's thickness, and its own small waves) is laid
        # on the arm's edge as one smooth line
        e = 0.008
        nd = Ra + np.maximum(d - Rh - e, 0) * (Rh + Wb - Ra) / (Wb - e)
        U = np.where(w[:, None], o_ + u * nd[:, None], P)
        nth = t0 + U[:, 0] / r0
        for i in np.where(w)[0]:
            s1, s2 = skin(th[i], co[i, 2]), skin(nth[i], U[i, 1])
            if s1 is None or s2 is None:
                continue
            rr = s2 + r[i] - s1
            co[i] = (cx + rr * math.cos(nth[i]), cy + rr * math.sin(nth[i]), U[i, 1])
            th[i], r[i] = nth[i], rr
            moved += 1
        print('fit armholes', side, 'hole', best[2], 'cells at', np.round(h - c, 3), 'from the arm, middle', np.round(o_ - c, 3))
    for v, q in zip(p.data.vertices, co):
        v.co = Mi @ Vector(q)
    p.data.update()
    return moved


def armholes(p, g, o):
    """Holes where the arms come out of a wrap with no sleeves (a waistcoat), cut
    to the arm (Álvaro, 2026-12-21: «a bit weird how the arms go through it»;
    then «the shoulder is open, it should be closed, and the hole should be more
    into the arm»). `o` is the gap (a number), or {'fit': …, 'cut': …, 'snug':
    …, 'reach': …}: only faces inside an arm or within `cut` of it are dropped, so the cloth
    over the shoulder stays; then the hole's edge is pulled onto the arm, `snug`
    off its surface, each edge point within `reach` of it, so the opening fits
    the arm with no gap. With a number, faces within it of an arm are dropped
    and the edge stays where it is cut. `fit` first closes Tripo's armhole, cut
    for a person's arm, round the ghost's (fit_armholes); with `fit` and no
    `cut`, nothing is cut: the cloth left inside the arm is hidden by it."""
    from mathutils.bvhtree import BVHTree
    o = o if isinstance(o, dict) else {'cut': o}
    cut, snug, reach = o.get('cut'), o.get('snug'), o.get('reach', 0.03)
    if 'fit' in o:
        moved = fit_armholes(p, g, o['fit'], o.get('snug', 0.004), o.get('contact', 0.03))
        if cut is None:   # Tripo's own rim, moved: smooth, where a cut is ragged once baked
            return 0, moved
    dg = bpy.context.evaluated_depsgraph_get()
    trees = [BVHTree.FromObject(g[a], dg) for a in ('arm_L', 'arm_R')]
    mats = [g[a].matrix_world for a in ('arm_L', 'arm_R')]
    inv = [m.inverted() for m in mats]
    M, Mi = p.matrix_world, p.matrix_world.inverted()

    def nearest(c):
        """(arm's nearest point in the world, its normal in the world, distance, inside) of the nearest arm."""
        best = None
        for t, m, mi in zip(trees, mats, inv):
            q = mi @ c
            hit = t.find_nearest(q)
            if hit[0] is None:
                continue
            w = m @ hit[0]
            n = (m.to_3x3() @ hit[1]).normalized()
            d = (c - w).length
            # inside only near the arm: farther off, the arm's nearest face can
            # point away from a point on the back and call it inside
            inside = d < 0.04 and (c - w).dot(n) < 0
            if best is None or d < best[2]:
                best = (w, n, d, inside)
        return best

    b = bmesh.new()
    b.from_mesh(p.data)
    gone = []
    for f in b.faces:
        hit = nearest(M @ f.calc_center_median())
        if hit and (hit[3] or hit[2] < cut):
            gone.append(f)
    bmesh.ops.delete(b, geom=gone, context='FACES')
    moved = 0
    if snug is not None:
        edge = {v for e in b.edges if e.is_boundary for v in e.verts}
        for v in edge:
            c = M @ v.co
            hit = nearest(c)
            if hit and (hit[3] or hit[2] < reach):
                v.co = Mi @ (hit[0] + hit[1] * snug)
                moved += 1
    b.to_mesh(p.data)
    b.free()
    return len(gone), moved


def despike(p, body, rise, rounds=10):
    """Points that stand off the body more than `rise` beyond their neighbours,
    on the same side of the cloth, settled back to their neighbours' distance:
    Tripo's waistcoat had sharp points beside and behind the arms (Álvaro,
    2026-12-21: «a few spikes next to the arms … more straight and smooth»)."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    Mb, Mbi = body.matrix_world, body.matrix_world.inverted()
    M, Mi = p.matrix_world, p.matrix_world.inverted()
    E = np.array([e.vertices[:] for e in p.data.edges])
    settled = set()
    for _ in range(rounds):
        co = [M @ v.co for v in p.data.vertices]
        sk = [Mb @ tree.find_nearest(Mbi @ c)[0] for c in co]
        off = np.array([(c - s).length for c, s in zip(co, sk)])
        nrm = np.array([(M.to_3x3() @ v.normal)[:] for v in p.data.vertices])
        away = np.array([(c - s)[:] for c, s in zip(co, sk)])
        out = (nrm * away).sum(1) > 0
        same = E[out[E[:, 0]] == out[E[:, 1]]]
        nb = [[] for _ in co]
        for i, j in same:
            nb[i].append(j)
            nb[j].append(i)
        n = 0
        for i, js in enumerate(nb):
            if len(js) < 3:
                continue
            m = float(np.median(off[js]))
            if off[i] - m > rise and off[i] > 1e-6:
                p.data.vertices[i].co = Mi @ (sk[i] + (co[i] - sk[i]) * (m / off[i]))
                settled.add(i)
                n += 1
        p.data.update()
        if not n:
            break
    return len(settled)


def split_sleeves(p, g, lim):
    """Sleeves (|x| > lim) as their own parts, hanging from the arms."""
    for arm, side in (('arm_L', 1), ('arm_R', -1)):
        s = p.copy()
        s.data = p.data.copy()
        bpy.context.scene.collection.objects.link(s)
        b = bmesh.new()
        b.from_mesh(s.data)
        bmesh.ops.delete(b, geom=[f for f in b.faces if side * f.calc_center_median().x <= lim], context='FACES')
        b.to_mesh(s.data)
        b.free()
        s.name = p.name + '-sleeve_' + arm[-1]
        s.parent = g[arm]
        s.matrix_parent_inverse = g[arm].matrix_world.inverted()
    b = bmesh.new()
    b.from_mesh(p.data)
    bmesh.ops.delete(b, geom=[f for f in b.faces if abs(f.calc_center_median().x) > lim], context='FACES')
    b.to_mesh(p.data)
    b.free()


def cut_sleeves(p, lim):
    """Cut a coat's sleeves off along the planes |x| = lim (in the coat's own
    frame as Tripo made it, before `wear`: fitted with them, `wear` took the
    sleeves' span for the coat's width and squeezed it), and close the coat's
    side where each was: Tripo's armhole sat behind and above the ghost's arm,
    and moved onto it (`fit_armholes`) it left a ragged hole round the arm. The
    arm passes through the closed side, inside its sleeve."""
    b = bmesh.new()
    b.from_mesh(p.data)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-6)
    for side in (1, -1):
        bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], dist=1e-6,
                               plane_co=(side * lim, 0, 0), plane_no=(side, 0, 0), clear_outer=True)
    rim = [e for e in b.edges if e.is_boundary and all(abs(abs(v.co.x) - lim) < 1e-4 for v in e.verts)]
    made = bmesh.ops.holes_fill(b, edges=rim, sides=0)['faces']
    # each patch made of many small faces, so it bends with the coat when hugged (one
    # big face creased into glassy facets), in the coat's colour (its corners took
    # whatever the picture had there)
    fan = bmesh.ops.poke(b, faces=made)['faces']
    bmesh.ops.subdivide_edges(b, edges=list({e for f in fan for e in f.edges}), cuts=2, use_grid_fill=True)
    flat = [f for f in b.faces if all(abs(abs(v.co.x) - lim) < 1e-4 for v in f.verts)]
    bmesh.ops.triangulate(b, faces=flat)
    flat = [f for f in b.faces if all(abs(abs(v.co.x) - lim) < 1e-4 for v in f.verts)]
    uv = b.loops.layers.uv.active
    if uv:
        look = coat_look(b, uv)
        for f in flat:
            for l in f.loops:
                l[uv].uv = look
    b.verts.index_update()
    closed = sorted({v.index for f in flat for v in f.verts})
    b.to_mesh(p.data)
    b.free()
    # remembered for `lay_closed`, after the coat is hugged
    p.vertex_groups.new(name='closed').add(closed, 1.0, 'REPLACE')
    print('sleeves cut at', lim, 'sides closed with', len(flat), 'faces')


def lay_closed(p, body, gap, reach=0.07):
    """Lay a coat's closed sides (`cut_sleeves`) on the body, `gap` off it, and
    the cloth round them within `reach` part of the way, less the farther it
    is: hugged, each side kept the depth of the sleeve's root it replaced and
    stood out behind the arm like a fin, and laid on alone it left the folds
    of Tripo's shoulder seam standing round it in a ragged step."""
    from mathutils.bvhtree import BVHTree
    from mathutils.kdtree import KDTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    vg = p.vertex_groups.get('closed')
    if vg is None:
        return 0
    mine = [v.index for v in p.data.vertices if any(e.group == vg.index for e in v.groups)]
    kd = KDTree(len(mine))
    for i in mine:
        kd.insert(p.data.vertices[i].co, i)
    kd.balance()
    n = 0
    for v in p.data.vertices:
        _, _, d = kd.find(v.co)
        if d >= reach:
            continue
        w = 1 - sm(0.0, reach, d)
        loc, nrm, _, _ = tree.find_nearest(v.co)
        off = (v.co - loc).dot(nrm)
        # the cloth keeps a thickness: its outer face (looking away from the body) stays
        # `gap` outside the inner, or the two met and flickered through each other
        floor = gap + (gap if v.normal.dot(nrm) > 0 else 0.0)
        v.co = loc + nrm * (floor + max(off - floor, 0) * (1 - w))
        n += 1
    p.vertex_groups.remove(vg)
    p.data.update()
    return n


def coat_look(b, uv):
    """The picture's spot under the middle of a coat's back: its plain colour,
    for faces made anew (a closed side, a sleeve)."""
    b.verts.ensure_lookup_table()
    co = np.array([v.co[:] for v in b.verts])
    zmid = (co[:, 2].min() + co[:, 2].max()) / 2
    back = int(np.argmax(co[:, 1] - 2 * np.abs(co[:, 0]) - 2 * np.abs(co[:, 2] - zmid)))
    loop = b.verts[back].link_loops[0]
    return loop[uv].uv.copy()


def shell_sleeves(p, g, gap=0.01, reach=0.75, thick=0.008):
    """Sleeves made from the arms themselves (`shell_sleeves`): each arm's
    surface from the shoulder to `reach` of the way to the hand, moved `gap`
    out and `thick` thick, so the hand comes out of a clean cuff. Tripo's sleeves, turned and wrapped onto the arms (round
    13's tries), crumpled into points behind the arm where it meets the
    body. The colour is the coat's at the middle of its back. Each hangs from
    its arm, as a jacket's sleeves do."""
    b = bmesh.new()
    b.from_mesh(p.data)
    uv = b.loops.layers.uv.active
    look = coat_look(b, uv)
    b.faces.ensure_lookup_table()
    mat = b.faces[0].material_index if b.faces else 0
    b.free()
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(g['body'], bpy.context.evaluated_depsgraph_get())
    for arm in ('arm_L', 'arm_R'):
        am = g[arm]
        pivot = am.matrix_world.translation.copy()
        tip = am.matrix_world @ Vector(am['hand'])
        ax = tip - pivot
        s = bpy.data.objects.new(p.name + '-sleeve_' + arm[-1], am.data.copy())
        bpy.context.scene.collection.objects.link(s)
        s.data.transform(am.matrix_world)
        s.data.materials.clear()
        for m in p.data.materials:
            s.data.materials.append(m)
        b = bmesh.new()
        b.from_mesh(s.data)
        bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-6)
        # the stretch of the arm the sleeve covers, cut clean across at the cuff
        bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], dist=1e-6,
                               plane_co=pivot + ax * reach, plane_no=ax.normalized(), clear_outer=True)
        b.normal_update()
        for v in b.verts:
            v.co += v.normal * (gap + thick)
        # what lies deep in the body goes: the arm's capped root, which stood out
        # behind the shoulder in glassy facets; the sleeve's edge stays hidden in the body
        bmesh.ops.delete(b, geom=[f for f in b.faces if (lambda c, h: (c - h[0]).dot(h[1]) < -0.01)(
            f.calc_center_median(), tree.find_nearest(f.calc_center_median()))], context='FACES')
        uvl = b.loops.layers.uv.active or b.loops.layers.uv.new('UVMap')
        for f in b.faces:
            f.material_index = mat
            f.smooth = True
            for l in f.loops:
                l[uvl].uv = look
        b.to_mesh(s.data)
        b.free()
        bpy.context.view_layer.objects.active = s
        t = s.modifiers.new('thick', 'SOLIDIFY')
        t.thickness, t.offset, t.use_rim = thick, -1.0, True
        with bpy.context.temp_override(object=s):
            bpy.ops.object.modifier_apply(modifier='thick')
        s.parent = am
        s.matrix_parent_inverse = am.matrix_world.inverted()
    print('shell sleeves', p.name, 'reach', reach)


def surface_y(body, x, z):
    """The front of the body at (x, z): the smallest y there."""
    a = np.array([v.co[:] for v in body.data.vertices])
    m = (np.abs(a[:, 0] - x) < 0.02) & (np.abs(a[:, 2] - z) < 0.02)
    return a[m, 1].min()


def label(p, text, u, v, height, color, weight=1.0):
    """Straight text on the front of object `p`: u, v place its centre across the
    front (0..1, left to right and bottom to top), `height` is the letters' size
    in the object's own units. Tripo paints letters crooked; these are real."""
    lo, hi = bounds([p]) if p.parent is None and p.matrix_world == Matrix() else local_bounds(p)
    x = lo.x + u * (hi.x - lo.x)
    z = lo.z + v * (hi.z - lo.z)
    ok, loc, n, _ = p.ray_cast(Vector((x, lo.y - 1, z)), Vector((0, 1, 0)))
    y = (loc.y if ok else lo.y) - 0.004
    cu = bpy.data.curves.new('label', 'FONT')
    cu.body = text
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    cu.size = height
    cu.extrude = 0.002
    t = bpy.data.objects.new('label-' + text, cu)
    bpy.context.scene.collection.objects.link(t)
    t.rotation_euler = (math.pi / 2, 0, 0)
    t.location = (x, y, z)
    m = bpy.data.materials.new('ink')
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Roughness'].default_value = 0.6
    cu.materials.append(m)
    bpy.context.view_layer.update()
    with bpy.context.temp_override(active_object=t, selected_editable_objects=[t], object=t):
        bpy.ops.object.convert(target='MESH')
    t = bpy.context.scene.objects[t.name]
    t.parent = p
    t.matrix_parent_inverse = Matrix()
    return t


def local_bounds(o):
    a = np.array([v.co[:] for v in o.data.vertices])
    return Vector(a.min(0)), Vector(a.max(0))


def build(src, name):
    spec = AGENTS[name]
    reset()
    g = load_ghost(src)
    body = g['body']
    poses = {}
    for (n, side), (r, f) in zip((('arm_L', 1), ('arm_R', -1)), spec['arms']):
        R = arm_rotation(side, r, f)
        g[n].rotation_mode = 'QUATERNION'
        g[n].rotation_quaternion = R.to_quaternion()
        poses[n] = R
    bpy.context.view_layer.update()
    for kind, pname, o in spec['props']:
        if ONLY and pname not in ONLY:
            continue
        p = load_prop(src, pname)
        # `pieces`: parts of a cap placed on their own (a pigtail's bunches, hanging at
        # the sides), cut off as Tripo made it, before `trim` cuts or sizes the rest
        pieces = split_pieces(p, [pc['box'] for pc in o['pieces']]) if 'pieces' in o else []
        frame = trim(p, o)
        if 'recolour' in o:
            recolour(p, o['recolour'])
        labels = o.get('labels', [])
        if kind == 'wear':
            if 'sleeveless' in o:
                # Sleeves would hang where the arms are not: cut them off, the
                # arms come out of the armholes.
                lim = o['sleeveless']
                b = bmesh.new()
                b.from_mesh(p.data)
                bmesh.ops.delete(b, geom=[f for f in b.faces if abs(f.calc_center_median().x) > lim], context='FACES')
                b.to_mesh(p.data)
                b.free()
            if 'turn' in o:
                p.data.transform(Euler([math.radians(x) for x in o['turn']]).to_matrix().to_4x4())
            if 'shell_sleeves' in o:
                cut_sleeves(p, o['shell_sleeves'][0])
            wear(p, body, o['top'], o['fit'], o.get('sz', 1.0), o.get('ring', 0.18), o.get('height'))
            if o.get('front'):
                # `front`: a flat thing worn on the front only (an apron's bib), moved from
                # the body's middle to its front: hugged from the middle, its back face
                # would wrap round the back
                a = np.array([v.co[:] for v in p.data.vertices])
                p.data.transform(Matrix.Translation((0, section(body, o['top'] - 0.1)[2] - a[:, 1].max(), 0)))
            bpy.context.view_layer.update()
            if 'shell_sleeves' in o:   # Tripo's sleeves are gone: new ones are made from the arms
                shell_sleeves(p, g, *o['shell_sleeves'][1:])
            if 'hug' in o:
                # a tie hanging below the collar is not wrapped: `drape` hangs it
                below = o['top'] - 0.07
                if 'tie' in o:
                    untie(p, body, below, o.get('tie_len', 1.0))
                cy = body_axis(body, below)[1]
                keep = (lambda c: 1 - sm_array(below, below - 0.04, c[:, 2]) * (c[:, 1] < cy)) if 'tie' in o else 1.0
                hug(p, body, body_axis(body, 0.5), (0, 0, 1), gap=o['hug'], smooth=o.get('smooth', 2), keep=keep,
                    depth=o.get('depth', 1.0))
                if o.get('hem') == 'lift':
                    print('lifted', pname, lift(p, body, o['hug']))
                elif o.get('hem'):
                    # a smoothed wrap reaching the ghost's hem rides over its
                    # bumps, which then poke through it (Álvaro, 2026-12-18);
                    # higher up, pushing points one by one roughs the shoulders
                    print('pushed', pname, push_out(p, body, o['hug'], lambda q: q.z > HEM))
                if 'shell_sleeves' in o:
                    print('closed sides laid on', pname, lay_closed(p, body, o['hug']))
                if 'push' in o:
                    # `push`: a plump thing (a travel pillow) hugged by its inner face per
                    # bin still dipped into the body between bins: every point pushed out
                    print('pushed', pname, push_out(p, body, o['push']))
                if 'tie' in o:
                    drape(p, body, below, o['hug'], o['tie'])
                if 'sleeves' in o:
                    split_sleeves(p, g, o['sleeves'])
                if 'armholes' in o:
                    print('armholes', pname, *armholes(p, g, o['armholes']))
                if 'despike' in o:
                    print('despiked', pname, despike(p, body, o['despike']))
                if 'cut_out' in o:
                    print('cut out', pname, cut_out(p))
                if 'neck_strap' in o:
                    neck_strap(p, body, o['neck_strap'])
            else:
                print('pushed', pname, push_out(p, body))
        elif kind == 'beads':
            beads(p, body, o['count'], o['front'], o['back'], o.get('gap', 0.003), o.get('made', 16))
        elif kind == 'perch':
            perch(p, body, o['size'], o['toward'], o['sink'], o.get('lean', 1.0))
        elif kind == 'lanyard':
            lanyard(p, body, o['size'], o['card'], o['ring'], os.path.join(src, 'badge-look'))
        elif kind == 'cap':
            placed_as = cap(p, body, o['size'], o['at'], o['bottom'], o['turn'], o['spin'], o.get('hug_to', 0.45), o.get('squash', 1.0), o.get('rest'), o.get('centre'), o.get('shell'))
            for q, pc in zip(pieces, o.get('pieces', [])):
                if pc.get('stay'):
                    stay_piece(q, body, placed_as @ frame, pc.get('out', 0.0), pc.get('size', 1.0))
                else:
                    place_piece(q, body, o['size'] * pc.get('size', 1.0), pc['z'], pc['toward'], pc['hang'], pc.get('out', 0.0))
            if pieces:
                with bpy.context.temp_override(active_object=p, selected_editable_objects=[p] + pieces):
                    bpy.ops.object.join()
        elif kind == 'ears':
            ears(p, body, o['size'], o['at'], o.get('cup_min', 0.0))
        elif kind == 'put':
            p.data.transform(Euler([math.radians(x) for x in o['turn']]).to_matrix().to_4x4() @ Matrix.Scale(o['size'], 4))
            x, y, z = o['at']
            if y is None and o.get('back'):
                # `back`: on the back (a backpack), its front against the body
                lo, hi = bounds([p])
                a = np.array([v.co[:] for v in body.data.vertices])
                m = (np.abs(a[:, 0] - x) < 0.02) & (np.abs(a[:, 2] - z) < 0.02)
                y = a[m, 1].max() + (hi.y - lo.y) / 2 + o.get('gap', 0.006)
            elif y is None:
                lo, hi = bounds([p])
                # `gap`: a thing hanging on a strap stands off the chest, clear
                # of a waistcoat buttoned under it
                y = surface_y(body, x, z) - (hi.y - lo.y) / 2 + (-o['gap'] if 'gap' in o else 0.01)
            p.location = (x, y, z)
            bpy.context.view_layer.update()
            print('pushed', pname, push_out(p, body, o.get('gap', 0.006)))
            if 'straps' in o:
                pack_straps(p, body, *o['straps'])
            if 'strap' in o:
                hang(p, body, o['strap'], os.path.join(src, 'badge-look'), o.get('strap_width', 0.024), o.get('lug', 0.0), o.get('strap_reach', 0.3), o.get('strap_own', False))
            for lb in labels:
                label(p, *lb)
        else:  # hold: centre at the posed hand plus `at`, then hang it from the arm
            arm = g[o['arm']]
            hand = arm.matrix_world @ Vector(arm['hand'])
            W = (Matrix.Translation(hand + Vector(o['at'])) @
                 Euler([math.radians(x) for x in o['turn']]).to_matrix().to_4x4() @
                 Matrix.Scale(o['size'], 4))
            for lb in labels:
                label(p, *lb)
            p.parent = arm
            p.matrix_world = W
        if 'place' in o:
            placed(p, o['place'])
        if 'cups' in o:
            cups(p, o['cups'], o.get('shrink', 1.0), o.get('rise', 0.0), o.get('band_gap', 0.0))
        if 'as' in o:   # one of several tries of the same part, e.g. bun--b
            for q in [p] + [c for c in bpy.context.scene.objects if c.name.startswith(pname + '-sleeve')]:
                q.name = q.name.replace(pname, o['as'], 1)
    return g


def export(name):
    """design/tripo/agents/<name>.glb: body, arm_L and arm_R (each holding its
    objects), textures at most TEX px, geometry Draco-compressed."""
    for img in bpy.data.images:
        if img.size[0] > TEX:
            img.scale(TEX, TEX * img.size[1] // img.size[0])
            img.pack()
    for o in list(bpy.context.scene.objects):
        if o.type not in ('MESH',):
            bpy.data.objects.remove(o)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_image_format='JPEG',
                              export_jpeg_quality=85, export_apply=True,
                              # a fine copy to bake from keeps exact points (ASSEMBLE_DRACO=0):
                              # Draco's rounding scratches a baked relief
                              export_draco_mesh_compression_enable=os.environ.get('ASSEMBLE_DRACO', '1') != '0',
                              export_draco_mesh_compression_level=7,
                              export_draco_position_quantization=14,
                              export_draco_normal_quantization=10,
                              export_draco_texcoord_quantization=12)
    print('wrote', name, os.path.getsize(path) // 1024, 'KB')


def arm_rotation(side, raise_, forward):
    """Lift the arm out and up by `raise_` degrees, then swing it forward."""
    return (Matrix.Rotation(math.radians(-forward), 4, 'X') @
            Matrix.Rotation(math.radians(-side * raise_), 4, 'Y'))


def render(objs, path, size=1.15, centre=(0, 0, 0.5), res=600, az=20):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = sc.render.resolution_y = res
    if not sc.world:
        sc.world = bpy.data.worlds.new('w')
        sc.world.use_nodes = True
        sc.world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
    cam = bpy.data.objects.get('cam') or bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = size
    t = Vector(centre)
    d = Vector((math.sin(math.radians(az)), -math.cos(math.radians(az)), 0.12))
    cam.location = t + d * 4
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_end = 20
    sc.camera = cam
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def props_sheet(src, args):
    """Every object squared up, from the front, to set FIX."""
    os.makedirs(os.path.join(OUT, 'renders'), exist_ok=True)
    names = args[2].split(',') if len(args) > 2 else sorted(SQUARE | {'bun', 'beret', 'scarf', 'collar-tie', 'jacket', 'headphones', 'clapperboard', 'pocket'})
    for n in names:
        reset()
        o = load_prop(src, n, 20000)
        render([o], os.path.join(OUT, 'renders', 'prop-' + n + '.png'), size=1.2, centre=(0, 0, 0), res=300, az=0)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:]
    src = args[0]
    if len(args) > 1 and args[1] == 'props':
        props_sheet(src, args)
    elif len(args) == 1 or args[1] not in ('try', 'arms'):
        os.makedirs(os.path.join(OUT, 'renders'), exist_ok=True)
        names = args[1].split(',') if len(args) > 1 else list(AGENTS)
        for name in names:
            build(src, name)
            objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
            render(objs, os.path.join(OUT, 'renders', f'{name}.png'), res=600, az=20)
            export(name)
    elif len(args) > 1 and args[1] == 'try':
        os.makedirs(os.path.join(OUT, 'renders'), exist_ok=True)
        for name in args[2].split(','):
            g = build(src, name)
            objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
            for az in (0, 35):
                render(objs, os.path.join(OUT, 'renders', f'{name}-{az}.png'), res=500, az=az)
    elif len(args) > 1 and args[1] == 'arms':
        # The arms at a few poses, to check the shoulders.
        os.makedirs(os.path.join(OUT, 'renders'), exist_ok=True)
        for i, (r, f) in enumerate([(0, 0), (60, 0), (100, 30), (30, 60)]):
            reset()
            g = load_ghost(src)
            for n, side in (('arm_L', 1), ('arm_R', -1)):
                g[n].matrix_world = Matrix.Translation(g[n].location) @ arm_rotation(side, r, f)
            render(list(g.values()), os.path.join(OUT, 'renders', f'arms-{i}.png'), res=400)
