/**
 * The same projection as `paintPanorama`, done by the graphics chip: filtered,
 * so nothing shimmers, and cheap enough to turn and to walk between rooms at
 * full resolution. Anything without WebGL 2 keeps the canvas version.
 */
import { focalLength, type Camera } from "./panorama";
import type { PanoSize } from "./panorama-render";

export interface PanoGl {
  /** Show this picture. The one before it stays, seen through `from`, for the walk. */
  upload(img: TexImageSource, from: Camera | null): void;
  /** `walk` runs 0 to 1 from the last room to this one. */
  paint(size: PanoSize, cam: Camera, walk: number): void;
  readonly lost: boolean;
}

const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uNow, uWas; uniform vec2 uSize; uniform vec3 uCam, uOld; uniform float uWalk; out vec4 o;
const float PI = 3.14159265358979;
vec3 look(sampler2D t, vec3 c, vec2 q) {
  float sp = sin(c.y), cp = cos(c.y), sy = sin(c.x), cy = cos(c.x);
  vec3 r = vec3(q.x, q.y * cp + c.z * sp, -q.y * sp + c.z * cp);
  r = normalize(vec3(r.x * cy + r.z * sy, r.y, -r.x * sy + r.z * cy));
  vec2 uv = vec2(atan(r.x, r.z) / (2. * PI) + .5, .5 - asin(clamp(r.y, -1., 1.)) / PI);
  // Across the join behind the viewer the angle jumps by a full turn; measure the
  // size of a pixel from the direction instead, or a seam of blur shows there.
  float px = 1. / c.z, across = px / max(.05, length(r.xz));
  return textureGrad(t, uv, vec2(across / (2. * PI), 0.), vec2(0., px / PI)).rgb;
}
void main() {
  vec2 q = gl_FragCoord.xy - uSize * .5;
  vec3 c = look(uNow, uCam, q);
  if (uWalk < 1.) c = mix(look(uWas, uOld, q), c, smoothstep(.25, 1., uWalk));
  o = vec4(c, 1.);
}`;

export function createPanoGl(canvas: HTMLCanvasElement): PanoGl | null {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const prog = gl.createProgram();
  for (const [kind, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(kind);
    if (!s) return null;
    gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const u = (n: string) => gl.getUniformLocation(prog, n);
  const uNow = u("uNow"), uWas = u("uWas"), uSize = u("uSize"), uCam = u("uCam"), uOld = u("uOld"), uWalk = u("uWalk");
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  let now: WebGLTexture | null = null, was: WebGLTexture | null = null, old: Camera | null = null;

  return {
    upload(img, from) {
      if (was) gl.deleteTexture(was);
      was = from ? now : null; old = from;
      if (!from && now) gl.deleteTexture(now);
      now = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, now);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    },
    paint(size, cam, walk) {
      const w = was && old ? walk : 1;
      gl.viewport(0, 0, size.w, size.h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, now); gl.uniform1i(uNow, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, w < 1 ? was : now); gl.uniform1i(uWas, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform2f(uSize, size.w, size.h);
      gl.uniform3f(uCam, cam.yaw, cam.pitch, focalLength(size.h, cam.fov));
      // The room being left comes closer as it goes, so it reads as a step forward.
      const o = old ?? cam;
      gl.uniform3f(uOld, o.yaw, o.pitch, focalLength(size.h, o.fov) * (1 + w * 0.7));
      gl.uniform1f(uWalk, w);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    get lost() { return gl.isContextLost(); },
  };
}
