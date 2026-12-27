"""
The landing page villa, modelled on the Glentree Serenity 267 sq yd elevation.

    blender -b -P scripts/villa3d/build.py -- [preview|bake] [out-dir]

Coordinates are the page's: x right, y up, +z towards the street. Every part of
the house is its own piece with a stage, because the page builds it piece by
piece. `bake` lets Cycles work out how skylight and lamplight fall through the
finished rooms and saves both into one picture the page can light itself with.
"""
import bpy, bmesh, sys, json, gzip, math, struct, random
import numpy as np
from mathutils import Vector, Matrix

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["preview"]
MODE, OUT = ARGS[0], (ARGS[1] if len(ARGS) > 1 else "/tmp")
random.seed(142)
bpy.ops.wm.read_factory_settings(use_empty=True)

PLASTER, BRICK, SLAB, RIB, TIMBER, METAL, GLASS, PAVING, FABRIC, INNER, FLOOR, PAINT, RUBBER, CHROME, LAMP, POT, SCREEN = range(17)
COL = {PLASTER: "#eceae4", BRICK: "#a08a78", SLAB: "#cdb896", RIB: "#7d8388", TIMBER: "#9a5f2c", METAL: "#1d1f21", GLASS: "#9fb6bd", PAVING: "#b9b5aa",
       FABRIC: "#b89f82", INNER: "#e3d6c1", FLOOR: "#8a6a4a", PAINT: "#0d1016", RUBBER: "#101112", CHROME: "#c9ced2", LAMP: "#ffd9a0", POT: "#8f8a80", SCREEN: "#07090b"}
P = []   # pieces

def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c]

def add(bm, mat, stage, order=0.5, color=None, draw=False, smooth=False, inside=False):
    """order: 0 walls first .. 1 what hangs on them."""
    me = bpy.data.meshes.new("p"); bm.to_mesh(me); bm.free()
    me.transform(Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))  # y-up to z-up
    for f in me.polygons: f.use_smooth = smooth
    ob = bpy.data.objects.new("p", me); bpy.context.collection.objects.link(ob)
    v = np.array([(q.co.x, q.co.z, -q.co.y) for q in me.vertices])
    lo, hi = v.min(0), v.max(0)
    P.append(dict(ob=ob, mat=mat, stage=stage, order=order, color=lin(color or COL[mat]), lo=lo, hi=hi, draw=draw))
    return ob

def box(x0, x1, y0, y1, z0, z1, mat, stage, order=0.5, bevel=0.0, color=None, draw=False):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    s, c = (x1 - x0, y1 - y0, z1 - z0), ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    for v in bm.verts: v.co = Vector([v.co[i] * s[i] + c[i] for i in range(3)])
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(s) * .4), segments=2, profile=.6, affect="EDGES")
    return add(bm, mat, stage, order, color, draw)

def wall(axis, at, thick, u0, u1, y0, y1, holes, mat, stage, order=0.1, draw=True, color=None):
    """A wall along x ('x', at = z) or along z ('z', at = x) with openings (u0, u1, y0, y1)."""
    def put(a, b, c, d):
        if b - a < .005 or d - c < .005: return
        if axis == "x": box(a, b, c, d, at, at + thick, mat, stage, order, color=color, draw=draw)
        else: box(at, at + thick, c, d, a, b, mat, stage, order, color=color, draw=draw)
    cur = u0
    for a, b, c, d in sorted(holes):
        put(cur, a, y0, y1); put(a, b, y0, c); put(a, b, d, y1); cur = b
    put(cur, u1, y0, y1)

