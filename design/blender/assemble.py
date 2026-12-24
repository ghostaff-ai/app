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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # shell.py and normalise.py, beside it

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
    # its handle out to the side, seen in profile from the front (on the viewer's
    # right): at 90 it pointed forward and to the left (Álvaro, 2026-12-22)
    'coffee-mug': (0, 0, 209),
    # Tripo's bulb leans 17-21 degrees to one side and a little back: upright on
    # its axis (Álvaro, 2026-12-22: «the lightbulb is tilted, should be straight»)
    'lightbulb': (2, -20, 0),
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
            # page (2026-12-19); in the other hairstyles' colour (`colour_like`; Álvaro, 2026-12-23)
            ('perch', 'bun', {'size': 0.19, 'toward': (0.35, 0.45, 0.85), 'sink': 0.3, 'placed_tilted': True,
                              'place': [0.79301, 0.56461, 0.22881, 0, -0.56273, 0.53499, 0.63017, 0, 0.2334, -0.62849, 0.74198, 0, 0.53739, 0.34012, -0.58898, 1],
                              'colour_like': 'hair-bob'}),
            # drooping to one side, its band hugging the crown above the eyes
            ('cap', 'beret', {'size': 0.5, 'at': (0.011, 0.04), 'bottom': 0.80, 'turn': (0, -8, 0), 'spin': 90}),
            # each cup then placed by hand by Álvaro on the creator page (2026-12-19;
            # he moved the one on the ghost's left); the band follows (`cups`)
            ('ears', 'headphones', {'size': 0.55, 'at': 0.70, 'shrink': 0.85, 'band_gap': 0.006, 'placed_tilted': True, 'cups': {'L': [0.95300, 0.30291, -0.00572, 0, -0.30296, 0.95270, -0.02385, 0, -0.00177, 0.02446, 0.99970, 0, 0.19093, -0.02400, 0.01923, 1],
                # Álvaro placed the left cup; the right is its mirror (2026-12-19)
                'R': [0.95300, -0.30291, 0.00572, 0, 0.30296, 0.95270, -0.02385, 0, 0.00177, 0.02446, 0.99970, 0, -0.19093, -0.02400, 0.01923, 1]}}),
            ('wear', 'collar-tie', {'top': 0.6, 'fit': 1.0, 'sz': 0.6, 'hug': 0.006, 'smooth': 8, 'tie': 'drape', 'tie_len': 1.25}),
            ('wear', 'scarf', {'top': 0.6, 'fit': 1.0, 'sz': 0.8, 'ring': 0.4, 'hug': 0.006, 'smooth': 8}),
            # smoothed whole (which hides Tripo's zip, a jagged fringe down its opening), pushed back
            # out of the body and in one colour: Tripo's picture had patches of other shades on its
            # faces (Álvaro, 2026-12-24: «THE JACKET HAS SOME noise too, its not too smooth»)
            ('wear', 'jacket', {'top': 0.62, 'fit': 1.08, 'sz': 1.0, 'ring': 0.3, 'hug': 0.008, 'smooth': 8, 'hem': True, 'sleeves': 0.3,
                                # smoothed 25 times, not 12 (Álvaro, 2026-12-24: «the jacket needs to be smoothed»)
                                'sleeves_whole': True, 'sleeves_clear': 0.006, 'polish': 25, 'push': 0.008, 'flat': True}),
            # 2026-12-20: the card on its strap, made anew round the body in
            # Tripo's look (`lanyard`; at the neck in the app), and a pocket with
            # a calculator and a pen on the ghost's left (on the body). Álvaro:
            # the card hung too low, the pocket too high; both clear each other
            # and a jacket. The pocket 5 cm nearer the middle, turned to face the body there
            # (Álvaro, 2026-12-22: «a bit more to the center of the body»)
            ('lanyard', 'badge', {'size': 0.13, 'card': 0.42, 'ring': 0.60}),
            ('put', 'pocket', {'size': 0.2, 'at': (0.12, None, 0.36), 'turn': (0, 0, 17)}),
            # 2026-12-21, Álvaro's first picks from the parts review page.
            # A small cone on the crown, its chin elastic cut off
            ('perch', 'party-hat', {'size': 0.28, 'toward': (0.15, 0.0, 1.0), 'sink': 0.12, 'lean': 0.6, 'keep_above': 0.8}),
            # the bow alone at the collar: Tripo's band round the back, cut off,
            # would make the bow far too big if fitted to the ghost's width. Lower
            # than first put (0.56), where a collar's bow sits (Álvaro, 2026-12-21)
            ('put', 'bow-tie', {'size': 0.19, 'at': (0, None, 0.50), 'turn': (0, 0, 0), 'keep_front': 0.2}),
            # tied at the neck with its knot in front, hanging down the back to above
            # the hem: as first fitted, which Álvaro liked best once the neck became
            # part of the body slot (2026-12-21); a little shorter than then, its hem
            # above the ground (0.78 reached 8 mm below it)
            ('wear', 'cape', {'top': 0.62, 'fit': 0.95, 'sz': 0.765, 'ring': 0.2, 'hug': 0.008, 'smooth': 3, 'hem': 'lift', 'depth': 0.6}),
            # on a strap round the neck like the badge's: Tripo's loop cut off,
            # the strap leaving from what is left of it
            # its strap's ends go into the camera, each through a metal eyelet where it goes in
            # (Álvaro, 2026-12-24: «the band is not properly entering the evilla of the camera»)
            ('put', 'camera', {'size': 0.16, 'at': (-0.02, None, 0.44), 'turn': (0, 0, 0), 'keep_below': 0.5, 'keep_within': 0.82, 'gap': 0.025, 'strap': 0.6, 'strap_width': 0.016, 'strap_reach': 0.8,
                               'lug': 0.008, 'lug_style': 'eyelet', 'strap_sink': 0.006, 'lug_thick': 0.3}),
            # 2026-12-21, the head's second batch, so the head has as many parts as the body.
            # The crown rests on the head keeping its shape, upright on the head's axis
            # (x 0.008, y 0.037 since the base was straightened; 0.027 before): hugged, its rim spread out where it met the head
            # (Álvaro, 2026-12-22: «crown is weird, specially the part touching the head»)
            # Its jewels clean, glossy and of one clear violet, their edges crisp (`calm`; Álvaro,
            # 2026-12-23: «the crown could look a bit better in the jewels»)
            ('cap', 'crown', {'size': 0.46, 'at': (0.008, 0.037), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.0, 'open': True,
                              'calm': [{'hue': (0.68, 0.82), 'sat_min': 0.25, 'open': 6, 'polish': 6, 'paint': 6,
                                        'colour': (0.7, 0.85), 'flat': True, 'rough': 0.1}]}),
            # all of it in its band's blue, resting over the head so none of the head
            # shows through it (Álvaro, 2026-12-22), centred by its band
            ('cap', 'visor', {'size': 0.6, 'at': (0.008, 0.039), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.004,
                              'centre': (0.6, 1.0), 'recolour': (0.2, 0.55),
                              # the bluer stripe across its front painted like the rest (Álvaro, 2026-12-23)
                              'calm': [{'box': ((0, 1), (0, 1), (0.6, 1.0)), 'match': 24}]}),
            # rigid hats keep their shape and come down onto the head (`rest`): hugged,
            # their brims rippled and the head showed through the hard hat
            ('cap', 'hard-hat', {'size': 0.56, 'at': (0.006, 0.01), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.004}),
            # upright on the head's axis and bigger: tilted and off it, it looked unbalanced (2026-12-22)
            # Its crown made again above the ribbon (`remake`): where Tripo fused crown and ribbon the
            # faces were a jagged saw-tooth that cutting it down made worse, and painting it (round 18's
            # `calm`) left the shape (Álvaro, 2026-12-24: «noise on the top of the band, right in the
            # beginning of the top part of the hat»). Brim, ribbon and buckle are Tripo's; a thin
            # flange covers the ribbon's cut top edge, and the colour along it is calmed
            ('cap', 'top-hat', {'size': 0.52, 'at': (0.008, 0.039), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.004,
                                'remake': {'lathe': {'centre': (0, 0, 0.066), 'over': (-0.0396, -0.0792), 'flange': (-0.041, 0.36, 0.016),
                                                     'smooth': 3, 'x': (0, 15, -15, 180, 165, 195), 'y': (90, 75, 105), 'phis': (-89.5, 89.5, 240)},
                                           'keep': [((-1, 1), (-1, 1), (-1, -0.043)), ((-0.09, 0.09), (-0.6, -0.362), (-0.17, 0.0))]},
                                'calm': [{'box': ((0, 1), (0, 1), (0.40, 0.52)), 'split': 12}]}),
            ('cap', 'propeller-cap', {'size': 0.50, 'at': (0.006, 0.02), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.004}),
            # centred by its board on the head's axis, not with its tassel (2026-12-22). Its skullcap and
            # board made again (`remake`): where Tripo fused them a jagged ring showed under the board,
            # and smoothing it opened a dark crease (Álvaro, 2026-12-24: «the mortarboard, right in the
            # intersection»). The button, the cord and the tassel are Tripo's; a hidden ring (`seat`)
            # rests it on the head where Tripo's sat
            ('cap', 'mortarboard', {'size': 0.56, 'at': (0.008, 0.039), 'bottom': 1.3, 'turn': (0, 0, 0), 'spin': 0, 'rest': 0.004, 'centre': (0.75, 1.0),
                                    'remake': {'lathe': {'centre': (0.055, 0.0, -0.046), 'smooth': 4, 'x': (0, 20, -20), 'y': (90, 70, 110, 270, 250, 290),
                                                         'phis': (-89.5, 89.5, 200), 'under': 0.094, 'reach': 0.45, 'top': 0.107},
                                               'board': (-0.456, 0.5, -0.422, 0.422, 0.097, 0.235), 'bevel': 0.035, 'seat': (-0.075, 0.24, 0.25),
                                               'keep': [((-1, 1), (-1, 1), (0.239, 1)), ((-1, -0.46), (-1, 1), (-1, 1)), ((-1, -0.33), (-1, 1), (-1, 0.094))]}}),
            # a small idea above the head, straight up (its own lean undone in FIX) and not touching it (2026-12-22)
            ('perch', 'lightbulb', {'size': 0.22, 'toward': (0.0, 0.0, 1.0), 'sink': -0.12, 'lean': 0.0}),
            # turned about 80 degrees and moved by Álvaro on the creator page (2026-12-23)
            ('perch', 'sprout', {'size': 0.26, 'toward': (0.05, 0.0, 1.0), 'sink': 0.12, 'lean': 0.2,
                                 'place': [0.16776, 0, 0.98583, 0, 0, 1, 0, 0, -0.98583, 0, 0.16776, 0, -0.012802, 0, -0.048294, 1]}),
            # as the headphones' first fitting; its microphone arm is not a cup (`cup_min`). 1.5 cm
            # further forward, and the arm laid round the face 8 mm off it: Tripo's ran straight
            # through the ghost's wide face (Álvaro, 2026-12-22: «the mic is going inside the ghost»).
            # The arm 2 cm lower, clear of the eye (Álvaro, 2026-12-22: «the headset mic is into the
            # eye»), at its full size (2026-12-23: «just make the microphone lower without changing the
            # overall shape»): its front reaches into the neck, allowed in zones.py's FRONT_ALLOWED.
            # Its microphone 3 cm lower again, the same shape and size (2026-12-24: «could you still
            # move lower the mic»)
            ('ears', 'headset', {'size': 0.48, 'at': 0.74, 'cup_min': 0.3, 'ahead': 0.015, 'boom': 0.008, 'drop': 0.05}),
            # hair: a cap over the whole head down to the cheeks, its fringe above the eyes;
            # lower, a little flatter and hugging more of the head than first fitted, which
            # sat too high (Álvaro, 2026-12-22). Each hairstyle is turned (`spin`) so the face it
            # leaves open is centred on the eyes, seen from the front: the eyes sit 1.3 cm to the
            # ghost's right of the head's middle, the face turned 2.6 degrees that way (Álvaro,
            # 2026-12-22: «the eyes land exactly in the middle of the hole that the hair does»)
            ('cap', 'hair-bob', {'size': 0.56, 'at': (0.006, 0.02), 'bottom': 0.67, 'turn': (0, 0, 0), 'spin': -4, 'squash': 0.88, 'hug_to': 0.6}),
            ('cap', 'hair-curls', {'size': 0.56, 'at': (0.006, 0.02), 'bottom': 0.68, 'turn': (0, 0, 0), 'spin': -20, 'squash': 0.88, 'hug_to': 0.6}),
            ('cap', 'hair-quiff', {'size': 0.58, 'at': (0.006, 0.02), 'bottom': 0.64, 'turn': (0, 0, 0), 'spin': -6, 'squash': 0.88, 'hug_to': 0.6}),
            ('cap', 'hair-spiky', {'size': 0.60, 'at': (0.006, 0.02), 'bottom': 0.64, 'turn': (0, 0, 0), 'spin': -20, 'squash': 0.88, 'hug_to': 0.6}),
            # Tripo's second pigtails (2026-12-22), from a new picture: a cap with strands and
            # longer tails. The first, a smooth hood with short bunches, laid on as a shell,
            # still read as «a bit bad compared to the image» (Álvaro). The cap hugs the whole
            # head keeping its strands, its fringe above the eyes; the tails are cut off and
            # hung at the sides below it, angled out so they show above the neck
            ('cap', 'hair-pigtails', {'size': 0.68, 'at': (0.008, 0.04), 'bottom': 0.74, 'turn': (0, 0, 0), 'spin': -10, 'squash': 0.85, 'hug_to': 1.0,
                                      'pieces': [{'box': ((-1, -0.15), (-1, 1), (-1, -0.06)), 'z': 0.78, 'toward': (-1, 0.35, 0), 'hang': (-0.55, 0.2, -1), 'out': 0.015, 'size': 0.65},
                                                 {'box': ((0.15, 1), (-1, 1), (-1, -0.06)), 'z': 0.78, 'toward': (1, 0.35, 0), 'hang': (0.55, 0.2, -1), 'out': 0.015, 'size': 0.65}]}),
            # the high ponytail, left out on 2026-12-21 (a hood whose rim crossed the eyes):
            # the hood cut on a slant above the forehead and laid on as a shell, the tail
            # cut off first and put back where Tripo had it, at half its size (2026-12-22)
            ('cap', 'hair-ponytail', {'size': 0.72, 'at': (0.008, 0.06), 'bottom': 0.64, 'turn': (0, 0, 0), 'spin': -9,
                                      'slice': ((0, -0.5, 0.15), (0, 0.6, 0.8)), 'shell': (0.004, 0.014),
                                      'pieces': [{'box': ((-1, 1), (0.1, 1), (-1, 1)), 'stay': True, 'out': 0.008, 'size': 0.5}]}),
            # 2026-12-22, the body's third batch, Álvaro's picks. A sash across the body,
            # over the ghost's right shoulder, its rosette on the left
            # its rosette keeps its own round shape (`rigid`; Álvaro, 2026-12-23: «the flower/badge
            # shouldnt be that deformed»): fitted with the band, it came out a squashed oval
            ('wear', 'sash', {'top': 0.62, 'fit': 1.0, 'sz': 0.8, 'ring': 1.0, 'hug': 0.006, 'smooth': 4,
                              # its middle made again as a true circle (Álvaro, 2026-12-24: «i want the
                              # inner circle of teh flower to be more regular circle»)
                              # its lower petals, crushed into the band, made again as the upper ones mirrored
                              # (Álvaro, 2026-12-24: «the lower part of the flower doesnt look as good as the top petals»)
                              'rigid': {'box': ((0.33, 0.9), (0, 0.6), (0.22, 0.65)), 'soft': 0.03, 'button': (0.0975, 0.365, 0.07),
                                        'petals': (0.13, 0.05)}}),
            # a bib apron, made again from a picture of a flat panel (2026-12-22; Álvaro: «the apron
            # is not good, either we generate a good one or this one should be removed»; the first
            # model was a garment worn over a body, hollow behind the bib): put on the front, made
            # thinner, its back bent onto the body (`flush`), its neck loop cut off for a strap
            # round the back of the neck and its waist ties cut off, where they would hang in the air
            ('put', 'apron', {'size': 0.42, 'at': (0.0, None, 0.36), 'turn': (0, 0, 0), 'keep_below': 0.8, 'keep_within': 0.64,
                              'gap': 0.004, 'flatten': 0.5, 'flush': True, 'neck_strap': 0.63}),
            # 2026-12-22, the rest of Álvaro's picks. Things that hang on the chest hang from a
            # strap round the neck: the medal's in its ribbon's colour, from what is left of
            # Tripo's ribbon; the glasses' a thin cord from their hinges, their legs and
            # Tripo's chain cut off. Both straps come down evenly from the back of the neck and
            # go on into their ends the way the ends point (`strap_drape`; the glasses' hinges
            # point nowhere, so `strap_lead` gives the way): they read as broken where they
            # dropped to their ends (Álvaro, 2026-12-22). The medal 6 cm lower. Its ribbon cut to
            # the knot on its ring and its strap one closed band through it (`strap_loop`), and
            # the glasses' cord tied to the frame's outer corners (`strap_hinges`), their legs cut
            # shorter: the two still read as broken (Álvaro, 2026-12-22: «the medal still not
            # properly wired. make sure that the band doesnt break»), and the cord hung in the air
            # above the frame. Every strap is now checked whole (`strap_check`, `ends_inside`)
            # Round 19 (Álvaro, 2026-12-23: «simply one band that goes over the whole of the medal then
            # continues around the neck»): the ring's knot cut off too, and the band climbs from the
            # ring up the chest each way in one V (`strap_rise`, `strap_climb`), where it ran level
            # across the chest with the knot joining the two
            ('put', 'medal', {'size': 0.226, 'at': (0.0, None, 0.37), 'turn': (0, 0, 0), 'keep_below': 0.55, 'gap': 0.02,
                              'strap': 0.6, 'strap_width': 0.03, 'strap_reach': 0.8, 'strap_own': True, 'strap_drape': True,
                              'strap_loop': True, 'strap_rise': 1.5, 'strap_climb': (0.0, 0.45)}),
            # the glasses' legs cut off whole (`keep_front` 0.1): their stubs stuck out as spikes beside the
            # cord's ends, which read as not joined (Álvaro, 2026-12-23: «they should be properly joined»)
            # 8 mm nearer the body (`gap` 0.012; Álvaro, 2026-12-24: «it may be better to move them a bit
            # closer to the body»)
            ('put', 'glasses-chain', {'size': 0.42, 'at': (0.0, None, 0.45), 'turn': (0, 0, 0), 'keep_above': 0.5, 'keep_front': 0.1, 'gap': 0.012,
                                      'strap': 0.6, 'strap_width': 0.008, 'strap_reach': 0.8, 'strap_own': True, 'strap_drape': True,
                                      'strap_lead': (0, 0.6, 1), 'strap_hinges': True}),
            # one of Tripo's pearls set round the neck, lower at the front (`beads`): wrapped,
            # the pearls came out as flat lozenges
            # heavier (Álvaro, 2026-12-23: «it falls a bit on the front»): hanging in a U, 7 cm lower
            # at the front (`sag`), the pearls their size as before, more of them (`bead`)
            ('beads', 'pearls', {'count': 22, 'front': 0.40, 'back': 0.6, 'gap': 0.003, 'made': 16, 'sag': 0.6, 'bead': 0.0472}),
            # made again from a new picture (2026-12-22: the first, a red ring, didn't read as one,
            # «i dont even understand what is it»): Tripo's stethoscope as drawn, earpieces up and
            # chest piece down, on the front only (`front`, as the apron), and its earpieces joined
            # by a tube round the back of the neck in their colour (`neck_strap`)
            # Round 19: put on the chest whole and its back bent onto it (`flush`), not wrapped round the
            # body, which made its tubes lumpy (Álvaro, 2026-12-23: «the stethoscope is very irregular»)
            # turned 15 degrees and moved 1.2 cm, so it hangs in the middle of the chest, its chest
            # piece under the neck (Álvaro, 2026-12-24: «we should tilt it a bit so its more centered»)
            ('put', 'stethoscope', {'size': 0.40, 'at': (-0.012, None, 0.42), 'turn': (0, 15, 0), 'gap': 0.008, 'flush': True,
                                    'neck_strap': 0.63, 'neck_drape': True}),
            # its opening turned to the front, thinned, hugged, then pushed out where it still dipped
            # in; turned 8 degrees further so its opening is under the eyes' middle, smoothed whole and
            # in one colour, without Tripo's marks (Álvaro, 2026-12-22); smoothed 40 times, not 10, for the
            # dimples left on its sides (Álvaro, 2026-12-23: «have some marks in the sides»)
            ('wear', 'travel-pillow', {'turn': (12, 0, 67), 'top': 0.63, 'fit': 1.0, 'sz': 1.0, 'ring': 1.0, 'hug': 0.006, 'smooth': 4,
                                       # 160 times (Álvaro, 2026-12-24: «some lack of smoothment»; again: «also the
                                       # travel pillow»)
                                       'depth': 0.5, 'polish': 160, 'push': 0.006, 'flat': True}),
            # on the back, Tripo's straps cut off and none put back (Álvaro, 2026-12-22: «for the
            # backpack we should remove the bands»), its front bent onto the ghost's back (`flush`)
            ('put', 'backpack', {'size': 0.42, 'at': (0.0, None, 0.40), 'turn': (0, 0, 180), 'keep_front': 0.5, 'back': True, 'gap': 0.004, 'flush': True}),
            # the lab coat (Álvaro wants one, 2026-12-22: «the problem is in the arms»), from the
            # picture with its sleeves held out, fitted as the jacket: its sleeves split off and hung
            # from the arms, which come out of them. Round 13's sleeves made anew from the arms
            # (and tubes measured round them, round 14's first try) crumpled where the arm meets the body.
            # Made again on 2026-12-23 from picture 6, its sleeves pointing forward and down as the ghost's
            # arms do (Álvaro: «the arms of the coat match the arms of the ghost»): turning or bending the
            # old sleeves onto the arms (round 19's tries 1-6) tore them
            # each sleeve only its largest piece (`sleeves_whole`), whose cut left shards hanging below
            # it, eased off its arm (`sleeves_clear`), and in one colour, without the patches of other shades on its faces (Álvaro,
            # 2026-12-24: «there are still some noise there that we should smooth»)
            ('wear', 'lab-coat', {'top': 0.62, 'fit': 1.08, 'sz': 0.62, 'ring': 0.3, 'hug': 0.008, 'smooth': 8, 'hem': True, 'sleeves': 0.3,
                                  'sleeves_whole': True, 'sleeves_clear': 0.006, 'flat': True}),
            # a tiny mug standing on top of the head, its handle out to the side (FIX), its cup on
            # the middle of the head (`shift`: the handle had pushed it 2.4 cm aside and 1.6 cm
            # forward; Álvaro, 2026-12-22: «place it in the center of the head»)
            # moved by Álvaro on the creator page (2026-12-23)
            ('perch', 'coffee-mug', {'size': 0.2, 'toward': (0.0, 0.0, 1.0), 'sink': 0.02, 'lean': 0.0, 'shift': (0.024, 0.016),
                                     'place': [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -0.005063, 0, 0.013354, 1]}),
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


