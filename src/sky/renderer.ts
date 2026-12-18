// WebGL2 sky renderer: background → stars (additive) → ground occluder.
import type { Star } from "../engine/catalog";
import { starColor } from "./color";
import type { Conditions } from "./conditions";
import { EQJ_TO_GAL, mulMM, radecToVec, toGL, transpose, View } from "./math";
import type { VStar } from "./vantage";
import { FULLSCREEN_VS, SKY_FS, STAR_FS, STAR_VS } from "./shaders";

export interface RenderOptions {
  twinkle: boolean;
  redMode: boolean;
  /** device pixel ratio actually used for the canvas */
  dpr: number;
  /** extra star-size factor (share card at print-like resolution) */
  starScale?: number;
}

function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const mk = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader error");
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link error");
  const uniforms = new Map<string, WebGLUniformLocation | null>();
  return {
    program: p,
    u(name: string) {
      if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(p, name));
      return uniforms.get(name)!;
    },
  };
}

type Prog = ReturnType<typeof compile>;

export class SkyRenderer {
  readonly gl: WebGL2RenderingContext;
  private sky: Prog;
  private stars: Prog;
  private quad: WebGLVertexArrayObject;
  private starVao: WebGLVertexArrayObject;
  private starCount = 0;
  private vantageVao: WebGLVertexArrayObject;
  private vantageBuf: WebGLBuffer;
  private vantageCount = 0;
  private planetVao: WebGLVertexArrayObject;
  private planetBuf: WebGLBuffer;
  private planetCount = 0;
  private mwTex: WebGLTexture;
  private mwReady = false;
  private t0 = performance.now();

  constructor(readonly canvas: HTMLCanvasElement, opts: { preserveDrawingBuffer?: boolean } = {}) {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: !!opts.preserveDrawingBuffer,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    this.sky = compile(gl, FULLSCREEN_VS, SKY_FS);
    this.stars = compile(gl, STAR_VS, STAR_FS);

    this.quad = gl.createVertexArray()!;
    gl.bindVertexArray(this.quad);
    const qb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.sky.program, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.starVao = gl.createVertexArray()!;
    this.vantageVao = gl.createVertexArray()!;
    this.vantageBuf = gl.createBuffer()!;
    this.planetVao = gl.createVertexArray()!;
    this.planetBuf = gl.createBuffer()!;

    this.mwTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.mwTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.bindVertexArray(null);
  }

  /** Interleaved: dir(3) mag(1) color(3) seed(1) */
  private static pack(items: { dir: [number, number, number]; mag: number; bv: number | null; seed: number }[]) {
    const data = new Float32Array(items.length * 8);
    items.forEach((s, i) => {
      const c = starColor(s.bv);
      data.set([s.dir[0], s.dir[1], s.dir[2], s.mag, c[0], c[1], c[2], s.seed], i * 8);
    });
    return data;
  }

  private bindStarAttribs(vao: WebGLVertexArrayObject, buf: WebGLBuffer) {
    const gl = this.gl, p = this.stars.program;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const attr = (name: string, size: number, offset: number) => {
      const l = gl.getAttribLocation(p, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, 32, offset * 4);
    };
    attr("aDir", 3, 0);
    attr("aMag", 1, 3);
    attr("aColor", 3, 4);
    attr("aSeed", 1, 7);
    gl.bindVertexArray(null);
  }

  setStars(stars: Star[]) {
    const gl = this.gl;
    const data = SkyRenderer.pack(stars.map((s, i) => ({ dir: radecToVec(s.ra, s.dec), mag: s.mag, bv: s.ci, seed: (i * 0.618034) % 1 })));
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    this.bindStarAttribs(this.starVao, buf);
    this.starCount = stars.length;
  }

  /** Stars as seen from another star; drawn when the conditions say `space`. */
  setVantage(stars: VStar[]) {
    const gl = this.gl;
    const data = SkyRenderer.pack(stars.map((s, i) => ({ dir: s.dir, mag: s.mag, bv: s.ci, seed: (i * 0.618034) % 1 })));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vantageBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    this.bindStarAttribs(this.vantageVao, this.vantageBuf);
    this.vantageCount = stars.length;
  }