def window(axis, at, u0, u1, y0, y1, stage=4, bars=1, out=1, curtain=True, depth=.09):
    """Dark metal frame, a sheet of glass, and curtains drawn to the sides."""
    t = .055
    def b(a, bb, c, d, dz0, dz1, mat, order):
        lo, hi = sorted((at + dz0 * out, at + dz1 * out))
        if axis == "x": box(a, bb, c, d, lo, hi, mat, stage, order)
        else: box(lo, hi, c, d, a, bb, mat, stage, order)
    for r in ((u0, u1, y0, y0 + t), (u0, u1, y1 - t, y1), (u0, u0 + t, y0 + t, y1 - t), (u1 - t, u1, y0 + t, y1 - t)): b(*r, 0, depth, METAL, .55)
    for i in range(bars):
        m = u0 + (u1 - u0) * (i + 1) / (bars + 1); b(m - t / 2, m + t / 2, y0 + t, y1 - t, .01, depth - .01, METAL, .6)
    b(u0 + t, u1 - t, y0 + t, y1 - t, depth * .4, depth * .55, GLASS, .8)
    if curtain:
        w = (u1 - u0) * .24
        for a, bb in ((u0 + .03, u0 + w), (u1 - w, u1 - .03)):
            bm = bmesh.new(); n = 26; rows = []
            for y in (y0 + .02, y1 - .01):
                rows.append([bm.verts.new(((a + (bb - a) * i / n, y, 0) if axis == "x" else (0, y, a + (bb - a) * i / n))) for i in range(n + 1)])
            for r in rows:
                for i, v in enumerate(r):
                    off = at - out * (.16 + .045 * math.sin(i * 1.25) + .012 * math.sin(i * 3.1))
                    if axis == "x": v.co.z = off
                    else: v.co.x = off
            for i in range(n): bm.faces.new((rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]))
            add(bm, FABRIC, stage, .4, smooth=True)

def cyl(x, y, z, r, h, mat, stage, order=.7, axis="y", seg=20, r2=None, color=None, smooth=True):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    for v in bm.verts:
        a, b, c = v.co
        v.co = Vector((x + a, y + c, z + b)) if axis == "y" else Vector((x + c, y + a, z + b))
    ob = add(bm, mat, stage, order, color)
    for f in ob.data.polygons: f.use_smooth = smooth and len(f.vertices) == 4
    return ob

# ------------------------------------------------------------ the ground (1)
box(-6.6, 6.6, -.12, .06, -9.1, 9.1, PAVING, 0, 0, .03, "#8d8a80", draw=True)
box(.2, 4.4, .06, .13, 4.9, 9.1, PAVING, 0, .3, .015, "#c9c5ba", draw=True)
box(-4.5, 4.5, .06, .17, -7.2, 5.05, PAVING, 0, .2, .02, "#b3aea2", draw=True)
for z in (-9.1, ): box(-6.6, 6.6, .06, 1.25, z, z + .16, PLASTER, 1, .4, .03, draw=True)
for x in (-6.6, 6.44): box(x, x + .16, .06, 1.25, -8.94, 5.4, PLASTER, 1, .4, .03, draw=True)
box(-6.6, .02, .06, .3, 8.7, 8.95, PAVING, 1, .5, .03, "#a29d92"); box(4.6, 6.6, .06, .3, 8.7, 8.95, PAVING, 1, .5, .03, "#a29d92")
box(-.35, .05, .06, 1.35, 7.5, 8.4, SLAB, 1, .6, .03, "#dedbd3", draw=True); box(-.5, .2, 1.35, 1.45, 7.4, 8.5, PLASTER, 1, .8, .02)

# --------------------------------------------------------- ground floor (1)
G0, G1 = .17, 3.12
box(-4.3, -1.42, G0, G1, 4.75, 5.0, SLAB, 1, .1, .012, draw=True)
wall("z", -4.3, .22, 1.2, 4.75, G0, G1, [], SLAB, 1)
wall("x", 4.72, .2, -1.42, -.2, G0, G1, [(-1.36, -.26, 1.45, 2.95)], PLASTER, 1)
window("x", 4.8, -1.36, -.26, 1.45, 2.95)
box(-.2, .3, G0, G1, 1.0, 5.0, SLAB, 1, .15, .012, draw=True)
wall("x", .8, .2, .3, 4.08, G0, G1, [(1.75, 2.95, G0 + .3, 2.75)], PLASTER, 1, color="#d9c6a8")
box(1.8, 2.9, G0 + .32, 2.72, .82, .9, TIMBER, 4, .5, .01, "#7c3f1f")
for x in (2.18, 2.46): box(x, x + .05, G0 + .5, 2.55, .9, .93, METAL, 4, .8)
cyl(2.74, 1.5, .98, .018, .7, CHROME, 4, .9)
for i in range(3): box(1.5 - .0, 3.2, G0 + .1 * i, G0 + .1 * (i + 1), 1.0, 1.95 - .3 * i, PAVING, 1, .5, .012, "#a89f92")
box(3.85, 4.2, G0, G1, 4.55, 4.9, PLASTER, 1, .3, .02, draw=True)
SIDE = [(-2.3, -1.2), (-5.3, -4.2)]
wall("z", -4.3, .22, -7.0, 1.2, G0, G1, [(a, b, .5, 2.95) for a, b in SIDE], PLASTER, 1)
wall("z", 4.08, .22, -7.0, 1.0, G0, G1, [(-1.6, -.4, 1.0, 2.6), (-5.2, -4.0, 1.0, 2.6)], PLASTER, 1)
wall("x", -7.0, .22, -4.08, 4.08, G0, G1, [(-3.2, -1.6, 1.0, 2.7), (.6, 2.6, G0 + .05, 2.7)], PLASTER, 1)
box(-4.28, 4.28, 3.0, 3.12, -6.95, 4.72, INNER, 2, 0, 0, "#efe6d6")

