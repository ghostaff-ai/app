"""Shared by retopo.py and light_agent.py: give a light shell new texture
coordinates and bake a detailed model's colour, shine and relief onto it."""
import bpy, os, math
from normalise import only


def unwrap(low):
    only(low)
    bpy.ops.object.shade_smooth()
    for uv in list(low.data.uv_layers):
        low.data.uv_layers.remove(uv)
    low.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')


def use_gpu(sc):
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 4
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA'):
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
    """light.py's bake: colour and shine through emission, then tangent normals."""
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
        high.select_set(True)
        low.select_set(True)
        bpy.context.view_layer.objects.active = low
        sc.render.bake.use_selected_to_active = True
        # how far out the rays start and how far they look for the original:
        # a rebuilt surface strays further from it than a cut one
        sc.render.bake.cage_extrusion = float(os.environ.get('RETOPO_CAGE', 0.01))
        sc.render.bake.max_ray_distance = float(os.environ.get('RETOPO_RAY', 0.03))
        sc.render.bake.margin = 8
        bpy.ops.object.bake(type=kind, **kw)

    hm = high.data.materials[0]
    hn = hm.node_tree
    hb = hn.nodes['Principled BSDF']
    outn = next(n for n in hn.nodes if n.type == 'OUTPUT_MATERIAL')
    surface = outn.inputs['Surface'].links[0].from_socket
    emit = hn.nodes.new('ShaderNodeEmission')
    hn.links.new(emit.outputs['Emission'], outn.inputs['Surface'])
    hn.links.new(hb.inputs['Base Color'].links[0].from_socket, emit.inputs['Color'])
    bake(colour, 'EMIT')
    rs = hb.inputs['Roughness']
    rough_src = rs.links[0].from_node if rs.links else None
    if rough_src is not None and rough_src.type == 'SEPARATE_COLOR':
        hn.links.new(rough_src.inputs['Color'].links[0].from_socket, emit.inputs['Color'])
    else:
        for l in list(emit.inputs['Color'].links):
            hn.links.remove(l)
        emit.inputs['Color'].default_value = (0, rs.default_value, hb.inputs['Metallic'].default_value, 1)
    bake(shine, 'EMIT')
    hn.links.new(surface, outn.inputs['Surface'])
    bake(normal, 'NORMAL', normal_space='TANGENT')
    for img in (colour, normal, shine):
        img.pack()
