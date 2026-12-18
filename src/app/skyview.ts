// Owns the canvases: render loop, camera, gestures, picking.
import type { Star } from "../engine/catalog";
import type { Place } from "../engine/sky";
import { computeConditions, spaceConditions, type Conditions, type SkyKind } from "../sky/conditions";
import { azAltFromDir, angleBetween, mulMV, radecToVec, skyline, View, type Camera, type Vec3 } from "../sky/math";
import { apparent, drawOverlay, PALETTE, RED_PALETTE, type Marker, type PersonalStar } from "../sky/overlay";
import { SkyRenderer } from "../sky/renderer";
import type { Vantage, VStar } from "../sky/vantage";

export interface SkyInputs {
  time: Date;
  place: Place;
  sky: SkyKind;
  red: boolean;
  lines: boolean;
  labels: boolean;
  markers: Marker[];
  personal: PersonalStar[];
  /** set to see the sky from another star instead of from the ground */
  vantage: Vantage | null;
  /** true while something else covers the sky, so nothing needs drawing */
  covered: boolean;
}

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const wrap180 = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

/** How many stars this device should draw. Brightest-first, so a cap only drops the faintest. */
export function starBudget(): number {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 4;
  const mem = nav.deviceMemory ?? 4;
  if (cores <= 2 || mem <= 1) return 3500;
  if (cores <= 4 || mem <= 2) return 7000;
  return Infinity;
}

export class SkyView {
  readonly renderer: SkyRenderer;
  private ctx: CanvasRenderingContext2D;
  camera: Camera;
  private dpr = 1;
  private w = 1;
  private h = 1;
  private cond: Conditions | null = null;
  private condKey = "";
  private stars: Star[] = [];
  private lines: Vec3[][] | null = null;
  private named: { eqj: Vec3; name: string; mag: number }[] = [];
  private fly: { from: Camera; to: Camera; t0: number; dur: number } | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private dragMoved = 0;
  private pinch0: { d: number; fov: number } | null = null;
  /** when set, the camera follows the phone */
  orientationCamera: (() => Camera | null) | null = null;
  onPick: (star: Star | null) => void = () => {};
  /** a tap while looking from another star */
  onPickFrom: (v: VStar | null) => void = () => {};
  private space: Conditions | null = null;
  private vantage: Vantage | null = null;
  onFrame: (view: View, c: Conditions) => void = () => {};
  private last = 0;
  private lastPlanetUpdate = 0;

  constructor(private skyCanvas: HTMLCanvasElement, private overlay: HTMLCanvasElement, private inputs: () => SkyInputs, initial: Camera) {
    this.renderer = new SkyRenderer(skyCanvas);
    this.ctx = overlay.getContext("2d")!;
    this.camera = { ...initial };
    new ResizeObserver(() => this.resize()).observe(skyCanvas.parentElement!);
    this.resize();
    this.bindGestures();
    requestAnimationFrame(this.loop);
  }

  setStars(stars: Star[]) {
    const cap = starBudget();
    this.stars = Number.isFinite(cap) ? stars.slice(0, cap) : stars;
    this.renderer.setStars(this.stars);
    this.named = stars.filter((s) => s.name && s.mag < 1.6).map((s) => ({ eqj: radecToVec(s.ra, s.dec), name: s.name, mag: s.mag }));
  }

  setLines(raw: [string, [number, number][]][]) {
    this.lines = raw.map(([, pts]) => pts.map(([ra, dec]) => radecToVec(ra / 15, dec)));
  }

  setMilkyWay(img: HTMLImageElement) {
    this.renderer.setMilkyWay(img);
  }

  /** constellation figures as J2000 directions */
  get figures() {
    return this.lines;
  }
  get conditions() {
    return this.cond;
  }
  get size() {
    return { w: this.w, h: this.h };
  }
  view(cam = this.camera) {
    return new View(cam, this.w, this.h);
  }