# ---------------------------------------------------------- first floor (2)
F0, F1 = 3.12, 6.38
box(-4.2, 4.2, F0, F0 + .06, -6.9, 4.9, FLOOR, 2, .05)
box(-1.42, 4.34, 3.06, 3.42, 1.0, 5.32, PLASTER, 2, .15, .025, draw=True)
box(-4.42, -1.42, 3.0, 3.2, 1.2, 5.12, RIB, 2, .3)
wall("z", -4.42, .2, 1.4, 5.1, 3.2, 7.35, [(3.55, 3.72, 4.0, 5.9)], RIB, 2)
box(-4.22, -3.62, 3.2, 7.35, 4.98, 5.1, RIB, 2, .25, draw=True)
wall("x", 5.02, .24, -3.62, .72, 3.32, 7.95, [(-1.3, .22, 4.22, 6.28)], BRICK, 2, .3)
wall("x", 4.82, .19, -4.2, .5, F0, F1 + .2, [(-1.3, .22, 4.22, 6.28)], INNER, 2, .1, draw=False)
window("x", 5.0, -1.3, .22, 4.22, 6.28, bars=1)
wall("z", .52, .2, 2.0, 5.02, 3.42, 6.38, [], BRICK, 2, .2)
wall("x", 1.9, .2, .72, 4.1, 3.42, 6.38, [(1.05, 3.65, 3.46, 5.95)], PLASTER, 2)
window("x", 1.98, 1.05, 3.65, 3.46, 5.95, bars=2)
wall("z", 4.1, .22, 1.9, 5.3, 3.42, 7.75, [(2.7, 3.9, 4.3, 6.1)], PLASTER, 2, .15)
box(-1.42, 2.15, 3.42, 4.16, 5.1, 5.36, TIMBER, 4, .3, .012, "#b0702c", draw=True)
box(2.15, 4.1, 3.42, 4.16, 5.12, 5.3, RIB, 4, .35, draw=True)
box(.74, 4.08, 4.16, 4.86, 5.2, 5.225, GLASS, 4, .8); box(.72, 4.1, 4.86, 4.91, 5.18, 5.25, METAL, 4, .9)
wall("z", -4.3, .22, -7.0, 1.4, F0, F1, [(a, b, 3.4, 6.2) for a, b in SIDE], PLASTER, 2)
wall("z", 4.08, .22, -7.0, 1.9, F0, F1, [(-1.6, -.4, 4.1, 5.8), (-5.2, -4.0, 4.1, 5.8)], PLASTER, 2)
wall("x", -7.0, .22, -4.08, 4.08, F0, F1, [(-3.2, -1.6, 4.1, 5.9), (.8, 2.4, 4.1, 5.9)], PLASTER, 2)
box(-4.28, 4.08, F1 - .1, F1, -6.95, 4.82, INNER, 3, 0, 0, "#efe6d6")
# the long white canopy with its timber underside
box(-1.75, 4.1, 6.42, 6.68, 1.95, 6.15, PLASTER, 3, .3, .025, draw=True)
box(-1.68, 4.08, 6.37, 6.42, 2.05, 6.08, TIMBER, 3, .5, 0, "#8a4a22")

