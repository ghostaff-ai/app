"""Hide the seam where an arm goes into the body.

The arms are separate meshes pushed into the body, each baked on its own, so
where an arm enters the body the colour and the shading jump: it reads as a
scar (Álvaro, 2026-12-19). Near the body, the arm's pictures (colour, shine,
normal map) take the body's colour and shine and a flat normal, fading back to
its own over `reach`. The corner where the two surfaces meet stays: flaring the
arm or bending its normals into the body's left a lip (tried 2026-12-19); only
one mesh for body and arms would remove it.
"""
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform


def _image(o, suffix):
    nt = o.data.materials[0].node_tree
    return next(n.image for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image and n.image.name.endswith(suffix))


def _pixels(img):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def _weight(d, reach):
    t = np.clip(1 - d / reach, 0, 1)
    return t * t * (3 - 2 * t)


def blend_joint(arm, body, reach=0.035):
    dg = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(body, dg)          # in the body's own frame
    to_body = body.matrix_world.inverted() @ arm.matrix_world
    bme = body.data
    bme.calc_loop_triangles()
    buv = np.zeros(len(bme.loops) * 2)
    bme.uv_layers.active.data.foreach_get('uv', buv)
    buv = buv.reshape(-1, 2)
    # BVHTree.FromObject indexes the evaluated mesh's polygons: map them to loop triangles
    tri_of_poly = {}
    for t in bme.loop_triangles:
        tri_of_poly.setdefault(t.polygon_index, []).append(t)
    bco = [v.co for v in bme.vertices]
    bimg = _image(body, '-colour')
    bpx = _pixels(bimg)
    bh, bw = bpx.shape[:2]

    def body_colour(p_local):
        hit, n, fi, d = bvh.find_nearest(p_local)
        best = None
        for t in tri_of_poly.get(fi, []):
            a, b, c = (bco[i] for i in t.vertices)
            uvw = barycentric_transform(hit, a, b, c, Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
            err = sum(max(0, -x) for x in uvw)
            if best is None or err < best[0]:
                best = (err, t, uvw)
        _, t, uvw = best
        uv = sum((buv[l] * uvw[k] for k, l in enumerate(t.loops)), np.zeros(2))
        x = int(np.clip(uv[0] * bw, 0, bw - 1)); y = int(np.clip(uv[1] * bh, 0, bh - 1))
        sx = int(np.clip(uv[0] * bspx.shape[1], 0, bspx.shape[1] - 1)); sy = int(np.clip(uv[1] * bspx.shape[0], 0, bspx.shape[0] - 1))
        return bpx[y, x], n, d, bspx[sy, sx]

    me = arm.data
    me.calc_loop_triangles()
    auv = np.zeros(len(me.loops) * 2)
    me.uv_layers.active.data.foreach_get('uv', auv)
    auv = auv.reshape(-1, 2)
    co = [to_body @ v.co for v in me.vertices]
    near = [bvh.find_nearest(p)[3] < reach * 1.5 for p in co]

    # colour and normal map, texel by texel, over the triangles near the body
    cimg, nimg, simg = _image(arm, '-colour'), _image(arm, '-normal'), _image(arm, '-shine')
    cpx, npx, spx = _pixels(cimg), _pixels(nimg), _pixels(simg)
    bspx = _pixels(_image(body, '-shine'))
    h, w = cpx.shape[:2]
    done = np.zeros((h, w), bool)
    n_tex = 0
    for t in me.loop_triangles:
        if not any(near[i] for i in t.vertices):
            continue
        uv = np.array([auv[l] for l in t.loops]) * (w, h)
        P = [co[i] for i in t.vertices]
        x0, y0 = np.floor(uv.min(0)).astype(int) - 1
        x1, y1 = np.ceil(uv.max(0)).astype(int) + 1
        xs, ys = np.meshgrid(np.arange(max(x0, 0), min(x1, w)), np.arange(max(y0, 0), min(y1, h)))
        q = np.stack([xs.ravel() + 0.5, ys.ravel() + 0.5], 1)
        T = np.array([uv[0] - uv[2], uv[1] - uv[2]]).T
        if abs(np.linalg.det(T)) < 1e-9:
            continue
        l01 = np.linalg.solve(T, (q - uv[2]).T).T
        l = np.c_[l01, 1 - l01.sum(1)]
        m = (l > -0.02).all(1)        # a little past the edge, so the seams don't keep a line
        for (ix, iy), (a, b, c) in zip(q[m].astype(int), l[m]):
            if done[iy, ix]:
                continue
            done[iy, ix] = True
            p = P[0] * a + P[1] * b + P[2] * c
            col, _, d, shine = body_colour(p)
            k = _weight(d, reach)
            if k <= 0:
                continue
            cpx[iy, ix, :3] = cpx[iy, ix, :3] * (1 - k) + col[:3] * k
            npx[iy, ix, :3] = npx[iy, ix, :3] * (1 - k) + np.array([0.5, 0.5, 1.0]) * k
            si, sj = iy * spx.shape[0] // h, ix * spx.shape[1] // w
            spx[si, sj, :3] = spx[si, sj, :3] * (1 - k) + shine[:3] * k
            n_tex += 1
    for img, px in ((cimg, cpx), (nimg, npx), (simg, spx)):
        img.pixels.foreach_set(px.ravel())
        img.update()
        img.pack()

    print('joint', arm.name, n_tex, 'texels')