# Tripo's base ghost leans its head to the viewer's right, about 4.5 degrees from the
# neck up, so a hat sat on the edge of the head (Álvaro, 2026-12-22: «the base ghost is
# tilted a bit to the right … the crown feels like sitting in the edge of the head»). The
# creator's base is straightened before anything is fitted on it: only what is above the
# neck turns, round the front axis about a pivot at the neck, fully above `top` and not at
# all below `bottom`, blended between (a smoothstep), so the body and the hem stay as Tripo
# made them and there is no kink. (degrees, pivot height, bottom, top)
STRAIGHTEN = {'creator': (-4.5, 0.50, 0.45, 0.68)}
STRAIGHTEN['preview'] = STRAIGHTEN['creator']   # preview.py fits one creator part the same way
# The head's own turn once straightened: a move Álvaro made by hand on the tilted head
# (`placed`, `cups`, marked `placed_tilted`) is made in the head's new frame, so it lands
# where he put it. A move saved on the straight base from now on goes in as it is.
HEAD = Matrix()


def head_turn(angle, pivot, bottom, top):
    P = Matrix.Translation((0, 0, pivot))
    return P @ Matrix.Rotation(math.radians(angle), 4, 'Y') @ P.inverted()


def straighten(objs, angle, pivot, bottom, top):
    """Bend the head upright: see STRAIGHTEN. Works on the meshes' own points, which
    must be in the ghost's frame (each object at the origin, unturned)."""
    th = math.radians(angle)
    for o in objs:
        n = len(o.data.vertices)
        co = np.empty(n * 3)
        o.data.vertices.foreach_get('co', co)
        co = co.reshape(n, 3)
        t = np.clip((co[:, 2] - bottom) / (top - bottom), 0, 1)
        a = th * t * t * (3 - 2 * t)
        x, z = co[:, 0], co[:, 2] - pivot
        c, s = np.cos(a), np.sin(a)
        co[:, 0], co[:, 2] = c * x + s * z, -s * x + c * z + pivot
        o.data.vertices.foreach_set('co', co.ravel())
        o.data.update()


def load_ghost(src, straight=None):
    """The base ghost as body, arm_L and arm_R: 1 tall, standing on z=0, centred,
    looking along -y, each arm's origin at its shoulder; its head made upright
    first when `straight` gives STRAIGHTEN's numbers."""
    ms = import_meshes(os.path.join(src, 'base-parts.glb'))
    lo, hi = bounds(ms)
    k = 1 / (hi.z - lo.z)
    T = Matrix.Scale(k, 4) @ Matrix.Translation(-Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z)))
    for o in ms:
        o.data.transform(T)
    if straight:
        straighten(ms, *straight)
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
    ends = (clip - Vector((0.006, 0, 0)), clip + Vector((0.006, 0, 0)))
    strap = strap_faces(b, uv, body, ends, ring_z, 2, gap, width, thick)
    ends_inside(b, strap, ends)
    bmesh.ops.recalc_face_normals(b, faces=strap)
    b.to_mesh(o.data)
    b.free()
    o.data.update()
    print('lanyard card at', round(card_z, 3), size, 'wide; clip', [round(x, 3) for x in clip], 'ring', ring_z)