# -------------------------------------------------------------- terrace (3)
T0, T1 = 6.38, 9.2
box(-4.2, 4.2, T0, T0 + .1, -6.9, 5.0, FLOOR, 3, .05, 0, "#b8b2a6")
box(.72, 4.1, 6.68, 7.12, 5.08, 5.24, RIB, 3, .5, draw=True)
box(.74, 4.08, 7.12, 7.95, 5.14, 5.165, GLASS, 4, .85); box(.72, 4.1, 7.95, 8.0, 5.12, 5.19, METAL, 4, .95)
wall("x", 1.5, .2, -4.1, .6, T0, T1, [(-2.9, -.4, 6.55, 8.75)], PLASTER, 3)
window("x", 1.58, -2.9, -.4, 6.55, 8.75, bars=2)
box(.6, 2.2, T0, 10.1, -.4, 1.8, BRICK, 3, .3, draw=True)
wall("z", 2.9, .2, -7.0, -.4, T0, T1, [(-3.6, -2.2, 7.2, 8.8)], PLASTER, 3)
wall("z", -4.3, .22, -7.0, 1.7, T0, T1 + .45, [(a, b, 6.6, 9.0) for a, b in SIDE], PLASTER, 3)
wall("x", -7.0, .22, -4.08, 2.9, T0, T1, [(-3.2, -1.6, 7.1, 8.8), (.6, 2.0, 7.1, 8.8)], PLASTER, 3)
box(-4.2, 3.0, T1 - .1, T1 - .005, -6.9, 1.6, INNER, 3, .35, 0, "#efe6d6")
box(-4.1, 3.1, T1, T1 + .45, -7.0, -6.78, PLASTER, 3, .6, draw=True); box(2.9, 3.1, T1, T1 + .45, -6.78, -.4, PLASTER, 3, .6)
box(-4.45, 2.75, T1 + .02, T1 + .27, -.6, 4.75, PLASTER, 3, .55, .025, draw=True)
box(-4.4, 2.7, T1 - .04, T1 + .02, 1.72, 4.68, TIMBER, 3, .65, 0, "#8a4a22")
for i in range(13): box(-4.38, -4.2, 7.35, T1 - .04, 1.86 + i * .215, 1.97 + i * .215, TIMBER, 4, .4 + i * .03, 0, "#a5682f")
for i in range(3): box(-4.12 + i * .25, -4.0 + i * .25, 7.95, T1 - .04, 4.5, 4.62, TIMBER, 4, .8, 0, "#a5682f")
box(-3.4, -1.9, T1, T1 + 1.15, -5.2, -3.6, PLASTER, 3, .7, .04)

# tall side windows: white fins, dark ribbed sills between floors
for a, b in SIDE:
    for z in (a - .17, b): box(-4.62, -4.3, .3, 9.55, z, z + .17, PLASTER, 3, .6, .015, draw=True)
    for y0, y1 in ((.5, 2.95), (3.4, 6.2), (6.6, 9.0)): window("z", -4.12, a, b, y0, y1, bars=1, out=-1)
    for y0, y1 in ((2.95, 3.4), (6.2, 6.6)): box(-4.42, -4.3, y0, y1, a, b, RIB, 4, .3)
for z0, z1, y0, y1 in ((-1.6, -.4, 1.0, 2.6), (-5.2, -4.0, 1.0, 2.6), (-1.6, -.4, 4.1, 5.8), (-5.2, -4.0, 4.1, 5.8)):
    window("z", 4.14, z0, z1, y0, y1); box(4.28, 4.85, y1 + .06, y1 + .18, z0 - .15, z1 + .15, PLASTER, 3, .8, .015, draw=True)
window("z", 2.96, -3.6, -2.2, 7.2, 8.8)
for x0, x1, y0, y1 in ((-3.2, -1.6, 1.0, 2.7), (.6, 2.6, .22, 2.7), (-3.2, -1.6, 4.1, 5.9), (.8, 2.4, 4.1, 5.9), (-3.2, -1.6, 7.1, 8.8), (.6, 2.0, 7.1, 8.8)):
    window("x", -6.86, x0, x1, y0, y1, out=-1)
    if y0 > .5: box(x0 - .15, x1 + .15, y1 + .06, y1 + .18, -7.5, -6.98, PLASTER, 3, .8, .015, draw=True)

