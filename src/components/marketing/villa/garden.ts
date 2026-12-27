import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { NOISE } from "./look";

/**
 * Everything that grows. One clump of leafy cards, placed a few thousand times:
 * sixteen or so make a tree, one makes a shrub. The leaves are drawn here, on a
 * small canvas, so nothing is downloaded.
 */

type Shared = Record<string, THREE.IUniform>;
export interface Garden { near: THREE.InstancedMesh; far: THREE.InstancedMesh; trunks: THREE.InstancedMesh; dispose(): void }

function leafPicture(rnd: () => number): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = 512; 
  const g = c.getContext("2d")!; g.scale(2, 2);
  // Edges fade to green, not black, or every leaf gets a dark outline.
  g.fillStyle = "rgba(120,120,120,0.004)"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 150; i++) {
    const a = rnd() * 6.28, r = Math.sqrt(rnd()) * 104, l = 13 + rnd() * 11, w = l * (0.3 + rnd() * 0.14), v = 120 + rnd() * 135;
    g.save(); g.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); g.rotate(a + (rnd() - 0.5) * 2);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath(); g.moveTo(-l / 2, 0); g.quadraticCurveTo(0, -w, l / 2, 0); g.quadraticCurveTo(0, w, -l / 2, 0); g.fill();
    g.strokeStyle = `rgb(${v * 0.75},${v * 0.75},${v * 0.75})`; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-l / 2, 0); g.lineTo(l / 2, 0); g.stroke();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  return t;
}

function clump(rnd: () => number, cards: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], e = new THREE.Euler(), q = new THREE.Quaternion(), m = new THREE.Matrix4();
  for (let i = 0; i < cards; i++) {
    const u = 1 - (2 * (i + 0.5)) / cards, t = i * 2.39996, s = Math.sqrt(1 - u * u), r = 0.45 + rnd() * 0.42;
    const p = new THREE.Vector3(Math.cos(t) * s * r, u * r * 0.85, Math.sin(t) * s * r), g = new THREE.PlaneGeometry(1.05, 1.05);
    e.set(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28);
    g.applyMatrix4(m.compose(p, q.setFromEuler(e), new THREE.Vector3(1, 1, 1).multiplyScalar(0.75 + rnd() * 0.5)));
    // Lit as a rounded mass, not as loose cards.
    const n = g.attributes.normal!, at = g.attributes.position!;
    for (let k = 0; k < 4; k++) { const d = new THREE.Vector3(at.getX(k), at.getY(k) + 0.15, at.getZ(k)).normalize(); n.setXYZ(k, d.x, d.y, d.z); }
    parts.push(g);
  }
  const out = mergeGeometries(parts)!; parts.forEach((g) => g.dispose());
  return out;
}

