/**
 * Shader pieces the landing scene shares: how a part of the house arrives, what
 * its surface is made of, and what the sky looks like in anything shiny.
 *
 * Surfaces are worked out from position, not from pictures, so brick, stone and
 * timber stay sharp at any distance and cost nothing to download.
 */

/** Numbers match `scripts/villa3d/build.py`. */
export const MAT = { PLASTER: 0, BRICK: 1, SLAB: 2, RIB: 3, TIMBER: 4, METAL: 5, GLASS: 6, PAVING: 7, FABRIC: 8, INNER: 9, FLOOR: 10, PAINT: 11, RUBBER: 12, CHROME: 13, LAMP: 14, POT: 15, SCREEN: 16 } as const;

export const ASSEMBLE = /* glsl */ `
  attribute vec3 aCenter; attribute vec4 aSeed; attribute float aStart;
  uniform float uBuild;
  vec3 assemble(vec3 p) {
    float t = clamp((uBuild - aStart - aSeed.w * .34) / .42, 0., 1.);
    float e = 1. - pow(1. - t, 3.);
    vec3 q = aCenter + (p - aCenter) * smoothstep(0., .35, t);
    vec3 from = vec3((aSeed.x - .5) * 9., 5. + aSeed.y * 9., (aSeed.z - .5) * 9.);
    return q + from * (1. - e);
  }`;

export const NOISE = /* glsl */ `
  float hash1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vnoise(vec2 x) {
    vec2 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(hash1(i), hash1(i + vec2(1, 0)), f.x), mix(hash1(i + vec2(0, 1)), hash1(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return vnoise(p) * .5 + vnoise(p * 2.03 + 7.) * .27 + vnoise(p * 4.1 + 3.) * .15 + vnoise(p * 8.3) * .08; }`;

/** The sky as a mirror sees it, softened for rougher surfaces. Always in step with the real one. */
export const MIRROR_SKY = /* glsl */ `
  uniform vec3 uTop, uMid, uLow, uSun, uSunDir, uGround; uniform float uSunI;
  vec3 mirrorSky(vec3 d, float rough) {
    float b = rough * .35;
    vec3 c = mix(uLow, uMid, smoothstep(-.02 - b, .2 + b, d.y));
    c = mix(c, uTop, smoothstep(.12 - b, .62 + b, d.y));
    // A line of trees stands between the glass and the horizon.
    float a = atan(d.z, d.x + 1e-5) * 9.;
    float line = .055 + vnoise(vec2(a, 1.)) * .06 + vnoise(vec2(a * 5., 4.)) * .03;
    c = mix(c, uGround * .55, smoothstep(.015 + b, -.015 - b, d.y - line));
    float s = max(dot(d, uSunDir), 0.);
    return c + uSun * uSunI * (pow(s, mix(900., 6., sqrt(rough))) * mix(2.2, .05, sqrt(rough)));
  }`;

export const BUMP = /* glsl */ `
  vec3 bumped(vec3 n, float h) {
    vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition);
    vec3 r1 = cross(py, n), r2 = cross(n, px); float det = dot(px, r1);
    vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    vec3 o = abs(det) * n - g; float l = dot(o, o);
    return l > 1e-20 ? o / sqrt(l) : n;
  }`;

