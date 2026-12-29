"""
360 interiors for the Project Showcase.

    blender -b -P scripts/rooms3d/render.py -- <serenity|serenity-up|onyx> <out-dir> [width] [samples] [camera,camera] [day|evening] [flat]

Each home is one connected model, so a doorway in one picture is where the next
picture was taken from. Room arrangement follows the published plans; finishes
and furniture follow the project's own film and are indicative. The middle of
each picture looks along +y (north) and it turns clockwise, which is the viewer's yaw.
"""
import sys, os, math, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from furnish import *

A = sys.argv[sys.argv.index("--") + 1:]; HOME, OUT = A[0], A[1]; W = int(A[2]) if len(A) > 2 else 1024; SPP = int(A[3]) if len(A) > 3 else 48
ONLY = A[4].split(",") if len(A) > 4 and A[4] != "all" else None; EVE = len(A) > 5 and A[5] == "evening"; FLAT = "flat" in A
ONYX = HOME == "onyx"; L = Look(ONYX); CAMS = {}; K = .55 if EVE else 1; FILL = 0 if EVE else 1
def cam(name, x, y, z=1.5, **to): CAMS[name] = (x, y, z, to)
grass = Mat("grass"); grass.set(color=grass.ramp(grass.noise(grass.pos(), 3, 6), (.3, "#2f4a22"), (.7, "#55753a")), rough=1); GRASS = grass.m
PAVE = marble("pave", "#a9a299", "#7c756b", (.6, .6), .7, .3); RENDERW = plaster("ext", "#e8e4dc"); STONE = marble("stone", "#9a8877", "#6b5b4e", (.45, .12), .8, .6, 3); ROAD = plaster("road", "#3c3d40")

def neighbour(x, y, z=0, rot=0):
    """The villa next door, as seen over a fence."""
    dark = flat("nglass", "#2b3942", .1)
    with at(x, y, z, rot):
        box(-4.3, 4.3, -7, 5, 0, 3.1, RENDERW); box(-4.3, 4.3, -7, 5, 3.1, 6.4, RENDERW); box(-4.2, 3, -7, 1.6, 6.4, 9.3, RENDERW); box(-4.4, .7, 4.9, 5.2, 3.2, 7.9, STONE); box(-1.75, 4.1, 2, 6.1, 6.42, 6.68, L.trim); box(-4.45, 2.75, -.6, 4.7, 9.3, 9.55, L.trim); box(-1.4, 2.1, 5.2, 5.4, 3.4, 4.1, L.woodx)
        for a in ((-1.3, .2, 5.2, 4.2, 6.2), (.9, 3.7, 5.02, 3.5, 5.9)): box(a[0], a[1], a[2], a[2] + .03, a[3], a[4], dark)
        for yy in (-5.3, -2.3):
            for s in (-1, 1): box(s * 4.31 - .02, s * 4.31 + .02, yy, yy + 1.1, .6, 9, dark)
def far(z, near="#55643f", haze="#d6dbdb"):
    """Land to the horizon, fading into the haze, so the sky never shows below it."""
    m = Mat("far"); d = m.n("VectorMath", {0: m.pos()}, operation="LENGTH").outputs[1]; m.set(color=m.ramp(m.n("MapRange", {0: d, 1: 60, 2: 2600}).outputs[0], (0, near), (1, haze)), rough=1)
    box(-22000, 22000, -22000, 22000, z - 1, z, m.m)
def gardens(z=0):
    box(-60, 60, -60, 60, z - .3, z - .02, GRASS); far(z - .32, "#4a5d36")

