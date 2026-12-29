"""Furniture, plants and fittings, all built from kit.py's shapes. Sizes in metres; every piece faces +y from its own origin."""
import math
from mathutils import Matrix, Vector, noise
from kit import *

class Look:
    """One home's palette."""
    def __init__(s, onyx=False):
        s.onyx = onyx
        s.wall = plaster("wall", "#cfc6b8" if onyx else "#e3dcd1"); s.ceil = plaster("ceil", "#f4f1eb"); s.trim = flat("trim", "#f1eee8", .4)
        s.floor = marble("floor", "#d9d3c9", "#9a8c7a", (1.2, .8), .09, .7) if onyx else marble("floor", "#eeebe5", "#b9ab98", (1.2, 1.2), .07, .55)
        s.planks = planks("planks", "#7a5638", "#8d6644", "#3a2718") if onyx else planks("planks", "#c2a27c", "#cfb18c", "#8a6e4e")
        s.wood = wood("wood", "#4a2f1e", "#6b4730") if onyx else wood("wood", "#5f3c22", "#80552f"); s.woodx = wood("woodx", "#4a2f1e", "#6b4730", "x") if onyx else wood("woodx", "#5f3c22", "#80552f", "x")
        s.oak = wood("oak", "#b08a60", "#c9a578"); s.oakx = wood("oakx", "#b08a60", "#c9a578", "x")
        s.sofa = cloth("sofa", "#55585a", "#64676a") if onyx else cloth("sofa", "#c3b6a3", "#d0c4b3"); s.chair = cloth("chair", "#8d6a4c", "#9b7759") if onyx else cloth("chair", "#74361e", "#884526")
        s.accent = cloth("accent", "#b98a4e", "#c79a5f") if onyx else cloth("accent", "#7c6a57", "#8e7b66"); s.pale = cloth("pale", "#dcd3c5", "#e6ded2"); s.dark = cloth("dark", "#33302d", "#3e3a36")
        s.drape = cloth("drape", "#8b8580", "#97918b") if onyx else cloth("drape", "#b7a68f", "#c4b49e"); s.sheer = sheer("sheer"); s.glass = pane("glass"); s.metal = flat("metal", "#1c1d1f", .35, .8); s.brass = flat("brass", "#c79a55", .24, 1); s.steel = flat("steel", "#b9bcbf", .28, 1)
        s.black = marble("black", "#121214", "#8d8a86", None, .12, .5, 1.6); s.white = marble("white", "#f0ede8", "#a89c8c", None, .1, .8, 1.2); s.lacq = flat("lacq", "#ece7dd" if not onyx else "#d5cfc5", .3, coat=.2); s.tv = flat("tv", "#050607", .06); s.ceramic = flat("ceramic", "#e9e4da", .35); s.clay = flat("clay", "#a8674a", .6)
        s.leaf = leaf("leaf", "#1f4a22", "#4c7d37"); s.leaf2 = leaf("leaf2", "#2f5a2a", "#6f9a4a"); s.bark = flat("bark", "#5d4a36", .9); s.soil = flat("soil", "#2b211a", 1); s.warm = glow("warm", "#ffd3a0", 9); s.cove = glow("cove", "#ffcf98", 5.5 if not onyx else 4.5); s.lampg = glow("lampg", "#ffdcb0", 3.2); s.crystal = pane("crystal", (1, .98, .94, 1))
        s.rug = rug("rug", "#8f8a83", "#3f3d3b", "noise") if onyx else rug("rug", "#e2d8c8", "#a4937d"); s.linen = cloth("linen", "#f3f0ea", "#ffffff", 1.4)
        s.art = painting("art", "#1d2733", "#7f8c93", "#e5dccd", "#c08a4a", "#3a2c24") if onyx else painting("art", "#f0e8db", "#c9b79e", "#8c6e50", "#e9dfd0", "#3e3129"); s.art2 = painting("art2", "#ece4d6", "#a7b09a", "#5e6f5a", "#d9cdb9", scale=2.2)