/** One look-up for every solid surface of the house: tint, height, roughness, metalness. */
export const SURFACE = /* glsl */ `
  void surface(float mat, vec3 p, vec3 n, inout vec3 tint, out float height, out float rough, out float metal) {
    vec3 a = abs(n);
    vec2 q = a.y > .7 ? p.xz : a.x > a.z ? p.zy : p.xy;
    float px = max(length(dFdx(q)), length(dFdy(q)));
    height = 0.; rough = .85; metal = 0.;
    if (mat < .5) {                                         // painted plaster
      float m = fbm(q * 1.3); tint *= .93 + m * .13;
      float streak = vnoise(vec2(q.x * 6., q.y * .35)); tint *= 1. - .05 * smoothstep(.62, .9, streak) * step(a.y, .5);
      height = vnoise(q * 34.) * .0016 * (1. - smoothstep(.01, .03, px)); rough = .88;
    } else if (mat < 1.5) {                                 // split-face stone
      float row = floor(q.y / .07), off = hash1(vec2(row, 3.)) * 7.;
      float len = .26 + hash1(vec2(row, 9.)) * .3;
      vec2 id = vec2(floor((q.x + off) / len), row); vec2 f = vec2(fract((q.x + off) / len) * len, fract(q.y / .07) * .07);
      float gap = smoothstep(0., .011, min(min(f.x, len - f.x), min(f.y, .07 - f.y)));
      float k = hash1(id), sharp = 1. - smoothstep(.022, .06, px), relief = 1. - smoothstep(.008, .024, px);
      vec3 warm = mix(vec3(1.12, 1.05, .97), vec3(.72, .69, .68), k); warm = mix(warm, vec3(.98, .84, .74), step(.72, hash1(id + 5.)) * .7);
      float grit = fbm(q * vec2(11., 26.) + k * 30.);
      tint *= mix(vec3(.92), warm * (.78 + grit * .5) * mix(.6, 1., smoothstep(0., .012 + px * .6, min(min(f.x, len - f.x), min(f.y, .07 - f.y)))), sharp);
      height = (gap * (.01 + k * .014) + grit * .008) * relief; rough = .93;
    } else if (mat < 2.5) {                                 // sandstone slabs
      float row = floor(q.y / .46), f = fract(q.y / .46) * .46, joint = smoothstep(0., .008 + px, min(f, .46 - f));
      float vein = fbm(q * vec2(1.1, 4.2) + row * 3.7);
      tint *= (.86 + vein * .28) * (.95 + hash1(vec2(row, 1.)) * .1) * mix(.55, 1., mix(1., joint, 1. - smoothstep(.02, .05, px)));
      height = joint * .01 + vein * .003; rough = .78;
    } else if (mat < 3.5) {                                 // fluted panel
      float w = .115, r = abs(fract(q.x / w) - .5) * 2., vis = 1. - smoothstep(.03, .075, px);
      if (a.y < .5) { height = sqrt(max(0., 1. - r * r)) * .035 * vis; tint *= mix(.86, mix(1.12, .42, smoothstep(.55, 1., r)), vis); }
      rough = .55; metal = .25;
    } else if (mat < 4.5) {                                 // timber
      vec2 g = a.y > .7 || a.z > a.x ? q : q; float w = .17, k = floor(g.y / w), f = fract(g.y / w) * w;
      float grain = fbm(vec2(g.x * 1.1 + k * 9., g.y * 26. + vnoise(g * vec2(1.4, 5.)) * 2.4));
      float joint = smoothstep(0., .007, min(f, w - f));
      tint *= vec3(.98, 1.1, 1.05) * (.62 + grain * .72) * (.84 + hash1(vec2(k, 2.)) * .3) * mix(.4, 1., mix(1., joint, 1. - smoothstep(.015, .04, px)));
      height = joint * .004 + grain * .0015; rough = .46;
    } else if (mat < 5.5) { rough = .36; metal = .55; }      // window frames
    else if (mat < 7.5) {                                   // paving
      vec2 c = q / vec2(.9, .6); c.x += mod(floor(c.y), 2.) * .5; vec2 f = fract(c); vec2 e = min(f, 1. - f) * vec2(.9, .6);
      float joint = mix(1., smoothstep(0., .012, min(e.x, e.y)), (1. - smoothstep(.02, .06, px)) * step(.7, a.y));
      tint *= (.85 + fbm(q * 2.1) * .3) * (.93 + hash1(floor(c)) * .13) * mix(.6, 1., joint); height = joint * .004; rough = .72;
    } else if (mat < 8.5) { tint *= .9 + vnoise(q * vec2(60., 14.)) * .16; rough = .95; }
    else if (mat < 9.5) rough = .9;
    else if (mat < 10.5) { tint *= .75 + fbm(vec2(q.x * 1.2 + floor(q.y / .16) * 5., q.y * 18.)) * .5; rough = .4; }
    else if (mat < 11.5) { rough = .16; metal = .1; }        // car paint
    else if (mat < 12.5) rough = .8;
    else if (mat < 13.5) { rough = .2; metal = 1.; }
    else if (mat < 15.5) { tint *= .9 + fbm(q * 9.) * .2; rough = .7; }
    else { rough = .04; metal = 0.; }                       // car glass
  }`;
