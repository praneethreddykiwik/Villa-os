"""Materials, furniture and room parts for the 360 interiors. Blender's own axes: x east, y north, z up, metres.
Everything is modelled here; no outside models, pictures or textures are used."""
import bpy, bmesh, math, random
from contextlib import contextmanager
from mathutils import Matrix, Vector, noise

bpy.ops.wm.read_factory_settings(use_empty=True)
rnd = random.Random(267)
T = [Matrix.Identity(4)]

@contextmanager
def at(x=0, y=0, z=0, rot=0, s=1):
    T.append(T[-1] @ Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(rot), 4, "Z") @ Matrix.Scale(s, 4))
    try: yield
    finally: T.pop()

def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c], 1)

# ------------------------------------------------------------------ materials
class Mat:
    def __init__(self, name):
        self.m = bpy.data.materials.new(name); self.m.use_nodes = True; self.t = self.m.node_tree; self.b = self.t.nodes["Principled BSDF"]
    def n(self, kind, ins=None, **props):
        q = self.t.nodes.new("ShaderNode" + kind)
        for k, v in props.items(): setattr(q, k, v)
        for k, v in (ins or {}).items(): self.put(q.inputs[k], v)
        return q
    def put(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket): self.t.links.new(v, sock)
        else: sock.default_value = v
    def set(self, **k):
        names = dict(color="Base Color", rough="Roughness", metal="Metallic", trans="Transmission Weight", sheen="Sheen Weight", coat="Coat Weight", normal="Normal", glow="Emission Strength", glowc="Emission Color", ior="IOR", alpha="Alpha", spec="Specular IOR Level")
        for a, v in k.items(): self.put(self.b.inputs[names[a]], v)
        return self
    def pos(self, scale=(1, 1, 1), rot=(0, 0, 0)):
        return self.n("Mapping", {0: self.n("TexCoord").outputs["Object"], "Scale": scale, "Rotation": rot}).outputs[0]
    def noise(self, vec, scale, detail=6, rough=.55, dist=0):
        return self.n("TexNoise", {"Vector": vec, "Scale": scale, "Detail": detail, "Roughness": rough, "Distortion": dist}).outputs[0]
    def ramp(self, fac, *stops):
        r = self.n("ValToRGB", {0: fac}); e = r.color_ramp.elements
        while len(e) < len(stops): e.new(.5)
        for q, (p, c) in zip(e, stops): q.position = p; q.color = lin(c) if isinstance(c, str) else (c, c, c, 1)
        return r.outputs[0]
    def bump(self, h, strength=.2, dist=.004):
        return self.n("Bump", {"Height": h, "Strength": strength, "Distance": dist}).outputs[0]
    def mix(self, f, a, b, mode="MIX"):
        q = self.n("Mix", data_type="RGBA", blend_type=mode); i = [s for s in q.inputs if s.enabled]
        self.put(i[0], f); self.put(i[1], lin(a) if isinstance(a, str) else a); self.put(i[2], lin(b) if isinstance(b, str) else b)
        return [o for o in q.outputs if o.enabled][0]

def flat(name, c, rough=.5, metal=0, **k): return Mat(name).set(color=lin(c), rough=rough, metal=metal, **k).m
def plaster(name, c):
    m = Mat(name); p = m.pos(); return m.set(color=lin(c), rough=.85, normal=m.bump(m.noise(p, 90, 4), .12, .002)).m
def glow(name, c, k): return Mat(name).set(color=lin(c), glowc=lin(c), glow=k).m
def wood(name, a, b, axis="z", rough=.42):
    m = Mat(name); s = {"z": (9, 9, .7), "x": (.7, 9, 9), "y": (9, .7, 9)}[axis]; p = m.pos(s)
    n = m.noise(p, 1.6, 8, .62, 1.4); f = m.noise(m.pos([q * 9 for q in s]), 3, 3)
    return m.set(color=m.mix(.25, m.ramp(n, (.3, a), (.52, b), (.7, a)), m.ramp(f, (.3, a), (.7, b))), rough=rough, normal=m.bump(f, .1, .001)).m