  private resize() {
    const el = this.skyCanvas.parentElement!;
    const cap = starBudget() < 5000 ? 1.5 : 2;
    this.dpr = Math.min(window.devicePixelRatio || 1, cap);
    this.w = el.clientWidth || 1;
    this.h = el.clientHeight || 1;
    for (const c of [this.skyCanvas, this.overlay]) {
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
    }
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  /** Glide the camera; instant when the user prefers reduced motion. */
  flyTo(target: Partial<Camera>, dur = 1900) {
    const to: Camera = { ...this.camera, ...target };
    to.alt = Math.max(this.vantage ? -89.9 : -60, Math.min(89.9, to.alt));
    if (reducedMotion()) {
      this.camera = to;
      this.fly = null;
      return;
    }
    // Take the short way round in azimuth.
    to.az = this.camera.az + wrap180(to.az - this.camera.az);
    this.fly = { from: { ...this.camera }, to, t0: performance.now(), dur };
  }

  /** Aim at a J2000 direction as it stands at the current time. */
  /**
   * Aim at a J2000 direction as it stands at the current time. `screenY` is
   * where the star should land (CSS px from the top); default is the centre.
   */
  flyToEqj(eqj: Vec3, fov?: number, screenY?: number) {
    if (!this.cond) return;
    const d = apparent(this.cond, eqj);
    const { az, alt } = azAltFromDir(d);
    const f = fov ?? this.camera.fov;
    let viewAlt: number;
    if (screenY != null) {
      const pxPerDeg = (Math.min(this.w, this.h) / 2 / (2 * Math.tan((f * Math.PI) / 720))) * (Math.PI / 180);
      viewAlt = alt - (this.h / 2 - screenY) / pxPerDeg;
    } else {
      // Keep the horizon in frame when the star is low.
      viewAlt = alt < 18 ? Math.max(alt + 6, 12) : alt;
    }
    this.flyTo({ az, alt: viewAlt, fov: f });
  }

  zoom(factor: number) {
    this.fly = null;
    this.camera.fov = Math.max(12, Math.min(150, this.camera.fov * factor));
  }

  private get minAlt() {
    return this.vantage ? -89.9 : Math.min(-5, this.camera.alt);
  }

  /** Turn at once toward a direction in the current star's sky. */
  lookFrom(v: Vantage, dir: Vec3, fov: number) {
    this.setVantage(v);
    this.fly = null;
    const { az, alt } = azAltFromDir(dir);
    this.camera = { az, alt: Math.max(-89.9, Math.min(89.9, alt)), fov };
  }

  setVantage(v: Vantage | null) {
    if (v === this.vantage) return;
    this.vantage = v;
    if (v) {
      const cap = starBudget();
      this.renderer.setVantage(Number.isFinite(cap) ? v.stars.slice(0, cap) : v.stars);
    }
  }

  private ensureConditions(inp: SkyInputs) {
    if (inp.vantage) return (this.space ??= spaceConditions(inp.time));
    const key = `${inp.place.lat},${inp.place.lon},${inp.sky}`;
    const t = inp.time.getTime();
    if (!this.cond || key !== this.condKey || Math.abs(t - this.cond.time.getTime()) > 4000) {
      const keyChanged = key !== this.condKey;
      this.cond = computeConditions(inp.time, inp.place, inp.sky);
      this.condKey = key;
      if (keyChanged || Math.abs(t - this.lastPlanetUpdate) > 60e3) {
        this.renderer.setPlanets(this.cond);
        this.lastPlanetUpdate = t;
      }
    }
    return this.cond;
  }

  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    if (document.hidden) return;
    // Reduced motion: no twinkle, so redraw only a few times a second when idle.
    if (reducedMotion() && !this.fly && this.pointers.size === 0 && now - this.last < 250) return;
    this.last = now;

    if (this.fly) {
      const t = Math.min(1, (now - this.fly.t0) / this.fly.dur);
      const e = easeInOut(t);
      const { from, to } = this.fly;
      this.camera = { az: from.az + (to.az - from.az) * e, alt: from.alt + (to.alt - from.alt) * e, fov: from.fov + (to.fov - from.fov) * e };
      if (t >= 1) this.fly = null;
    }
    if (this.orientationCamera) {
      const c = this.orientationCamera();
      if (c) this.camera = c;
    }
    this.camera.az = ((this.camera.az % 360) + 360) % 360;

    const inp = this.inputs();
    if (inp.covered) return;
    this.setVantage(inp.vantage);
    const c = this.ensureConditions(inp);
    const view = this.view();
    this.renderer.render(view, c, { twinkle: !reducedMotion(), redMode: inp.red, dpr: this.dpr });
    const van = inp.vantage;
    const labels = !inp.labels ? [] : van ? van.labels : [...this.named, ...c.planets.map((p) => ({ eqj: p.eqj, name: p.name, mag: p.mag }))];
    drawOverlay(this.ctx, {
      view,
      c,
      palette: inp.red ? RED_PALETTE : PALETTE,
      lines: van ? van.lines : this.lines,
      showLines: inp.lines,
      labels,
      showLabels: inp.labels,
      markers: inp.markers,
      personal: inp.personal,
    });
    this.onFrame(view, c);
  };

