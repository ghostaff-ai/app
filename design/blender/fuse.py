"""The body and its arms made one surface, so no line shows where they meet.

The arms are their own meshes pushed into the body. Baked apart, colour and
shine jumped where an arm goes in, and even with those matched the corner
between the two surfaces read as a scar (Álvaro, 2026-12-19). Here the body and
arms, as posed, are rebuilt as one closed surface (a voxel remesh), the corner is
smoothed into a curve, and the result is cut and baked from the three originals.

Only for arms at rest. A raised arm uncovers the flat socket Tripo cut into the
body where the arm hung; filled with the arm's root, it still showed as a disc
(tried 2026-12-19), so posed agents keep their arms apart.

The arms stay as empty nodes at their shoulders, with what they held hanging from
them, and each carries its wrist (`wrist`, `wrist_axis`, `wrist_r`, in glTF's
axes and the node's own frame) for the creator page.
"""
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from normalise import only


def _sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _world_copy(o):
    c = o.copy()
    c.data = o.data.copy()
    bpy.context.scene.collection.objects.link(c)
    c.parent = None
    c.data.transform(o.matrix_world)
    c.matrix_world.identity()
    return c


def _bvh(o):
    me = o.data
    return BVHTree.FromPolygons([o.matrix_world @ v.co for v in me.vertices], [p.vertices[:] for p in me.polygons])


def _wrist(arm):
    """The wrist in the arm's own frame: 80 % of the way to its tip, centred in the arm."""
    pts = np.array([v.co[:] for v in arm.data.vertices])
    tip = pts[np.argmax((pts ** 2).sum(1))]
    ax = tip / np.linalg.norm(tip)
    at = tip * 0.8
    near = pts[np.abs((pts - at) @ ax) < 0.012]
    rad = (near - at) - np.outer((near - at) @ ax, ax)
    c = rad.mean(0)
    r = float(np.linalg.norm(rad - c, axis=1).mean())
    g = lambda v: [float(v[0]), float(v[2]), float(-v[1])]   # Blender to glTF axes
    return g(at + c), g(ax), r


def fuse(body, arms, tris, voxel=0.0035, reach=0.04, rounds=40, shoulder=0.14):
    """One low mesh for `body` and `arms` (originals, at rest), cut to `tris`."""
    src = [_world_copy(o) for o in [body] + arms]
    bpy.ops.object.select_all(action='DESELECT')
    for o in src:
        o.select_set(True)
    bpy.context.view_layer.objects.active = src[0]
    bpy.ops.object.join()
    low = src[0]
    low.name = 'body-fused'
    for uv in list(low.data.uv_layers):
        low.data.uv_layers.remove(uv)
    m = low.modifiers.new('one', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    only(low)
    bpy.ops.object.modifier_apply(modifier='one')
    # the corner: points near both the body and an arm, smoothed into a curve
    hb = _bvh(body)
    ha = [_bvh(a) for a in arms]
    co = [v.co.copy() for v in low.data.vertices]
    db = np.array([hb.find_nearest(p)[3] for p in co])
    da = np.array([min(h.find_nearest(p)[3] for h in ha) for p in co])
    # only round the shoulders: lower down, where a hand nearly touches the body,
    # rounding would web the two together
    ds = np.array([min((p - a.matrix_world.translation).length for a in arms) for p in co])
    w = (1 - _sm(0, reach, db)) * (1 - _sm(0, reach, da)) * (1 - _sm(shoulder * 0.7, shoulder, ds))
    vg = low.vertex_groups.new(name='corner')
    for i in np.nonzero(w > 0.001)[0]:
        vg.add([int(i)], float(w[i]), 'REPLACE')
    s = low.modifiers.new('round', 'SMOOTH')
    s.factor = 0.8
    s.iterations = rounds
    s.vertex_group = 'corner'
    bpy.ops.object.modifier_apply(modifier='round')
    n = sum(len(p.vertices) - 2 for p in low.data.polygons)
    d = low.modifiers.new('cut', 'DECIMATE')
    d.ratio = tris / max(n, 1)
    d.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='cut')
    low.vertex_groups.clear()
    # where an arm's tip nearly touches the body the cut leaves slivers, some
    # turned inside out: they showed as specks
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.dissolve_degenerate(threshold=0.0005)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode='OBJECT')
    print('fused', n, '->', sum(len(p.vertices) - 2 for p in low.data.polygons), 'tris;', int((w > 0.5).sum()), 'corner points')
    return low


def arm_nodes(arms):
    """Empty nodes where the arms were, with their wrists and what they held."""
    out = []
    for a in arms:
        e = bpy.data.objects.new(a.name + '-node', None)
        bpy.context.scene.collection.objects.link(e)
        e.matrix_world = a.matrix_world
        e['wrist'], e['wrist_axis'], e['wrist_r'] = _wrist(a)
        for child in list(a.children):
            mw = child.matrix_world.copy()
            child.parent = e
            child.matrix_world = mw
        out.append(e)
    return out


def flatten_corners(low, body, arms, reach=0.04):
    """The normal map flat over the rounded corners: it holds the originals' sharp
    corner, which would draw the line back onto the smooth surface."""
    hb = _bvh(body)
    ha = [_bvh(a) for a in arms]
    me = low.data
    W = low.matrix_world
    w = []
    for v in me.vertices:
        p = W @ v.co
        db = hb.find_nearest(p)[3]
        da = min(h.find_nearest(p)[3] for h in ha)
        w.append(float((1 - _sm(0, reach, db)) * (1 - _sm(0, reach, da))))
    w = np.minimum(1, np.array(w) * 3)
    nt = me.materials[0].node_tree
    tn = next(n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image.name.endswith('-normal'))
    img = tn.image
    ka = me.attributes.new('corner', 'FLOAT', 'POINT')
    ka.data.foreach_set('value', w)
    out = bpy.data.images.new(img.name + '-flat', img.size[0], img.size[1], alpha=False)
    out.colorspace_settings.name = 'Non-Color'
    outn = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    surface = outn.inputs['Surface'].links[0].from_socket
    a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'corner'
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    mix.inputs[7].default_value = (0.5, 0.5, 1, 1)
    emit = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(a.outputs['Fac'], mix.inputs['Factor'])
    nt.links.new(tn.outputs['Color'], mix.inputs[6])
    nt.links.new(mix.outputs[2], emit.inputs['Color'])
    nt.links.new(emit.outputs['Emission'], outn.inputs['Surface'])
    tgt = nt.nodes.new('ShaderNodeTexImage'); tgt.image = out
    for n in nt.nodes:
        n.select = False
    tgt.select = True
    nt.nodes.active = tgt
    sc = bpy.context.scene
    only(low)
    sc.render.bake.use_selected_to_active = False
    sc.render.bake.margin = 8
    bpy.ops.object.bake(type='EMIT')
    img.pixels = out.pixels[:]
    img.pack()
    nt.links.new(surface, outn.inputs['Surface'])
    for n in (a, mix, emit, tgt):
        nt.nodes.remove(n)
    bpy.data.images.remove(out)
    me.attributes.remove(me.attributes['corner'])

