"""Make a light copy of one of Tripo's originals by rebuilding its surface, the way
an artist would, instead of only cutting triangles (light.py, phone.py), then
bake the original's colour, relief and shine onto it.

  blender -b -P design/blender/retopo.py -- <tripo original.glb> <out.glb> <method> <faces> [voxel]

Methods:
  decimate    the even cut used so far (light.py's shell), as the yardstick
  quadriflow  a voxel remesh to close Tripo's loose pieces into one watertight
              skin, then Blender's QuadriFlow lays an even grid of quads over it
              and the result is projected back onto the original's surface
<faces> is the target face count (QuadriFlow's faces are quads, about two
triangles each). [voxel] is the voxel size in the model's units (1 tall),
default 0.004: smaller keeps thinner edges (the collar), slower.

The output faces the front, stands 1 unit tall on the ground (as tripo.py
leaves its models), carries 2048 px colour, normal and shine pictures, and has
no Draco, like the phone copies. compare.py measures it against the original.
"""
import bpy, sys, os, math, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from normalise import only, load_normalised
import bmesh

TEX = int(os.environ.get('RETOPO_TEX', 2048))

args = sys.argv[sys.argv.index('--') + 1:]
src, out, method, faces = args[0], args[1], args[2], int(args[3])
voxel = float(args[4]) if len(args) > 4 else 0.004
name = os.path.splitext(os.path.basename(src))[0]
t0 = time.time()


def shell_decimate(high):
    only(high)
    bpy.ops.object.duplicate()
    low = bpy.context.view_layer.objects.active
    m = low.modifiers.new('cut', 'DECIMATE')
    m.ratio = faces / len(low.data.polygons)
    m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='cut')
    return low


def shell_quadriflow(high):
    only(high)
    bpy.ops.object.duplicate()
    low = bpy.context.view_layer.objects.active
    for uv in list(low.data.uv_layers):
        low.data.uv_layers.remove(uv)
    low.data.materials.clear()
    m = low.modifiers.new('skin', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    m.adaptivity = 0
    m.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier='skin')
    print('voxel skin', len(low.data.polygons), 'faces', round(time.time() - t0), 's')
    # QuadriFlow refuses a mesh with any edge shorter than 1e-4 on every axis
    # (Blender's mesh_is_manifold_consistent), and a fine voxel skin has a few
    # points that fall on top of each other: weld them first.
    bm = bmesh.new()
    bm.from_mesh(low.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=2e-4)
    bm.to_mesh(low.data)
    bm.free()
    done = bpy.ops.object.quadriflow_remesh(target_faces=faces, use_preserve_sharp=True,
                                            use_preserve_boundary=True, smooth_normals=True, seed=1)
    if done != {'FINISHED'}:
        raise RuntimeError(f'QuadriFlow refused the skin: {done}')
    if len(low.data.polygons) < faces / 4:
        raise RuntimeError(f'QuadriFlow failed: {len(low.data.polygons)} faces')
    print('quadriflow', len(low.data.polygons), 'faces', round(time.time() - t0), 's')
    # back onto the original's surface, since the voxel skin rounds edges off:
    # RETOPO_WRAP=project (along each point's normal), nearest, or none
    wrap = os.environ.get('RETOPO_WRAP', 'project')
    if wrap != 'none':
        sw = low.modifiers.new('onto', 'SHRINKWRAP')
        sw.target = high
        if wrap == 'project':
            sw.wrap_method = 'PROJECT'
            sw.use_negative_direction = True
            sw.use_positive_direction = True
            sw.project_limit = 0.01
        else:
            sw.wrap_method = 'NEAREST_SURFACEPOINT'
        bpy.ops.object.modifier_apply(modifier='onto')
    return low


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


def bake_onto(high, low):
    """light.py's bake: colour and shine through emission, then tangent normals."""
    sc = bpy.context.scene
    print('bake on', use_gpu(sc))

    def image(nm, size, data):
        img = bpy.data.images.new(nm, size, size, alpha=False)
        if data:
            img.colorspace_settings.name = 'Non-Color'
        return img

    colour = image('light-colour', TEX, False)
    normal = image('light-normal', TEX, True)
    shine = image('light-shine', TEX // 2, True)   # glTF metal/rough: G rough, B metal
    mat = bpy.data.materials.new('light')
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


high = load_normalised(src, name)
print('original', len(high.data.polygons), 'faces')
low = {'decimate': shell_decimate, 'quadriflow': shell_quadriflow}[method](high)
low.name = name
unwrap(low)
bake_onto(high, low)
bpy.data.objects.remove(high)
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=False,
                          export_image_format='JPEG', export_jpeg_quality=85, export_apply=True)
tris = sum(len(p.vertices) - 2 for p in low.data.polygons)
print('RESULT', os.path.basename(out), method, faces, voxel, tris, 'tris',
      os.path.getsize(out) // 1024, 'KB', round(time.time() - t0), 's')