def cloth(name, c, c2=None, scale=1, rough=.95):
    m = Mat(name); p = m.pos(); w = m.n("TexWave", {0: p, "Scale": 95 * scale, "Distortion": 2.5, "Detail": 2}).outputs[1]; w2 = m.n("TexWave", {0: m.pos(rot=(0, math.pi / 2, 0)), "Scale": 95 * scale, "Distortion": 2.5, "Detail": 2}, bands_direction="Z").outputs[1]
    s = m.mix(.5, m.n("CombineColor", {0: w, 1: w, 2: w}).outputs[0], m.n("CombineColor", {0: w2, 1: w2, 2: w2}).outputs[0]); soft = m.noise(p, 5, 3)
    return m.set(color=m.mix(m.ramp(soft, (.35, 0.0), (.7, .7)), c, c2 or c), rough=rough, sheen=.35, normal=m.bump(m.n("Math", {0: s, 1: m.n("Math", {0: soft, 1: 6.0}, operation="MULTIPLY").outputs[0]}, operation="ADD").outputs[0], .28, .003)).m
def marble(name, base, vein, tile=(1.2, 1.2), rough=.1, amount=1.0, vscale=1.0):
    m = Mat(name); p = m.pos()
    big = m.noise(p, .9 * vscale, 9, .62, 1.8); thin = m.n("Math", {0: m.n("Math", {0: big, 1: .5}, operation="SUBTRACT").outputs[0]}, operation="ABSOLUTE").outputs[0]
    v = m.ramp(thin, (0, .75 * amount), (.022, .16 * amount), (.09, 0.0)); cloud = m.ramp(m.noise(p, 2.2 * vscale, 6), (.35, 0.0), (.75, .3 * amount))
    c = m.mix(v, m.mix(cloud, base, vein), vein)
    if tile:
        g = m.n("TexBrick", {0: p, "Color1": (1, 1, 1, 1), "Color2": (.96, .96, .96, 1), "Mortar": (.62, .6, .57, 1), "Scale": 1, "Mortar Size": .0016, "Brick Width": tile[0], "Row Height": tile[1]}, offset=0).outputs[0]
        c = m.mix(1.0, c, g, "MULTIPLY")
    return m.set(color=c, rough=rough, coat=.15).m
def planks(name, a, b, d, w=.16, l=1.5):
    m = Mat(name); p = m.pos(); br = m.n("TexBrick", {0: p, "Color1": lin(a), "Color2": lin(b), "Mortar": lin(d), "Scale": 1, "Mortar Size": .0014, "Brick Width": l, "Row Height": w}, offset=.37).outputs[0]
    g = m.noise(m.pos((.8, 12, 12)), 2.2, 8, .6, 1.2)
    return m.set(color=m.mix(.45, br, m.mix(1.0, br, m.ramp(g, (.3, .45), (.7, 1.0)), "MULTIPLY")), rough=.3, normal=m.bump(g, .08, .001)).m
def rug(name, a, b, kind="arc"):
    m = Mat(name); p = m.pos(); f = m.noise(p, 130, 3)
    if kind == "arc": w = m.n("TexWave", {0: p, "Scale": 2.4, "Distortion": 5, "Detail": 1, "Detail Scale": .5}, wave_type="RINGS").outputs[1]; w = m.ramp(w, (.44, 0.0), (.5, .6), (.56, .6))
    else: w = m.ramp(m.noise(p, 4, 9, .7, .6), (.38, 0.0), (.62, .9))
    return m.set(color=m.mix(w, a, b), rough=1, sheen=.5, normal=m.bump(f, 1, .012)).m