def strap_faces(b, uv, body, ends, ring_z, mat, gap=0.004, width=0.024, thick=0.003, split=False, reach=0.3, drape=False, leads=None, climb=(0.2, 0.75)):
    """A strap round the body, added to bmesh `b`: from `ends[0]` (on the ghost's
    right, -x) up the chest, round the back at height `ring_z`, lying on the body,
    and down to `ends[1]`, in strap.png's look (material `mat`). Ends close
    together (a badge's clip) are joined through the middle; `split` ends far
    apart (a camera's two lugs) are two straps meeting at the back. `drape`:
    it comes down from the back of the neck evenly all the way round to the
    front, as a cord hangs, instead of keeping its height round the sides and
    dropping to its ends at the front, where the bend read as a break (Álvaro,
    2026-12-22, the medal's and the glasses' cords: «the band feels broken»).
    Its last stretch into each end is then one even curve (a cubic) that leaves
    the end along `leads` (the way the stub it continues points) and meets the
    strap lying on the body along its own direction, with no corner at either.
    `climb`: where round the body (fractions of half the way) a draped strap starts
    and ends rising from its ends' height to `ring_z`; a medal's, (0, 0.45), climbs from
    the ring up the chest to the neck in a V."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    allv = np.array([v.co[:] for v in body.data.vertices])
    n = 481
    P, Nr = [], []
    for j in range(n):
        phi = math.pi * (2 * j / (n - 1) - 1)   # round the body, 0 at the front
        end = ends[1] if phi >= 0 else ends[0]
        z = end.z + (ring_z - end.z) * (sm(climb[0] * math.pi, climb[1] * math.pi, abs(phi)) if drape else sm(0.0, 1.2, abs(phi)))
        a_ = allv[np.abs(allv[:, 2] - z) < 0.012]
        c = Vector(((a_[:, 0].min() + a_[:, 0].max()) / 2, (a_[:, 1].min() + a_[:, 1].max()) / 2, z))
        d = Vector((math.sin(phi), -math.cos(phi), 0))
        hit = tree.ray_cast(c + d, -d)[0]
        r = (hit - c).length if hit else 0.3
        # near the ends the strap leaves the body and comes down into them
        P.append((c + d * (r + gap + thick / 2)).lerp(end, 0.0 if drape else 1 - sm(0.0, reach, abs(phi))))
        Nr.append(d)
    if drape:
        for side, end in ((-1, ends[0]), (1, ends[1])):
            js = [j for j in range(n) if side * math.pi * (2 * j / (n - 1) - 1) >= 0]
            js = sorted(js, key=lambda j: abs(2 * j / (n - 1) - 1))   # from the front round to the back
            near = [j for j in js if abs(math.pi * (2 * j / (n - 1) - 1)) < reach]
            m = js[len(near)]
            tq = (P[js[len(near) + 1]] - P[js[len(near) - 1]]).normalized()   # the strap's way at the meeting, towards the back
            lead = (leads[0 if side < 0 else 1] if leads else Vector((0, 0, 1))).normalized()
            L = (P[m] - end).length / 3
            p0, p1, p2, p3 = end, end + lead * L, P[m] - tq * L, P[m]
            for i, j in enumerate(near):
                t = i / len(near)
                P[j] = (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3
    fixed = {0, n - 1}
    if split:   # the two halves end exactly at their ends, and are smoothed apart
        k = next(j for j in range(n) if math.pi * (2 * j / (n - 1) - 1) >= 0)
        P[k - 1], P[k] = ends[0].copy(), ends[1].copy()
        fixed |= {k - 1, k}
    # smoothed a few times so its curve is even where the body's outline is not
    for _ in range(40 if drape else 6):
        P = [P[j] if j in fixed else (P[j - 1] + P[j] * 2 + P[j + 1]) / 4 for j in range(n)]
        if drape:   # smoothing pulls the curve in: what sinks below the strap's gap goes back out
            for j in range(n):
                if abs(math.pi * (2 * j / (n - 1) - 1)) < reach:
                    continue   # the stretch through the air keeps its curve
                if j in fixed:
                    continue
                loc, nrm, _, _ = tree.find_nearest(P[j])
                if (P[j] - loc).dot(nrm) < gap + thick / 2:
                    P[j] = loc + nrm * (gap + thick / 2)
    ring = [(math.cos(2 * math.pi * k_ / 10), math.sin(2 * math.pi * k_ / 10)) for k_ in range(10)]
    # the strap starts and ends at the back, where its first and last steps are
    # the same point: they are joined there into one piece (a `split` strap is
    # open only at its two ends, at the front)
    if (P[0] - P[n - 1]).length > 1e-4:
        raise SystemExit(f'strap: it must meet itself at the back, {(P[0] - P[n - 1]).length:.4f} apart')
    m_ = n - 1
    T = []
    for j in range(m_):
        lo, hi = (j - 1) % m_, (j + 1) % m_
        if split and j == k - 1:
            hi = j
        if split and j == k:
            lo = j
        T.append((P[hi] - P[lo]).normalized())
    # the strap's width is carried along it from the back, a step at a time:
    # each step keeps the last one's side turned into the new direction, drawn
    # a little (`follow`) towards lying flat on the body. So it never flips or
    # kinks where the strap leaves the body for its ends: a camera's strap
    # looked broken where it came down into its rings (Álvaro, 2026-12-21:
    # «rotate it but never break the continuity»), the medal's still did on
    # 2026-12-22. It is carried from the back round each side to the front.
    follow = 0.15
    W = [None] * m_

    def carry(order):
        prev = None
        for j in order:
            flat = Nr[j].cross(T[j])
            flat = flat.normalized() if flat.length > 1e-6 else Vector((0, 0, 1))
            if prev is None:
                W[j] = flat if flat.z >= 0 else -flat
            else:
                kept = prev - T[j] * prev.dot(T[j])
                kept = kept.normalized() if kept.length > 1e-6 else prev
                flat = flat if flat.dot(kept) >= 0 else -flat
                W[j] = (kept * (1 - follow) + flat * follow).normalized()
            prev = W[j]
    front = k if split else m_ // 2
    carry(range(0, front))
    carry([0] + list(range(m_ - 1, front - 1, -1)))
    rings, normals = [], []
    for j in range(m_):
        w = W[j]
        nn = T[j].cross(w).normalized()
        normals.append(nn)
        rings.append([b.verts.new(P[j] + w * cx * width / 2 + nn * cz * thick / 2) for cx, cz in ring])
    # along the strap the picture repeats every `tile`, stretched three times
    # its own proportions so its shine changes slowly, not in stripes; across,
    # its width maps onto the strap's
    tile = 3 * width * 1666 / 367
    s_ = [0.0]
    for j in range(1, n):
        s_.append(s_[-1] + (P[j] - P[j - 1]).length)
    strap = []
    for j in range(m_):
        if split and j == k - 1:
            continue
        j1 = (j + 1) % m_
        for k_ in range(10):
            f = b.faces.new((rings[j][k_], rings[j][(k_ + 1) % 10], rings[j1][(k_ + 1) % 10], rings[j1][k_]))
            f.material_index = mat
            f.smooth = True
            strap.append(f)
            for l, (jj, kk) in zip(f.loops, ((j, k_), (j, k_ + 1), (j + 1, k_ + 1), (j + 1, k_))):
                l[uv].uv = (s_[jj] / tile, (ring[kk % 10][0] + 1) / 2)
    strap_check(strap, normals, [k - 1] if split else [], P)
    return strap


def strap_check(faces, normals, gaps, P, turn=20.0):
    """Fail the fit if a strap is broken (Álvaro, 2026-12-22, the medal's band:
    «make sure that the band doesnt break»): its faces must be one connected
    piece, and from one cross-section to the next its face may turn by no more
    than `turn` degrees (a flip or a kink). `gaps`: where a split strap's two
    halves meet at its ends, not a step along it."""
    seen, todo = {faces[0]}, [faces[0]]
    mine = set(faces)
    while todo:
        f = todo.pop()
        for e in f.edges:
            for g in e.link_faces:
                if g in mine and g not in seen:
                    seen.add(g)
                    todo.append(g)
    worst, at = 0.0, 0
    for j in range(len(normals)):
        if j in gaps:
            continue
        a = math.degrees(normals[j].angle(normals[(j + 1) % len(normals)], 0.0))
        if a > worst:
            worst, at = a, j
    print('strap check: pieces', 1 if len(seen) == len(faces) else '>1', 'worst turn', round(worst, 1), 'deg at step', at, 'of', len(normals), [round(x, 3) for x in P[at]])
    if len(seen) != len(faces):
        raise SystemExit(f'strap broken: {len(faces) - len(seen)} of {len(faces)} faces not joined to the rest')
    if worst > turn:
        raise SystemExit(f'strap broken: its face turns {worst:.1f} degrees in one step (at most {turn})')


def metal_ring(b, c, axis, r, rr, mat, n=24, m_=8):
    """A ring round `axis` at `c`, radius `r`, its tube `rr` thick, into bmesh `b`."""
    axis = axis.normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    tube = []
    for k in range(n):
        a = 2 * math.pi * k / n
        rad = u * math.cos(a) + v * math.sin(a)
        tube.append([b.verts.new(c + rad * (r + rr * math.cos(2 * math.pi * j / m_)) + axis * (rr * math.sin(2 * math.pi * j / m_))) for j in range(m_)])
    for k in range(n):
        for j in range(m_):
            f = b.faces.new((tube[k][j], tube[k][(j + 1) % m_], tube[(k + 1) % n][(j + 1) % m_], tube[(k + 1) % n][j]))
            f.material_index, f.smooth = mat, True


def metal_block(b, c, size, bevel, mat):
    """A rounded metal block centred on `c`, `size` (x, y, z) across, into bmesh `b`."""
    made = bmesh.ops.create_cube(b, size=1.0)['verts']
    bmesh.ops.scale(b, vec=Vector(size), verts=made)
    bmesh.ops.translate(b, vec=c, verts=made)
    edges = list({e for v in made for e in v.link_edges})
    out = bmesh.ops.bevel(b, geom=made + edges, offset=min(bevel, min(size) * 0.45), segments=3, affect='EDGES')
    for f in {f for v in made if v.is_valid for f in v.link_faces} | set(out.get('faces', [])):
        f.material_index, f.smooth = mat, True


def ends_inside(b, strap, ends, slack=0.002):
    """Fail the fit if a strap's end doesn't go into the thing it holds: each
    end must be inside it, or within `slack` of it."""
    from mathutils.bvhtree import BVHTree
    mine = set(strap)
    rest = [f for f in b.faces if f not in mine]
    vs = list({v for f in rest for v in f.verts})
    ix = {v: i for i, v in enumerate(vs)}
    tree = BVHTree.FromPolygons([v.co.copy() for v in vs], [[ix[v] for v in f.verts] for f in rest])
    for e in ends:
        loc, nrm, _, d = tree.find_nearest(e)
        if loc is None or ((e - loc).dot(nrm) > 0 and d > slack):
            raise SystemExit(f'strap end {[round(x, 3) for x in e]} is {d if d else 0:.4f} outside the thing it holds')
    print('strap ends inside what they hold:', len(ends))


def neck_strap(p, body, ring_z, width=0.02, thick=0.006, drape=False):
    """A bib apron's strap round the back of the neck: Tripo made it a loop
    standing up over the bib, which a ghost has no neck for, so `trim` cuts it
    off (`keep_below`) and this lays a strap from the tops of its two stubs up
    and round the back at `ring_z` (as a camera's, `strap_faces`), in the
    apron's own colour: every point of it takes the picture's colour at the
    top of the stub on the ghost's right. `drape` hangs it as a cord does, each end
    reached in one even curve going up out of its stub (`strap_faces`): the
    stethoscope's two ends are close together at the front, and straight in they
    folded 39 degrees (round 17)."""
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
    faces = strap_faces(b, uv, body, ends, ring_z, 0, width=width, thick=thick, split=True,
                        drape=drape, leads=[Vector((0, 0, 1))] * 2 if drape else None)
    for f in faces:
        for l in f.loops:
            l[uv].uv = look
    bmesh.ops.recalc_face_normals(b, faces=faces)
    b.to_mesh(p.data)
    b.free()
    p.data.update()
    print('neck strap', p.name, 'ends', [[round(x, 3) for x in e] for e in ends], 'ring', ring_z)


def flush(p, body, gap, back=True):
    """A backpack's front (the side against the body) laid on the ghost's back,
    or (`back` off) a flat thing's back laid on its front, `gap` off it
    (`flush`): Tripo's is flat and the body curves, so it touched
    in the middle and stood off at its top and sides. Each point moves to or
    from the body by as much as the body's back there is nearer or farther
    than the flat front, so the soft bag bends to it. Bits left of the cut
    straps (`keep_front`) that hang loose are dropped (Álvaro, 2026-12-22:
    «for the backpack we should remove the bands»)."""
    from mathutils.bvhtree import BVHTree
    p.data.transform(p.matrix_world)
    p.matrix_world = Matrix()
    b = bmesh.new()
    b.from_mesh(p.data)
    # loose bits: every piece but the biggest under a fiftieth of its size
    left, pieces = set(b.faces), []
    while left:
        f0 = left.pop()
        piece, todo = [f0], [f0]
        while todo:
            f = todo.pop()
            for e in f.edges:
                for g_ in e.link_faces:
                    if g_ in left:
                        left.discard(g_)
                        piece.append(g_)
                        todo.append(g_)
        pieces.append(piece)
    pieces.sort(key=len, reverse=True)
    loose = [f for pc in pieces[1:] if len(pc) < len(pieces[0]) / 50 for f in pc]
    bmesh.ops.delete(b, geom=loose, context='FACES')
    bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context='VERTS')
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    sgn = 1 if back else -1
    y0 = min(sgn * v.co.y for v in b.verts)
    cx = sum(v.co.x for v in b.verts) / len(b.verts)
    moved = []
    for v in b.verts:
        x = v.co.x
        for _ in range(12):
            hit = tree.ray_cast(Vector((x, sgn * 2.0, v.co.z)), Vector((0, -sgn, 0)), 3.0)[0]
            if hit is not None:
                break
            x = cx + (x - cx) * 0.9
        d = sgn * (sgn * hit.y + gap - y0) if hit is not None else 0.0
        v.co.y += d
        moved.append(d)
    b.to_mesh(p.data)
    b.free()
    p.data.update()
    print('flush', p.name, 'loose faces dropped', len(loose), 'moved', round(min(moved), 3), 'to', round(max(moved), 3))

def beads(p, body, count, front_z, back_z, gap=0.003, made=16, sag=1.0, bead=None):
    """A string of beads round the neck (pearls), each bead keeping its round
    shape: wrapped (`hug`), the pearls came out as flat lozenges, pushed out of
    the body they sank into it. One of Tripo's beads (`made`: how many its
    ring has) is cut out of the ring and set `count` times along a line round
    the body, from `front_z` at the front to `back_z` at the back, each `gap`
    off the body and sized so neighbours just touch. `sag`: the line reaches the back's
    height that far round (a fraction of half the way), so below 1 it hangs in a U at
    the front instead of a slope all round, as a heavy necklace does (Álvaro, 2026-12-23:
    «make them a bit more heavy… it falls a bit on the front»). `bead`: each bead's
    radius kept at that, as many beads as the longer line takes."""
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
            z = front_z + (back_z - front_z) * sm(0.0, math.pi * sag, abs(phi))
            a_ = allv[np.abs(allv[:, 2] - z) < 0.012]
            c = Vector(((a_[:, 0].min() + a_[:, 0].max()) / 2, (a_[:, 1].min() + a_[:, 1].max()) / 2, z))
            d = Vector((math.sin(phi), -math.cos(phi), 0))
            hit, nrm, _, _ = tree.ray_cast(c + d, -d, 2)
            pts.append(hit + nrm * (r + gap))
        return pts
    # the bead's size and the line depend on each other: settle them in a few rounds
    r = bead or r0
    for _ in range(4):
        pts = path(r)
        length = sum((pts[j] - pts[j - 1]).length for j in range(len(pts)))
        if bead:
            count = max(3, round(length / (2 * bead)))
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


def hang(p, body, ring_z, look, width=0.024, lug=0.0, reach=0.3, own=False, drape=False, lead=None, loop=False, hinges=False, rise=0.35, climb=(0.2, 0.75), lug_style='top', sink=0.0, lug_thick=0.28):
    """A strap for a thing hanging on the chest (a camera), in the badge's
    strap look: from the tops of the two stubs `trim` left of Tripo's loop,
    up the chest and round the back at `ring_z`. `own` (`strap_own`): in the
    colour of the stub's top instead, so a medal's ribbon goes on round the neck.
    `loop` (`strap_loop`): Tripo's ribbon cut off at the ring (`keep_below`),
    the strap is one closed band through the top of the ring, leaving it
    level each way (Álvaro, 2026-12-22: «the medal still not properly wired.
    make sure that the band doesnt break»): two stubs crumpled into a knot
    above the ring, and the strap came out of them, looked broken. `rise`
    (`strap_rise`): how steeply the band leaves the ring each way, up per across;
    1.5 or so makes it one V from the neck through the ring and back (Álvaro,
    2026-12-23: «simply one band that goes over the whole of the medal then
    continues around the neck»), where 0.35 ran it level across the chest with
    the ring's knot joining the two. `lug_style` (Álvaro, 2026-12-24: «the band is not properly
    entering the evilla of the camera»): 'top', the strap's end on the top of an upright ring;
    'eyelet', the strap's end buried `sink` deep in the camera and a metal ring round the strap
    where it goes in; 'block', the strap's end inside a small metal block on the camera's corner.
    `sink` alone, with no `lug`: the strap's end buried in the camera's top."""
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
    # the way each stub points, from the middle of its upper half to its top: the
    # strap goes on that way (`drape`)
    leads = []
    for side, e in zip((-1, 1), ends):
        q = co[side * (co[:, 0] - cx) > 0.3 * w]
        hz = q[:, 2].max() - q[:, 2].min()
        low = q[q[:, 2] < q[:, 2].max() - 0.5 * hz]
        lo_c = Vector(low.mean(0)) if len(low) else e - Vector((0, 0, 0.01))
        hi_c = Vector(q[q[:, 2] > q[:, 2].max() - 0.15 * hz].mean(0))
        d = hi_c - lo_c
        leads.append(d.normalized() if d.length > 1e-6 and d.z > 0 else Vector((0, 0, 1)))
    if hinges:
        # `strap_hinges`: glasses, their cord tied to each outer corner of the
        # frame, a little in from it, not to the tops of the legs' stubs, from
        # which it hung in the air above the frame (2026-12-22)
        dy = co[:, 1].max() - co[:, 1].min()
        frame = co[co[:, 1] < co[:, 1].min() + 0.35 * dy]
        ends = []
        for side in (-1, 1):
            q = frame[np.argmax(side * frame[:, 0])]
            ends.append(Vector((q[0] - side * 0.004, q[1] + 0.003, q[2])))
    if lead:   # `strap_lead`: a way given, for stubs that point nowhere (the glasses' hinges)
        leads = [Vector(lead).normalized()] * 2
    if loop:
        top = co[co[:, 2] > co[:, 2].max() - 0.012]
        through = Vector(top.mean(0))
        ends = [through.copy(), through.copy()]
        leads = [Vector((-1, 0, rise)).normalized(), Vector((1, 0, rise)).normalized()]
    if not own:
        p.data.materials.append(image_material(p.name + '-strap', os.path.join(look, 'strap.png'), 0.1, 0.35))
    b = bmesh.new()
    b.from_mesh(p.data)
    uv = b.loops.layers.uv.active or b.loops.layers.uv.new('UVMap')
    if own:
        b.verts.ensure_lookup_table()
        top = int(np.argmax(co[:, 2]))
        own = (b.verts[top].link_loops[0][uv].uv.copy(), b.verts[top].link_faces[0].material_index)
    if sink:
        ends = [e - Vector((0, 0, sink)) for e in ends]
    if lug:
        # `lug`: a small metal ring on each top corner, the strap's end through
        # it, as on a real camera, instead of growing out of the cut loop
        p.data.materials.append(image_material(p.name + '-lug', os.path.join(look, 'clip.png'), 0.8, 0.3))
        for i, e in enumerate(ends if lug_style == 'top' else []):
            ring_c = e + Vector((0, 0, lug * 0.6))
            rr = lug * lug_thick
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
    if lug and lug_style == 'block':
        ends = [e + Vector((0, 0, lug * 0.5)) for e in ends]
    faces = strap_faces(b, uv, body, ends, ring_z, 0 if own else len(p.data.materials) - (2 if lug else 1), width=width, split=not loop, reach=reach, drape=drape, leads=leads, climb=climb)
    if lug and lug_style in ('eyelet', 'block'):
        lug_mat = len(p.data.materials) - 1
        for e in ends:
            # the way the strap leaves its end, from its own points near it
            near = [v.co for f in faces for v in f.verts if (v.co - e).length < 2.5 * width]
            d = (sum(near, Vector()) / len(near) - e).normalized() if near else Vector((0, 0, 1))
            if lug_style == 'eyelet':
                metal_ring(b, e + d * (sink + lug * lug_thick), d, width * 0.62 + lug * lug_thick, lug * lug_thick, lug_mat)
            else:
                metal_block(b, e, (width * 1.3, width * 0.8, lug * 2.2), lug * 0.6, lug_mat)
    print('hang', p.name, 'strap ends', [[round(x, 3) for x in e] for e in ends])
    # a band through the ring touches it with its own width; a stub's end goes into it
    ends_inside(b, faces, ends, width / 2 if loop else 0.003)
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


def part_images(p):
    """The part's pictures by what they feed: 'color' (Base Color), 'normal' and
    'orm' (Tripo's occlusion, roughness and metal), whatever Tripo named them."""
    out = {}
    for m in p.data.materials:
        for l in m.node_tree.links:
            n, to = l.from_node, l.to_node
            if n.type != 'TEX_IMAGE' or not n.image:
                continue
            if to.type == 'BSDF_PRINCIPLED' and l.to_socket.name == 'Base Color':
                out['color'] = n.image
            elif to.type == 'NORMAL_MAP':
                out['normal'] = n.image
            elif to.type == 'SEPARATE_COLOR' or to.type == 'SEPRGB':
                out['orm'] = n.image
    return out


def pixels(img):
    px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(img.size[1], img.size[0], 4)


def put_pixels(img, px):
    img.pixels.foreach_set(px.ravel())
    img.pack()


def box_blur(a, r):
    """Mean over a (2r+1) square, edges clamped: a 2-D array or one per channel."""
    k = 2 * r + 1
    for ax in (0, 1):
        pad = [(0, 0)] * a.ndim
        pad[ax] = (r + 1, r)
        c = np.cumsum(np.pad(a, pad, mode='edge'), axis=ax, dtype=np.float64)
        a = (np.take(c, range(k, c.shape[ax]), axis=ax) - np.take(c, range(0, c.shape[ax] - k), axis=ax)) / k
    return a.astype(np.float32)


def uv_mask(p, polys, w, h, grow=2):
    """The picture's pixels under `polys`' texture coordinates (rows from the
    bottom, as Blender keeps them), grown by `grow` px over the seams."""
    mask = np.zeros((h, w), bool)
    uvl = p.data.uv_layers.active.data
    for f in polys:
        uv = np.array([uvl[li].uv[:] for li in f.loop_indices]) * (w, h)
        for k in range(1, len(uv) - 1):
            a, b, c = uv[0], uv[k], uv[k + 1]
            x0, y0 = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - grow, 0)
            x1, y1 = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + grow, (w - 1, h - 1))
            if x1 < x0 or y1 < y0:
                continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
            if abs(d) < 1e-9:
                continue
            l1 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d
            l2 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d
            e = grow / max(1.0, np.linalg.norm(b - a), np.linalg.norm(c - b), np.linalg.norm(a - c))
            mask[y0:y1 + 1, x0:x1 + 1] |= (l1 >= -e) & (l2 >= -e) & (1 - l1 - l2 >= -e)
    return mask