# ------------------------------------------------------------------- seating
def sofa(L, w=2.6, mat=None, chaise=0, pillows=True):
    m = mat or L.sofa; box(-w / 2 + .06, w / 2 - .06, -.44, .4, .1, .27, m, .03); n = max(2, round((w - .3) / .85)); cw = (w - .36) / n
    for sx in (-1, 1): puff(sx * (w / 2 - .11), -.02, .36, .25, .92, .54, m, .28)
    puff(0, -.38, .47, w - .1, .24, .78, m, .22)
    for i in range(n):
        x = -w / 2 + .18 + cw * (i + .5); puff(x, .06, .37, cw * 1.02, .78, .25, m, .26); puff(x, -.23, .64, cw * .99, .25, .5, m, .36, -12)
    if chaise: x = chaise * (w / 2 - .18 - cw / 2); box(x - cw / 2, x + cw / 2, .3, 1.16, .1, .27, m, .03); puff(x, .72, .37, cw * 1.02, 1.0, .25, m, .24)
    for sx in (-1, 1):
        for y in (-.36, .3): cyl(sx * (w / 2 - .2), y, 0, .02, .11, L.metal, seg=12)
    if pillows:
        for x, q, a in ((-w / 2 + .42, L.accent, 14), (-w / 2 + .75, L.pale, 5), (w / 2 - .45, L.accent, -12)): puff(x, -.06, .72, .46, .17, .44, q, .45, -20, a)
def armchair(L, mat=None):
    m = mat or L.pale; puff(0, .04, .4, .68, .66, .22, m, .3); n = 22; bm = bmesh.new(); rows = []
    for t, hh in ((.0, .3), (.06, .3), (.06, .0), (0, .0)):
        rows.append([bm.verts.new(((.39 + t) * math.cos(a), (.37 + t) * math.sin(a) + .02, .3 + (.5 if hh else 0) * (.62 + .38 * math.sin(-a) ** 2 if math.sin(a) < 0 else .62 - .3 * math.sin(a)))) for a in [math.pi * (-.0 - i / n) + (.35 if i == 0 else -.35 if i == n else 0) for i in range(n + 1)]])
    for a, b in zip(rows, rows[1:] + rows[:1]):
        for i in range(n): bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    for r in (0, n): bm.faces.new([q[r] for q in rows])
    o = mesh(bm, m, True); s = o.modifiers.new("s", "SUBSURF"); s.levels = s.render_levels = 2; puff(0, -.2, .62, .5, .17, .34, m, .42, -14)
    for sx in (-1, 1):
        for y in (-.24, .24): tube([(sx * .24, y, .32), (sx * .3, y * 1.25, 0)], .016, L.wood)
def dining_chair(L, mat=None):
    m = mat or L.chair; puff(0, .02, .47, .48, .47, .11, m, .3); bm = bmesh.new(); n, k = 14, 6; g = []
    for j in range(k + 1):
        t = j / k; g.append([bm.verts.new((math.sin(a) * (.25 + .03 * t), -.02 - math.cos(a) * (.23 + .07 * t), .42 + .44 * t * (1 - .35 * (abs(a) / 1.35) ** 2))) for a in [-1.35 + 2.7 * i / n for i in range(n + 1)]])
    for a, b in zip(g, g[1:]):
        for i in range(n): bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    o = mesh(bm, m, True); q = o.modifiers.new("t", "SOLIDIFY"); q.thickness = .045; q.offset = 0; q = o.modifiers.new("s", "SUBSURF"); q.levels = q.render_levels = 2
    for sx in (-1, 1):
        for y in (-.17, .19): tube([(sx * .16, y, .44), (sx * .22, y * 1.25, 0)], .013, L.metal)
def dining(L, w=2.1, d=1.0, seats=3):
    box(-w / 2, w / 2, -d / 2, d / 2, .72, .76, L.white, .012)
    for sx in (-1, 1): box(sx * w * .3 - .05, sx * w * .3 + .05, -d * .32, d * .32, 0, .7, L.woodx, .01)
    box(-w * .3, w * .3, -.05, .05, .1, .2, L.woodx, .01); box(-w * .36, w * .36, -.1, .1, .67, .72, L.woodx, .01)
    for i in range(seats):
        x = (i - (seats - 1) / 2) * w / seats * .98
        for s in (-1, 1):
            with at(x, s * (d / 2 + .16), 0, 180 if s > 0 else 0): dining_chair(L)
            lathe(x, s * (d / 2 - .2), .76, ((.0, .004), (.11, .004), (.14, .016), (.137, .018), (.1, .008), (0, .008)), L.ceramic); lathe(x + .18, s * (d / 2 - .3), .76, ((.0, .002), (.03, .002), (.006, .01), (.006, .08), (.034, .12), (.036, .2), (.033, .2), (.0, .1)), L.crystal, 24)
    vase(L, 0, 0, .76, .24, branches=True); box(-w * .32, w * .32, -.17, .17, .761, .764, L.accent)