# =============================================================== Serenity, ground floor
if HOME == "serenity":
    H = 2.95; HH = 5.9; t = .2; gardens(-.05)
    box(-4.3, 5.1, -.2, 9.6, -.06, 0, L.floor)
    # shell: x -4.1..0 kitchen (0..3.5), dining (3.5..7.3), stair (7.5..9.4); x 0..4.9 drawing (0..4.4), living (4.4..9.4, double height)
    wall("x", -t, t, -4.3, 5.1, 0, H, [(3.45, 4.55, 0, 2.4), (.5, 2.4, .5, 2.4), (-3.1, -1.5, 1.05, 2.15)], L.wall)
    wall("y", 4.9, t, 0, 9.6, 0, HH, [(1.1, 3.3, .35, 2.5), (5.3, 8.5, .1, 5.0)], L.wall)
    wall("x", 9.4, t, -4.3, 5.1, 0, HH, [(-3.6, -2.6, 1.4, 3.6)], L.wall); wall("y", -4.3, t, -.2, 9.6, 0, HH, [(4.3, 6.5, .1, 2.45), (1.0, 1.7, 1.2, 2.1)], L.wall)
    wall("y", -.15, .15, 0, 3.5, 0, H, [(2.2, 3.35, 0, 2.4)], L.wall); wall("x", 3.5, .12, -4.1, -.15, 0, H, [(-2.6, -.9, 0, 2.4)], L.wall); wall("x", 7.35, .15, -4.1, -.05, 0, H, [(-1.55, -.12, 0, 2.6)], L.wall)
    wall("x", 4.4, .14, -4.1, 4.9, H, HH, [], L.wall); wall("y", -.14, .14, 4.4, 9.4, H, HH, [(4.9, 7.1, 3.4, 5.4)], L.wall); box(0, 4.9, 4.38, 4.545, H - .17, H + .01, L.ceil); box(-.16, .005, 3.5, 9.4, H - .17, H + .01, L.ceil)
    # gallery rail upstairs, looking down into the living room
    box(-.12, -.1, 4.9, 7.1, 3.4, 4.35, L.glass); tube([(-.11, 4.9, 4.37), (-.11, 7.1, 4.37)], .02, L.wood); box(-4, -.2, 4.4, 9.4, H + .02, H + .3, L.ceil); box(-4, -.2, 4.4, 9.4, 5.9, 6.0, L.ceil); area(-1.6, 6, 5.8, 1.5, 1.5, 40 * K, (0, 0, -1), (1, .85, .68))
    ceiling(L, 0, 4.9, 0, 4.4, H, lights=(2, 2)); ceiling(L, 0, 4.9, 4.54, 9.4, HH, drop=.2, rim=.6, lights=(2, 2), power=95); ceiling(L, -4.1, -.15, 3.62, 7.35, H, lights=(2, 2)); ceiling(L, -4.1, -.15, 0, 3.5, H, rim=.42, lights=(2, 2), power=24); box(-4.1, 0, 7.5, 9.4, HH, HH + .1, L.ceil)
    for q in ((0.0, 4.9, 9.385, 9.4), (4.885, 4.9, 0, 9.4)): box(*q, 0, .1, L.trim)
    # ---- living
    with along("y", 4.9, -1):
        window(L, 5.3, 8.5, .1, 5.0, bars=2, fill=230 * FILL, top=5.35, sheers="side"); window(L, 1.1, 3.3, .35, 2.5, fill=70 * FILL)
    with at(1.35, 7.0): box(-1.05, 2.5, -1.5, 1.35, 0, .014, L.rug)
    with along("x", 9.4, -1):
        with at(-2.35): tv_wall(L, 2.5, 3.3)
    with at(2.2, 5.25): sofa(L, 2.9, chaise=-1)
    with at(2.35, 7.15): coffee_table(L, .48)
    with at(4.05, 6.7, 0, 100): armchair(L)
    with at(4.0, 7.85, 0, 65): armchair(L)
    with at(4.35, 8.85): plant(L, "fan", 1.9)
    with at(.5, 8.85): plant(L, "banana", 2.0)
    rings(L, 2.4, 7.0, HH - .02, 3.35)
    # ---- drawing room by the front door, screened by a lattice
    with at(1.35, 4.25): jali(L, 2.3, H - .16, L.lacq)
    with at(1.35, 1.0): sofa(L, 2.2, L.pale)
    with at(1.4, 2.25, s=.85): coffee_table(L, .45)
    box(.3, 2.5, .6, 2.9, 0, .013, L.rug)
    with along("x", 0, 1): window(L, .5, 2.4, .5, 2.4, fill=60 * FILL, sheers=False); door(L, 3.45, 4.55, 2.4, leaf_open=78)
    with at(4.5, 3.8): plant(L, "banana", 1.8)
    with along("y", 0, 1):
        with at(-1.2): console(L, 1.3); vase(L, .35, .2, .77, .3, L.clay, True); frame(L, .75, .75, 1.15, L.art)
    # ---- dining
    with at(-2.05, 5.4, 0, 90): dining(L, 2.2, 1.0)
    petals(L, -2.05, 5.4, H, 1.65)
    with along("y", -4.1, 1): window(L, -6.5, -4.3, .1, 2.45, bars=2, fill=90 * FILL, sheers="side")
    with along("x", 7.35, -1):
        with at(2.9): console(L, 1.5); vase(L, -.45, .22, .77, .34, branches=True); lathe(.3, .22, .77, ((0, .01), (.08, 0), (.17, .08), (.175, .085), (.08, .014), (0, .014)), L.brass); frame(L, .62, .95, 1.15, L.art, -.2); frame(L, .62, .95, 1.15, L.art2, .5)
    with at(-3.45, 4.2): plant(L, "grass", .95)
    # ---- kitchen
    with along("y", -4.1, 1):
        with at(-1.75): units(L, 3.3, H=H - .16, sink=.42, drawers=(1, 4), gap=(-.1, .85))
        window(L, -1.7, -1.0, 1.2, 2.1, sheers=False, drapes=False, fill=40 * FILL)
    with along("x", 0, 1):
        with at(-2.05): units(L, 2.85, H=H - .16, hob=-.98, drawers=(1,), gap=(-1.5, 1.0))
        window(L, -3.1, -1.5, 1.05, 2.15, sheers=False, drapes=False, fill=80 * FILL, blind=True)
    with along("y", -.15, -1):
        with at(1.1): fridge(L)
    for i, (x, y) in enumerate(((-3.85, 2.7), (-3.8, 3.05))): vase(L, x, y, .9, .2 + .06 * i, (L.clay, L.ceramic)[i])
    with at(-.95, .35, .9, 0, .42): plant(L, "grass", 1.1)
    # ---- stair
    with at(-.35, 7.55, 0, 180):
        with at(0, -1.8): stairs(L, 1.75, 13, .172, .27)
    area(-2.6, 8.4, 5.7, 1.4, 1.2, 60 * K, (0, 0, -1), (1, .86, .7))
    # ---- outside
    box(-4.3, 5.1, -6, -.2, -.1, -.03, PAVE); box(5.1, 5.7, -.2, 9.6, -.1, -.03, PAVE); box(7.4, 7.55, -6, 14, 0, 1.3, RENDERW); box(-6.9, -6.75, -6, 14, 0, 1.3, RENDERW)
    hedge(L, 6.5, 7.3, -2, 12, 1.0, 5200); hedge(L, -6.7, -6.0, -2, 12, .9, 3000); neighbour(15.5, 5); neighbour(-14.5, 5)
    for x, y, h in ((9.4, 11, 6.5), (9.2, 2.2, 6), (-8.6, 8.8, 6), (-8.4, 1.5, 5.5), (-3.5, -9, 6.5), (4, -11, 7), (7.5, -8, 6)): tree(L, x, y, h, 2.1, 3400, L.leaf2 if x > 0 else L.leaf)
    cam("living", .5, 6.95, dining=(-1.6, 5.2), stairs=(-.7, 8.4), door=(4.0, .3)); cam("dining", -.75, 5.75, living=(2.4, 6.9), kitchen=(-1.6, 3.4)); cam("kitchen", -1.75, 1.95, dining=(-1.75, 4.2), door=(1.2, 2.75))