def ray_profile(bvh, centre, thetas, phis, under=None, reach=None):
    """A round shape's outline in its upright half-plane, seen from `centre`: for each
    angle up from the horizontal (`phis`, degrees), the farthest surface a ray meets,
    averaged over the turns round the axis in `thetas` (degrees). The farthest, so a wall
    inside another (where Tripo fused two shapes) is passed through. `under`: only hits
    below that height count; `reach`: only hits nearer than that. (height, radius) pairs,
    None where no ray met it."""
    out = []
    o = Vector(centre)
    for ph in phis:
        zs, rs = [], []
        for th in thetas:
            a, b = math.radians(th), math.radians(ph)
            d = Vector((math.cos(b) * math.cos(a), math.cos(b) * math.sin(a), math.sin(b)))
            start, last = o.copy(), None
            for _ in range(64):
                hit = bvh.ray_cast(start, d)
                if hit[0] is None:
                    break
                if (under is not None and hit[0].z > under) or (reach is not None and (hit[0] - o).length > reach):
                    break
                last = hit[0]
                start = hit[0] + d * 1e-4
            if last is not None:
                zs.append(last.z)
                rs.append(math.hypot(last.x - o.x, last.y - o.y))
        out.append((float(np.mean(zs)), float(np.mean(rs))) if zs else None)
    return out


def lathe(b, centre, rings, seg=128):
    """A closed round surface in bmesh `b`: `rings` (height, x radius, y radius) from bottom
    to top round the upright axis through `centre` (x, y), shut at both ends."""
    cx, cy = centre
    loops = []
    for z, rx, ry in rings:
        loops.append([b.verts.new((cx + rx * math.cos(2 * math.pi * k / seg), cy + ry * math.sin(2 * math.pi * k / seg), z))
                      for k in range(seg)])
    bot, top = b.verts.new((cx, cy, rings[0][0])), b.verts.new((cx, cy, rings[-1][0]))
    for k in range(seg):
        k2 = (k + 1) % seg
        b.faces.new((bot, loops[0][k2], loops[0][k]))
        b.faces.new((top, loops[-1][k], loops[-1][k2]))
        for i in range(len(loops) - 1):
            b.faces.new((loops[i][k], loops[i][k2], loops[i + 1][k2], loops[i + 1][k]))