# --------------------------------------------------------------- the rooms
for y0, y1, x1 in ((G0, 3.0, 4.08), (F0 + .06, F1 - .1, 4.08), (T0 + .1, T1 - .1, 2.9)):
    s = 1 if y0 < 1 else 2 if y0 < 5 else 3
    box(-4.08, x1, y0, y1, -1.1 if s > 1 else -.9, -1.0 if s > 1 else -.8, INNER, s, .1)
    box(-.05, .05, y0, y1, -6.78, -1.1, INNER, s, .1)
    box(-4.05, -4.04 + .01, y0, y1, -1.1, 1.2, INNER, s, .1)
box(-.12, 0, F0 + .06, F1 - .1, -1.0, 4.8, INNER, 2, .12); box(-.3, -.2, G0, 3.0, 1.0, 4.7, INNER, 1, .12)
def lampshade(x, y, z, r=.2):
    cyl(x, y + .75, z, .008, 1.1, METAL, 4, .7, seg=6); cyl(x, y, z, r, .26, LAMP, 4, .8, r2=r * .62)
lampshade(-1.9, 5.3, 2.8, .24); lampshade(2.3, 5.1, -.1, .3); lampshade(-1.7, 8.0, .2, .22); lampshade(-.85, 2.45, 3.4, .16)
box(-3.6, -1.9, 3.2, 3.62, 1.2, 3.6, FABRIC, 4, .5, .08, "#cfc4b2"); box(-3.75, -3.6, 3.2, 4.35, 1.1, 3.7, TIMBER, 4, .4, .02, "#6b4526")
box(.9, 3.2, 3.2, 3.62, -.95, -.15, FABRIC, 4, .5, .1, "#6f7f86"); box(.9, 3.2, 3.6, 4.05, -.98, -.72, FABRIC, 4, .55, .08, "#6f7f86")
box(1.2, 2.9, 4.45, 5.4, -.99, -.96, INNER, 4, .7, 0, "#4d6a70"); box(-2.8, -1.4, 7.6, 8.3, -.99, -.96, INNER, 4, .7, 0, "#8d5a3c")
SPOTS = [(x, 6.36, z) for x in (1.3, 2.4, 3.5) for z in (3.1, 4.7)] + [(-.6, 6.36, 5.65)] + [(x, 9.15, z) for x in (-3.2, -1.6, 0.0, 1.6) for z in (2.5, 3.8)] + [(x, 3.05, 3.0) for x in (1.2, 2.9)]
for x, y, z in SPOTS: cyl(x, y, z, .065, .03, LAMP, 4, .9, seg=14)

# pots for the balcony and terrace; the page grows the plants in them
for x, y, z in ((1.15, 3.42, 4.6), (3.7, 3.42, 4.5), (3.55, 6.48, 4.4), (2.2, 6.48, 4.5), (1.1, 6.48, 4.5)): cyl(x, y + .2, z, .17, .4, POT, 4, .5, r2=.23, seg=18, color="#d8d4ca")