def leaf(name, a, b):
    m = Mat(name); m.set(color=m.ramp(m.noise(m.pos(), 6, 3), (.3, a), (.7, b)), rough=.42)
    tr = m.n("BsdfTranslucent", {0: lin(b)}); mx = m.n("MixShader", {0: .28, 1: m.b.outputs[0], 2: tr.outputs[0]}); m.t.links.new(mx.outputs[0], m.t.nodes["Material Output"].inputs[0]); return m.m
def sheer(name, c="#fbf8f2", through=.42):
    m = Mat(name); o = m.t.nodes["Material Output"]; d = m.n("BsdfTranslucent", {0: lin(c)}); r = m.n("BsdfDiffuse", {0: lin(c)}); a = m.n("MixShader", {0: .4, 1: d.outputs[0], 2: r.outputs[0]})
    x = m.n("MixShader", {0: through, 1: a.outputs[0], 2: m.n("BsdfTransparent").outputs[0]}); m.t.links.new(x.outputs[0], o.inputs[0]); return m.m
def pane(name, tint=(.93, .97, .96, 1)):
    m = Mat(name); g = m.n("NewGeometry"); c = m.n("Math", {0: m.n("VectorMath", {0: g.outputs["Incoming"], 1: g.outputs["Normal"]}, operation="DOT_PRODUCT").outputs[1]}, operation="ABSOLUTE").outputs[0]
    k = m.n("Math", {0: m.n("Math", {0: 1, 1: c}, operation="SUBTRACT").outputs[0], 1: 5}, operation="POWER").outputs[0]; fr = m.n("Math", {0: k, 1: .55, 2: .03}, operation="MULTIPLY_ADD")  # not Blender's Fresnel: it turns the back of a thin pane into a black mirror
    x = m.n("MixShader", {0: fr.outputs[0], 1: m.n("BsdfTransparent", {0: tint}).outputs[0], 2: m.n("BsdfGlossy", {"Roughness": .02}).outputs[0]}); m.t.links.new(x.outputs[0], m.t.nodes["Material Output"].inputs[0]); return m.m
def painting(name, *cols, scale=1.3):
    m = Mat(name); n = m.noise(m.pos((1, 1, 1.8)), scale, 3, .45, 2.2); st = [(.3 + .4 * i / (len(cols) - 1), c) for i, c in enumerate(cols)]; r = m.ramp(n, *st)
    return m.set(color=r, rough=.7).m

# ------------------------------------------------------------------- geometry
def mesh(bm, mat, smooth=False):
    me = bpy.data.meshes.new("m"); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.transform(T[-1])
    for f in me.polygons: f.use_smooth = smooth
    me.materials.append(mat); o = bpy.data.objects.new("m", me); bpy.context.collection.objects.link(o); return o
def box(x0, x1, y0, y1, z0, z1, mat, bevel=0.0, seg=2):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); s = (x1 - x0, y1 - y0, z1 - z0); c = ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    for v in bm.verts: v.co = Vector([v.co[i] * s[i] + c[i] for i in range(3)])
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(map(abs, s)) * .45), segments=seg, profile=.6, affect="EDGES")
    o = mesh(bm, mat, bool(bevel))
    if bevel: o.modifiers.new("w", "WEIGHTED_NORMAL")
    return o
def cyl(x, y, z, r, h, mat, r2=None, seg=40, smooth=True):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    for v in bm.verts: v.co += Vector((x, y, z + h / 2))
    o = mesh(bm, mat)
    for f in o.data.polygons: f.use_smooth = smooth and len(f.vertices) == 4
    return o
def lathe(x, y, z, prof, mat, seg=40):
    bm = bmesh.new(); rows = [[bm.verts.new((x + r * math.cos(6.28318 * i / seg), y + r * math.sin(6.28318 * i / seg), z + h)) for i in range(seg)] for r, h in prof]
    for a, b in zip(rows, rows[1:]):
        for i in range(seg): bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
    return mesh(bm, mat, True)