def band_uv(o, rings, seg, turned, share=0.62):
    """Texture coordinates for a remade part: the turned body (its first `turned` faces,
    as `lathe` made them, points ring by ring) is one band, round it across and along its
    outline up, in the left `share` of the picture, so its colour has a single seam at the
    back; the rest (the slab, the pieces kept from Tripo) is unwrapped in the right part.
    Unwrapped as islands, the turned body baked with a seam at every island's edge."""
    nr = len(rings)
    pts = [(0.0, rings[0][0])] + [((rx + ry) / 2, z) for z, rx, ry in rings] + [(0.0, rings[-1][0])]
    s_ = np.concatenate([[0], np.cumsum([math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1)])])
    s_ /= s_[-1]
    vr = {i: s_[i + 1] for i in range(nr)}
    for uv in list(o.data.uv_layers):
        o.data.uv_layers.remove(uv)
    uvl = o.data.uv_layers.new(name='UVMap').data
    for f in o.data.polygons[:turned]:
        vs = [o.data.loops[li].vertex_index for li in f.loop_indices]
        ks = [v % seg for v in vs if v < nr * seg]
        wrap = ks and max(ks) == seg - 1 and min(ks) == 0
        us = []
        for v in vs:
            if v < nr * seg:
                k = v % seg
                us.append((seg if wrap and k == 0 else k) / seg)
            else:
                us.append(None)
        known = [u for u in us if u is not None]
        for li, v, u in zip(f.loop_indices, vs, us):
            u = sum(known) / len(known) if u is None else u
            vv = vr[v // seg] if v < nr * seg else (0.0 if v == nr * seg else 1.0)
            uvl[li].uv = (u * share / (1 + 1 / seg), vv)
    from normalise import only
    only(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for f in o.data.polygons[turned:]:
        f.select = True
    if len(o.data.polygons) > turned:
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004)
        bpy.ops.object.mode_set(mode='OBJECT')
        uvl = o.data.uv_layers.active.data   # the edit mode made it again
        for f in o.data.polygons[turned:]:
            for li in f.loop_indices:
                u, v = uvl[li].uv
                uvl[li].uv = (share + 0.01 + (1 - share - 0.01) * u, v)


def remake(p, spec):
    """Make a hat again as clean shapes (Álvaro, 2026-12-24: the top hat's «noise on the
    top of the band», the mortarboard's «right in the intersection»): where Tripo fused two
    shapes the faces along the join are a jagged saw-tooth that cutting the part down makes
    worse. Its round body is turned (`lathe`) from the outline rays find on Tripo's shape
    (`ray_profile`), and a mortarboard's board is a rounded slab (`board`); the small pieces
    Tripo made well are kept as they are (`keep`). Tripo's colours, shine and relief are
    then baked onto the new shape, and the relief flattened on the turned and slab faces,
    which are smooth. Distances are in the part's own frame (load_prop's, 1 across).
    `lathe`: centre (x, y, z) the rays start from, `x`/`y` the turns round the axis (degrees)
    giving the radius across and from front to back, `phis` (from, to, count), `under`,
    `reach` (ray_profile's), `top`: a height to close the turned body at, and `low`: (height,
    split) a second centre whose rays make the outline below `split`, `smooth`: the outline
    averaged over that many rings either side, `over`: (height, foot) only the outline above
    that height, its foot down at `foot`; `flange`: (height, radius[, depth]) a thin ring at its
    foot over the kept part's cut edge, reaching that far down.
    `board`: (x0, x1, y0, y1, z0, z1) and `round` (its corners' radius) and `bevel`.
    `keep`: boxes ((x0, x1), (y0, y1), (z0, z1)) whose faces, by their middle, stay. `seat`:
    (height, inner, outer radius) a hidden ring facing up that it rests on the head by."""
    from mathutils.bvhtree import BVHTree
    from shell import bake_onto
    dg = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(p, dg)
    b = bmesh.new()
    L = spec['lathe']
    phis = np.linspace(*L['phis'])
    cx, cy, cz = L['centre']

    def rings_from(z):
        px = ray_profile(bvh, (cx, cy, z), L['x'], phis, L.get('under'), L.get('reach'))
        py = ray_profile(bvh, (cx, cy, z), L['y'], phis, L.get('under'), L.get('reach'))
        return [((a[0] + c[0]) / 2, a[1], c[1]) for a, c in zip(px, py) if a and c]
    rings = rings_from(cz)
    if 'low' in L:
        # a second centre lower down sees under what sticks out (a hat's ribbon over its brim)
        z, split = L['low']
        rings = [r for r in rings_from(z) if r[0] < split] + [r for r in rings if r[0] >= split]
    if len(rings) < 10:
        raise SystemExit(f'{p.name}: `remake` rays found {len(rings)} points of {len(phis)}')
    if 'over' in L:
        # only the upper part made again (a hat's crown over the ribbon and brim kept), its
        # foot reaching down to `over`[1], hidden inside what is kept
        z0, z1 = L['over']
        rings = [r for r in rings if r[0] >= z0]
        foot = [(z1, rings[0][1], rings[0][2])]
        if 'flange' in L:
            # a thin brim at its foot lying flat over the kept part's cut top edge
            fz, fr, deep = (tuple(L['flange']) + (0.004,))[:3]
            k = rings[0][2] / rings[0][1]
            foot += [(fz - deep, fr * 0.99, fr * 0.99 * k), (fz - deep / 2, fr, fr * k), (fz, fr * 0.99, fr * 0.99 * k)]
        rings = foot + rings
    if L.get('smooth'):
        # the outline averaged along itself, ends held: Tripo's ripples go
        a = np.array(rings)
        k = L['smooth']
        pad = np.concatenate([np.repeat(a[:1], k, 0), a, np.repeat(a[-1:], k, 0)])
        a = np.array([pad[i:i + 2 * k + 1].mean(0) for i in range(len(a))])
        rings = [tuple(r) for r in a]
    if 'top' in L:
        rings = [r for r in rings if r[0] < L['top']] + [(L['top'], rings[-1][1], rings[-1][2])]
    seg = L.get('seg', 128)
    lathe(b, (cx, cy), rings, seg)
    turned = len(b.faces)
    if 'seat' in spec:
        # a hidden ring facing up, where Tripo's crown went on down inside the brim: `rest`
        # lowers a hat until a face that doesn't look down meets the head, so the remade
        # one sits where Tripo's did
        z, r0, r1 = spec['seat']
        inn = [b.verts.new((cx + r0 * math.cos(2 * math.pi * k / seg), cy + r0 * math.sin(2 * math.pi * k / seg), z)) for k in range(seg)]
        out = [b.verts.new((cx + r1 * math.cos(2 * math.pi * k / seg), cy + r1 * math.sin(2 * math.pi * k / seg), z)) for k in range(seg)]
        for k in range(seg):
            k2 = (k + 1) % seg
            b.faces.new((inn[k], out[k], out[k2], inn[k2]))
    if 'board' in spec:
        x0, x1, y0, y1, z0, z1 = spec['board']
        out = bmesh.ops.create_cube(b, size=1.0)['verts']
        bmesh.ops.scale(b, vec=(x1 - x0, y1 - y0, z1 - z0), verts=out)
        bmesh.ops.translate(b, vec=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), verts=out)
        edges = list({e for v in out for e in v.link_edges})
        bmesh.ops.bevel(b, geom=edges, offset=spec.get('bevel', 0.012), segments=4, affect='EDGES', profile=0.5)
    new = bpy.data.meshes.new(p.name + '-new')
    b.to_mesh(new)
    b.free()
    made = len(new.polygons)
    kept = p.copy()
    kept.data = p.data.copy()
    bpy.context.scene.collection.objects.link(kept)
    kb = bmesh.new()
    kb.from_mesh(kept.data)
    boxes = spec.get('keep', [])
    gone = [f for f in kb.faces if not any(all(bx[i][0] <= f.calc_center_median()[i] <= bx[i][1] for i in range(3)) for bx in boxes)]
    bmesh.ops.delete(kb, geom=gone, context='FACES')
    kb.to_mesh(kept.data)
    kb.free()
    o = bpy.data.objects.new(p.name + '-new', new)
    bpy.context.scene.collection.objects.link(o)
    o.matrix_world = p.matrix_world
    kept.matrix_world = p.matrix_world
    if len(kept.data.polygons):
        with bpy.context.temp_override(active_object=o, selected_editable_objects=[o, kept]):
            bpy.ops.object.join()
    else:
        bpy.data.objects.remove(kept)
    for f in o.data.polygons:
        f.use_smooth = True
    band_uv(o, rings, seg, turned)
    reach = os.environ.get('RETOPO_CAGE'), os.environ.get('RETOPO_RAY')
    os.environ['RETOPO_CAGE'], os.environ['RETOPO_RAY'] = '0.03', '0.08'   # a remade shape strays further
    bake_onto(p, o, spec.get('tex', 1024))
    for k, v in zip(('RETOPO_CAGE', 'RETOPO_RAY'), reach):
        if v is None:
            os.environ.pop(k)
        else:
            os.environ[k] = v
    imgs = part_images(o)
    nimg = imgs['normal']
    w, h = nimg.size
    mask = uv_mask(o, [f for f in o.data.polygons if f.index < made], w, h)
    # where the bake's rays met nothing (a side Tripo hid under a cord) it is black:
    # filled from the colour around it
    cimg = imgs['color']
    cp = pixels(cimg)
    cm = uv_mask(o, [f for f in o.data.polygons if f.index < made], *cimg.size)
    hole = cm & (cp[..., :3].max(-1) < 0.03)
    if hole.any():
        good = (cm & ~hole).astype(np.float32)
        fill = cp[..., :3].copy()
        for r in (4, 8, 16, 32, 64):
            wsum = box_blur(good, r)
            est = box_blur(fill * good[..., None], r) / np.maximum(wsum, 1e-6)[..., None]
            take = hole & (wsum > 1e-3)
            fill[take] = est[take]
            good = np.where(take, 1.0, good).astype(np.float32)
            hole = hole & ~take
        cp[..., :3] = np.where(cm[..., None], fill, cp[..., :3])
        put_pixels(cimg, cp)
    px_ = pixels(nimg)
    px_[mask] = (0.5, 0.5, 1.0, 1.0)
    put_pixels(nimg, px_)
    name = p.name
    print(f'remake {name}: {made} new faces, {len(o.data.polygons) - made} kept from Tripo, profile {len(rings)} rings')
    bpy.data.objects.remove(p)
    o.name = name
    return o


def calm(p, spec):
    """Quiet a noisy patch of a part (Álvaro, 2026-12-23: the top hat's «noise right
    on top of the lazo», the mortarboard's under its board, the crown's jewels).
    The patch is the faces whose middle is inside `box` ((x0, x1), (y0, y1), (z0, z1),
    fractions of the part's extent), or whose picture there is within `hue` (lo, hi)
    and more saturated than `sat_min`.
    `open`: with `hue`, only blobs at least that many pixels wide. `polish`: its surface
    smoothed that many times, the patch's edge held; `match`: painted in its typical colour,
    shaded only softly (over that many pixels); `paint`: its
    colours averaged over that many pixels, within the patch only, so specks go and its
    shading stays; `flat`: its normal map made flat; `rough`: its roughness set (low
    is glossy); `colour`: (saturation, brightness) set on its average colour; `split`: where
    two cloths meet in the patch, each pixel goes to the nearer of its two colours and is
    averaged over that many pixels with its own cloth only, so the border stays clean."""
    if spec.get('polish'):
        weld(p)   # first: it renumbers the points the patch is made of
    imgs = part_images(p)
    co = np.array([v.co[:] for v in p.data.vertices])
    lo, hi = co.min(0), co.max(0)
    col = imgs['color']
    w, h = col.size
    px = pixels(col)
    if 'box' in spec:
        (x0, x1), (y0, y1), (z0, z1) = spec['box']
        f0, f1 = lo + np.array((x0, y0, z0)) * (hi - lo), lo + np.array((x1, y1, z1)) * (hi - lo)
        polys = [f for f in p.data.polygons if np.all((np.array(f.center[:]) >= f0) & (np.array(f.center[:]) <= f1))]
        mask = uv_mask(p, polys, w, h)
    else:
        hh, ss, _ = rgb_hsv(px[..., :3].reshape(-1, 3))
        mask = ((hh >= spec['hue'][0]) & (hh <= spec['hue'][1]) & (ss > spec.get('sat_min', 0.15))).reshape(h, w)
        if spec.get('open'):   # only blobs at least that wide: a sheen's thin streaks go
            r = spec['open']
            mask = box_blur(box_blur(mask.astype(np.float32), r) > 0.999, r) > 0.001
        uvl = p.data.uv_layers.active.data
        polys = []
        for f in p.data.polygons:
            uv = np.mean([uvl[li].uv[:] for li in f.loop_indices], 0)
            if mask[min(h - 1, int(uv[1] * h)), min(w - 1, int(uv[0] * w))]:
                polys.append(f)
    if not polys or mask.sum() < 50:
        raise SystemExit(f'{p.name}: `calm` {spec} found {len(polys)} faces, {int(mask.sum())} pixels')
    if spec.get('paint'):
        r = spec['paint']
        m = mask.astype(np.float32)
        wsum = box_blur(m, r)
        for ch in range(3):
            avg = box_blur(px[..., ch] * m, r) / np.maximum(wsum, 1e-6)
            px[..., ch] = np.where(mask, avg, px[..., ch])
    if spec.get('split'):   # two cloths meet in the patch: each pixel takes its own cloth's soft colour
        r = spec['split']
        rgb = px[..., :3]
        a, b = np.percentile(rgb[mask].mean(-1), (25, 75))
        ca, cb = rgb[mask & (rgb.mean(-1) <= a)].mean(0), rgb[mask & (rgb.mean(-1) >= b)].mean(0)
        for _ in range(8):   # two-means on the patch's colours
            near_a = ((rgb - ca) ** 2).sum(-1) < ((rgb - cb) ** 2).sum(-1)
            ca, cb = rgb[mask & near_a].mean(0), rgb[mask & ~near_a].mean(0)
        side = box_blur(near_a.astype(np.float32), 3) > 0.5   # a clean border between the two
        for part_mask in (mask & side, mask & ~side):
            m = part_mask.astype(np.float32)
            wsum = box_blur(m, r)
            for ch in range(3):
                avg = box_blur(px[..., ch] * m, r) / np.maximum(wsum, 1e-6)
                px[..., ch] = np.where(part_mask, avg, px[..., ch])
    if spec.get('match'):   # its typical colour, shaded only softly
        m = mask.astype(np.float32)
        lum = px[..., :3].mean(-1)
        soft = box_blur(lum * m, spec['match']) / np.maximum(box_blur(m, spec['match']), 1e-6)
        typical = np.median(px[mask][:, :3], 0)
        k = np.clip(soft / max(np.median(lum[mask]), 1e-3), 0.85, 1.15)
        px[mask, :3] = typical * k[mask][:, None]
    if 'colour' in spec:
        sat, val = spec['colour']
        hh, ss, vv = rgb_hsv(px[mask][:, :3])
        hm = np.median(hh)
        vv = vv / max(np.percentile(vv, 95), 1e-3) * val
        px[mask, :3] = hsv_rgb(np.full_like(hh, hm), np.full_like(ss, sat), np.clip(vv, 0, 1))
    put_pixels(col, px)
    if spec.get('flat') and 'normal' in imgs:
        n = imgs['normal']
        npx = pixels(n)
        m2 = mask if n.size[:] == col.size[:] else uv_mask(p, polys, *n.size)
        npx[m2, :3] = (0.5, 0.5, 1.0)
        put_pixels(n, npx)
    if 'rough' in spec and 'orm' in imgs:
        o_ = imgs['orm']
        opx = pixels(o_)
        m3 = mask if o_.size[:] == col.size[:] else uv_mask(p, polys, *o_.size)
        opx[m3, 1] = spec['rough']
        put_pixels(o_, opx)
    if spec.get('polish'):
        inside = set()
        for f in polys:
            inside.update(f.vertices)
        b = bmesh.new()
        b.from_mesh(p.data)
        b.verts.ensure_lookup_table()
        edge = {v.index for v in b.verts if v.index in inside and any(e.other_vert(v).index not in inside for e in v.link_edges)}
        b.free()
        vg = p.vertex_groups.new(name='calm')
        vg.add([i for i in inside if i not in edge], 1.0, 'REPLACE')
        bpy.context.view_layer.objects.active = p
        md = p.modifiers.new('calm', 'CORRECTIVE_SMOOTH')
        md.iterations, md.factor, md.smooth_type, md.use_only_smooth = spec['polish'], 0.8, 'LENGTH_WEIGHTED', True
        md.vertex_group = 'calm'
        with bpy.context.temp_override(object=p):
            bpy.ops.object.modifier_apply(modifier='calm')
        if 'calm' in p.vertex_groups:
            p.vertex_groups.remove(p.vertex_groups['calm'])
    print('calmed', p.name, len(polys), 'faces', int(mask.sum()), 'pixels', {k: v for k, v in spec.items() if k not in ('box', 'hue')})