# ------------------------------------------------------------------ the car
def car(cx, cz, y):
    # Stations nose to tail: (z, half width, sill, shoulder, roof, half roof width)
    st = [(2.28, .52, .36, .56, .58, .44), (2.18, .74, .24, .68, .7, .6), (1.75, .87, .2, .78, .8, .7), (1.05, .91, .19, .86, .89, .72), (.72, .92, .19, .89, 1.0, .7),
          (.12, .92, .19, .9, 1.36, .59), (-.45, .92, .19, .91, 1.42, .57), (-1.0, .92, .19, .92, 1.36, .56), (-1.62, .9, .2, .93, 1.02, .64), (-2.0, .86, .24, .92, .96, .66), (-2.2, .72, .34, .84, .86, .56)]
    bm = bmesh.new(); rings = []
    for z, hw, sill, sh, roof, rw in st:
        pts = [(-hw * .86, sill), (-hw, sill + .16), (-hw, (sill + sh) / 2 + .06), (-hw * .955, sh), (-rw, roof - .03), (-rw * .5, roof), (rw * .5, roof), (rw, roof - .03), (hw * .955, sh), (hw, (sill + sh) / 2 + .06), (hw, sill + .16), (hw * .86, sill)]
        rings.append([bm.verts.new((cx + a, y + b, cz + z)) for a, b in pts])
    for r, s in zip(rings, rings[1:]):
        for i in range(12): bm.faces.new((r[i], r[(i + 1) % 12], s[(i + 1) % 12], s[i]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    glass = []
    for k in range(3, 9):
        for i in (3, 7) if k in (4, 5, 6, 7) else ():
            glass.append((k, i))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("car"); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("car", me); bpy.context.collection.objects.link(ob)
    m = ob.modifiers.new("s", "SUBSURF"); m.levels = m.render_levels = 2
    dg = bpy.context.evaluated_depsgraph_get(); ev = bpy.data.meshes.new_from_object(ob.evaluated_get(dg)); bpy.data.objects.remove(ob)
    for want in (False, True):
        b2 = bmesh.new(); b2.from_mesh(ev); drop = []
        for f in b2.faces:
            c, nn = f.calc_center_median(), f.normal; z, h = c.z - cz, c.y - y
            side = abs(nn.x) > .55 and h > .95 and -1.35 < z < .62 and h < 1.3 and not -.52 < z < -.42
            screen = h > .98 and h < 1.34 and (.2 < z < .82 or -1.6 < z < -1.02) and abs(c.x - cx) < .6 and abs(nn.x) < .5
            if (side or screen) != want: drop.append(f)
        bmesh.ops.delete(b2, geom=drop, context="FACES"); add(b2, SCREEN if want else PAINT, 4, .3, smooth=True)
    for sx in (-1, 1):
        for z in (1.38, -1.36):
            cyl(cx + sx * .82, y + .34, cz + z, .345, .24, RUBBER, 4, .35, axis="x", seg=32)
            cyl(cx + sx * .915, y + .34, cz + z, .235, .06, CHROME, 4, .4, axis="x", seg=10, smooth=False, color="#5b6065")
        box(cx + sx * .68 - .17, cx + sx * .68 + .17, y + .57, y + .67, cz + 2.02, cz + 2.19, LAMP, 4, .5, .03, "#e9eef2")
        box(cx + sx * .62 - .2, cx + sx * .62 + .2, y + .72, y + .8, cz - 2.17, cz - 2.06, LAMP, 4, .5, .02, "#b01515")
        box(cx + sx * 1.0 - .09, cx + sx * 1.0 + .09, y + .93, y + 1.04, cz + .5, cz + .62, PAINT, 4, .5, .03)
    box(cx - .48, cx + .48, y + .32, y + .52, cz + 2.2, cz + 2.29, RUBBER, 4, .5, .02)
    for i in range(4): box(cx - .46, cx + .46, y + .345 + i * .045, y + .36 + i * .045, cz + 2.285, cz + 2.3, CHROME, 4, .55)
car(2.35, 4.55, .15)

# plot number on the gate pillar
cu = bpy.data.curves.new("n", "FONT"); cu.body = "142"; cu.size = .3; cu.extrude = .012; cu.align_x = "CENTER"
t = bpy.data.objects.new("n", cu); bpy.context.collection.objects.link(t); bpy.context.view_layer.update()
tm = bpy.data.meshes.new_from_object(t); bpy.data.objects.remove(t); b2 = bmesh.new(); b2.from_mesh(tm)
for v in b2.verts: v.co = Vector((v.co.x - .15, v.co.y + .85, v.co.z + 8.42))
add(b2, METAL, 4, .9)

print("pieces", len(P), "verts", sum(len(p["ob"].data.vertices) for p in P), "faces", sum(len(p["ob"].data.polygons) for p in P))

# =============================================================== rendering
sc = bpy.context.scene; sc.render.engine = "CYCLES"
pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices()
for d in pr.devices: d.use = d.type == "METAL"
sc.cycles.device = "GPU"; sc.cycles.use_denoising = MODE == "preview"; sc.cycles.samples = 48

mats = {}
def material(p):
    key = (p["mat"], tuple(round(c, 3) for c in p["color"]))
    if key in mats: return mats[key]
    m = bpy.data.materials.new("m"); m.use_nodes = True; nt = m.node_tree; b = nt.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*p["color"], 1); b.inputs["Roughness"].default_value = .25 if p["mat"] in (PAINT, CHROME, SCREEN) else .8
    if p["mat"] == GLASS:
        # Light must reach the rooms, so glass is clear to everything here.
        nt.nodes.clear(); o = nt.nodes.new("ShaderNodeOutputMaterial"); g = nt.nodes.new("ShaderNodeBsdfTransparent"); g.inputs[0].default_value = (.9, .93, .93, 1); nt.links.new(g.outputs[0], o.inputs[0])
    if p["mat"] == LAMP: b.inputs["Emission Color"].default_value = (*p["color"], 1); b.inputs["Emission Strength"].default_value = 0
    mats[key] = m; return m
for p in P: p["ob"].data.materials.append(material(p))

world = bpy.data.worlds.new("w"); sc.world = world; world.use_nodes = True; bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (1, 1, 1, 1)
gme = bpy.data.meshes.new("g"); gme.from_pydata([(-80, -80, -.14), (80, -80, -.14), (80, 80, -.14), (-80, 80, -.14)], [], [(0, 1, 2, 3)]); gob = bpy.data.objects.new("g", gme); bpy.context.collection.objects.link(gob)
gm = bpy.data.materials.new("gm"); gm.use_nodes = True; gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.12, .13, .1, 1); gme.materials.append(gm)