def tube(pts, r, mat, seg=10, closed=False):
    cu = bpy.data.curves.new("c", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = r; cu.bevel_resolution = seg // 4; cu.use_fill_caps = True; sp = cu.splines.new("POLY"); sp.points.add(len(pts) - 1); sp.use_cyclic_u = closed
    for q, p in zip(sp.points, pts): q.co = (*(T[-1] @ Vector(p)), 1)
    cu.materials.append(mat); o = bpy.data.objects.new("c", cu); bpy.context.collection.objects.link(o); return o
def puff(cx, cy, cz, w, d, h, mat, e=.32, tilt=0, spin=0, wob=.012):
    """A stuffed cushion: a rounded box that bulges, with a little unevenness."""
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=28, radius=1); R = Matrix.Rotation(math.radians(spin), 3, "Z") @ Matrix.Rotation(math.radians(tilt), 3, "X"); o = rnd.random() * 90
    f = lambda v, q: math.copysign(abs(v) ** q, v)
    for v in bm.verts:
        a, b, c = v.co; rr = math.hypot(a, b) or 1e-6
        p = Vector((f(a / rr, e) * f(rr, e), f(b / rr, e) * f(rr, e), f(c, e * 1.35)))
        p = Vector((p.x * w / 2, p.y * d / 2, p.z * h / 2)); p *= 1 + wob * 2.2 * noise.noise(p * 4 + Vector((o, 0, 0))); v.co = R @ p + Vector((cx, cy, cz))
    return mesh(bm, mat, True)
def wall(axis, a, t, u0, u1, z0, z1, holes, mat):
    """Along x ('x', a = y) or y ('y', a = x), thickness t, openings (u0, u1, z0, z1)."""
    def put(p, q, r, s):
        if q - p < .004 or s - r < .004: return
        box(*((p, q, a, a + t) if axis == "x" else (a, a + t, p, q)), r, s, mat)
    cur = u0
    for p, q, r, s in sorted(holes): put(cur, p, z0, z1); put(p, q, z0, r); put(p, q, s, z1); cur = q
    put(cur, u1, z0, z1)
def along(axis, a, inward):
    """A frame standing on a wall: local x runs along it, local +y points into the room."""
    return {("x", 1): at(0, a, 0), ("x", -1): at(0, a, 0, 180), ("y", 1): at(a, 0, 0, -90), ("y", -1): at(a, 0, 0, 90)}[(axis, inward)]
def u_of(axis, inward, u): return {("x", 1): u, ("x", -1): -u, ("y", 1): -u, ("y", -1): u}[(axis, inward)]

# ------------------------------------------------------------------- lighting
def spot(x, y, z, w, deg=70, c=(1, .84, .66), soft=.05):
    l = bpy.data.lights.new("s", "SPOT"); l.energy = w; l.spot_size = math.radians(deg); l.spot_blend = .9; l.shadow_soft_size = soft; l.color = c; o = bpy.data.objects.new("s", l); o.location = T[-1] @ Vector((x, y, z)); bpy.context.collection.objects.link(o); return o
def area(x, y, z, w, h, watts, look, c=(1, 1, 1), cam=False):
    l = bpy.data.lights.new("a", "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y, l.energy, l.color = w, h, watts, c; o = bpy.data.objects.new("a", l); o.matrix_world = T[-1] @ Matrix.Translation((x, y, z)) @ Vector(look).to_track_quat("-Z", "Y").to_matrix().to_4x4()
    o.visible_camera = cam; o.visible_glossy = cam; bpy.context.collection.objects.link(o); return o
def bulb(x, y, z, w, r=.06, c=(1, .78, .52)):
    l = bpy.data.lights.new("p", "POINT"); l.energy = w; l.shadow_soft_size = r; l.color = c; o = bpy.data.objects.new("p", l); o.location = T[-1] @ Vector((x, y, z)); bpy.context.collection.objects.link(o); return o