def tame(p, s_max):
    """Bring the part's too-saturated colours (above `s_max`) to the saturation and
    brightness of the rest, keeping their hue and variation (`tame`, Álvaro 2026-12-23:
    the visor's «blue colored stripe on the front that is different from the rest»)."""
    col = part_images(p)['color']
    px = pixels(col)
    flat = px[..., :3].reshape(-1, 3)
    hh, ss, vv = rgb_hsv(flat)
    mine = ss > s_max
    rest = ~mine & (ss > 0.12)
    if mine.sum() < 100 or rest.sum() < 100:
        raise SystemExit(f'{p.name}: `tame` {s_max} found {mine.sum()} pixels to tame and {rest.sum()} to copy')
    ns = np.clip(ss[mine] * np.median(ss[rest]) / np.median(ss[mine]), 0, 1)
    nv = np.clip(vv[mine] * np.median(vv[rest]) / np.median(vv[mine]), 0, 1)
    flat[mine] = hsv_rgb(hh[mine], ns, nv)
    px[..., :3] = flat.reshape(px.shape[0], px.shape[1], 3)
    put_pixels(col, px)
    print('tamed', p.name, int(mine.sum()), 'pixels above saturation', s_max)


def colour_like(p, src, ref):
    """Paint the part in another part's colours (`colour_like`, Álvaro 2026-12-23: the
    bun «the same color of the other haircuts»): every colour's hue, saturation and
    brightness moved by how far the part's typical colour is from `ref`'s, so its own
    shading and shine stay."""
    before = set(bpy.data.images)
    bpy.ops.import_scene.gltf(filepath=os.path.join(src, ref + '.glb'))
    added = list(bpy.context.selected_objects)
    rimgs = [o for o in added if o.type == 'MESH']
    rimg = part_images(rimgs[0])['color'] if rimgs else None
    if rimg is None:
        raise SystemExit(f'colour_like: {ref} has no colour picture')
    rh, rs, rv = rgb_hsv(pixels(rimg)[..., :3].reshape(-1, 3)[::7])
    keep = rs > 0.12
    th, ts, tv = np.median(rh[keep]), np.median(rs[keep]), np.median(rv[keep])
    for o in added:
        bpy.data.objects.remove(o)
    for img in set(bpy.data.images) - before:
        bpy.data.images.remove(img)
    col = part_images(p)['color']
    px = pixels(col)
    hh, ss, vv = rgb_hsv(px[..., :3].reshape(-1, 3))
    k = ss > 0.12
    mh, ms, mv = np.median(hh[k]), np.median(ss[k]), np.median(vv[k])
    d = (hh - mh + 0.5) % 1 - 0.5
    nh = (th + d * 0.5) % 1
    ns = np.clip(ss * ts / ms, 0, 1)
    nv = np.clip(vv * tv / mv, 0, 1)
    px[..., :3] = hsv_rgb(nh, ns, nv).reshape(px.shape[0], px.shape[1], 3)
    put_pixels(col, px)
    print('coloured like', ref, p.name, 'hue', round(float(mh), 3), '->', round(float(th), 3),
          'sat', round(float(ms), 2), '->', round(float(ts), 2), 'value', round(float(mv), 2), '->', round(float(tv), 2))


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


def cap(o, body, size, at, bottom, turn, spin, hug_to=0.45, squash=1.0, rest=None, centre=None, shell=None, open_=False, narrow=1.0):
    """A hat on the crown: turned, its lowest point at `bottom`, and its lower
    part (the band, up to `hug_to` of its height) hugging the head while the top
    keeps its shape. `squash` makes it lower for its width (hair whose cap is
    small for the ghost's wide head). A rigid hat with a brim (`rest`, a gap in
    metres, below 0 to sink a little) isn't hugged, which rippled the brim: it
    keeps its shape and comes down from above until it rests on the head.
    `centre` (lo, hi, fractions of its height) puts the middle of that slice of
    it at `at` instead of the middle of the whole: a mortarboard by its board and
    cap, not with its tassel hanging at one side. `open` (with `rest`): a ring
    such as a crown, whose closed floor Tripo put inside it, has that floor cut
    away first, so it comes down until its band sits on the head all round,
    not on its floor perched on top (Álvaro, 2026-12-22: «the crown should be
    closer to the head»), and what of it then sits inside the head, hidden,
    is cut too. `narrow` makes it that much narrower across than front to
    back, as the head is where the crown sits."""
    M = (Euler([math.radians(x) for x in turn]).to_matrix().to_4x4() @
         Matrix.Rotation(math.radians(spin), 4, 'Z') @ Matrix.Scale(size, 4) @
         Matrix.Diagonal((narrow, 1, squash, 1)))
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
    if open_:
        b = bmesh.new()
        b.from_mesh(o.data)
        a = np.array([v.co[:] for v in b.verts])
        zl, zh = a[:, 2].min(), a[:, 2].max()
        cx_, cy_ = (a[:, 0].min() + a[:, 0].max()) / 2, (a[:, 1].min() + a[:, 1].max()) / 2
        band = a[a[:, 2] < zl + 0.35 * (zh - zl)]
        R = np.hypot(band[:, 0] - cx_, band[:, 1] - cy_).max()
        floor = [f for f in b.faces if (lambda c: c.z < zl + 0.35 * (zh - zl) and math.hypot(c.x - cx_, c.y - cy_) < 0.8 * R)(f.calc_center_median())]
        bmesh.ops.delete(b, geom=floor, context='FACES')
        bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context='VERTS')
        b.to_mesh(o.data)
        b.free()
        o.data.update()
        print('open', o.name, 'floor faces cut', len(floor))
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
        if open_:
            b = bmesh.new()
            b.from_mesh(o.data)
            hidden = []
            for f in b.faces:
                c = f.calc_center_median()
                loc, nrm, _, d = tree.find_nearest(c)
                if loc is not None and (c - loc).dot(nrm) < 0 and d > 0.002:
                    hidden.append(f)
            bmesh.ops.delete(b, geom=hidden, context='FACES')
            bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context='VERTS')
            b.to_mesh(o.data)
            b.free()
            o.data.update()
            print('open', o.name, 'hidden faces cut', len(hidden))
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


def ears(o, body, size, at, cup_min=0.0, ahead=0.0, boom=None, drop=0.0, thin=1.0):
    """Headphones: each cup moved sideways onto the head at height `at`, the
    band brought down to rest on its top. Tripo's headphones are made for a
    narrow, tall head; the ghost's is wide and low. `cup_min`: the cups are only
    what is that far out from the middle, as a fraction of the width, so a
    headset's microphone arm, which hangs towards the middle, isn't taken for one.
    `ahead` moves it forward (metres); `boom` (a gap) lays the microphone arm
    round the face that far off it, slice by slice (`lay_boom`), and `drop`
    lowers its tip that far (metres) below where Tripo put it, and `thin`
    makes the microphone at its end that many times its size."""
    a = np.array([v.co[:] for v in o.data.vertices])
    z0, z1 = a[:, 2].min(), a[:, 2].max()
    cup = a[(a[:, 2] < z0 + 0.4 * (z1 - z0)) & (np.abs(a[:, 0]) > cup_min * (a[:, 0].max() - a[:, 0].min()))]
    cz = (cup[:, 2].min() + cup[:, 2].max()) / 2
    cy = (cup[:, 1].min() + cup[:, 1].max()) / 2
    x0, x1, y0, y1 = section(body, at)
    hx, hy = (x0 + x1) / 2, (y0 + y1) / 2 - ahead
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
    if boom is not None:
        # the arm runs in front of the cups, which are the back four fifths of the
        # lower part, and on between them, where the microphone's back is
        low = a[:, 2] < z0 + 0.4 * (z1 - z0)
        front = a[:, 1] < a[:, 1].min() + 0.18 * (a[:, 1].max() - a[:, 1].min())
        side = 1.0 if a[low & front, 0].mean() > 0 else -1.0
        inner = cup[cup[:, 0] * side > 0][:, 0] * side
        between = (a[:, 0] * side > -0.15 * inner.min()) & (a[:, 0] * side < 0.5 * inner.min())
        mic = low & (front | between)
        lay_boom(co, mic, tree, hx, hy + ahead, boom, drop, thin)
    o.data.vertices.foreach_set('co', co.ravel())
    o.data.update()


def lay_boom(co, mic, tree, hx, hy, gap, drop=0.0, thin=1.0, step=1.0, fade=10.0):
    """A headset's microphone arm laid round the face `gap` off it (Álvaro,
    2026-12-22: «the mic is going inside the ghost»): Tripo's arm runs straight
    from the cup towards the mouth, a chord through the ghost's wide round face.
    The arm is cut in slices by their angle round the head's axis (`step`
    degrees); each slice moves straight out from the axis as one piece, so the
    tube keeps its shape, until its innermost point is `gap` outside the face.
    The moves are smoothed along the arm, and fade to nothing over the last
    `fade` degrees before the cup, where the arm leaves it. First `thin` makes
    the microphone at the arm's end smaller, and `drop` bends the arm down, nothing at
    the cup and `drop` from halfway on, so it passes below the eye (Álvaro,
    2026-12-22: «the headset mic is into the eye»); the neck below 0.64 stays
    the collars' (zones.py)."""
    idx = np.where(mic)[0]
    if not len(idx):
        raise SystemExit('boom: no microphone arm found in front of the cups')
    ang = np.degrees(np.arctan2(co[idx, 1] - hy, co[idx, 0] - hx))
    root = ang.max() if abs(ang.max() + 90) > abs(ang.min() + 90) else ang.min()
    span = ang.max() - ang.min()
    if thin != 1.0:
        # the microphone, the last 22 degrees of the arm, made `thin` times its
        # size about its own middle, the tube tapering into it over 8 more
        dist = np.abs(root - ang)
        wk = np.array([sm(span - 30.0, span - 22.0, d_) for d_ in dist])
        c = co[idx[wk > 0.99]].mean(axis=0)
        co[idx] = c + (co[idx] - c) * (1 - (1 - thin) * wk)[:, None]
        ang = np.degrees(np.arctan2(co[idx, 1] - hy, co[idx, 0] - hx))
    if drop:
        co[idx, 2] -= drop * np.array([sm(0.0, 0.5 * span, abs(root - a_)) for a_ in ang])
    q = co[idx]
    rad = np.hypot(q[:, 0] - hx, q[:, 1] - hy)
    lo_a = ang.min()
    bins = np.floor((ang - lo_a) / step).astype(int)
    nb = bins.max() + 1
    need = np.zeros(nb)
    for k in range(nb):
        m = bins == k
        if not m.any():
            continue
        i = np.argmin(np.where(m, rad, np.inf))
        a_ = math.radians(ang[i])
        d = Vector((math.cos(a_), math.sin(a_), 0))
        axis = Vector((hx, hy, q[i, 2]))
        hit = tree.ray_cast(axis + d * 1.0, -d, 1.0)[0]
        if hit is not None:
            need[k] = max(0.0, (hit - axis).length + gap - rad[i])
    # the cup is at the arm's end farther from the front (-90 degrees)
    root_hi = abs(ang.max() + 90) > abs(ang.min() + 90)
    mids = lo_a + (np.arange(nb) + 0.5) * step
    end = ang.max() if root_hi else ang.min()
    w = np.array([sm(0.0, fade, abs(end - m_)) for m_ in mids])
    out = need.copy()
    for _ in range(8):
        pad = np.concatenate([out[:1], out, out[-1:]])
        out = np.maximum((pad[:-2] + 2 * pad[1:-1] + pad[2:]) / 4, need)
    out *= w
    th = np.radians(ang)
    co[idx, 0] += np.cos(th) * out[bins]
    co[idx, 1] += np.sin(th) * out[bins]
    print('boom laid round the face, most moved', round(float(out.max()), 3), 'over', nb, 'slices')