# --------------------------------------------------------------- small things
def vase(L, x, y, z, h=.3, mat=None, branches=False):
    r = h * .32; lathe(x, y, z, ((0, 0), (r * .6, 0), (r, h * .35), (r * .75, h * .7), (r * .34, h * .88), (r * .42, h), (r * .34, h), (r * .28, h * .86), (0, h * .5)), mat or L.ceramic)
    if branches:
        for i in range(7):
            a, t = rnd.random() * 6.28, .16 + rnd.random() * .2; p = [(x + math.cos(a) * t * s ** 1.4, y + math.sin(a) * t * s ** 1.4, z + h * .8 + s * (.42 + .25 * rnd.random())) for s in (0, .35, .7, 1)]; tube(p, .0035, L.bark, 4)
            for s in range(9): q = Vector(p[1]).lerp(Vector(p[3]), rnd.random()); puff(q.x + rnd.uniform(-.03, .03), q.y + rnd.uniform(-.03, .03), q.z, .035, .035, .035, L.clay, .9)
def books(L, x, y, z, n=3):
    for i in range(n): a = rnd.uniform(-8, 8); c = (L.accent, L.pale, L.dark, L.chair)[i % 4]; 
    h = z
    for i in range(n):
        with at(x, y, h, rnd.uniform(-9, 9)): box(-.14 + i * .012, .14 - i * .012, -.1, .1, 0, .03, (L.dark, L.ceramic, L.clay)[i % 3], .003)
        h += .031
def coffee_table(L, r=.5):
    lathe(0, 0, 0, ((0, .36), (r, .36), (r + .012, .372), (r + .012, .388), (r, .4), (0, .4)), L.white, 64); lathe(0, 0, 0, ((0, 0), (r * .5, 0), (r * .5, .02), (r * .2, .08), (r * .16, .2), (r * .3, .36), (0, .36)), L.brass)
    with at(r * .95, r * .55): lathe(0, 0, 0, ((0, .27), (r * .55, .27), (r * .55, .3), (0, .3)), L.wood, 48); cyl(0, 0, 0, .025, .27, L.metal); cyl(0, 0, 0, r * .35, .015, L.metal)
    books(L, -.12, .05, .4); lathe(.2, -.16, .4, ((0, .01), (.05, .0), (.12, .05), (.125, .055), (.05, .012), (0, .012)), L.brass); vase(L, r * .95, r * .55, .3, .16, L.clay)
def frame(L, w, h, z, mat=None, x=0):
    box(x - w / 2, x + w / 2, .0, .035, z, z + h, L.wood, .004); box(x - w / 2 + .025, x + w / 2 - .025, .035, .037, z + .025, z + h - .025, L.linen); m = min(w, h) * .13; box(x - w / 2 + m, x + w / 2 - m, .037, .039, z + m, z + h - m, mat or L.art)
def floor_lamp(L, h=1.6):
    cyl(0, 0, 0, .15, .02, L.metal); tube([(0, 0, .02), (0, 0, h * .8), (.05, 0, h * .95), (.2, 0, h), (.36, 0, h * .96)], .011, L.metal); lathe(.36, 0, h * .96 - .24, ((.2, 0), (.16, .16), (.05, .235), (.045, .23), (.155, .155), (.195, 0)), L.brass); bulb(.36, 0, h * .96 - .17, 22)
def table_lamp(L, x, y, z): vase(L, x, y, z, .24, L.ceramic); lathe(x, y, z + .25, ((.15, 0), (.11, .22), (.108, .22), (.148, 0)), L.lampg); bulb(x, y, z + .36, 9)
def nest(L): pass
# --------------------------------------------------------------------- plants
def blade(bm, base, d, ln, wd, droop, fold=.25, n=7, curl=0):
    """One leaf: base point, unit direction, length, width, how far it bends over."""
    d = Vector(d).normalized(); side = d.cross(Vector((0, 0, 1))); side = side.normalized() if side.length > .02 else Vector((1, 0, 0)); prev = None; p = Vector(base)
    for i in range(n + 1):
        t = i / n; w = wd * (math.sin(math.pi * min(1, t * .93 + .07)) ** .75); up = side.cross(d).normalized(); row = [bm.verts.new(p + side * w * s + up * abs(s) * w * fold) for s in (-1, 0, 1)]
        if prev:
            for k in (0, 1): bm.faces.new((prev[k], prev[k + 1], row[k + 1], row[k]))
        prev = row; p = p + d * ln / n; d = (d + Vector((0, 0, -droop / n)) * (.4 + t)).normalized()