LAMPS = []
def area(x, y, z, w, d, watts, color=(1, .72, .42)):
    l = bpy.data.lights.new("l", "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y, l.energy, l.color = w, d, watts, color
    o = bpy.data.objects.new("l", l); o.location = (x, -z, y); bpy.context.collection.objects.link(o); LAMPS.append(o)
def spot(x, y, z, watts, deg=95):
    l = bpy.data.lights.new("s", "SPOT"); l.energy, l.spot_size, l.spot_blend, l.shadow_soft_size, l.color = watts, math.radians(deg), .8, .05, (1, .7, .4)
    o = bpy.data.objects.new("s", l); o.location = (x, -z, y); bpy.context.collection.objects.link(o); LAMPS.append(o)
for x, z, w, d in ((-2.2, 2.6, 2.4, 2.4), (-2.1, -4, 2.4, 3), (2.1, -4, 2.4, 3), (2.1, -.1, 2.4, 1.0), (-2.1, 0, 2, 1)):
    for y in (2.93, 6.2): area(x, y, z, w, d, 60)
for x, z in ((-2, .2), (-2, -4), (1.5, -4)): area(x, 9.0, z, 2.4, 1.6, 60)
for x, y, z in SPOTS: spot(x, y - .05, z, 55)
spot(2.4, 3.0, 1.35, 60, 120)

def camera(az, r, y, ty, lens=52):
    c = bpy.data.objects.get("cam") or bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    if c.name not in sc.collection.objects: sc.collection.objects.link(c)
    a = math.radians(az); c.location = (math.sin(a) * r, -math.cos(a) * r, y); c.data.lens = lens
    c.rotation_euler = (Vector((0, 0, ty)) - c.location).to_track_quat("-Z", "Y").to_euler(); sc.camera = c

if MODE == "preview":
    sc.render.resolution_x, sc.render.resolution_y = 800, 640; sc.view_settings.view_transform = "AgX"
    s = bpy.data.lights.new("sun", "SUN"); s.energy = 4; s.angle = .02; s.color = (1, .9, .75); so = bpy.data.objects.new("sun", s); so.rotation_euler = (math.radians(50), 0, math.radians(-38)); sc.collection.objects.link(so)
    for i, (az, night) in enumerate(((-32, 0), (32, 0), (150, 0), (30, 1))):
        bg.inputs[0].default_value = (.08, .12, .3, 1) if night else (.5, .68, 1, 1); bg.inputs[1].default_value = .35 if night else .8; so.hide_render = bool(night)
        for l in LAMPS: l.hide_render = not night
        camera(az, 30, 5, 5); sc.render.filepath = f"{OUT}/p{i}.png"; bpy.ops.render.render(write_still=True)
    sys.exit()

# ================================================================== baking
solid = [p for p in P if p["mat"] != GLASS]
order = solid + [p for p in P if p["mat"] == GLASS]
bpy.ops.object.select_all(action="DESELECT")
for i, p in enumerate(order):
    a = p["ob"].data.attributes.new("piece", "INT", "POINT"); a.data.foreach_set("value", np.full(len(p["ob"].data.vertices), i, np.int32))
def join(ps):
    bpy.ops.object.select_all(action="DESELECT")
    for p in ps: p["ob"].select_set(True)
    bpy.context.view_layer.objects.active = ps[0]["ob"]; bpy.ops.object.join(); return bpy.context.view_layer.objects.active
glass_ob = join([p for p in order if p["mat"] == GLASS]); body = join(solid)
bpy.context.view_layer.objects.active = body
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0, area_weight=0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=.0012)
bpy.ops.object.mode_set(mode="OBJECT")