def perch(o, body, size, toward, sink, lean=1.0, shift=(0.0, 0.0)):
    """Sit a small thing on the head where a line from the head's middle in
    direction `toward` meets the surface, sunk into it by `sink` of its height,
    standing between straight up (`lean` 0) and along the surface (`lean` 1).
    `shift` (metres, x and y) moves that line, for a thing whose middle isn't
    its box's: a mug's handle stretches its box to one side."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    c = Vector(body_axis(body, 0.72)) + Vector((shift[0], shift[1], 0))
    d = Vector(toward).normalized()
    hit, n, _, _ = tree.ray_cast(c + d * 2, -d, 2)
    up = Vector((0, 0, 1)).lerp(n, lean).normalized()
    o.data.transform(Matrix.Scale(size, 4))
    lo, hi = bounds([o])
    o.data.transform(Matrix.Translation((0, 0, -lo.z - sink * (hi.z - lo.z))))
    o.data.transform(Matrix.Translation(hit) @ up.to_track_quat('Z', 'Y').to_matrix().to_4x4())


def placed(o, m, head=Matrix()):
    """Move, turn and size a part as Álvaro placed it by hand on the creator
    page ("Place a part yourself"): `m` is the change he made, the 16 numbers
    the page saves (column by column, in glTF's axes, y up)."""
    G = Matrix([m[0:4], m[4:8], m[8:12], m[12:16]]).transposed()
    C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # glTF to Blender
    bpy.context.view_layer.update()
    o.matrix_world = head @ C @ G @ C.inverted() @ head.inverted() @ o.matrix_world


def cups(o, moves, shrink=1.0, rise=0.0, hug=0.0, head=Matrix()):
    """Headphones with each cup moved by hand (`moves`: 'L' and/or 'R', the 16
    numbers the creator page saves for that cup, as for `placed`). Each cup moves
    as one piece; the band only slides, by a mix of the two cups' moves, so it
    stays a smooth arch, and bends into each cup over a short stretch above it.
    The page bends it the same way while he drags."""
    C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    D = {}
    for s in ('L', 'R'):
        m = moves.get(s)
        D[s] = head @ C @ Matrix([m[0:4], m[4:8], m[8:12], m[12:16]]).transposed() @ C.inverted() @ head.inverted() if m else Matrix()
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



def keep_rigid(p, before, box, round_=False, soft=0.08):
    """`rigid`: the patch of a worn part inside `box` ((x0, x1), (y0, y1), (z0, z1),
    fractions of its extent before it was fitted) keeps its own shape: fitted, a sash
    was stretched wider than tall (`wear`'s sizes differ by axis) and bent round the
    body, and its rosette came out a squashed oval (Álvaro, 2026-12-23: «the flower/badge
    shouldnt be that deformed, it should have more a circular regular shape»). The patch
    goes back to its shape before the fit, then is moved, turned and sized as one to sit
    where the fit put it (the best such move, Umeyama's). Its edge, `soft` of the part's
    size wide, blends into the fitted rest, so the band it sits on stays whole. `round`:
    made round first, its narrower way stretched to its wider, in its own flat plane."""
    co = np.array([v.co[:] for v in p.data.vertices])
    if len(co) != len(before):
        raise SystemExit(f'{p.name}: `rigid` needs the same points as before the fit ({len(co)} now, {len(before)} then)')
    lo, hi = before.min(0), before.max(0)
    (x0, x1), (y0, y1), (z0, z1) = box
    f0, f1 = lo + np.array((x0, y0, z0)) * (hi - lo), lo + np.array((x1, y1, z1)) * (hi - lo)
    inside = np.all((before >= f0) & (before <= f1), 1)
    if inside.sum() < 50:
        raise SystemExit(f'{p.name}: `rigid` {box} holds {int(inside.sum())} points')
    # how deep inside the box each point is, in part sizes: 1 at `soft` in, 0 at its edge
    depth = np.minimum(before - f0, f1 - before).min(1) / max(hi - lo)
    w = sm_array(0.0, soft, depth) * inside
    core = w > 0.999
    A, B = before[core], co[core]
    ca, cb = A.mean(0), B.mean(0)
    A0 = before - ca
    if round_:
        Ac = A - ca
        V = np.linalg.eigh(Ac.T @ Ac)[1]          # ascending: V[:, 0] its flat way
        e = A0 @ V
        ec = Ac @ V
        span = ec.max(0) - ec.min(0)
        e[:, 1] *= span[2] / max(span[1], 1e-9)   # the narrower in-plane way to the wider
        A0 = e @ V.T
    U, S, Wt = np.linalg.svd((B - cb).T @ A0[core])
    d = np.sign(np.linalg.det(U @ Wt))
    D = np.diag([1, 1, d])
    Rm = U @ D @ Wt
    k = (S * np.diag(D)).sum() / (A0[core] ** 2).sum()
    rig = cb + k * A0 @ Rm.T
    new = co + w[:, None] * (rig - co)
    for i in np.where(w > 0)[0]:
        p.data.vertices[i].co = new[i]
    p.data.update()
    held = new[core]
    hc = held.mean(0)
    nrm = np.linalg.eigh((held - hc).T @ (held - hc))[1][:, 0]
    nrm = nrm if nrm[1] < 0 else -nrm                 # towards the front
    flat = (held - hc) - np.outer((held - hc) @ nrm, nrm)
    print('rigid', p.name, int(core.sum()), 'points held,', int(((w > 0) & ~core).sum()), 'blended, size', round(k, 3),
          'moved at most', round(float(np.abs(new - co).max()), 4))
    return hc, nrm, float(np.linalg.norm(flat, axis=1).max())


def round_button(p, at, normal, r, seg=64):
    """`button` (the sash's rosette, Álvaro, 2026-12-24: «i want the inner circle of teh
    flower to be more regular circle»): the rosette's middle, a dome Tripo drew a little
    out of round, is cut away and made again as a true circle of radius `r` round `at`
    ((x, z) of its middle seen from the front, once fitted), facing the way the rosette
    faces (`normal`). It is as proud as the old one, its edge goes back to where the petals
    begin, and it takes the colour of the old middle."""
    normal = Vector(normal).normalized()
    b = bmesh.new()
    b.from_mesh(p.data)
    uv = b.loops.layers.uv.active
    b.verts.ensure_lookup_table()
    from mathutils.bvhtree import BVHTree
    b.faces.ensure_lookup_table()
    hit, _, fi, _ = BVHTree.FromBMesh(b).ray_cast(Vector((at[0], -5.0, at[1])), Vector((0, 1, 0)))
    if hit is None:
        raise SystemExit(f'{p.name}: `button` found no surface at {at}')
    centre = hit
    loop = min(b.faces[fi].loops, key=lambda l: (l.vert.co - hit).length)
    look = (loop[uv].uv.copy() if uv else None, b.faces[fi].material_index)

    def radial(c):
        d = c - centre
        return (d - normal * d.dot(normal)).length, d.dot(normal)
    rim = [h for v in b.verts for d, h in [radial(v.co)] if r < d < 1.15 * r and h > -0.5 * r]
    if len(rim) < 10:
        raise SystemExit(f'{p.name}: `button` found no petals round its middle')
    deep = -float(np.median(rim))           # how far the old dome stood proud of the petals
    # the old middle: what is inside the circle, and what of its rim, out of round, stands
    # proud of the petals just outside it
    gone = [f for f in b.faces if all((d < r * 0.99 and h > -deep - 0.004) or (d < r * 1.1 and h > -0.6 * deep)
                                      for v in f.verts for d, h in [radial(v.co)])]
    bmesh.ops.delete(b, geom=gone, context='FACES')
    u = normal.orthogonal().normalized()
    w = normal.cross(u)
    prof = [(0.45, -0.08), (0.75, -0.25), (0.92, -0.5), (1.0, -0.8), (1.0, -1.15), (0.92, -1.3)]
    rings = [[b.verts.new(centre + normal * (deep * h) + (u * math.cos(2 * math.pi * k / seg) + w * math.sin(2 * math.pi * k / seg)) * r * fr)
              for k in range(seg)] for fr, h in prof]
    pole = b.verts.new(centre)
    made = [b.faces.new((pole, rings[0][(k + 1) % seg], rings[0][k])) for k in range(seg)]
    for a_, c_ in zip(rings, rings[1:]):
        made += [b.faces.new((a_[k], a_[(k + 1) % seg], c_[(k + 1) % seg], c_[k])) for k in range(seg)]
    for f in made:
        f.normal_update()
    if made[0].normal.dot(normal) < 0:
        bmesh.ops.reverse_faces(b, faces=made)
    for f in made:
        f.material_index, f.smooth = look[1], True
        if look[0] is not None:
            for l in f.loops:
                l[uv].uv = look[0]
    b.to_mesh(p.data)
    b.free()
    print('button', p.name, 'radius', r, 'proud', round(deep, 4), len(gone), 'faces made round')
    return centre


def ease_off(o, other, gap, rounds=3, spread=12):
    """Ease mesh `o` out of `other` to `gap` above it: each round, how far each point is
    inside (or nearer than `gap`) is worked out along `other`'s normal, smoothed `spread`
    times over `o`'s edges so neighbours move together, and applied."""
    from mathutils.bvhtree import BVHTree
    Mo = other.matrix_world
    tree = BVHTree.FromPolygons([Mo @ v.co for v in other.data.vertices], [f.vertices[:] for f in other.data.polygons])
    M, Mi = o.matrix_world, o.matrix_world.inverted()
    n = len(o.data.vertices)
    nb = [[] for _ in range(n)]
    for e in o.data.edges:
        a_, b_ = e.vertices
        nb[a_].append(b_)
        nb[b_].append(a_)
    for _ in range(rounds):
        d = np.zeros((n, 3))
        for v in o.data.vertices:
            q = M @ v.co
            hit, nr, _, _ = tree.find_nearest(q)
            if hit is not None and (q - hit).dot(nr) < gap:
                d[v.index] = np.array(nr) * (gap - (q - hit).dot(nr))
        if not d.any():
            break
        for _ in range(spread):
            # each point takes the larger of its own push and its neighbours' average
            avg = np.array([d[x].mean(0) if x else d[i] for i, x in enumerate(nb)])
            d = np.where((np.linalg.norm(avg, axis=1) > np.linalg.norm(d, axis=1))[:, None], avg, d)
        for v in o.data.vertices:
            v.co = Mi @ (M @ v.co + Vector(d[v.index]))
    print('eased', o.name, 'off', other.name)


def even_petals(p, centre, normal, r_in, r_out, back):
    """`petals` (the sash's rosette, Álvaro, 2026-12-24: «the lower part of the flower doesnt
    look as good as the top petals»): Tripo crushed the rosette's lower petals into the band.
    The petals' front layer (between `r_in` and `r_out` of the middle, no more than `back`
    behind its top) is made again as the upper half mirrored onto the lower. The middle, the
    band and the tails behind are left as they are."""
    normal = Vector(normal).normalized()
    up = (Vector((0, 0, 1)) - normal * normal.z).normalized()
    right = normal.cross(up)
    b = bmesh.new()
    b.from_mesh(p.data)
    uv = b.loops.layers.uv.active

    def where(c):
        d = c - centre
        return d.dot(up), d.dot(right), d.dot(normal)

    def petal(f):
        for v in f.verts:
            u_, x_, h_ = where(v.co)
            if not (r_in < math.hypot(u_, x_) < r_out and h_ > -back):
                return False
        return True
    layer = [f for f in b.faces if petal(f)]
    if len(layer) < 50:
        raise SystemExit(f'{p.name}: `petals` found {len(layer)} faces of petals')
    src = [f for f in layer if where(f.calc_center_median())[0] > 0]
    gone = [f for f in layer if where(f.calc_center_median())[0] <= 0]
    looks = [(f, [l[uv].uv.copy() for l in f.loops] if uv else None, [v.co.copy() for v in f.verts]) for f in src]
    bmesh.ops.delete(b, geom=gone, context='FACES')
    for f, uvs, cos in looks:
        # mirrored across the level line through the middle, so each face is turned over
        vs = [b.verts.new(c - up * (2 * (c - centre).dot(up))) for c in cos][::-1]
        nf = b.faces.new(vs)
        nf.material_index, nf.smooth = f.material_index, True
        if uvs:
            for l, u_ in zip(nf.loops, uvs[::-1]):
                l[uv].uv = u_
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=0.0004)
    b.to_mesh(p.data)
    b.free()
    print('petals', p.name, len(gone), 'faces made again from', len(src))


def split_sleeves(p, g, lim, whole=False, clear=0.0):
    """Sleeves (|x| > lim) as their own parts, hanging from the arms. `whole`
    (`sleeves_whole`): each sleeve is only the largest piece joined beyond `lim`, and the
    rest stays on the body. The cut at `lim` runs down a coat's side, and its stray
    triangles went with the sleeve and hung in the air below it (the lab coat, Álvaro,
    2026-12-24: «there are still some noise there that we should smooth»). `clear`
    (`sleeves_clear`): the sleeve is eased out of its arm, where the arm showed through it in
    dents, by a push worked out per point and smoothed over the sleeve before it is applied
    (`ease_off`): pushed point by point, it grew spikes."""
    b = bmesh.new()
    b.from_mesh(p.data)
    b.faces.ensure_lookup_table()
    sleeve = {}
    for side in (1, -1):
        cand = {f.index for f in b.faces if side * f.calc_center_median().x > lim}
        if whole:
            best, seen = set(), set()
            for start in cand:
                if start in seen:
                    continue
                piece, todo = set(), [start]
                while todo:
                    i = todo.pop()
                    if i in piece:
                        continue
                    piece.add(i)
                    todo += [f.index for e in b.faces[i].edges for f in e.link_faces if f.index in cand and f.index not in piece]
                seen |= piece
                best = max(best, piece, key=len)
            print('sleeve', side, len(best), 'faces kept of', len(cand))
            cand = best
        sleeve[side] = cand
    b.free()
    for arm, side in (('arm_L', 1), ('arm_R', -1)):
        s = p.copy()
        s.data = p.data.copy()
        bpy.context.scene.collection.objects.link(s)
        b = bmesh.new()
        b.from_mesh(s.data)
        b.faces.ensure_lookup_table()
        bmesh.ops.delete(b, geom=[f for f in b.faces if f.index not in sleeve[side]], context='FACES')
        b.to_mesh(s.data)
        b.free()
        s.name = p.name + '-sleeve_' + arm[-1]
        if clear:
            ease_off(s, g[arm], clear)
        s.parent = g[arm]
        s.matrix_parent_inverse = g[arm].matrix_world.inverted()
    b = bmesh.new()
    b.from_mesh(p.data)
    b.faces.ensure_lookup_table()
    bmesh.ops.delete(b, geom=[f for f in b.faces if f.index in sleeve[1] | sleeve[-1]], context='FACES')
    b.to_mesh(p.data)
    b.free()