  setPlanets(c: Conditions) {
    const gl = this.gl;
    const data = SkyRenderer.pack(c.planets.map((p, i) => ({ dir: p.eqj, mag: p.mag, bv: p.bv, seed: 0.13 * i })));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.planetBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.bindStarAttribs(this.planetVao, this.planetBuf);
    this.planetCount = c.planets.length;
  }

  setMilkyWay(img: TexImageSource) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.mwTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.mwReady = true;
  }

  render(view: View, c: Conditions, o: RenderOptions) {
    const gl = this.gl;
    const W = this.canvas.width, H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    const t = (performance.now() - this.t0) / 1000;
    const scale = view.scale * o.dpr;

    const common = (p: Prog) => {
      gl.uniform3fv(p.u("uR"), view.r);
      gl.uniform3fv(p.u("uU"), view.u);
      gl.uniform3fv(p.u("uF"), view.f);
      gl.uniform1f(p.u("uScale"), scale);
      gl.uniform2f(p.u("uViewport"), W, H);
      gl.uniform1f(p.u("uRedMode"), o.redMode ? 1 : 0);
    };

    // 1. Sky background
    const s = this.sky;
    gl.disable(gl.BLEND);
    gl.useProgram(s.program);
    common(s);
    gl.uniform3fv(s.u("uSunDir"), c.sunDir);
    gl.uniform3fv(s.u("uMoonDir"), c.moonDir);
    gl.uniform1f(s.u("uSunAlt"), c.sunAlt);
    gl.uniform1f(s.u("uMoonAlt"), c.moonAlt);
    gl.uniform3fv(s.u("uZenith"), c.zenithColor);
    gl.uniform3fv(s.u("uHorizon"), c.horizonColor);
    gl.uniform3fv(s.u("uSunGlow"), c.sunGlow);
    gl.uniform3fv(s.u("uGlowColor"), [0.165, 0.135, 0.105]);
    gl.uniform1f(s.u("uGlow"), c.sky.glow * Math.max(0.15, c.night));
    gl.uniform1f(s.u("uMoonSky"), c.moonSky);
    // The Milky Way shows only under a genuinely dark sky.
    const mw = this.mwReady ? 0.48 * Math.max(0, Math.min(1, (c.zenithSB - 20.2) / 1.4)) : 0;
    gl.uniform1f(s.u("uMWStrength"), mw);
    gl.uniformMatrix3fv(s.u("uEnuToGal"), false, toGL(mulMM(EQJ_TO_GAL, transpose(c.eqjToEnu))));
    gl.uniform1f(s.u("uGroundOnly"), 0);
    gl.uniform1f(s.u("uSpace"), c.space ? 1 : 0);
    gl.uniform1f(s.u("uTime"), t);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.mwTex);
    gl.uniform1i(s.u("uMilkyWay"), 0);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Stars and planets, additive
    const st = this.stars;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(st.program);
    common(st);
    gl.uniformMatrix3fv(st.u("uEqjToEnu"), false, toGL(c.eqjToEnu));
    gl.uniform1f(st.u("uSpace"), c.space ? 1 : 0);
    gl.uniform1f(st.u("uLimMag"), c.nelm);
    gl.uniform1f(st.u("uK"), c.sky.k);
    gl.uniform1f(st.u("uTime"), t);
    gl.uniform1f(st.u("uTwinkle"), o.twinkle ? 1 : 0);
    gl.uniform1f(st.u("uPx"), o.dpr * (o.starScale ?? 1));
    gl.uniform1f(st.u("uGlowMag"), 1.25); // ≈ the 20 brightest stars
    gl.uniform1f(st.u("uSizeBoost"), Math.min(1.5, Math.max(1, Math.sqrt(60 / view.cam.fov))));
    gl.bindVertexArray(c.space ? this.vantageVao : this.starVao);
    gl.drawArrays(gl.POINTS, 0, c.space ? this.vantageCount : this.starCount);
    if (c.space) { gl.bindVertexArray(null); return; }
    if (this.planetCount) {
      gl.bindVertexArray(this.planetVao);
      gl.drawArrays(gl.POINTS, 0, this.planetCount);
    }

    // 3. Ground occludes anything below the skyline
    gl.disable(gl.BLEND);
    gl.useProgram(s.program);
    gl.uniform1f(s.u("uGroundOnly"), 1);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}