def pot(L, r=.2, h=.38, mat=None): lathe(0, 0, 0, ((0, 0), (r * .72, 0), (r, h), (r * .9, h), (r * .86, h - .05), (0, h - .05)), mat or L.ceramic, 48); cyl(0, 0, h - .07, r * .86, .02, L.soil)
def plant(L, kind="banana", h=1.7, mat=None):
    pot(L, .2, .38, mat); bm = bmesh.new()
    if kind == "banana":
        for i in range(9):
            a = i * 2.4 + rnd.random(); z = .4 + (h - .9) * (.25 + .75 * i / 9); tube([(math.cos(a) * .03, math.sin(a) * .03, .33), (math.cos(a) * .07, math.sin(a) * .07, z)], .011, L.leaf2); blade(bm, (math.cos(a) * .07, math.sin(a) * .07, z), (math.cos(a) * .5, math.sin(a) * .5, 1.1), .55 + rnd.random() * .22, .105, 1.5, .3, 10)
    elif kind == "fan":
        for i in range(13):
            a = i * 2.4; el = .35 + 1.0 * rnd.random(); ln = (h - .4) * (.45 + .5 * rnd.random()); d = Vector((math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el))); e = Vector((0, 0, .36)) + d * ln; tube([(0, 0, .34), tuple(Vector((0, 0, .36)) + d * ln * .5 + Vector((0, 0, .06))), tuple(e)], .006, L.leaf2, 6)
            u = d.cross(Vector((0, 0, 1))).normalized(); v = u.cross(d)
            for k in range(17): t = math.radians(-125 + k * 250 / 16); blade(bm, e, d * math.cos(t) + u * math.sin(t) + v * .12, .34, .026, .5, .5, 5)
    else:
        for i in range(70): a = rnd.random() * 6.28; el = .3 + rnd.random() * 1.2; blade(bm, (0, 0, .34), (math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el)), (h - .3) * (.5 + .5 * rnd.random()), .017, 1.5, .3, 7)
    mesh(bm, L.leaf, True)
def tree(L, x, y, h=6, r=2.2, leaves=2600, mat=None, z=0):
    tube([(x, y, z), (x + .1, y, z + h * .35), (x - .05, y + .08, z + h * .62)], .11, L.bark); bm = bmesh.new(); bl = [(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-.55, .8))) * r * .62, r * rnd.uniform(.38, .62)) for _ in range(9)]
    for i in range(leaves):
        c, q = bl[i % 9]; a = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).normalized(); p = Vector((x, y, z + h * .72)) + c + a * q * (rnd.random() ** .3); u = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).cross(a).normalized() * .15; v = a.cross(u) * .62; bm.faces.new([bm.verts.new(p + s) for s in (-u, v, u, -v)])
    mesh(bm, mat or L.leaf)
def hedge(L, x0, x1, y0, y1, h, n=1500, z=0, mat=None):
    bm = bmesh.new()
    for i in range(n): p = Vector((rnd.uniform(x0, x1), rnd.uniform(y0, y1), z + h * rnd.random() ** .5)); a = rnd.random() * 6.28; blade(bm, p, (math.cos(a), math.sin(a), .9), .16, .035, 1, .2, 3)
    mesh(bm, mat or L.leaf)
# --------------------------------------------------------- windows, doors, cloth
def curtain(L, x0, x1, z0, z1, y, mat, amp=.045, waves=9):
    bm = bmesh.new(); n = max(24, int((x1 - x0) * 90)); rows = []; o = rnd.random() * 9
    for z, k in ((z0, 1.25), (z0 + (z1 - z0) * .5, 1), (z1, .8)): rows.append([bm.verts.new((x0 + (x1 - x0) * i / n, y + amp * k * math.sin((x0 + (x1 - x0) * i / n) * waves * 6.283 + o + .8 * math.sin(i * .11)) + .01 * math.sin(i * .9), z)) for i in range(n + 1)])
    for a, b in zip(rows, rows[1:]):
        for i in range(n): bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    return mesh(bm, mat, True)