def coat_look(b, uv):
    """The picture's spot under the middle of a part's back: its plain colour,
    for a part made one colour (`flat_look`)."""
    b.verts.ensure_lookup_table()
    co = np.array([v.co[:] for v in b.verts])
    zmid = (co[:, 2].min() + co[:, 2].max()) / 2
    back = int(np.argmax(co[:, 1] - 2 * np.abs(co[:, 0]) - 2 * np.abs(co[:, 2] - zmid)))
    loop = b.verts[back].link_loops[0]
    return loop[uv].uv.copy()


def polish(p, rounds):
    """Smooth a part's surface `rounds` times, keeping its volume (Blender's
    corrective smooth), welded first so it smooths across Tripo's seams."""
    weld(p)
    bpy.context.view_layer.objects.active = p
    m = p.modifiers.new('polish', 'CORRECTIVE_SMOOTH')
    m.iterations, m.factor, m.smooth_type, m.use_only_smooth = rounds, 0.8, 'LENGTH_WEIGHTED', True
    with bpy.context.temp_override(object=p):
        bpy.ops.object.modifier_apply(modifier='polish')
    print('polished', p.name, rounds)


def page_marks(points):
    """Marks painted on the 3D review page (its db collection `marks`) as Blender points: each
    {x, y, z, r} (or [x, y, z, r]) is in the part glb's own glTF scene frame, y up and z to the
    front, which the creator exports from Blender's world with no node transforms, so the point is
    (x, -z, y) here and r keeps its length."""
    out = []
    for m in points:
        x, y, z, r = (m['x'], m['y'], m['z'], m['r']) if isinstance(m, dict) else m
        out.append((x, -z, y, r))
    if not out:
        raise ValueError('page_marks: no marks given')
    return np.array(out, dtype=float)


def _laplace_solve(K, inside, rhs, x):
    """Conjugate gradients for K restricted to the `inside` points (K symmetric, positive there
    once some point outside is held), on each column of x at once."""
    def A(z):
        full = np.zeros((len(inside), x.shape[1]))
        full[inside] = z
        return K(full)[inside]
    r = rhs - A(x)
    d = r.copy()
    rr = (r * r).sum(0)
    for _ in range(4 * int(inside.sum()) + 50):
        Ad = A(d)
        a = rr / np.maximum((d * Ad).sum(0), 1e-30)
        x = x + a * d
        r = r - a * Ad
        new = (r * r).sum(0)
        if new.max() < 1e-20:
            break
        d = r + new / np.maximum(rr, 1e-30) * d
        rr = new
    return x


def lift_marks(co, e, w, rounds):
    """The marked points (w > 0) replaced by a smoothed copy of the part, lifted back to meet the
    rest where the marks end. Smoothing everywhere takes the dents out but also sinks the whole
    surface a little; how far each unmarked point sank is known, so that sinking is spread
    smoothly across the marks (a harmonic fill, every unmarked point held) and added back. The
    marked patch keeps the part's own curve and meets its edge without a step; blended in by the
    marks' soft edge."""
    n = len(co)
    inside = w > 0
    deg = np.bincount(e.ravel(), minlength=n).astype(float)
    def nbr(x):
        return np.stack([np.bincount(e[:, 0], x[e[:, 1], k], n) + np.bincount(e[:, 1], x[e[:, 0], k], n)
                         for k in range(x.shape[1])], 1)
    smooth = co.copy()
    for _ in range(rounds):
        smooth += 0.5 * (nbr(smooth) / np.maximum(deg, 1)[:, None] - smooth)
    sank = co - smooth
    def K(x):   # graph Laplacian, D - A
        return deg[:, None] * x - nbr(x)
    held = sank.copy()
    held[inside] = 0
    fill = _laplace_solve(K, inside, -K(held)[inside], sank[inside].copy())
    out = co.copy()
    out[inside] += w[inside][:, None] * (smooth[inside] + fill - co[inside])
    return out


def polish_marks(p, marks, rounds=60):
    """Smooth a part only inside the marked spheres (rows of x, y, z, r in Blender's world): fully
    within r, fading to nothing at 1.5 r. The rest of the surface stays exactly as it was and holds
    the patch's edge in place, and so does an open edge (lift_marks). `rounds` of smoothing make
    the smoothed copy, counted for 20000 triangles as `polish`'s."""
    weld(p)
    mw = p.matrix_world
    co = np.array([(mw @ v.co)[:] for v in p.data.vertices])
    w = np.zeros(len(co))
    for x, y, z, r in marks:
        d = np.linalg.norm(co - (x, y, z), axis=1)
        w = np.maximum(w, 1 - sm_array(r, 1.5 * r, d))
    b = bmesh.new()
    b.from_mesh(p.data)
    w[[v.index for v in b.verts if v.is_boundary]] = 0
    b.free()
    inside = np.flatnonzero(w > 0)
    if not len(inside):
        raise ValueError(f'polish_marks: no point of {p.name} lies within its {len(marks)} marks')
    e = np.zeros(len(p.data.edges) * 2, dtype=np.int64)
    p.data.edges.foreach_get('vertices', e)
    e = e.reshape(-1, 2)
    rounds = max(rounds, round(rounds * len(p.data.polygons) / 20000))
    pts = lift_marks(co, e, w, rounds)
    inv = mw.inverted()
    for i in inside:
        p.data.vertices[i].co = inv @ Vector(pts[i])
    p.data.update()
    print('polished marks', p.name, len(marks), 'marks', len(inside), 'points', rounds, 'rounds')
    return inside


def flat_look(p):
    """One colour all over, the picture's at the middle of its back (as a coat's
    new faces): Tripo painted marks and blotches on the travel pillow."""
    b = bmesh.new()
    b.from_mesh(p.data)
    uv = b.loops.layers.uv.active
    look = coat_look(b, uv)
    for f in b.faces:
        f.smooth = True
        for l in f.loops:
            l[uv].uv = look
    b.to_mesh(p.data)
    b.free()
    print('one colour', p.name, tuple(round(x, 3) for x in look))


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
    global HEAD
    reset()
    HEAD = head_turn(*STRAIGHTEN[name]) if name in STRAIGHTEN else Matrix()
    g = load_ghost(src, STRAIGHTEN.get(name))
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
        if 'remake' in o:
            p = remake(p, o['remake'])
        # `pieces`: parts of a cap placed on their own (a pigtail's bunches, hanging at
        # the sides), cut off as Tripo made it, before `trim` cuts or sizes the rest
        pieces = split_pieces(p, [pc['box'] for pc in o['pieces']]) if 'pieces' in o else []
        frame = trim(p, o)
        if 'recolour' in o:
            recolour(p, o['recolour'])
        if 'colour_like' in o:
            colour_like(p, src, o['colour_like'])
        if 'tame' in o:
            tame(p, o['tame'])
        for spec in o.get('calm', []):
            calm(p, spec)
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
            before = np.array([v.co[:] for v in p.data.vertices])   # for `rigid`
            wear(p, body, o['top'], o['fit'], o.get('sz', 1.0), o.get('ring', 0.18), o.get('height'))
            if o.get('front'):
                # `front`: a flat thing worn on the front only (an apron's bib), moved from
                # the body's middle to its front: hugged from the middle, its back face
                # would wrap round the back
                a = np.array([v.co[:] for v in p.data.vertices])
                p.data.transform(Matrix.Translation((0, section(body, o['top'] - 0.1)[2] - a[:, 1].max(), 0)))
            bpy.context.view_layer.update()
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
                if 'polish' in o:
                    # `polish`: smoothed again, as a whole, so Tripo's dents and the hug's
                    # ripples go and it is one smooth surface (the travel pillow, Álvaro,
                    # 2026-12-22: «remove the marks on it to be fully smooth»)
                    # rounds given for a part of 20000 triangles, as the preview fits: smoothing
                    # spreads about one edge a round, so a denser part takes more for the same
                    # smoothness (the creator's detailed fit, baked onto the light one, kept the
                    # coats' sleeve dents that the preview had smoothed away); never fewer than given
                    polish(p, max(o['polish'], round(o['polish'] * len(p.data.polygons) / 20000)))
                if 'marks' in o:
                    # `marks`: smoothed only where noise was painted on the review page
                    # (page_marks), from a copy smoothed `marks_rounds` times, so the rest stays
                    polish_marks(p, page_marks(o['marks']), o.get('marks_rounds', 60))
                if 'push' in o:
                    # `push`: a plump thing (a travel pillow) hugged by its inner face per
                    # bin still dipped into the body between bins: every point pushed out
                    print('pushed', pname, push_out(p, body, o['push']))
                if o.get('flat'):
                    flat_look(p)
                if 'tie' in o:
                    drape(p, body, below, o['hug'], o['tie'])
                if 'rigid' in o:
                    held = keep_rigid(p, before, o['rigid']['box'], o['rigid'].get('round', False), o['rigid'].get('soft', 0.08))
                    if 'button' in o['rigid']:
                        x, z, r = o['rigid']['button']
                        mid = round_button(p, (x, z), held[1], r)
                        if 'petals' in o['rigid']:
                            r_out, back = o['rigid']['petals']
                            even_petals(p, mid, held[1], r * 0.98, r_out, back)
                if 'sleeves' in o:
                    split_sleeves(p, g, o['sleeves'], o.get('sleeves_whole', False), o.get('sleeves_clear', 0.0))
                if 'cut_out' in o:
                    print('cut out', pname, cut_out(p))
                if 'neck_strap' in o:
                    neck_strap(p, body, o['neck_strap'], drape=bool(o.get('neck_drape')))
            else:
                print('pushed', pname, push_out(p, body))
        elif kind == 'beads':
            beads(p, body, o['count'], o['front'], o['back'], o.get('gap', 0.003), o.get('made', 16), o.get('sag', 1.0), o.get('bead'))
        elif kind == 'perch':
            perch(p, body, o['size'], o['toward'], o['sink'], o.get('lean', 1.0), o.get('shift', (0.0, 0.0)))
        elif kind == 'lanyard':
            lanyard(p, body, o['size'], o['card'], o['ring'], os.path.join(src, 'badge-look'))
        elif kind == 'cap':
            placed_as = cap(p, body, o['size'], o['at'], o['bottom'], o['turn'], o['spin'], o.get('hug_to', 0.45), o.get('squash', 1.0), o.get('rest'), o.get('centre'), o.get('shell'), o.get('open', False), o.get('narrow', 1.0))
            for q, pc in zip(pieces, o.get('pieces', [])):
                if pc.get('stay'):
                    stay_piece(q, body, placed_as @ frame, pc.get('out', 0.0), pc.get('size', 1.0))
                else:
                    place_piece(q, body, o['size'] * pc.get('size', 1.0), pc['z'], pc['toward'], pc['hang'], pc.get('out', 0.0))
            if pieces:
                with bpy.context.temp_override(active_object=p, selected_editable_objects=[p] + pieces):
                    bpy.ops.object.join()
        elif kind == 'ears':
            ears(p, body, o['size'], o['at'], o.get('cup_min', 0.0), o.get('ahead', 0.0), o.get('boom'), o.get('drop', 0.0), o.get('thin', 1.0))
        elif kind == 'put':
            p.data.transform(Euler([math.radians(x) for x in o['turn']]).to_matrix().to_4x4() @ Matrix.Scale(o['size'], 4))
            # `flatten`: thinner front to back (an apron's panel, made as a thick slab)
            p.data.transform(Matrix.Diagonal((1, o.get('flatten', 1.0), 1, 1)))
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
            if o.get('flush'):
                flush(p, body, o.get('gap', 0.004), bool(o.get('back')))
            if 'neck_strap' in o:
                neck_strap(p, body, o['neck_strap'], drape=bool(o.get('neck_drape')))
            if 'strap' in o:
                hang(p, body, o['strap'], os.path.join(src, 'badge-look'), o.get('strap_width', 0.024), o.get('lug', 0.0), o.get('strap_reach', 0.3), o.get('strap_own', False), o.get('strap_drape', False), o.get('strap_lead'), o.get('strap_loop', False), o.get('strap_hinges', False), o.get('strap_rise', 0.35), o.get('strap_climb', (0.2, 0.75)), o.get('lug_style', 'top'), o.get('strap_sink', 0.0), o.get('lug_thick', 0.28))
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
            placed(p, o['place'], HEAD if o.get('placed_tilted') else Matrix())
        if 'cups' in o:
            cups(p, o['cups'], o.get('shrink', 1.0), o.get('rise', 0.0), o.get('band_gap', 0.0), HEAD if o.get('placed_tilted') else Matrix())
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