# ================================================================ Serenity, upstairs
if HOME == "serenity-up":
    H = 2.95; t = .2; gardens(-3.2)
    # master bedroom, 4.88 x 3.96 + a dressing bay; x 0..5, y 0..4.4
    box(-.2, 5.2, -.2, 4.6, -.06, 0, L.planks); wall("x", 4.4, t, -.2, 5.2, 0, H, [], L.wall); wall("y", 5.0, t, 0, 4.4, 0, H, [(.9, 3.5, .15, 2.45)], L.wall); wall("y", -.2, t, 0, 4.4, 0, H, [(.25, 1.2, 0, 2.3)], L.wall); wall("x", -.2, t, -.2, 5.2, 0, H, [], L.wall)
    ceiling(L, 0, 5, 0, 4.4, H, lights=(3, 2), power=20, fan=True)
    with along("x", 4.4, -1):
        with at(-2.5): 
            waves(L, 3.3, 0, H - .16, L.pale); bed(L); box(-1.66, -1.64, 0, .03, 0, H - .16, L.cove); box(1.64, 1.66, 0, .03, 0, H - .16, L.cove); fins(L, 1.68, 2.48, 0, H - .16, L.oak); fins(L, -2.48, -1.68, 0, H - .16, L.oak)
            for s in (-1, 1):
                with at(s * 1.32): bedside(L)
                pendant(L, s * 1.36, .26, H - .16, 1.25, .1)
            vase(L, 1.4, .2, .52, .17, L.clay); books(L, -1.42, .22, .52, 3)
    with along("y", 5.0, -1): window(L, .9, 3.5, .15, 2.45, bars=2, fill=110 * FILL, sheers="side")
    with along("x", 0, 1):
        with at(2.35): wardrobe(L, 3.0, H - .16)
    with along("y", 0, 1):
        with at(-2.75): console(L, 1.5); table_lamp(L, -.5, .2, .77); books(L, .1, .2, .77, 4); [frame(L, .3, .4, 1.25 + j * .46, L.art2 if (i + j) % 2 else L.art, -.5 + i * .36) for i in range(4) for j in range(2)]
        door(L, -1.2, -.25, 2.3, leaf_open=80)
    with at(.75, 2.75, 0, 95): dining_chair(L, L.pale)
    with at(4.3, .95, 0, 50): armchair(L)
    with at(4.62, 3.95): plant(L, "banana", 1.7)
    with at(2.5, 2.3): box(-1.7, 1.7, -.95, 1.1, 0, .016, L.rug)
    box(-3.2, -.2, -.6, 2.0, -.06, 0, L.planks); wall("y", -1.9, .1, -.6, 2, 0, H, [], L.wall); wall("x", 1.9, .1, -1.9, -.2, 0, H, [], L.wall); wall("x", -.7, .1, -1.9, -.2, 0, H, [], L.wall); box(-1.9, -.2, -.7, 2, H, H + .1, L.ceil); area(-1, .7, 2.9, .8, .8, 24 * K, (0, 0, -1), (1, .86, .7))
    with along("y", -1.8, 1): frame(L, .7, 1.0, 1.1, L.art, -.72)
    # terrace off the second floor; x 12..18, y 0..7
    with at(14, 0):
        box(-1, 5.4, -1, 7.4, -.1, 0, marble("terr", "#b7b0a4", "#8a8175", (.8, .8), .55, .4)); box(-1.2, -1, -1, 7.4, 0, H + .3, STONE); wall("x", -1.2, .2, -1.2, 5.6, 0, H, [(1.0, 3.9, .05, 2.45)], RENDERW)
        with along("x", -1, 1): window(L, 1.0, 3.9, .05, 2.45, bars=2, sheers=True, drapes=False)
        box(-1.3, 3.6, -1.2, 3.5, H, H + .26, L.trim, .02); box(-1.25, 3.55, -1.0, 3.45, H - .03, H, L.woodx); [cyl(x, y, H - .035, .05, .006, L.warm, seg=20) or spot(x, y, H - .06, 26, 90) for x in (-.2, 1.2, 2.7) for y in (.2, 2.2)]
        fins(L, -1, .2, 0, H, L.wood, 3.3, .06, .11, .05)
        for q in ((-1, 5.4, 7.32, 7.4), (5.32, 5.4, -1, 7.4)): box(*q, 0, .35, RENDERW)
        box(-1, 5.36, 7.35, 7.362, .35, 1.1, L.glass); box(5.35, 5.362, -1, 7.36, .35, 1.1, L.glass); tube([(-1, 7.356, 1.12), (5.356, 7.356, 1.12), (5.356, -1, 1.12)], .02, L.metal)
        with at(.75, 5.3, 0, 180): sofa(L, 2.3, L.pale)
        with at(.75, 3.95): coffee_table(L, .42)
        with at(2.6, 4.7, 0, 110): armchair(L, L.accent)
        with at(3.7, 1.2):
            tube([(.75, 0, .02), (.8, 0, .9)] + [(.4 + .4 * math.cos(a), 0, 1.65 + .62 * math.sin(a)) for a in [i * math.pi / 14 for i in range(13)]] + [(0, 0, 1.8)], .02, L.metal); lathe(.45, 0, 0, ((0, 0), (.5, 0), (.5, .03), (0, .03)), L.metal); tube([(0, 0, 1.85), (0, 0, 1.75)], .006, L.metal)
            for k in range(22):
                a = 6.2832 * k / 22
                if not .3 < a / 6.2832 < .7: pass
                if math.cos(a - math.pi) > .55: continue
                tube([(.04 * math.cos(a), .04 * math.sin(a), 1.76), (.34 * math.cos(a), .34 * math.sin(a), 1.55), (.46 * math.cos(a), .46 * math.sin(a), 1.1), (.36 * math.cos(a), .36 * math.sin(a), .62), (.05 * math.cos(a), .05 * math.sin(a), .5)], .008, L.brass, 6)
            for r, z in ((.34, 1.55), (.44, 1.3), (.46, 1.1), (.42, .8)): tube([(r * math.cos(a), r * math.sin(a), z) for a in [math.pi + .98 + (6.2832 - 1.96) * i / 40 for i in range(41)]], .008, L.brass, 6)
            puff(0, 0, .66, .72, .72, .2, L.pale, .4); puff(.2, 0, .95, .2, .5, .44, L.accent, .42)
        box(3.2, 5.2, 6.75, 7.25, 0, .5, STONE); hedge(L, 3.25, 5.15, 6.8, 7.2, .55, 900, .45); box(-.9, .8, 6.75, 7.25, 0, .5, STONE); hedge(L, -.85, .75, 6.8, 7.2, .55, 800, .45)
        for x, y, k in ((4.9, 5.6, "banana"), (4.85, 3.4, "fan"), (-.55, 6.2, "fan"), (-.6, 2.6, "grass")):
            with at(x, y): plant(L, k, 1.7, L.ceramic)
        for x in (.2, 3.6): bulb(x, 7.0, .7, 8)
    for x, y, r in ((36, 6, 0), (36, 24, 0), (15, 34, 90), (30, 36, 90), (46, 24, 0)): neighbour(x, y, -6.4, r)
    box(-40, 90, 16, 22, -3.24, -3.16, ROAD); box(10, 80, -40, 90, -6.8, -6.5, GRASS); far(-6.9, "#4a5d36")
    for i in range(34): tree(L, rnd.uniform(24, 31) if i % 3 else rnd.uniform(44, 70), rnd.uniform(-34, 40), rnd.uniform(5.5, 8.5), 2.4, 1500, L.leaf2 if i % 2 else L.leaf, -6.5)
    for q in ((36, -12, 0), (36, -30, 0), (52, -4, 180), (52, -22, 180), (52, 14, 180)): neighbour(q[0], q[1], -6.4, q[2])
    for i in range(26): a = rnd.uniform(0, 6.28); d = rnd.uniform(14, 34); tree(L, 15 + math.cos(a) * d * 1.1, 4 + abs(math.sin(a)) * d + 6, rnd.uniform(6, 9), 2.4, 1500, L.leaf2 if i % 2 else L.leaf, -6.5)
    for x, y in ((9.2, 1), (9.8, 5.2), (8.8, -3)): tree(L, x, y, 6.6, 2.2, 3600, L.leaf2, -3.2)
    cam("master", 2.35, 1.35, landing=(-.9, .72)); cam("terrace", 16.2, 2.95, inside=(16.4, -1.0))