def window(L, u0, u1, z0, z1, wall_t=.2, bars=1, sheers=True, drapes=True, fill=0, top=None, blind=False):
    """In a wall's own frame (see along): local x along the wall, +y into the room."""
    t, y0, y1 = .05, -wall_t * .75, -wall_t * .75 + .07
    for a in ((u0, u1, z0, z0 + t), (u0, u1, z1 - t, z1), (u0, u0 + t, z0, z1), (u1 - t, u1, z0, z1)): box(a[0], a[1], y0, y1, a[2], a[3], L.metal, .004)
    for i in range(bars): m = u0 + (u1 - u0) * (i + 1) / (bars + 1); box(m - t / 2, m + t / 2, y0, y1, z0 + t, z1 - t, L.metal, .004)
    box(u0 + t, u1 - t, y0 + .03, y0 + .036, z0 + t, z1 - t, L.glass)
    if z0 > .3: box(u0 - .03, u1 + .03, -wall_t * .5, .03, z0 - .035, z0, L.white, .006)
    top = top or z1 + .22; low = .02 if drapes or z0 < .3 else z0 - .1
    if sheers == "side":
        for a, b in ((u0 - .1, u0 + (u1 - u0) * .27), (u1 - (u1 - u0) * .27, u1 + .1)): curtain(L, a, b, .02, top, .09, L.sheer, .034, 8)
    elif sheers: curtain(L, u0 - .1, u1 + .1, .02, top, .09, L.sheer, .028, 7)
    if drapes:
        w = max(.32, (u1 - u0) * .17); curtain(L, u0 - .2, u0 - .2 + w, .015, top, .19, L.drape, .05, 8); curtain(L, u1 + .2 - w, u1 + .2, .015, top, .19, L.drape, .05, 8)
    if sheers or drapes: box(u0 - .3, u1 + .3, .02, .27, top, top + .02, L.trim)
    if blind:
        for i in range(int((z1 - z0) / .07 * .55)): box(u0 + .06, u1 - .06, -.06, -.02, z1 - .08 - i * .07, z1 - .076 - i * .07, L.oakx)
    if fill: area((u0 + u1) / 2, -wall_t - .06, (z0 + z1) / 2, u1 - u0, z1 - z0, fill, (0, 1, -.25), (.93, .97, 1))
def door(L, u0, u1, h=2.3, wall_t=.2, leaf_open=None, mat=None):
    m = mat or L.wood
    for a, b in ((u0 - .07, u0 + .02), (u1 - .02, u1 + .07)): box(a, b, -wall_t - .02, .02, 0, h + .07, m, .006)
    box(u0 - .07, u1 + .07, -wall_t - .02, .02, h, h + .07, m, .006)
    if leaf_open is not None:
        with at(u0 + .02, -.02, 0, leaf_open):
            w = u1 - u0 - .04; box(0, w, -.045, 0, .01, h - .005, m, .004)
            for i in range(1, 4): box(w * .16, w * .84, -.049, .004, h * i / 4 - .006, h * i / 4 + .006, L.brass)
            for s in (-.09, .045): box(w - .1, w - .075, s, s + .045, .85, 1.35, L.brass, .008)
# ------------------------------------------------------------ ceilings, lights
def ceiling(L, x0, x1, y0, y1, H, drop=.16, rim=.5, lights=(3, 3), power=26, fan=False, warm=True):
    box(x0 - .1, x1 + .1, y0 - .1, y1 + .1, H, H + .12, L.ceil); a, b, c, d = x0 + rim, x1 - rim, y0 + rim, y1 - rim
    for q in ((x0, x1, y0, c), (x0, x1, d, y1), (x0, a, c, d), (b, x1, c, d)): box(*q, H - drop, H - drop + .03, L.ceil)
    for q in ((x0 - .02, x1 + .02, y0 - .02, y0), (x0 - .02, x1 + .02, y1, y1 + .02), (x0 - .02, x0, y0, y1), (x1, x1 + .02, y0, y1)): box(*q, H - drop, H + .02, L.ceil)
    for q in ((a, b, c - .001, c + .015), (a, b, d - .015, d + .001), (a - .001, a + .015, c + .015, d - .015), (b - .015, b + .001, c + .015, d - .015)): box(*q, H - drop - .004, H - drop + .055, L.trim)
    if warm:
        # A lit strip lying on the dropped border, out of sight, washing the ceiling above it.
        for q in ((a - .2, b + .2, c - .2, c - .14), (a - .2, b + .2, d + .14, d + .2), (a - .2, a - .14, c - .14, d + .14), (b + .14, b + .2, c - .14, d + .14)): box(*q, H - drop + .036, H - drop + .044, L.cove)
    nx, ny = lights; pts = [(x0 + (x1 - x0) * (i + .5) / nx, y) for i in range(nx) for y in (y0 + rim / 2, y1 - rim / 2)] + [(x, y0 + (y1 - y0) * (j + .5) / ny) for j in range(ny) for x in (x0 + rim / 2, x1 - rim / 2)]
    for x, y in pts: lathe(x, y, H - drop - .006, ((.055, .006), (.055, 0), (.042, 0), (.036, .006)), L.trim, 24); cyl(x, y, H - drop - .002, .036, .001, L.warm, seg=20); spot(x, y, H - drop - .02, power, 82)
    if fan:
        with at((x0 + x1) / 2, (y0 + y1) / 2, 0, 20):
            cyl(0, 0, H - .32, .015, .32, L.metal); lathe(0, 0, H - .42, ((0, 0), (.08, .01), (.1, .06), (.05, .12), (0, .12)), L.metal)
            for i in range(3):
                with at(0, 0, 0, i * 120):
                    bm = bmesh.new(); r = [[bm.verts.new((x, s * w, H - .37 + s * .012)) for s in (-1, 1)] for x, w in ((.08, .03), (.2, .065), (.45, .075), (.66, .05), (.7, .015))]
                    for p, q in zip(r, r[1:]): bm.faces.new((p[0], p[1], q[1], q[0]))
                    o = mesh(bm, L.wood, True); o.modifiers.new("t", "SOLIDIFY").thickness = .012
