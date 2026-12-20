"""Shared by retopo.py and light_agent.py: give a light shell new texture
coordinates and bake a detailed model's colour, shine and relief onto it."""
import bpy, os, math
import numpy as np
from normalise import only


def unwrap(low, angle=60, margin=0.004):
    only(low)
    bpy.ops.object.shade_smooth()
    for uv in list(low.data.uv_layers):
        low.data.uv_layers.remove(uv)
    low.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')


def use_gpu(sc):
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 4
    prefs = bpy.context.preferences.addons['cycles'].preferences
    # BAKE_CPU=1 when something else holds the graphics card's memory: out of
    # memory, Cycles bakes white without failing
    for kind in () if os.environ.get('BAKE_CPU') else ('OPTIX', 'CUDA'):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            if any(d.type == kind for d in prefs.devices):
                for d in prefs.devices:
                    d.use = d.type == kind
                sc.cycles.device = 'GPU'
                return kind
        except TypeError:
            continue
    sc.cycles.device = 'CPU'
    return 'CPU'


def bake_onto(high, low, TEX=2048):
    """light.py's bake: colour and shine through emission, then tangent normals.
    `high` is the original, or a list of originals (a body and its arms made one)."""
    highs = list(high) if isinstance(high, (list, tuple)) else [high]
    sc = bpy.context.scene
    print('bake on', use_gpu(sc))

    def image(nm, size, data):
        img = bpy.data.images.new(nm, size, size, alpha=False)
        if data:
            img.colorspace_settings.name = 'Non-Color'
        return img

    tag = low.name
    colour = image(tag + '-colour', TEX, False)
    normal = image(tag + '-normal', TEX, True)
    shine = image(tag + '-shine', TEX // 2, True)   # glTF metal/rough: G rough, B metal
    mat = bpy.data.materials.new(tag + '-light')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = colour
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = normal
    ts = nt.nodes.new('ShaderNodeTexImage'); ts.image = shine
    nm = nt.nodes.new('ShaderNodeNormalMap')
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    nt.links.new(ts.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    low.data.materials.clear()
    low.data.materials.append(mat)

    def bake(img, kind, **kw):
        for n in nt.nodes:
            n.select = False
        node = {colour: tc, normal: tn, shine: ts}[img]
        node.select = True
        nt.nodes.active = node
        bpy.ops.object.select_all(action='DESELECT')
        for h in highs:
            h.select_set(True)
        low.select_set(True)
        bpy.context.view_layer.objects.active = low
        sc.render.bake.use_selected_to_active = True
        # how far out the rays start and how far they look for the original:
        # a rebuilt surface strays further from it than a cut one
        sc.render.bake.cage_extrusion = float(os.environ.get('RETOPO_CAGE', 0.01))
        sc.render.bake.max_ray_distance = float(os.environ.get('RETOPO_RAY', 0.03))
        sc.render.bake.margin = int(os.environ.get('RETOPO_MARGIN', 8))
        bpy.ops.object.bake(type=kind, **kw)

    swaps = []
    for h in highs:
        hn = h.data.materials[0].node_tree
        hb = hn.nodes['Principled BSDF']
        outn = next(n for n in hn.nodes if n.type == 'OUTPUT_MATERIAL')
        surface = outn.inputs['Surface'].links[0].from_socket
        emit = hn.nodes.new('ShaderNodeEmission')
        hn.links.new(emit.outputs['Emission'], outn.inputs['Surface'])
        hn.links.new(hb.inputs['Base Color'].links[0].from_socket, emit.inputs['Color'])
        swaps.append((hn, hb, outn, surface, emit))
    bake(colour, 'EMIT')
    px = np.empty(colour.size[0] * colour.size[1] * 4, np.float32)
    colour.pixels.foreach_get(px)
    if px.reshape(-1, 4)[:, :3].std(0).max() < 0.01:
        # Cycles out of the graphics card's memory bakes nothing and says only
        # so in its log (2026-12-19)
        raise RuntimeError(f'{tag}: the colour bake came out blank; if the log says the GPU is out of memory, run with BAKE_CPU=1')
    for hn, hb, outn, surface, emit in swaps:
        rs = hb.inputs['Roughness']
        rough_src = rs.links[0].from_node if rs.links else None
        if rough_src is not None and rough_src.type == 'SEPARATE_COLOR':
            hn.links.new(rough_src.inputs['Color'].links[0].from_socket, emit.inputs['Color'])
        else:
            for l in list(emit.inputs['Color'].links):
                hn.links.remove(l)
            emit.inputs['Color'].default_value = (0, rs.default_value, hb.inputs['Metallic'].default_value, 1)
    bake(shine, 'EMIT')
    for hn, hb, outn, surface, emit in swaps:
        hn.links.new(surface, outn.inputs['Surface'])
    bake(normal, 'NORMAL', normal_space='TANGENT')
    for img in (colour, normal, shine):
        img.pack()


def soften(low, rounds=8, dark=0.45, rings=3):
    """Paint out the hard-edged highlights Tripo drew into a colour: the colour
    at each point, smoothed over its neighbours on the surface (seams don't
    break it, as they would in the picture), except near dark parts (the eyes),
    which keep their picture. Rebakes the low part's own colour in place."""
    import numpy as np
    me = low.data
    mat = me.materials[0]
    nt = mat.node_tree
    tc = next(n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image.name.endswith('-colour'))
    img = tc.image
    w, h = img.size
    px = np.array(img.pixels[:]).reshape(h, w, 4)[:, :, :3]
    nv = len(me.vertices)
    uv = np.zeros(len(me.loops) * 2)
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    lv = np.zeros(len(me.loops), int)
    me.loops.foreach_get('vertex_index', lv)
    xi = np.clip((uv[:, 0] * w).astype(int), 0, w - 1)
    yi = np.clip((uv[:, 1] * h).astype(int), 0, h - 1)
    col = np.zeros((nv, 3))
    cnt = np.zeros(nv)
    np.add.at(col, lv, px[yi, xi])
    np.add.at(cnt, lv, 1)
    # points split on a texture seam (glTF splits them) are one point here
    co = np.zeros(nv * 3)
    me.vertices.foreach_get('co', co)
    _, g = np.unique(np.round(co.reshape(-1, 3) * 1e5).astype(np.int64), axis=0, return_inverse=True)
    g = g.ravel()
    ng = g.max() + 1
    gc = np.zeros((ng, 3))
    gn = np.zeros(ng)
    np.add.at(gc, g, col)
    np.add.at(gn, g, cnt)
    col = gc / np.maximum(gn, 1)[:, None]
    ed = np.zeros(len(me.edges) * 2, int)
    me.edges.foreach_get('vertices', ed)
    ed = g[ed.reshape(-1, 2)]
    ed = ed[ed[:, 0] != ed[:, 1]]
    nv_all, nv = nv, ng

    def spread(x):
        s = np.zeros_like(x)
        n = np.zeros(nv)
        np.add.at(s, ed[:, 0], x[ed[:, 1]])
        np.add.at(s, ed[:, 1], x[ed[:, 0]])
        np.add.at(n, ed[:, 0], 1)
        np.add.at(n, ed[:, 1], 1)
        n = np.maximum(n, 1)
        return s / (n[:, None] if x.ndim == 2 else n)

    keep = (col.max(1) < dark).astype(float)
    for _ in range(rings):
        keep = np.maximum(keep, spread(keep))
    soft = col.copy()
    for _ in range(rounds):
        soft = 0.5 * soft + 0.5 * spread(soft)
    # the picture's values are sRGB; a colour attribute is linear
    lin = np.where(soft <= 0.04045, soft / 12.92, ((soft + 0.055) / 1.055) ** 2.4)[g]
    ca = me.color_attributes.new('soft', 'FLOAT_COLOR', 'POINT')
    ca.data.foreach_set('color', np.c_[lin, np.ones(nv_all)].ravel())
    ka = me.attributes.new('keep', 'FLOAT', 'POINT')
    ka.data.foreach_set('value', keep[g])
    # bake the blend into a new picture, then put it in the colour's place
    out = bpy.data.images.new(img.name + '-soft', w, h, alpha=False)
    outn = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    surface = outn.inputs['Surface'].links[0].from_socket
    a_soft = nt.nodes.new('ShaderNodeAttribute'); a_soft.attribute_name = 'soft'
    a_keep = nt.nodes.new('ShaderNodeAttribute'); a_keep.attribute_name = 'keep'
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    emit = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(a_keep.outputs['Fac'], mix.inputs['Factor'])
    nt.links.new(a_soft.outputs['Color'], mix.inputs[6])
    nt.links.new(tc.outputs['Color'], mix.inputs[7])
    nt.links.new(mix.outputs[2], emit.inputs['Color'])
    nt.links.new(emit.outputs['Emission'], outn.inputs['Surface'])
    tgt = nt.nodes.new('ShaderNodeTexImage'); tgt.image = out
    for n in nt.nodes:
        n.select = False
    tgt.select = True
    nt.nodes.active = tgt
    sc = bpy.context.scene
    use_gpu(sc)
    only(low)
    sc.render.bake.use_selected_to_active = False
    sc.render.bake.margin = 8
    bpy.ops.object.bake(type='EMIT')
    img.pixels = out.pixels[:]
    img.pack()
    nt.links.new(surface, outn.inputs['Surface'])
    for n in (a_soft, a_keep, mix, emit, tgt):
        nt.nodes.remove(n)
    bpy.data.images.remove(out)
    me.color_attributes.remove(me.color_attributes['soft'])
    me.attributes.remove(me.attributes['keep'])