# ================================================================ Onyx, a flat high up
if ONYX:
    H = 2.95; t = .2; EL = -72
    box(-4.8, 6.6, -4.6, 5.4, -.12, -.003, RENDERW); box(0, 4.6, -4.4, 5.2, -.02, 0, L.floor); box(-3.8, 0, -4.4, -.2, -.02, 0, L.floor); box(-4.8, 0, .0, 5.2, -.02, .001, L.planks); box(4.6, 6.6, -.2, 5.4, -.02, 0, marble("deck", "#8c857b", "#6a645b", (.6, .6), .5, .3))
    wall("x", 5.2, t, -5, 4.8, 0, H, [(-3.9, -1.2, .4, 2.5)], L.wall); wall("y", 4.6, t, -4.6, 5.4, 0, H, [(.5, 4.6, 0, 2.55), (-3.6, -1.4, .3, 2.5)], L.wall); wall("x", -4.6, t, -4, 4.8, 0, H, [(1.0, 3.4, .7, 2.4), (-2.9, -1.3, 1.05, 2.1)], L.wall); wall("y", -4.0, .2, -4.6, 0, 0, H, [], L.wall); wall("y", -5.0, .2, 0, 5.4, 0, H, [], L.wall)
    wall("y", -.12, .12, -4.4, 5.2, 0, H, [(-2.95, -1.45, 0, 2.45), (2.05, 3.0, 0, 2.3)], L.wall); wall("x", -.2, .2, -4.8, -.1, 0, H, [], L.wall)
    ceiling(L, 0, 4.6, 0, 5.2, H, lights=(2, 2), fan=False); ceiling(L, 0, 4.6, -4.4, 0, H, lights=(2, 2)); ceiling(L, -4.8, -.12, 0, 5.2, H, lights=(3, 2), power=18, fan=True); ceiling(L, -3.8, -.12, -4.4, -.2, H, rim=.4, lights=(2, 2), power=44)
    # ---- living
    with along("x", 5.2, -1):
        with at(-2.3): tv_wall(L, 2.5, H - .16)
    with at(2.2, .75): sofa(L, 2.9, chaise=1)
    box(.6, 3.9, .5, 3.6, 0, .015, L.rug)
    with at(2.0, 2.65): coffee_table(L, .46)
    with at(.72, 3.75, 0, -115): armchair(L, L.accent)
    with at(4.15, 4.75): plant(L, "fan", 1.8, L.metal)
    with at(.5, 4.75): floor_lamp(L)
    rings(L, 2.2, 3.5, H - .01, 2.2)
    with along("y", 0, 1): 
        with at(-1.05): frame(L, 1.0, 1.0, 1.15, L.art)
    with along("y", 4.6, -1):
        for a, b in ((.5, 1.85), (3.25, 4.6)): window(L, a, b, .0, 2.55, bars=0, sheers=False, drapes=False)
        curtain(L, .32, 1.0, .015, 2.74, .16, L.drape); curtain(L, 4.1, 4.78, .015, 2.74, .16, L.drape); curtain(L, 1.0, 1.7, .015, 2.74, .09, L.sheer, .03, 7); curtain(L, 3.5, 4.1, .015, 2.74, .09, L.sheer, .03, 7); area(2.55, -2.1, 1.6, 4, 2.3, 150 * FILL, (0, 1, -.1), (.93, .97, 1))
        window(L, -3.6, -1.4, .3, 2.5, bars=1, fill=60 * FILL, sheers="side")
    # ---- balcony
    with at(5.75, 4.5, 0, 145): armchair(L, L.pale)
    with at(5.95, 3.55, s=.7): coffee_table(L, .36)
    with at(6.1, .35): plant(L, "banana", 1.6, L.metal)
    with at(5.15, 5.0): plant(L, "grass", 1.2, L.metal)
    box(4.8, 6.6, -.2, 5.4, H, H + .15, L.woodx); box(4.8, 6.8, 5.2, 5.4, 0, H, RENDERW); box(4.8, 6.8, -.2, 0, 0, H, RENDERW); box(6.5, 6.6, 0, 5.2, -.1, .1, RENDERW); box(6.54, 6.553, 0, 5.2, .1, 1.12, L.glass); tube([(6.547, 0, 1.14), (6.547, 5.2, 1.14)], .022, L.metal); [cyl(5.7, y, H - .004, .05, .003, L.warm, seg=20) or spot(5.7, y, H - .03, 16, 90) for y in (1.2, 4.0)]
    # ---- dining
    with at(2.35, -2.35): dining(L, 2.1, 1.0)
    petals(L, 2.35, -2.35, H, 1.7)
    with along("x", -4.4, 1): window(L, 1.0, 3.4, .7, 2.4, bars=2, fill=60 * FILL, sheers="side")
    with at(4.15, -.75): plant(L, "banana", 1.75, L.metal)
    with along("y", 0, 1):
        with at(.75): console(L, 1.1); vase(L, .2, .2, .77, .3, L.clay, True); frame(L, .7, .9, 1.15, L.art2)
    # ---- kitchen
    with along("y", -3.8, 1):
        with at(2.3): units(L, 4.1, H=H - .16, hob=.35, drawers=(1, 4), gap=(-.05, .75))
    with along("x", -4.4, 1):
        with at(-1.75): units(L, 2.8, H=H - .16, sink=-.35, drawers=(3,), gap=(-1.2, .5))
        window(L, -2.9, -1.3, 1.05, 2.1, sheers=False, drapes=False, fill=70 * FILL, blind=True)
    with along("x", -.2, -1):
        with at(.75): fridge(L)
    vase(L, -3.5, -.75, .9, .26, L.clay)
    with at(-3.4, -4.05, .9, 0, .42): plant(L, "grass", 1.1)
    # ---- bedroom
    with along("x", 0, 1):
        with at(-2.55):
            waves(L, 2.9, 0, H - .16, L.pale, 5); bed(L); box(-1.5, -1.48, 0, .03, 0, H - .16, L.cove); box(1.48, 1.5, 0, .03, 0, H - .16, L.cove)
            for s in (-1, 1):
                with at(s * 1.24): bedside(L)
                pendant(L, s * 1.26, .26, H - .16, 1.25, .1)
            books(L, 1.3, .22, .52, 3); vase(L, -1.3, .2, .52, .17, L.clay); fins(L, 1.56, 2.4, 0, H - .16, L.wood); fins(L, -2.2, -1.56, 0, H - .16, L.wood)
    box(-4.2, -.9, .9, 3.4, 0, .016, L.rug)
    with along("x", 5.2, -1): window(L, 1.2, 3.9, .4, 2.5, bars=2, fill=100 * FILL, sheers="side")
    with along("y", -4.8, 1):
        with at(-2.7): wardrobe(L, 2.4, H - .16)
    with at(-.65, 4.4, 0, 150): armchair(L, L.accent)
    with at(-4.4, 4.75): plant(L, "banana", 1.7, L.metal)
    with along("y", -.12, -1): door(L, 2.05, 3.0, 2.3, .12); 
    # ---- the city below
    far(EL, "#5d6a4c"); cmat = []
    for c in ("#b9b0a4", "#a89683", "#8f8a86", "#c9c2b7", "#96705a"):
        m = Mat("tower"); p = m.pos(); br = m.n("TexBrick", {0: m.n("CombineXYZ", {0: m.n("Math", {0: m.n("SeparateXYZ", {0: p}).outputs[0], 1: m.n("SeparateXYZ", {0: p}).outputs[1]}, operation="ADD").outputs[0], 1: m.n("SeparateXYZ", {0: p}).outputs[2]}).outputs[0], "Color1": lin("#2f3a44"), "Color2": lin("#4b5a66"), "Mortar": lin(c), "Scale": 1, "Mortar Size": .55, "Brick Width": 3.4, "Row Height": 3.2}, offset=0).outputs[0]
        m.set(color=br, rough=.6); 
        if EVE: w = m.n("TexWhiteNoise", {0: m.n("VectorMath", {0: p, 1: (3.4, 3.4, 3.2)}, operation="SNAP").outputs[0]}).outputs[0]; m.set(glowc=lin("#ffc57e"), glow=m.n("Math", {0: w, 1: .62}, operation="GREATER_THAN").outputs[0])
        cmat.append(m.m)
    for i in range(620):
        a, d = rnd.uniform(-math.pi, math.pi), 45 + 720 * rnd.random() ** .8; x, y = math.cos(a) * d, math.sin(a) * d; h = rnd.uniform(10, 26) + (rnd.uniform(0, 34) if rnd.random() < .16 else 0); w = rnd.uniform(9, 22)
        with at(x, y, EL, rnd.choice((0, 0, 14, -20))): box(-w / 2, w / 2, -w * .4, w * .4, 0, h, cmat[i % 5]); box(-w * .2, w * .1, -w * .15, w * .15, h, h + 3, cmat[(i + 2) % 5])
    canopy = leaf("canopy", "#2c4a26", "#4f7037"); bm = bmesh.new()
    for i in range(2600): a, d = rnd.uniform(-math.pi, math.pi), 30 + 700 * rnd.random() ** .8; bmesh.ops.create_icosphere(bm, subdivisions=1, radius=rnd.uniform(3, 6), matrix=Matrix.Translation((math.cos(a) * d, math.sin(a) * d, EL + 4)))
    mesh(bm, canopy)
    cam("living", 2.2, 2.05, bedroom=(-.1, 2.5), balcony=(4.8, 2.4), dining=(1.0, -1.6)); cam("bedroom", -2.0, 3.55, living=(-.1, 2.5)); cam("dining", 1.0, -1.15, living=(2.2, 2.4), kitchen=(-.1, -2.2)); cam("kitchen", -1.75, -2.2, dining=(0, -2.2)); cam("balcony", 5.75, 2.35, living=(4.6, 2.35))