def rings(L, x, y, H, z):
    for r, dz, tx in ((.52, 0, .1), (.36, .22, -.12), (.22, .4, .16)):
        p = [(x + r * math.cos(a), y + r * math.sin(a), z + dz + tx * r * math.cos(a)) for a in [6.2832 * i / 72 for i in range(72)]]; tube(p, .014, L.brass, 8, True); tube([(a, b, c - .017) for a, b, c in p], .008, L.warm, 6, True)
        for k in (0, 24, 48): tube([p[k], (x, y, H)], .0015, L.metal, 4)
    cyl(x, y, H - .03, .09, .03, L.brass); bulb(x, y, z + .1, 60, .3)
def petals(L, x, y, H, z, w=.95, n=46):
    """A cloud of small glass leaves on wires, over the dining table."""
    box(x - w * .55, x + w * .55, y - .14, y + .14, H - .025, H, L.brass, .01)
    for i in range(n):
        px, py, pz = x + rnd.uniform(-w, w) * .52, y + rnd.uniform(-.2, .2), z + rnd.random() ** 1.3 * .75; tube([(px, py, H), (px, py, pz + .1)], .0012, L.metal, 4)
        with at(px, py, pz, rnd.random() * 360): lathe(0, 0, 0, ((0, 0), (.045, .03), (.06, .07), (.035, .115), (.03, .11), (.05, .07), (.036, .035), (0, .008)), L.crystal, 14); puff(0, 0, .06, .022, .022, .03, L.warm, 1)
    bulb(x, y, z + .3, 45, .3)
def pendant(L, x, y, H, z, r=.16): tube([(x, y, H), (x, y, z + r * 1.3)], .003, L.metal, 4); lathe(x, y, z, ((r, 0), (r * .96, r * .45), (r * .45, r * 1.15), (r * .1, r * 1.3), (r * .1, r * 1.27), (r * .42, r * 1.1), (r * .92, r * .43), (r * .96, 0)), L.brass); puff(x, y, z + r * .35, r * .7, r * .7, r * .7, L.lampg, 1); bulb(x, y, z + r * .1, 16)
# ---------------------------------------------------------- walls worth looking at
def fins(L, u0, u1, z0, z1, mat, y=0, d=.045, step=.075, w=.036):
    for i in range(int((u1 - u0) / step)): box(u0 + i * step, u0 + i * step + w, y, y + d, z0, z1, mat, .004, 1)
def tv_wall(L, w=3.0, H=2.7):
    box(-w / 2, w / 2, 0, .025, 0, H, L.white if not L.onyx else L.black); 
    for s in (-1, 1): fins(L, *sorted((s * w / 2, s * (w / 2 + .75))), 0, H, L.wood)
    box(-.82, .82, .05, .085, 1.0, 1.95, L.tv, .006); box(-.86, .86, .026, .03, .97, .985, L.cove); box(-w * .46, w * .46, .03, .42, .3, .56, L.woodx, .008); box(-w * .47, w * .47, .02, .43, .56, .58, L.white, .004); box(-w * .44, w * .44, .05, .3, .285, .29, L.cove)
    for i in range(1, 4): box(-w * .46 + i * w * .23 - .002, -w * .46 + i * w * .23 + .002, .42, .423, .3, .56, L.metal)
    vase(L, -w * .38, .2, .58, .3, L.clay, True); vase(L, w * .38, .2, .58, .22); books(L, w * .27, .22, .58, 3)
def waves(L, w, z0, z1, mat, n=6):
    """Rippled headboard panels, as in the project's own film."""
    pw = w / n
    for k in range(n):
        bm = bmesh.new(); a, b = 26, 34; g = [[bm.verts.new((-w / 2 + k * pw + pw * i / a * .985, .035 + .03 * math.sin(i / a * 9 + 2.2 * math.sin(j / b * 4.4 + k * 1.7) + k), z0 + (z1 - z0) * j / b)) for i in range(a + 1)] for j in range(b + 1)]
        for p, q in zip(g, g[1:]):
            for i in range(a): bm.faces.new((p[i], p[i + 1], q[i + 1], q[i]))
        mesh(bm, mat, True)