export function plantGarden(opts: { rnd: () => number; shared: Shared; phone: boolean }): Garden {
  const { rnd, shared, phone } = opts;
  const picture = leafPicture(rnd), geo = clump(rnd, phone ? 16 : 24);
  type Leaf = { x: number; y: number; z: number; s: number; tall?: number; hue: string; out: [number, number, number]; start: number };
  const near: Leaf[] = [], far: Leaf[] = [], trunks: Array<{ x: number; z: number; h: number; r: number; start: number }> = [];
  const greens = ["#4c6b2c", "#3f5f2b", "#5c7a34", "#37562a", "#6a8238"];
  const pick = (list: string[]) => list[Math.floor(rnd() * list.length)]!;

  const tree = (into: Leaf[], x: number, z: number, h: number, start: number, dense: number) => {
    const w = h * (0.3 + rnd() * 0.08), hue = pick(greens);
    trunks.push({ x, z, h: h * 0.62, r: h * 0.02 + 0.03, start });
    for (let i = 0; i < dense; i++) {
      const u = 1 - (2 * (i + 0.5)) / dense, t = i * 2.4 + rnd(), s = Math.sqrt(1 - u * u), r = 0.4 + rnd() * 0.78;
      const o: [number, number, number] = [Math.cos(t) * s * r, u * r, Math.sin(t) * s * r];
      into.push({ x: x + o[0] * w, y: h * 0.66 + o[1] * h * 0.3, z: z + o[2] * w, s: w * (dense > 14 ? 0.62 : 0.85) * (0.6 + rnd() * 0.65), hue, out: o, start });
    }
  };
  const shrub = (x: number, y: number, z: number, s: number, start: number, hue = pick(greens), tall = 1) =>
    near.push({ x, y: y + s * 0.42 * tall, z, s, tall, hue, out: [0, 0.9, 0], start: start + rnd() * 0.25 });

  // Street trees beside the plot, clear of the way in.
  const few = phone ? 16 : 26;
  tree(near, -12.6, 2.6, 6.4, -9, few); tree(near, -13.5, -9, 7.4, -9, few); tree(near, 10.5, -14.5, 7.6, -9, few); tree(near, 5, -18, 6.8, -9, few); tree(near, -17, 6.5, 5.6, -9, few); tree(near, 16.5, -3, 6, -9, few);
  // The beds: green behind, red in front, the way the brochure plants them.
  const bed = (x0: number, x1: number, z0: number, z1: number, step: number, flowers: boolean) => {
    for (let x = x0; x <= x1; x += step) for (let z = z0; z <= z1; z += step) {
      const edge = (z - z0) / Math.max(0.1, z1 - z0), j = () => (rnd() - 0.5) * step * 0.7;
      if (flowers && edge > 0.45) shrub(x + j(), 0.06, z + j(), 0.42 + rnd() * 0.16, 4.2, pick(["#b03a48", "#bd5563", "#9c2f3c", "#4d6a2b", "#56732f", "#c98088"]));
      else shrub(x + j(), 0.06, z + j(), 0.6 + rnd() * 0.42, 4.1, pick(greens), 1.1 + rnd() * 0.5);
    }
  };
  const step = phone ? 0.62 : 0.46;
  bed(-6.1, -0.75, 6.0, 8.45, step, true); bed(4.75, 6.2, 5.9, 8.45, step, true);
  bed(-5.95, -5.35, -8.3, 5.2, step * 1.5, false); bed(5.25, 5.85, -8.3, 5.0, step * 1.5, false);
  for (const [x, y, z, s] of [[1.25, 3.8, 4.55, 0.5], [3.45, 3.8, 4.45, 0.52], [3.35, 6.86, 4.4, 0.54], [2.2, 6.86, 4.5, 0.62], [1.1, 6.86, 4.5, 0.6]] as const)
    for (let i = 0; i < 3; i++) shrub(x + (rnd() - 0.5) * 0.25, y + i * 0.18, z + (rnd() - 0.5) * 0.25, s * (1 - i * 0.18), 4.3, pick(greens.slice(0, 3)), 1.2);

  // A belt of woodland far enough back that the camera can walk round inside it.
  const belt = phone ? 54 : 110;
  for (let i = 0; i < belt; i++) {
    const a = (i / belt) * 6.283 + rnd() * 0.05, r = 54 + rnd() * 34, x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (z > 7 && z < 19) continue;
    tree(far, x, z, 7 + rnd() * 6, -9, phone ? 9 : 13);
  }

  const leafMat = (depth: boolean) => {
    const m = depth ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: null, map: picture, alphaTest: 0.45, side: THREE.DoubleSide })
      : new THREE.MeshLambertMaterial({ map: picture, alphaTest: 0.42, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", `#include <common>
          attribute vec4 aLeaf; uniform float uBuild, uAerial, uTime; varying float vDeep; varying float vSeed;`)
        .replace("#include <begin_vertex>", `
          float grow = smoothstep(0., .5, uBuild - aLeaf.w); float back = 1. - uAerial;
          grow = grow * (1. + .18 * sin(grow * 3.14159)) * back;
          vec3 transformed = position * grow;
          float ph = instanceMatrix[3].x * .7 + instanceMatrix[3].z * .5;
          transformed.xz += (sin(uTime * 1.1 + ph + position.y * 2.) * .035 + sin(uTime * 2.7 + ph * 3. + position.x * 5.) * .014) * grow;
          // Deep inside the mass, and low on it, less sky gets in.
          vDeep = clamp(.42 + .34 * (aLeaf.y + position.y * .55) + .3 * length(aLeaf.xyz) * length(position), .16, 1.12);
          vSeed = fract(ph * 7.31 + position.x * 3.);`);
      if (!depth) {
        s.vertexShader = s.vertexShader.replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(normal + aLeaf.xyz * 1.3);");
        s.fragmentShader = s.fragmentShader
          .replace("#include <common>", `#include <common>\n${NOISE}\nvarying float vDeep; varying float vSeed; uniform vec3 uSun, uSunDir; uniform float uSunI;`)
          .replace("#include <color_fragment>", `#include <color_fragment>
            diffuseColor.rgb *= vDeep * vDeep * (.75 + vSeed * .5) * 1.35;`)
          // Leaves are lit from both sides; flipping would blacken half of them.
          .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;")
          .replace("#include <opaque_fragment>", `
            vec3 toSun = (viewMatrix * vec4(uSunDir, 0.)).xyz;
            float through = pow(max(dot(normalize(vViewPosition), -toSun), 0.), 4.);
            outgoingLight += diffuseColor.rgb * uSun * uSunI * vec3(.9, 1., .35) * through * .3 * vDeep;
            #include <opaque_fragment>`);
      }
    };
    return m;
  };
  const mat = leafMat(false), depth = leafMat(true);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const make = (list: Leaf[]) => {
    const g = geo.clone(), mesh = new THREE.InstancedMesh(g, mat as THREE.Material, list.length), a = new Float32Array(list.length * 4), c = new THREE.Color();
    list.forEach((l, i) => {
      mesh.setMatrixAt(i, m4.compose(new THREE.Vector3(l.x, l.y, l.z), q.setFromAxisAngle(up, rnd() * 6.28), new THREE.Vector3(l.s, l.s * (l.tall ?? 1), l.s)));
      mesh.setColorAt(i, c.set(l.hue).multiplyScalar(0.85 + rnd() * 0.4));
      a.set([...l.out, l.start], i * 4);
    });
    g.setAttribute("aLeaf", new THREE.InstancedBufferAttribute(a, 4));
    mesh.frustumCulled = false;
    return mesh;
  };
  const nearMesh = make(near), farMesh = make(far);
  nearMesh.castShadow = nearMesh.receiveShadow = true; nearMesh.customDepthMaterial = depth;

  const trunkGeo = new THREE.CylinderGeometry(0.55, 1, 1, 7).translate(0, 0.5, 0), trunkMat = new THREE.MeshStandardMaterial({ color: "#4a3b2c", roughness: 1 });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trunks.length);
  trunks.forEach((t, i) => trunkMesh.setMatrixAt(i, m4.compose(new THREE.Vector3(t.x, -0.2, t.z), q.identity(), new THREE.Vector3(t.r, t.h, t.r))));
  trunkMesh.castShadow = true; trunkMesh.frustumCulled = false;

  return {
    near: nearMesh, far: farMesh, trunks: trunkMesh,
    dispose() { for (const m of [nearMesh, farMesh, trunkMesh]) { m.geometry.dispose(); m.dispose(); } geo.dispose(); mat.dispose(); depth.dispose(); picture.dispose(); trunkMat.dispose(); },
  };
}

