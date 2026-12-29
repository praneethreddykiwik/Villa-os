import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { SERENITY_PLOTS } from "@/lib/showcase/serenity-plots";
import { flock, plantGarden } from "./villa/garden";
import { loadVilla } from "./villa/load";
import { ASSEMBLE, BUMP, MIRROR_SKY, NOISE, SURFACE } from "./villa/look";

/**
 * THE LANDING SCENE
 *
 * One villa, one night and the days after it. `at` runs from 0 (the message,
 * blueprint only) through 6 (keys, lights on) to 7 (the whole neighbourhood).
 *
 * The villa is the Serenity 267 sq yd elevation, some four hundred parts drawn as
 * two meshes. Every vertex carries the centre of its own part and the moment
 * that part arrives; the vertex shader does the building, and the CPU only
 * moves one number. Skylight and lamplight inside it were worked out once, in
 * advance, and are read from two small pictures.
 */

/** A view chosen by the person instead of the page: used by the Project Showcase. */
export interface FreeView {
  /** Radians round the house (0 is the street front), radians above it, metres away. */
  az: number; el: number; r: number;
  /** What it looks at. */
  x: number; y: number; z: number;
  /** 0 drawing only, 4 and up finished. */
  build: number;
}

export interface SceneHandle {
  /** Where the reader is: 0 hero, 1..6 the six moments, 7 the aerial. */
  setAt(at: number): void;
  setPointer(x: number, y: number): void;
  setActive(on: boolean): void;
  /** Light theme: the same house and the same walk round it, by day. */
  setDay(on: boolean): void;
  dispose(): void;
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Repeatable, so the same leaf falls the same way on every visit. */
function randomiser(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/* ------------------------------------------------------------- keyframes */

interface Key {
  /** Camera: degrees round the villa, distance, height, and what it looks at. */
  az: number; r: number; y: number; ty: number;
  top: string; mid: string; low: string;
  sun: string; sunI: number; sunAz: number; sunEl: number;
  hemi: number; fill: string; ground: string; lit: number; stars: number; haze: number; moon: number;
  /** Rain on the road, light in the clouds, birds. */
  wet: number; cloud: number; birds: number;
}

/** 11:47 pm, 11:48 pm, Friday morning, Saturday, golden hour, registration evening, aerial. */
const KEYS: Key[] = [
  { az: 30, r: 35, y: 3.2, ty: 6.2, top: "#050a1c", mid: "#0f1d40", low: "#2b3a66", sun: "#9fb6ff", sunI: 0.9, sunAz: -40, sunEl: 48, hemi: 0.4, fill: "#40558f", ground: "#0b1430", lit: 0, stars: 1, haze: 0.2, moon: 1, wet: 0.7, cloud: 0.1, birds: 0 },
  { az: 62, r: 34, y: 7, ty: 4.6, top: "#060c21", mid: "#13234b", low: "#38426f", sun: "#a9bdff", sunI: 1.2, sunAz: -20, sunEl: 46, hemi: 0.5, fill: "#4b61a0", ground: "#0e1938", lit: 0, stars: 0.95, haze: 0.3, moon: 1, wet: 0.7, cloud: 0.12, birds: 0 },
  { az: 118, r: 34, y: 6.4, ty: 5, top: "#070e26", mid: "#1a2c5a", low: "#4a4f80", sun: "#b4c4ff", sunI: 1.5, sunAz: 80, sunEl: 40, hemi: 0.7, fill: "#5f74b4", ground: "#121f44", lit: 0, stars: 0.9, haze: 0.4, moon: 0, wet: 0.6, cloud: 0.14, birds: 0 },
  { az: 204, r: 34, y: 6, ty: 5.4, top: "#1f4f86", mid: "#5f93bd", low: "#e0c3a4", sun: "#ffdcae", sunI: 3.1, sunAz: 140, sunEl: 30, hemi: 1.05, fill: "#b4cfe6", ground: "#3c4a38", lit: 0, stars: 0, haze: 0.7, moon: 0, wet: 0.25, cloud: 0.85, birds: 0.6 },
  { az: 322, r: 33, y: 5, ty: 5.4, top: "#1e58a0", mid: "#5a94c8", low: "#c3d3d9", sun: "#fff0d6", sunI: 3.6, sunAz: 352, sunEl: 42, hemi: 1.1, fill: "#bcd6ee", ground: "#46543c", lit: 0, stars: 0, haze: 0.5, moon: 0, wet: 0, cloud: 1, birds: 1 },
  { az: 344, r: 31, y: 3.6, ty: 5.6, top: "#1b3f6e", mid: "#7a7488", low: "#f0a268", sun: "#ffae5e", sunI: 3.6, sunAz: 296, sunEl: 13, hemi: 0.8, fill: "#a99cb4", ground: "#3a3a30", lit: 0.3, stars: 0, haze: 1, moon: 0, wet: 0.1, cloud: 0.9, birds: 0.5 },
  { az: 390, r: 28.5, y: 2.5, ty: 5.2, top: "#0a1738", mid: "#2c3a6c", low: "#a8607a", sun: "#8ea4f0", sunI: 0.7, sunAz: 330, sunEl: 40, hemi: 0.62, fill: "#6573b0", ground: "#141b36", lit: 1, stars: 0.6, haze: 0.8, moon: 0, wet: 1, cloud: 0.3, birds: 0 },
  { az: 450, r: 380, y: 278, ty: 0, top: "#050a1c", mid: "#101d42", low: "#3f3c68", sun: "#a9baff", sunI: 1.5, sunAz: 330, sunEl: 42, hemi: 0.95, fill: "#6a7cc0", ground: "#131e45", lit: 1, stars: 1, haze: 0.5, moon: 0, wet: 0, cloud: 0, birds: 0 },
];

/**
 * The light theme's sky over the same eight moments. Only the light changes:
 * camera, building and birds keep the numbers above. It starts in a pale
 * morning, passes through noon and ends in a clear afternoon.
 */
const BY_DAY: Array<Partial<Key>> = [
  { top: "#6ea4d2", mid: "#b4d1e6", low: "#f1ead9", sun: "#fff0d4", sunI: 2.7, sunAz: 70, sunEl: 32, hemi: 1.15, fill: "#cfe1f0", ground: "#55634a", stars: 0, haze: 0.4, moon: 0, wet: 0, cloud: 0.7, birds: 0.8 },
  { top: "#649fd2", mid: "#abcde6", low: "#eeecdf", sun: "#fff1d8", sunI: 3, sunAz: 100, sunEl: 36, hemi: 1.15, fill: "#cbdff0", ground: "#55634a", stars: 0, haze: 0.35, moon: 0, wet: 0, cloud: 0.85, birds: 0.8 },
  { top: "#5a98d0", mid: "#a2c8e5", low: "#e9ede6", sun: "#fff2dc", sunI: 3.2, sunAz: 150, sunEl: 40, hemi: 1.12, fill: "#c7dcef", ground: "#526146", stars: 0, haze: 0.3, moon: 0, wet: 0, cloud: 0.95, birds: 1 },
  { top: "#4f90cc", mid: "#97c0e0", low: "#e2eaea", sun: "#fff1da", sunI: 3.3, sunAz: 200, sunEl: 42, hemi: 1.1, fill: "#c2d9ee", ground: "#4c5b42", haze: 0.3, wet: 0, cloud: 1 },
  { top: "#4688c8", mid: "#8dbadd", low: "#dce7ec", hemi: 1.12 },
  { top: "#4f8cc6", mid: "#a5bfd6", low: "#f3dcbd", sun: "#ffdca6", sunI: 3.5, sunEl: 26, hemi: 1.05, fill: "#c6d3e2", ground: "#4a5540", lit: 0.2, haze: 0.6, wet: 0 },
  { top: "#5b90c4", mid: "#bccbd8", low: "#ffdcb0", sun: "#ffd092", sunI: 3.4, sunAz: 12, sunEl: 22, hemi: 1.05, fill: "#ccd3e0", ground: "#4a5140", lit: 0.6, stars: 0, haze: 0.6, wet: 0, cloud: 0.9, birds: 0.7 },
  { top: "#5b9ad2", mid: "#a8cbe5", low: "#dfe9ee", sun: "#fff0d8", sunI: 3.1, sunAz: 330, sunEl: 44, hemi: 1.15, fill: "#cfe0ef", ground: "#5a6a4c", lit: 0, stars: 0, haze: 0.2, cloud: 0.6 },
];
const DAY: Key[] = KEYS.map((k, i) => ({ ...k, ...BY_DAY[i] }));

export async function createScene(host: HTMLElement, opts: { phone: boolean; still: boolean; day: boolean; free?: (dt: number) => FreeView }): Promise<SceneHandle> {
  const { phone, free } = opts, still = opts.still && !free;
  const rnd = randomiser(1147);
  const villa = await loadVilla(rnd);
  const renderer = new THREE.WebGLRenderer({ antialias: phone, powerPreference: "high-performance" });
  let ratio = Math.min(window.devicePixelRatio, phone ? 1.75 : 1.5);
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 1400);
  const fog = new THREE.Fog("#0f1d40", 60, 150);
  scene.fog = fog;
  /** One set of numbers every surface in the scene reads. */
  const shared = {
    uBuild: { value: 0 }, uLit: { value: 0 }, uLines: { value: 0 }, uTime: { value: 0 }, uAerial: { value: 0 }, uStreet: { value: 0 }, uWet: { value: 0 }, uDay: { value: opts.day ? 1 : 0 },
    uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
    uSun: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uSunI: { value: 0 },
    uSkyMap: { value: villa.sky }, uLampMap: { value: villa.lamp },
  };
  const garbage: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(x: T): T => { garbage.push(x); return x; };

  /* sky: one triangle behind everything, so there is no seam to hide */
  const sky = keep(new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false,
    uniforms: {
      uTop: shared.uTop, uMid: shared.uMid, uLow: shared.uLow, uSun: shared.uSun, uTime: shared.uTime,
      // Where the moon hangs is not where the moonlight comes from: see pose().
      uSunDir: { value: new THREE.Vector3() },
      uStars: { value: 1 }, uHaze: { value: 0 }, uMoon: { value: 1 }, uCloud: { value: 0 },
      uInvProj: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Matrix4() },
    },
    vertexShader: /* glsl */ `
      uniform mat4 uInvProj, uCam; varying vec3 vDir;
      void main() {
        vec4 v = uInvProj * vec4(position.xy, 1., 1.);
        vDir = (uCam * vec4(v.xyz / v.w, 0.)).xyz;
        gl_Position = vec4(position.xy, 1., 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uMid, uLow, uSun, uSunDir; uniform float uStars, uHaze, uMoon, uCloud, uTime; varying vec3 vDir;
      ${NOISE}
      float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -.05, 1.);
        vec3 c = mix(uLow, uMid, smoothstep(-.02, .2, h));
        c = mix(c, uTop, smoothstep(.12, .62, h));
        // Fair-weather cloud on a flat ceiling, bright on the side that faces the sun.
        if (d.y > .015) {
          vec2 q = d.xz / (d.y + .22) * 1.9 + vec2(uTime * .006, uTime * .002) + 3.1;
          q += (vec2(vnoise(q * 2.), vnoise(q * 2. + 9.)) - .5) * .5;
          float n = fbm(q), body = smoothstep(.5, .74, n) * smoothstep(.015, .16, d.y);
          float shade = smoothstep(-.1, .2, n - fbm(q + normalize(uSunDir.xz + 1e-4) * .22));
          vec3 lit = uSun * 1.05 + uLow * .2, dark = mix(uMid, uLow, .55) * .95;
          c = mix(c, mix(dark, lit, .35 + shade * .65) * mix(.35, 1., smoothstep(.0, .6, uCloud)), body * min(1., uCloud * .85 + .06));
        }
        float s = max(dot(d, uSunDir), 0.);
        c += uSun * (pow(s, 6.) * .14 + pow(s, 60.) * .3 + pow(s, 1800.) * 3. * (1. - uStars)) * uHaze;
        c += vec3(.8, .87, 1.) * (smoothstep(.99955, .9997, s) * 1.5 + pow(s, 220.) * .22) * uMoon;
        if (uStars > .01) {
          vec3 g = d * 150.; vec3 id = floor(g); float r = hash(id);
          float dist = length(fract(g) - .5 - (vec3(hash(id + 1.), hash(id + 2.), hash(id + 3.)) - .5) * .5);
          float tw = .7 + .3 * sin(uTime * (1. + r * 2.) + r * 80.);
          c += vec3(.85, .9, 1.) * step(.984, r) * smoothstep(.2, .02, dist) * tw * uStars * smoothstep(.02, .3, h) * (.35 + 1.1 * hash(id + 7.));
        }
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const skyGeo = keep(new THREE.BufferGeometry());
  skyGeo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const skyMesh = new THREE.Mesh(skyGeo, sky);
  skyMesh.frustumCulled = false; skyMesh.renderOrder = -10;
  scene.add(skyMesh);

  const hemi = new THREE.HemisphereLight("#ffffff", "#2a2a35", 1);
  const sun = new THREE.DirectionalLight("#ffffff", 1);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(phone ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 14, bottom: -14, near: 1, far: 90 });
  sun.shadow.normalBias = 0.03; sun.shadow.bias = -0.0004; sun.shadow.radius = 4;
  // Lamplight from either side of the way in; the right-hand post is kept out of shot.
  const LAMP_Y = 5.1, lamps = [-14.5, 14.5].map((x) => { const l = new THREE.PointLight("#ffb46a", 0, 24, 1.4); l.position.set(x, LAMP_Y - 0.25, 9.1); return l; });
  scene.add(hemi, sun, sun.target, ...lamps);

  /* ------------------------------------------------------- the villa */
  keep(villa.sky); keep(villa.lamp); keep(villa.body); keep(villa.glass);
  const solid = keep(new THREE.MeshStandardMaterial({ vertexColors: true }));
  solid.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${ASSEMBLE}\nattribute float aMat; varying float vMat; varying vec3 vAt, vFace; varying vec2 vLight;`)
      .replace("#include <begin_vertex>", "vec3 transformed = assemble(position); vMat = aMat; vAt = position; vFace = normal; vLight = uv;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE}\n${MIRROR_SKY}\n${SURFACE}
        uniform sampler2D uSkyMap, uLampMap; uniform float uLit; varying float vMat; varying vec3 vAt, vFace; varying vec2 vLight; float sHeight, sRough, sMetal, sOn;`)
      .replace("#include <normal_pars_fragment>", `#include <normal_pars_fragment>\n${BUMP}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        surface(floor(vMat + .5), vAt, vFace, diffuseColor.rgb, sHeight, sRough, sMetal);
        // Rooms come on one at a time, the way a house does.
        vec3 room = vec3(step(.1, vAt.x), floor(vAt.y / 3.15), step(-1.05, vAt.z));
        float turn = vAt.z > 1.55 ? .12 : hash1(room.xz * 3. + room.y * 7. + 1.);
        sOn = smoothstep(turn * .62, turn * .62 + .3, uLit);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = sRough;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = sMetal;")
      .replace("#include <normal_fragment_maps>", "normal = bumped(normal, sHeight);")
      .replace("#include <opaque_fragment>", "#include <opaque_fragment>\ngl_FragColor.rgb = clamp(gl_FragColor.rgb, 0., 40.);")
      .replace("#include <emissivemap_fragment>", "if (vMat > 13.5 && vMat < 14.5) totalEmissiveRadiance += vColor * vColor * sOn * 3.4;")
      .replace("#include <aomap_fragment>", `
        float skyIn = texture2D(uSkyMap, vLight).r; skyIn *= skyIn;
        float lampIn = texture2D(uLampMap, vLight).r; lampIn *= lampIn * 6.;
        reflectedLight.indirectDiffuse *= skyIn * 1.12 + .015;
        reflectedLight.indirectDiffuse += material.diffuseColor * vec3(1., .6, .29) * lampIn * sOn * 1.9;
        vec3 away = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
        reflectedLight.indirectSpecular += mirrorSky(away, material.roughness) * EnvironmentBRDF(normal, geometryViewDir, material.specularColor, material.specularF90, material.roughness) * min(1., skyIn * 1.5);`);
  };
  const body = new THREE.Mesh(villa.body, solid);
  body.castShadow = body.receiveShadow = true;
  const depth = keep(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
  depth.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${ASSEMBLE}`).replace("#include <begin_vertex>", "vec3 transformed = assemble(position);");
  };
  body.customDepthMaterial = depth;
  // Glass shows the room behind it and, over that, the sky it faces.
  const panes = new THREE.Mesh(villa.glass, keep(new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, premultipliedAlpha: true, depthWrite: false,
    vertexShader: /* glsl */ `
      ${ASSEMBLE}
      varying vec3 vN, vW;
      void main() { vec3 p = assemble(position); vN = normal; vW = p; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: /* glsl */ `
      ${NOISE}
      ${MIRROR_SKY}
      varying vec3 vN, vW;
      void main() {
        vec3 v = normalize(vW - cameraPosition), n = normalize(vN);
        // No sheet of glass is quite flat.
        n = normalize(n + (vec3(vnoise(vW.xy * 1.3 + vW.z), vnoise(vW.zy * 1.1 + 4.), vnoise(vW.xz * 1.2 + 8.)) - .5) * .035);
        float f = .13 + .87 * pow(clamp(1. - abs(dot(v, n)), 0., 1.), 4.);
        gl_FragColor = vec4(mirrorSky(reflect(v, n), .0) * f, f * .92 + .05);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })));
  // The pieces fly in from outside the box the geometry was measured in.
  body.frustumCulled = panes.frustumCulled = false;
  scene.add(body, panes);
  const { line, lineStart } = villa;

  const garden = keep(plantGarden({ rnd, shared, phone }));
  const birds = keep(flock(rnd));
  scene.add(garden.near, garden.far, garden.trunks, birds.mesh);

  const lineGeo = keep(new THREE.BufferGeometry());
  lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(line, 3));
  lineGeo.setAttribute("aStart", new THREE.Float32BufferAttribute(lineStart, 1));
  lineGeo.setAttribute("aEnd", new THREE.Float32BufferAttribute(lineStart.map((_, i) => i % 2), 1));
  const lineMat = keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true, uniforms: shared,
    vertexShader: /* glsl */ `
      attribute float aStart; uniform float uBuild, uLines; varying float vA; varying float vEdge; varying float vNear;
      void main() {
        // Drawn from the ground up, then handed over as each part is built.
        float reach = uLines * 13.;
        vA = smoothstep(position.y, position.y + 1.4, reach) * (1. - smoothstep(aStart + .2, aStart + .65, uBuild));
        vEdge = smoothstep(position.y + 2.2, position.y, reach) * step(uLines, .995);
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        // Far walls draw fainter, so the drawing reads as a solid.
        vNear = mix(1., .16, smoothstep(26., 44., -eye.z));
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uDay; varying float vA; varying float vEdge; varying float vNear;
      void main() {
        if (vA < .004) discard;
        // Light on a dark sky by night, ink on a pale one by day.
        vec3 glow = mix(vec3(1., .56, .2), vec3(1., .85, .6), vEdge) * (.5 + vEdge * 1.4);
        gl_FragColor = vec4(mix(glow, vec3(.012, .035, .11), uDay), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float a = min(1., vA * vNear * ${phone ? "2.4" : "1."});
        gl_FragColor = vec4(gl_FragColor.rgb * a, a * uDay);
      }`,
  }));
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  scene.add(lines);

  /* ------------------------------------------------- the neighbourhood */
  // Positions are the printed villa badges on the sanctioned plan, turned a
  // quarter so plot 142 lands exactly where the built villa stands.
  const home = SERENITY_PLOTS.find((p) => p.number === "142") ?? SERENITY_PLOTS[0]!;
  const S = 0.16;
  const plan = SERENITY_PLOTS.map((p) => ({ x: p.xPct * 46.78, y: p.yPct * 22.04, home: p === home, area: p.plotSqYds ?? 267 }));
  const hx = home.xPct * 46.78, hy = home.yPct * 22.04;
  const spots = plan.map((p) => {
    // Rows sit back to back. If someone is close behind on one side, face the other.
    const back = plan.find((q) => q !== p && Math.abs(q.y - p.y) < 45 && Math.abs(q.x - p.x) > 60 && Math.abs(q.x - p.x) < 150);
    return { ...p, wx: -(p.y - hy) * S, wz: (p.x - hx) * S, turn: back && back.x > p.x ? Math.PI : 0 };
  });

  const box = (w: number, hgt: number, d: number, x: number, y: number, z: number, color: string, lit = 0) => {
    const g = new THREE.BoxGeometry(w, hgt, d).toNonIndexed();
    g.translate(x, y, z); g.deleteAttribute("uv");
    const n = g.attributes.position!.count, c = new THREE.Color(color);
    const col = new Float32Array(n * 3), l = new Float32Array(n);
    for (let k = 0; k < n; k++) { col.set([c.r, c.g, c.b], k * 3); l[k] = lit; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aWin", new THREE.BufferAttribute(l, 1));
    return g;
  };
  const simple = [
    box(12.6, 0.2, 17.6, 0, 0, 0, "#6f7d5c"), box(8.6, 3, 11, 0, 1.6, -1.5, "#d2c0a0"), box(8.6, 3.3, 11.8, 0, 4.75, -1.1, "#eceae4"), box(7, 2.9, 6.6, -0.6, 7.9, -3.6, "#eceae4"),
    box(3, 4.1, 0.2, -2.9, 5.2, 5, "#7d8388"), box(4.4, 4.6, 0.25, -1.4, 5.6, 5.1, "#a08a78"), box(5.9, 0.26, 4.2, 1.2, 6.55, 4, "#f4f2ec"),
    box(7.2, 0.25, 5.4, -0.85, 9.35, 2, "#f4f2ec"), box(3.6, 0.72, 0.25, 0.4, 3.8, 5.25, "#b0702c"), box(1.6, 3.7, 2.2, 1.4, 8.2, 0.7, "#a08a78"),
    box(1.5, 2, 0.2, -0.5, 5.3, 5.2, "#33424c", 1), box(2.6, 2.4, 0.2, 2.4, 4.8, 4.86, "#33424c", 2),
    box(2.5, 2.1, 0.2, -1.6, 7.7, 1.8, "#33424c", 3), box(1.1, 1.5, 0.2, -0.8, 2.2, 4.1, "#33424c", 4),
    box(0.2, 5.6, 1, -4.34, 5.8, -1.7, "#33424c", 5), box(0.2, 1.6, 1.2, 4.34, 4.9, -1, "#33424c", 6), box(0.2, 5.6, 1, -4.34, 5.8, -4.7, "#33424c", 9),
    box(1.6, 1.8, 0.2, -2.4, 5, -7.05, "#33424c", 7), box(1.6, 1.7, 0.2, 1.4, 7.9, -6.95, "#33424c", 8),
  ];
  const simpleGeo = keep(mergeGeometries(simple)!);
  simple.forEach((g) => g.dispose());
  const others = spots.filter((p) => !p.home);
  const far = Math.max(...others.map((p) => Math.hypot(p.wx, p.wz)));
  simpleGeo.setAttribute("aHouse", new THREE.InstancedBufferAttribute(new Float32Array(others.flatMap((p) => [rnd(), Math.hypot(p.wx, p.wz) / far])), 2));
  const houseMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  houseMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aHouse; attribute float aWin; uniform float uAerial; varying float vWin; varying vec2 vHouse;")
      .replace("#include <begin_vertex>", `
        float rise = smoothstep(aHouse.y * .55, aHouse.y * .55 + .22, uAerial);
        vec3 transformed = vec3(position.x, position.y * rise - (1. - rise) * .5, position.z);
        vWin = aWin; vHouse = aHouse;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uAerial, uDay; varying float vWin; varying vec2 vHouse;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        if (vWin > .5) {
          float pick = fract(vHouse.x * 37.7 + vWin * .618);
          float on = step(pick, .68) * smoothstep(.0, .06, uAerial - (.32 + vHouse.y * .42 + pick * .22));
          totalEmissiveRadiance += vec3(1., .6, .26) * on * 4.2 * (1. - uDay);
        }`);
  };
  const houses = new THREE.InstancedMesh(simpleGeo, houseMat, others.length);
  const trees: THREE.Matrix4[] = [];
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  others.forEach((p, i) => {
    q.setFromAxisAngle(up, p.turn);
    const k = clamp(Math.sqrt(p.area / 267), 0.86, 1.12);
    houses.setMatrixAt(i, mtx.compose(new THREE.Vector3(p.wx, 0, p.wz), q, new THREE.Vector3(Math.min(k, 1), k, Math.min(k, 1.05))));
    for (const side of [-1, 1]) {
      const s = 1.3 + rnd() * 1.3, front = p.turn ? -1 : 1;
      trees.push(new THREE.Matrix4().compose(new THREE.Vector3(p.wx + side * 5.4, s * 1.1, p.wz + front * (8.6 + rnd())), q, new THREE.Vector3(s, s * 1.25, s)));
    }
  });
  houses.frustumCulled = false; houses.visible = false;
  const treeGeo = keep(new THREE.IcosahedronGeometry(1, 1));
  const treeMat = keep(new THREE.MeshStandardMaterial({ color: "#3d5c43", roughness: 1, flatShading: true }));
  const wood = new THREE.InstancedMesh(treeGeo, treeMat, trees.length);
  trees.forEach((t, i) => wood.setMatrixAt(i, t));
  wood.frustumCulled = false; wood.visible = false;
  scene.add(houses, wood);

  // Lamplight on the ground in front of each house, lit a moment after its rooms.
  const poolGeo = keep(new THREE.PlaneGeometry(30, 34).rotateX(-Math.PI / 2));
  poolGeo.setAttribute("aHouse", simpleGeo.getAttribute("aHouse"));
  const poolMat = keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: shared,
    vertexShader: /* glsl */ `
      attribute vec2 aHouse; uniform float uAerial; varying vec2 vAt; varying float vOn;
      void main() {
        vAt = position.xz / vec2(15., 17.);
        vOn = smoothstep(0., .16, uAerial - (.38 + aHouse.y * .42)) * (.55 + aHouse.x * .45);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uDay; varying vec2 vAt; varying float vOn;
      void main() {
        float d = 1. - smoothstep(0., 1., length(vAt));
        gl_FragColor = vec4(vec3(1., .5, .18) * d * d * vOn * .75 * (1. - uDay), 1.);
        #include <colorspace_fragment>
      }`,
  }));
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, others.length);
  others.forEach((p, i) => pools.setMatrixAt(i, mtx.makeTranslation(p.wx, 0.14, p.wz + (p.turn ? -7 : 7))));
  pools.frustumCulled = false; pools.visible = false;
  scene.add(pools);

  // Every plot on the ground, faint, so the villa never stands on nothing.
  const plots: number[] = [];
  for (const p of spots) {
    const w = 6.7, d = 9.4, y = -0.06, a = [[-w, -d], [w, -d], [w, d], [-w, d]] as const;
    a.forEach((v, i) => { const n = a[(i + 1) % 4]!; plots.push(p.wx + v[0], y, p.wz + v[1], p.wx + n[0], y, p.wz + n[1]); });
  }
  const plotGeo = keep(new THREE.BufferGeometry());
  plotGeo.setAttribute("position", new THREE.Float32BufferAttribute(plots, 3));
  const plotMat = keep(new THREE.LineBasicMaterial({ color: "#d99a5b", transparent: true, opacity: 0.3, depthWrite: false }));
  scene.add(new THREE.LineSegments(plotGeo, plotMat));

  // Grass, kerb and road, on one sheet. After rain the road holds the house.
  const mirror = phone || still ? null : keep(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
  const glassy = { uMirror: { value: mirror?.texture ?? null }, uMirrorAt: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 } };
  const groundMat = keep(new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1 }));
  groundMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, glassy);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt; varying vec4 vMirror; uniform mat4 uMirrorAt;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz; vMirror = uMirrorAt * vec4(vAt, 1.);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE}\n${MIRROR_SKY}
        varying vec3 vAt; varying vec4 vMirror; uniform sampler2D uMirror; uniform float uMirrorOn, uWet, uStreet, uLit, uAerial, uBuild; float gHeight, gRough, gRoad, gPool;`)
      .replace("#include <normal_pars_fragment>", `#include <normal_pars_fragment>\n${BUMP}`)
      .replace("#include <color_fragment>", `
        vec2 p = vAt.xz; float px = max(length(dFdx(p)), length(dFdy(p))), near = 1. - smoothstep(.02, .09, px);
        float broad = fbm(p * .16), fine = fbm(p * 5.);
        vec3 grass = mix(vec3(.05, .085, .022), vec3(.105, .135, .038), broad) * (.7 + fine * .6);
        grass *= mix(1., .7 + .6 * vnoise(p * vec2(38., 31.)), near);
        float out_ = abs(p.x) * .004;
        float road = smoothstep(9.86, 9.9, p.y) * (1. - smoothstep(15.9, 15.94, p.y)) * (1. - smoothstep(.5, .9, out_)) * (1. - smoothstep(.15, .6, uAerial));
        float kerb = (smoothstep(9.55, 9.58, p.y) * (1. - smoothstep(16.22, 16.25, p.y))) * (1. - smoothstep(.5, .9, out_)) * (1. - road) * (1. - smoothstep(.15, .6, uAerial));
        float drive = step(.2, p.x) * step(p.x, 4.4) * step(9., p.y) * step(p.y, 9.9);
        float worn = fbm(p * vec2(.22, .9) + 4.), grit = mix(.5, hash1(floor(p * 55.)), near);
        vec3 asphalt = vec3(.052, .053, .057) * (.75 + worn * .5) * (.75 + grit * .5);
        asphalt += vec3(.35) * smoothstep(.06, .045, abs(p.y - 12.9)) * step(.45, fract(p.x / 5.)) * (.6 + .4 * fine);
        float slab = smoothstep(.0, .02, min(fract(p.x / 1.2), 1. - fract(p.x / 1.2)) * 1.2);
        vec3 stone = vec3(.36, .35, .325) * (.8 + fine * .35) * mix(.6, 1., mix(1., slab, near));
        diffuseColor.rgb = mix(mix(grass, stone, max(kerb, drive)), asphalt, road);
        gRoad = road;
        // Water lies in the hollows first.
        gPool = smoothstep(.62 - uWet * .42, .86 - uWet * .42, fbm(p * vec2(.3, .55) + 11.) + .12) * uWet * road;
        diffuseColor.rgb *= 1. - .45 * uWet * max(road, kerb * .6);
        gHeight = mix(mix(fine * .05, 0., max(kerb, drive)), grit * .004 * (1. - gPool), road) * near;
        gRough = mix(1., mix(mix(.9, .42, uWet), .05, gPool), road);
        // The plot sits on the grass, and the light under its edge knows it.
        vec2 edge = max(abs(p) - vec2(6.6, 9.1), 0.);
        diffuseColor.rgb *= mix(1., .55 + .45 * smoothstep(0., 1.4, length(edge)), smoothstep(.3, .9, uBuild));`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = gRough;")
      .replace("#include <normal_fragment_maps>", "normal = bumped(normal, gHeight);")
      .replace("#include <aomap_fragment>", `
        vec3 away = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
        vec3 seen = mirrorSky(vec3(away.x, abs(away.y), away.z), max(gRough, .08));
        if (uMirrorOn > .5) {
          vec2 at = vMirror.xy / vMirror.w + (vec2(fbm(p * 3.), fbm(p * 3. + 5.)) - .5) * mix(.03, .006, gPool);
          vec4 m = textureLod(uMirror, at, mix(4.2, .6, gPool)); seen = mix(seen, m.rgb / max(m.a, .001), min(m.a, 1.));
        }
        float graze = pow(clamp(1. - dot(normal, geometryViewDir), 0., 1.), 4.);
        reflectedLight.indirectSpecular += seen * mix(.02, .85, graze) * mix(uWet * .55, 1., gPool) * gRoad;
        // Headlights on the driveway and lamplight from the porch.
        float ahead = max(p.y - 8., 0.), wide = (p.x - 2.35) / (1. + ahead * .22);
        float beam = exp(-wide * wide) * smoothstep(.6, 2., ahead) * exp(-ahead * .22) * 1.25;
        float spill = exp(-dot((p - vec2(1.5, 9.)) / vec2(5.5, 3.6), (p - vec2(1.5, 9.)) / vec2(5.5, 3.6)));
        reflectedLight.indirectDiffuse += material.diffuseColor * uLit * uLit * (vec3(1., .93, .8) * beam * 2.4 + vec3(1., .58, .27) * spill * .5) * (1. - uAerial);`);
  };
  const ground = new THREE.Mesh(keep(new THREE.PlaneGeometry(3000, 3000)), groundMat);
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.1; ground.receiveShadow = true;
  scene.add(ground);

  // Lamp posts along the kerb.
  const postAt = [-72.5, -43.5, -14.5, 46, 75];
  const post = (w: number, hgt: number, d: number, y: number, z: number, lit = 0) => box(w, hgt, d, 0, y, z, lit ? "#ffd9a0" : "#24272b", lit);
  const postParts = [post(0.09, LAMP_Y + 0.1, 0.09, LAMP_Y / 2, 9.35), post(0.07, 0.07, 1.1, LAMP_Y + 0.1, 8.95), post(0.2, 0.07, 0.62, LAMP_Y + 0.04, 8.7), post(0.15, 0.03, 0.5, LAMP_Y - 0.01, 8.7, 1)];
  const postGeo = keep(mergeGeometries(postParts)!); postParts.forEach((g) => g.dispose());
  const postMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
  postMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float aWin; varying float vWin;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvWin = aWin;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uStreet; varying float vWin;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vec3(1., .66, .34) * vWin * uStreet * 7.;");
  };
  const posts = new THREE.InstancedMesh(postGeo, postMat, postAt.length);
  postAt.forEach((x, i) => posts.setMatrixAt(i, mtx.makeTranslation(x, 0, 0)));
  posts.castShadow = true; posts.frustumCulled = false;
  scene.add(posts);

  /* ------------------------------------------------------- drawing */
  let composer: EffectComposer | null = null;
  const bloom = phone ? null : keep(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.65, 0.82));
  if (bloom) {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  let w = 1, hgt = 1;
  const fit = () => {
    w = host.clientWidth || 1; hgt = host.clientHeight || 1;
    camera.aspect = w / hgt;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, hgt, false);
    composer?.setPixelRatio(ratio);
    composer?.setSize(w, hgt);
    mirror?.setSize(Math.ceil(w * ratio * 0.5), Math.ceil(hgt * ratio * 0.5));
    dirty = true;
  };

  let want = 0, at = 0, dirty = true, active = true, dead = false, drawn = still ? 1 : 0;
  let day = opts.day ? 1 : 0, wantDay = day;
  let px = 0, py = 0, sx = 0, sy = 0, time = 0;
  let view: FreeView | null = null;
  const cA = new THREE.Color(), cB = new THREE.Color();
  const night = new THREE.Color();

  function pose() {
    const i = Math.min(Math.floor(at), KEYS.length - 2), a = KEYS[i]!, b = KEYS[i + 1]!;
    const t = smooth(0, 1, at - i), da = DAY[i]!, db = DAY[i + 1]!;
    const between = (p: Key, q: Key, k: keyof Key) => (p[k] as number) + ((q[k] as number) - (p[k] as number)) * t;
    // Every number is asked of both skies; the theme decides how much of each.
    const n = (k: keyof Key) => { const v = between(a, b, k); return day ? v + (between(da, db, k) - v) * day : v; };
    const paint = (k: "top" | "mid" | "low" | "sun" | "fill" | "ground", out: THREE.Color) => {
      night.copy(cA.set(a[k])).lerp(cB.set(b[k]), t);
      return day ? out.copy(cA.set(da[k])).lerp(cB.set(db[k]), t).lerp(night, 1 - day) : out.copy(night);
    };
    shared.uDay.value = day; if (bloom) bloom.strength = 0.42 * (1 - day * 0.8);
    plotMat.color.set("#d99a5b").lerp(cA.set("#ffffff"), day);
    const aerial = smooth(6, 7, at);
    // Pull back on narrow screens so the whole house always fits.
    const narrow = clamp((1.25 - camera.aspect) / 0.8), out = 1 + narrow * (0.95 - aerial * 0.35);

    const u = sky.uniforms;
    paint("top", u.uTop!.value); paint("mid", u.uMid!.value); paint("low", u.uLow!.value);
    paint("sun", u.uSun!.value); paint("ground", shared.uGround.value);
    // Day does not fade up from night. The sun rises on the way to Friday.
    const dawn = i === 2 ? Math.sin(t * Math.PI) * (1 - day) : 0;
    if (dawn) {
      u.uLow!.value.lerp(cA.set("#f0936b"), dawn * 0.85); u.uMid!.value.lerp(cA.set("#a8637f"), dawn * 0.6);
      u.uSun!.value.lerp(cA.set("#ff9d6e"), dawn * 0.7);
    }
    u.uStars!.value = n("stars"); u.uHaze!.value = n("haze") + dawn * 0.6; u.uMoon!.value = n("moon"); u.uCloud!.value = n("cloud");
    host.parentElement?.style.setProperty("--aerial", aerial.toFixed(3));
    const az = view ? view.az : THREE.MathUtils.degToRad(n("az") - narrow * aerial * 90) + sx * 0.09, sunAz = THREE.MathUtils.degToRad(n("sunAz")), el = THREE.MathUtils.degToRad(n("sunEl"));
    sun.position.set(Math.sin(sunAz) * Math.cos(el), Math.sin(el), Math.cos(sunAz) * Math.cos(el)).multiplyScalar(45);
    u.uSunDir!.value.copy(sun.position).normalize(); shared.uSunDir.value.copy(u.uSunDir!.value); shared.uSunI.value = n("sunI") * 0.3;
    // The light and the moon the reader can see are not the same one: the moon
    // hangs in frame, the light comes from where it flatters the house.
    if (n("moon") > 0.01) u.uSunDir!.value.set(Math.sin(az + Math.PI - 0.19), 0.3, Math.cos(az + Math.PI - 0.19)).normalize();
    sun.color.copy(u.uSun!.value); sun.intensity = n("sunI");
    paint("fill", hemi.color); hemi.intensity = n("hemi") * 1.6;
    hemi.groundColor.copy(shared.uGround.value);
    fog.color.copy(u.uLow!.value);
    // By day the trees stand back in the haze while the house is still a drawing.
    const sketch = day * (1 - smooth(1.4, 3.4, at));
    fog.near = 34 - sketch * 8 + aerial * 446; fog.far = 230 - sketch * 158 + aerial * 1080;
    const lit = n("lit");
    const street = Math.max(smooth(0.25, 0.7, n("stars")), lit * 0.9);
    lamps.forEach((l) => { l.intensity = street * 34 * (1 - aerial); });
    shared.uStreet.value = street; shared.uWet.value = n("wet");
    birds.uniforms.uTime.value = time; birds.uniforms.uShow.value = n("birds"); birds.mesh.visible = n("birds") > 0.02;
    // The flock keeps to the open sky beside the house, wherever we stand.
    birds.mesh.position.set(-Math.sin(az + 0.34) * 46 + Math.sin(time * 0.05) * 6, 23 + Math.sin(time * 0.11) * 1.5, -Math.cos(az + 0.34) * 46);
    birds.mesh.rotation.y = az + time * 0.01;
    garden.near.visible = garden.far.visible = garden.trunks.visible = aerial < 0.999; garden.trunks.scale.y = 1 - aerial; posts.visible = aerial < 0.6;

    const built = view ? view.build : at;
    shared.uBuild.value = built; shared.uLit.value = lit; shared.uAerial.value = aerial; shared.uTime.value = time;
    shared.uLines.value = drawn;
    lines.visible = built < 5; houses.visible = wood.visible = pools.visible = aerial > 0.001;
    wood.position.y = (smooth(0.25, 0.7, aerial) - 1) * 9;
    plotMat.opacity = Math.max(aerial * 0.42, (1 - smooth(0.4, 1.4, at)) * 0.14) * drawn;

    // The climb eases out in distance, so the start of it is felt and the end settles.
    const r = n("r") * out, y = n("y") * (1 + (out - 1) * 0.6) + sy * 1.1;
    const cx = aerial * 15, cz = aerial * -127;
    camera.position.set(cx + Math.sin(az) * r, y , cz + Math.cos(az) * r);
    camera.lookAt(cx, n("ty"), cz);
    if (view) {
      const d = view.r * (1 + narrow * 0.6), flat = Math.cos(view.el) * d;
      camera.position.set(view.x + Math.sin(az) * flat, Math.max(0.9, view.y + Math.sin(view.el) * d), view.z + Math.cos(az) * flat);
      camera.lookAt(view.x, view.y, view.z);
    }
    // Words on the left, house on the right. On a phone, house above, words below.
    const side = view ? 0 : (1 - narrow) * (1 - aerial) * 0.22, lift = view ? 0 : narrow * (0.2 - aerial * 0.27) - aerial * (1 - narrow) * 0.1;
    camera.setViewOffset(w, hgt, -side * w, lift * hgt, w, hgt);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    u.uInvProj!.value.copy(camera.projectionMatrixInverse); u.uCam!.value.copy(camera.matrixWorld);
  }

  // The scene again from under the road, small, only while the road is wet.
  const below = new THREE.PerspectiveCamera(), half = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const LEVEL = ground.position.y, none = new THREE.Color(0, 0, 0), eye = new THREE.Vector3(), look = new THREE.Vector3();
  function reflect() {
    const on = Boolean(mirror && composer) && shared.uWet.value > 0.04 && at < 6.5;
    glassy.uMirrorOn.value = on ? 1 : 0;
    if (!on || !mirror) return;
    eye.setFromMatrixPosition(camera.matrixWorld); camera.getWorldDirection(look).add(eye);
    below.position.set(eye.x, 2 * LEVEL - eye.y, eye.z); below.up.set(0, -1, 0); below.lookAt(look.x, 2 * LEVEL - look.y, look.z);
    below.updateMatrixWorld(); below.projectionMatrix.copy(camera.projectionMatrix); below.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    glassy.uMirrorAt.value.copy(half).multiply(below.projectionMatrix).multiply(below.matrixWorldInverse);
    const was = renderer.toneMapping;
    skyMesh.visible = ground.visible = garden.far.visible = false; renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(mirror); renderer.setClearColor(none, 0); renderer.clear(); renderer.render(scene, below); renderer.setRenderTarget(null);
    skyMesh.visible = ground.visible = garden.far.visible = true; renderer.toneMapping = was; renderer.shadowMap.autoUpdate = true;
  }

  const draw = () => { pose(); reflect(); if (composer) composer.render(); else renderer.render(scene, camera); };

  const watch = new ResizeObserver(fit);
  watch.observe(host);
  fit();
  await renderer.compileAsync(scene, camera).catch(() => undefined);

  const clock = new THREE.Clock();
  let slow = 0, counted = 0, last = 0;
  if (!dead) renderer.setAnimationLoop((now) => {
    // Steered from outside, the scene keeps to the clock however few frames it
    // gets: captions run in real time and the house has to be up when they say so.
    const raw = clock.getDelta(), dt = Math.min(raw, free ? 0.5 : 0.05);
    if (!active || document.hidden) { last = 0; return; }
    if (still) { if (dirty || at !== want) { at = want; draw(); dirty = false; } return; }
    // A machine that cannot keep up loses the glow first and then resolution,
    // never the scene. Measured on the reader's own frames, not guessed.
    if (last && counted < 240) {
      counted++; if (now - last > 24) slow++;
      if (counted % 60 === 0) {
        if (slow > 24) { if (composer) { composer.dispose(); composer = null; } else ratio = Math.max(1, ratio * 0.75); fit(); }
        slow = 0;
      }
    }
    last = now;
    time += dt; drawn = Math.min(1, drawn + dt / 2.6);
    day += Math.sign(wantDay - day) * Math.min(Math.abs(wantDay - day), dt / 0.9);
    if (free) view = free(dt);
    // Seen from a view of their own, evening falls slowly enough to watch.
    at += free ? Math.sign(want - at) * Math.min(Math.abs(want - at), opts.still ? 9 : dt * 0.7) : (want - at) * (1 - Math.exp(-dt * 5.5)); if (Math.abs(want - at) < 0.0005) at = want;
    sx += (px - sx) * (1 - Math.exp(-dt * 3)); sy += (py - sy) * (1 - Math.exp(-dt * 3));
    draw();
  });

  return {
    setAt(v) { want = clamp(v, 0, KEYS.length - 1); },
    setPointer(x, y) { px = x; py = y; },
    setActive(on) { active = on; },
    setDay(on) { wantDay = on ? 1 : 0; if (still) { day = wantDay; dirty = true; } },
    dispose() {
      dead = true;
      renderer.setAnimationLoop(null); watch.disconnect();
      houses.dispose(); wood.dispose(); pools.dispose(); posts.dispose(); composer?.dispose(); garbage.forEach((g) => g.dispose());
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