def bed(L, w=1.85):
    box(-w / 2 - .06, w / 2 + .06, .02, 2.12, .08, .3, L.woodx, .02); puff(0, 1.08, .42, w, 2.04, .3, L.linen, .16); box(-w / 2 - .12, w / 2 + .12, .0, .1, .08, 1.12, L.sofa, .03)
    for i in range(5): x = -w / 2 + w * (i + .5) / 5; puff(x, .12, .82, w / 5 * 1.02, .12, .58, L.sofa, .26)
    bm = bmesh.new(); a, b = 60, 44; g = []
    for j in range(b + 1):
        row = []
        for i in range(a + 1):
            x = (i / a - .5) * (w + .62); y = .86 + 1.32 * j / b; e = max(0, abs(x) - w / 2 - .02); f = max(0, y - 2.08); z = .605 - (e * 1.25 + f * 1.4) - .004; q = .022 * noise.noise((x * 3, y * 3.2, 3)) + .01 * noise.noise((x * 9, y * 8, 1)); row.append(bm.verts.new((math.copysign(min(abs(x), w / 2 + .05 + e * .16), x), min(y, 2.12 + f * .3), z + q)))
        g.append(row)
    for p, q in zip(g, g[1:]):
        for i in range(a): bm.faces.new((p[i], p[i + 1], q[i + 1], q[i]))
    o = mesh(bm, L.pale, True); o.modifiers.new("t", "SOLIDIFY").thickness = .035
    for sx in (-1, 1): puff(sx * w * .24, .34, .66, .72, .44, .2, L.linen, .42, 24); puff(sx * w * .23, .5, .72, .6, .36, .17, L.accent, .45, 34)
    puff(0, .66, .7, .5, .3, .15, L.dark, .45, 40)
    bm = bmesh.new(); g = [[bm.verts.new(((i / 50 - .5) * (w + .3), 1.55 + .5 * j / 12, .632 - max(0, abs((i / 50 - .5) * (w + .3)) - w / 2 - .03) * 2.6 + .015 * noise.noise((i * .22, j * .4, 7)))) for i in range(51)] for j in range(13)]
    for p, q in zip(g, g[1:]):
        for i in range(50): bm.faces.new((p[i], p[i + 1], q[i + 1], q[i]))
    mesh(bm, L.accent, True).modifiers.new("t", "SOLIDIFY").thickness = .02
    box(-w * .42, w * .42, 2.3, 2.7, .0, .06, L.metal); puff(0, 2.5, .3, w * .92, .46, .24, L.sofa, .24); box(-w * .43, w * .43, 2.3, 2.7, .1, .2, L.woodx, .01)
def bedside(L):
    box(-.27, .27, .02, .44, .18, .5, L.woodx, .01); box(-.28, .28, .01, .45, .5, .52, L.white, .004); box(-.25, .25, .44, .444, .335, .34, L.brass); box(-.24, .24, .1, .4, .165, .17, L.cove)
def console(L, w=1.6): box(-w / 2, w / 2, .02, .42, .72, .77, L.woodx, .006); box(-w / 2, -w / 2 + .04, .04, .4, 0, .72, L.metal); box(w / 2 - .04, w / 2, .04, .4, 0, .72, L.metal)
def wardrobe(L, w=2.4, H=2.6):
    box(-w / 2, w / 2, 0, .6, 0, H, L.lacq); n = round(w / .6)
    for i in range(n): a = -w / 2 + w * i / n; box(a + .004, a + w / n - .004, .6, .622, .06, H - .01, L.wood if i % 2 else L.lacq, .003); box(a + (.05 if i % 2 else w / n - .062), a + (.062 if i % 2 else w / n - .05), .622, .645, .9, 1.5, L.brass, .003)
def jali(L, w, H, mat, c=.3):
    """A pierced lattice screen."""
    box(-w / 2, w / 2, -.03, .03, 0, .06, mat); box(-w / 2, w / 2, -.03, .03, H - .06, H, mat)
    for s in (-1, 1): box(s * w / 2 - .03, s * w / 2 + .03, -.03, .03, 0, H, mat)
    n, m = round(w / c), round(H / c); a, b = w / n, H / m
    for i in range(n):
        for j in range(m):
            X, Z = -w / 2 + a * i, b * j; q = [(X, 0, Z + b / 2), (X + a / 2, 0, Z + b), (X + a, 0, Z + b / 2), (X + a / 2, 0, Z)]
            for p, r in zip(q, q[1:] + q[:1]): tube([p, r], .011, mat, 4)
            tube([(X, 0, Z), (X + a, 0, Z + b)], .009, mat, 4); tube([(X + a, 0, Z), (X, 0, Z + b)], .009, mat, 4)