/** A loose flock crossing the morning sky, as in the brochure. */
export function flock(rnd: () => number): { mesh: THREE.Mesh; uniforms: { uTime: THREE.IUniform<number>; uShow: THREE.IUniform<number> }; dispose(): void } {
  const pos: number[] = [], wing: number[] = [], off: number[] = [];
  for (let i = 0; i < 17; i++) {
    const o = [(rnd() - 0.5) * 16 - i * 0.5, (rnd() - 0.5) * 4.5, (rnd() - 0.5) * 12, rnd() * 6.28];
    for (const side of [-1, 1]) { pos.push(0, 0, 0.14, 0, 0, -0.1, side * 0.8, 0, -0.16); wing.push(0, 0, 1); for (let k = 0; k < 3; k++) off.push(...o); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("aWing", new THREE.Float32BufferAttribute(wing, 1)); g.setAttribute("aOff", new THREE.Float32BufferAttribute(off, 4));
  const uniforms = { uTime: { value: 0 }, uShow: { value: 0 } };
  const m = new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide, transparent: true,
    vertexShader: /* glsl */ `
      attribute float aWing; attribute vec4 aOff; uniform float uTime;
      void main() {
        vec3 p = position.zyx * .8; float beat = sin(uTime * (6. + aOff.w * .35) + aOff.w * 3.);
        p.y += aWing * (beat * .5 + .12); p.z *= 1. - .25 * abs(beat) * aWing;
        p += aOff.xyz + vec3(0., sin(uTime * .7 + aOff.w) * .5, 0.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: "uniform float uShow; void main() { gl_FragColor = vec4(.035, .045, .06, uShow); }",
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  return { mesh, uniforms, dispose() { g.dispose(); m.dispose(); } };
}