# ======================================================================== light and camera
sc = bpy.context.scene; sc.render.engine = "CYCLES"; pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.kernel_optimization_level = "OFF"; pr.get_devices()
for d in pr.devices: d.use = d.type == "METAL"
c = sc.cycles; c.device = "GPU"; c.samples = SPP; c.use_adaptive_sampling = True; c.adaptive_threshold = .015; c.use_denoising = True; c.denoiser = "OPENIMAGEDENOISE"; c.use_auto_tile = False; c.denoising_use_gpu = True; c.denoising_prefilter = "FAST"; c.max_bounces = 9; c.diffuse_bounces = 5; c.glossy_bounces = 4; c.transmission_bounces = 8; c.transparent_max_bounces = 16; c.sample_clamp_indirect = 6; c.caustics_reflective = c.caustics_refractive = False
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes["Background"]; sky = nt.nodes.new("ShaderNodeTexSky")
kinds = [e.identifier for e in sky.bl_rna.properties["sky_type"].enum_items]; sky.sky_type = next(k for k in ("MULTIPLE_SCATTERING", "NISHITA", "SINGLE_SCATTERING") if k in kinds)
sky.sun_elevation = math.radians(1.5 if EVE else 34); sky.sun_rotation = math.radians(250 if EVE else 118); sky.sun_disc = False; sky.altitude = 500; nt.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = .36 if not EVE else .3
if not EVE:
    s = bpy.data.lights.new("sun", "SUN"); s.energy = 9; s.angle = .012; s.color = (1, .92, .8); o = bpy.data.objects.new("sun", s); o.rotation_euler = Vector((-.72, .2, -.62)).to_track_quat("-Z", "Y").to_euler(); sc.collection.objects.link(o)
sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"; sc.view_settings.exposure = -.2 if not EVE else .3
print("objects", len(bpy.data.objects), "tris", sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH"))
cd = bpy.data.cameras.new("cam"); co = bpy.data.objects.new("cam", cd); sc.collection.objects.link(co); sc.camera = co; cd.clip_start = .02; cd.clip_end = 40000
sc.render.image_settings.file_format = "PNG"; sc.render.resolution_percentage = 100; info = {}
for n, (x, y, z, to) in CAMS.items():
    info[n] = {k: round(math.atan2(a - x, b - y), 3) for k, (a, b) in to.items()}
    if ONLY and n not in ONLY: continue
    co.location = (x, y, z); co.rotation_euler = (math.pi / 2, 0, 0); cd.type = "PANO"; (cd if hasattr(cd, "panorama_type") else cd.cycles).panorama_type = "EQUIRECTANGULAR"; sc.render.resolution_x, sc.render.resolution_y = W, W // 2
    sc.view_settings.exposure = .3 if EVE else {"terrace": -.75, "balcony": -.6, "living": -.25}.get(n, -.05)
    # In upright strips, each a little wider than it needs to be: a whole picture at
    # full size wants more memory than a laptop has, and the overlap hides the joins.
    import numpy as np
    H_, lap, t0 = W // 2, 32, time.time(); parts = 4 if W > 2048 else 1; full = np.zeros((H_, W, 4), np.float32); r = sc.render; r.use_border = r.use_crop_to_border = parts > 1
    for i in range(parts):
        a, b = W * i // parts, W * (i + 1) // parts; a2, b2 = (max(0, a - lap), min(W, b + lap)) if parts > 1 else (a, b)
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = a2 / W, b2 / W, 0, 1; r.filepath = f"{OUT}/strip.png"; bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(r.filepath); im.colorspace_settings.name = "Non-Color"; w2, h2 = im.size; px = np.empty(w2 * h2 * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(h2, w2, 4); assert abs(w2 - (b2 - a2)) <= 1 and h2 == H_, (w2, h2)
        full[:, a:b] = px[:, a - a2:a - a2 + b - a]; bpy.data.images.remove(im)
    im = bpy.data.images.new("out", W, H_); im.colorspace_settings.name = "Non-Color"; full[..., 3] = 1; im.pixels.foreach_set(full.ravel()); im.filepath_raw = f"{OUT}/{HOME}-{n}{'-eve' if EVE else ''}.png"; im.file_format = "PNG"; im.save(); bpy.data.images.remove(im); os.remove(f"{OUT}/strip.png")
    print("RENDERED", n, round(time.time() - t0, 1), "s", flush=True)
json.dump(info, open(f"{OUT}/{HOME}.json", "w")); print(info)