  private pickFrom(v: Vantage, sx: number, sy: number): VStar | null {
    const view = this.view();
    const target = view.unproject(sx, sy);
    const maxDeg = 14 / view.pxPerDeg;
    let best: VStar | null = null, bestScore = Infinity;
    for (const s of v.stars) {
      const ang = angleBetween(s.dir, target);
      if (ang > maxDeg) continue;
      const score = ang - 0.15 * maxDeg * (6.6 - s.mag) - (s.star ? 0 : maxDeg);
      if (score < bestScore) { bestScore = score; best = s; }
    }
    return best;
  }

  /** Find the visible star nearest a screen point. */
  pick(sx: number, sy: number): Star | null {
    const c = this.cond;
    if (!c) return null;
    const view = this.view();
    const target = view.unproject(sx, sy);
    const maxDeg = 14 / view.pxPerDeg;
    let best: Star | null = null, bestScore = Infinity;
    for (const s of this.stars) {
      if (s.mag > c.nelm + 0.5) continue;
      const d = mulMV(c.eqjToEnu, radecToVec(s.ra, s.dec));
      const ang = angleBetween(d, target);
      if (ang > maxDeg) continue;
      const { az, alt } = azAltFromDir(d);
      if (alt < skyline(az) - 0.5) continue;
      const score = ang - 0.15 * maxDeg * (c.nelm - s.mag); // prefer brighter stars when close
      if (score < bestScore) { bestScore = score; best = s; }
    }
    return best;
  }

  private bindGestures() {
    const el = this.overlay;
    const degPerPx = () => 1 / this.view().pxPerDeg;
    el.addEventListener("pointerdown", (e) => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.dragMoved = 0;
      this.fly = null;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), fov: this.camera.fov };
      }
    });
    el.addEventListener("pointermove", (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      this.dragMoved += Math.abs(dx) + Math.abs(dy);
      if (this.orientationCamera) return;
      if (this.pointers.size === 2 && this.pinch0) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.camera.fov = Math.max(12, Math.min(150, (this.pinch0.fov * this.pinch0.d) / Math.max(d, 1)));
        return;
      }
      const k = degPerPx();
      this.camera.az -= (dx * k) / Math.max(0.35, Math.cos((this.camera.alt * Math.PI) / 180));
      this.camera.alt = Math.max(this.minAlt, Math.min(89.9, this.camera.alt + dy * k));
    });
    const end = (e: PointerEvent) => {
      const wasTap = this.pointers.size === 1 && this.dragMoved < 6;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch0 = null;
      if (wasTap && e.type === "pointerup") {
        const r = el.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        if (this.vantage) this.onPickFrom(this.pickFrom(this.vantage, x, y));
        else this.onPick(this.pick(x, y));
      }
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.0012));
      },
      { passive: false },
    );
    el.addEventListener("keydown", (e) => {
      const step = this.camera.fov / 12;
      const map: Record<string, () => void> = {
        ArrowLeft: () => (this.camera.az -= step),
        ArrowRight: () => (this.camera.az += step),
        ArrowUp: () => (this.camera.alt = Math.min(89.9, this.camera.alt + step)),
        ArrowDown: () => (this.camera.alt = Math.max(this.vantage ? -89.9 : -5, this.camera.alt - step)),
        "+": () => this.zoom(0.85),
        "=": () => this.zoom(0.85),
        "-": () => this.zoom(1 / 0.85),
      };
      const f = map[e.key];
      if (f) {
        e.preventDefault();
        this.fly = null;
        f();
      }
    });
  }
}