SIZE = 2048
def bake(name, samples):
    img = bpy.data.images.new(name, SIZE, SIZE, float_buffer=True, alpha=True); img.colorspace_settings.name = "Non-Color"
    for m in body.data.materials:
        n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = img; m.node_tree.nodes.active = n; n.select = True
    sc.cycles.samples = samples; sc.render.bake.use_pass_direct = sc.render.bake.use_pass_indirect = True; sc.render.bake.use_pass_color = False; sc.render.bake.margin = 6
    bpy.ops.object.select_all(action="DESELECT"); body.select_set(True); bpy.context.view_layer.objects.active = body
    bpy.ops.object.bake(type="DIFFUSE")
    a = np.empty(SIZE * SIZE * 4, np.float32); img.pixels.foreach_get(a); return a.reshape(SIZE, SIZE, 4)
for l in LAMPS: l.hide_render = True
bg.inputs[1].default_value = 1; skyl = bake("sky", 220)
for l in LAMPS: l.hide_render = False
bg.inputs[1].default_value = 0; lamp = bake("lamp", 420)
def grey(a, top, name):
    v = np.sqrt(np.clip(a[..., :3].mean(2) / top, 0, 1)); (np.flipud(v) * 255 + .5).astype(np.uint8).tofile(f"{OUT}/{name}.gray")
grey(skyl, 1.0, "sky"); grey(lamp, 6.0, "lamp")
print("sky", np.percentile(skyl[..., 0], [50, 90, 99.9]), "lamp", np.percentile(lamp[..., 0], [50, 90, 99, 99.9]))

# ================================================================== saving
def grab(ob):
    me = ob.data; me.calc_loop_triangles(); nl = len(me.loops)
    vi = np.empty(nl, np.int32); me.loops.foreach_get("vertex_index", vi)
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)[vi]
    nn = np.empty(nl * 3, np.float32); me.corner_normals.foreach_get("vector", nn); nn = nn.reshape(-1, 3)
    uv = np.zeros(nl * 2, np.float32)
    if me.uv_layers: me.uv_layers.active.uv.foreach_get("vector", uv)
    pc = np.empty(len(me.vertices), np.int32); me.attributes["piece"].data.foreach_get("value", pc); pc = pc[vi]
    tri = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get("loops", tri)
    rec = np.zeros(nl, np.dtype([("p", "<i2", 3), ("i", "<u2"), ("n", "i1", 4), ("u", "<u2", 2)]))
    rec["p"] = np.round(np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1) / 16 * 32767); rec["i"] = pc
    rec["n"][:, :3] = np.round(np.stack([nn[:, 0], nn[:, 2], -nn[:, 1]], 1) * 127); rec["u"] = np.round(np.clip(uv.reshape(-1, 2), 0, 1) * 65535)
    u, inv = np.unique(rec, return_inverse=True); return u, inv[tri].astype("<u4")
b, bi = grab(body); g, gi = grab(glass_ob)
r3 = lambda a: [round(float(x), 3) for x in a]
head = json.dumps(dict(body=[len(b), len(bi)], glass=[len(g), len(gi)], stride=16,
    pieces=[[p["mat"], p["stage"], round(p["order"], 2), *r3(p["color"]), *r3(p["lo"]), *r3(p["hi"]), int(p["draw"])] for p in order]), separators=(",", ":")).encode()
head += b" " * (-len(head) % 4)
raw = struct.pack("<I", len(head)) + head + b.tobytes() + bi.tobytes() + g.tobytes() + gi.tobytes()
open(f"{OUT}/villa.bin", "wb").write(gzip.compress(raw, 9)); print("villa.bin", len(raw) // 1024, "KB raw", len(gzip.compress(raw, 9)) // 1024, "KB; verts", len(b), "tris", len(bi) // 3)