# -------------------------------------------------------------------- kitchen
def units(L, w, uppers=True, H=2.6, sink=None, hob=None, drawers=(), gap=None):
    """A straight run of kitchen along a wall: base units, stone top, splashback, wall units."""
    box(-w / 2, w / 2, .02, .56, .0, .1, L.metal); box(-w / 2, w / 2, .0, .6, .1, .86, L.lacq); box(-w / 2, w / 2, 0, .64, .86, .9, L.black, .006); box(-w / 2, w / 2, 0, .012, .9, 1.52, L.black); n = max(1, round(w / .6))
    for i in range(n):
        a, b = -w / 2 + w * i / n + .004, -w / 2 + w * (i + 1) / n - .004
        cuts = (.1, .36, .62, .85) if i in drawers else (.1, .85)
        for p, q in zip(cuts, cuts[1:]):
            box(a, b, .6, .62, p + .004, q - .004, L.lacq, .003)
            for s in ((a + .05, b - .05, p + .055, p + .06), (a + .05, b - .05, q - .06, q - .055), (a + .05, a + .055, p + .055, q - .055), (b - .055, b - .05, p + .055, q - .055)): box(s[0], s[1], .62, .624, s[2], s[3], L.trim)
            box((a + b) / 2 - .08, (a + b) / 2 + .08, .622, .642, q - .04, q - .03, L.brass)
    if uppers:
        for i in range(n):
            a, b = -w / 2 + w * i / n + .003, -w / 2 + w * (i + 1) / n - .003
            if gap and a < gap[1] and b > gap[0]: continue
            box(a, b, 0, .34, 1.52, H, L.lacq); box(a, b, .34, .36, 1.52, H - .004, L.lacq, .003); box((a + b) / 2 - .06, (a + b) / 2 + .06, .36, .378, 1.56, 1.57, L.brass); box(a, b, .24, .26, 1.512, 1.518, L.cove)
    if hob is not None:
        box(hob - .36, hob + .36, .08, .56, .9, .908, L.tv, .003)
        for x in (-.2, .2):
            lathe(hob + x, .32, .908, ((.03, 0), (.06, .012), (.05, .02), (0, .02)), L.metal, 20)
            for k in range(4):
                with at(hob + x, .32, .908, k * 90 + 45): box(.02, .12, -.006, .006, .03, .04, L.metal); box(.112, .12, -.006, .006, 0, .035, L.metal)
        box(hob - .4, hob + .4, .0, .42, 1.62, 1.7, L.steel, .006); box(hob - .16, hob + .16, .0, .26, 1.7, H, L.steel, .004); lathe(hob - .2, .32, .948, ((0, 0), (.1, 0), (.105, .1), (.1, .1), (.095, .006), (0, .006)), L.steel); area(hob, .2, 1.61, .5, .2, 5, (0, 0, -1), (1, .85, .7))
    if sink is not None: box(sink - .27, sink + .27, .1, .5, .895, .903, L.steel, .01); box(sink - .24, sink + .24, .13, .47, .9035, .904, L.metal); tube([(sink, .07, .9), (sink, .07, 1.22), (sink, .1, 1.28), (sink, .17, 1.3), (sink, .24, 1.27), (sink, .25, 1.2)], .012, L.brass)
def fridge(L): box(-.46, .46, .02, .68, .02, 1.85, L.steel, .012); box(-.003, .003, .68, .683, .03, 1.84, L.metal); [box(s * .05 - .01, s * .05 + .01, .7, .73, .6, 1.5, L.steel, .006) for s in (-1, 1)]
def stairs(L, w, n, rise, run, glass=True):
    """Climbs along +x from the origin; w deep in y."""
    for i in range(n): box(i * run, (i + 1) * run + .02, 0, w, (i + 1) * rise - .05, (i + 1) * rise, L.white, .006); box(i * run + .02, (i + 1) * run, .02, w - .02, i * rise if i else 0, (i + 1) * rise - .05, L.trim); box(i * run + .012, i * run + .018, .05, w - .05, (i + 1) * rise - .062, (i + 1) * rise - .054, L.cove)
    if glass:
        bm = bmesh.new(); a = [bm.verts.new(p) for p in ((.05, .03, rise), (n * run, .03, n * rise), (n * run, .03, n * rise + .95), (.05, .03, rise + .95))]; bm.faces.new(a); mesh(bm, L.glass); tube([(.02, .03, rise + .97), (n * run, .03, n * rise + .97)], .022, L.wood)
