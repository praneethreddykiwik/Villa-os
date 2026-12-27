import * as THREE from "three";
import { MAT } from "./look";

/**
 * The villa as `scripts/villa3d/build.py` wrote it: every part of the house with
 * its material and its turn in the build, plus two pictures of how skylight and
 * lamplight fall through the finished rooms.
 */
export interface Villa {
  body: THREE.BufferGeometry; glass: THREE.BufferGeometry;
  /** Edges an architect would draw, with the moment each hands over to the real thing. */
  line: number[]; lineStart: number[];
  sky: THREE.Texture; lamp: THREE.Texture;
}

type Piece = [mat: number, stage: number, order: number, r: number, g: number, b: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, draw: number];
interface Head { body: [number, number]; glass: [number, number]; stride: number; pieces: Piece[] }

const START = [0.1, 1.1, 2.1, 3.05];
/** Glazing closes the house up before Saturday; the car, rooms and trim come after. */
const startOf = (p: Piece) => START[p[1]] ?? (p[0] === MAT.GLASS || p[0] === MAT.METAL || p[0] === MAT.FABRIC && p[9] - p[6] < 1 && p[11] - p[8] < 1 ? 3.2 : 4.08);

async function picture(url: string): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.format = THREE.RedFormat; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}

export async function loadVilla(rnd: () => number): Promise<Villa> {
  const [raw, sky, lamp] = await Promise.all([
    fetch(new URL("./villa.bin", import.meta.url)).then(async (r) => {
      if (!r.ok || !r.body) throw new Error("villa");
      return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    }),
    picture(new URL("./sky.webp", import.meta.url).href), picture(new URL("./lamp.webp", import.meta.url).href),
  ]);
  const size = new DataView(raw).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))) as Head;
  const seeds = head.pieces.map((p) => [rnd(), rnd(), rnd(), p[2] * 0.9 + rnd() * 0.1] as const);
  let at = 4 + size;

  const read = ([verts, count]: [number, number]) => {
    const g = new THREE.BufferGeometry();
    const i16 = new Int16Array(raw, at, verts * 8), u16 = new Uint16Array(raw, at, verts * 8), i8 = new Int8Array(raw, at, verts * 16);
    const list = { position: new Float32Array(verts * 3), normal: new Float32Array(verts * 3), uv: new Float32Array(verts * 2), color: new Float32Array(verts * 3), aCenter: new Float32Array(verts * 3), aSeed: new Float32Array(verts * 4), aStart: new Float32Array(verts), aMat: new Float32Array(verts) };
    for (let v = 0; v < verts; v++) {
      const id = u16[v * 8 + 3]!, p = head.pieces[id]!;
      for (let k = 0; k < 3; k++) {
        list.position[v * 3 + k] = (i16[v * 8 + k]! / 32767) * 16;
        list.normal[v * 3 + k] = i8[v * 16 + 8 + k]! / 127;
        list.color[v * 3 + k] = p[3 + k]!;
        list.aCenter[v * 3 + k] = (p[6 + k]! + p[9 + k]!) / 2;
      }
      list.uv[v * 2] = u16[v * 8 + 6]! / 65535; list.uv[v * 2 + 1] = u16[v * 8 + 7]! / 65535;
      list.aSeed.set(seeds[id]!, v * 4); list.aStart[v] = startOf(p); list.aMat[v] = p[0];
    }
    at += verts * 16;
    for (const [name, a] of Object.entries(list)) g.setAttribute(name, new THREE.BufferAttribute(a, a.length / verts));
    g.setIndex(new THREE.BufferAttribute(Uint16Array.from(new Uint32Array(raw, at, count)), 1));
    at += count * 4;
    return g;
  };
  const body = read(head.body), glass = read(head.glass);

  const line: number[] = [], lineStart: number[] = [];
  for (const p of head.pieces) {
    if (!p[12]) continue;
    const c = (i: number) => [i & 1 ? p[9] : p[6], i & 2 ? p[10] : p[7], i & 4 ? p[11] : p[8]] as const;
    for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const) {
      line.push(...c(a), ...c(b)); lineStart.push(startOf(p), startOf(p));
    }
  }
  return { body, glass, line, lineStart, sky, lamp };
}
