// The bubble of light around Earth, to scale. Every catalogue star within
// 200 light-years sits at its real place in space; a shell marks how far the
// light of a chosen year has travelled. Drag to turn it, scroll to zoom.
import type { Star } from "../engine/catalog";
import { displayName } from "../engine/catalog";
import { starColor } from "../sky/color";
import { radecToVec, type Vec3 } from "../sky/math";

export interface BubbleInputs {
  /** radius of the moving shell, ly, and its label */
  shell: { ly: number; label: string };
  /** radius that light of the first scheduled radio broadcast has reached */
  radio: { ly: number; label: string };
  selected: Star | null;
  red: boolean;
  /** CSS px at the bottom of the stage hidden by the sheet and the year bar */
  bottomInset: number;
  /** and at the top, behind the controls */
  topInset: number;
}

const MONO = '"IBM Plex Mono", ui-monospace, monospace';
const SERIF = '"Newsreader Variable", "Newsreader", Georgia, serif';
const MAX_LY = 200;

interface Pt { s: Star; p: Vec3; rgb: string; size: number; label: string }

export class BubbleView {
  private ctx: CanvasRenderingContext2D;
  private pts: Pt[] = [];
  private yaw = 0.6;
  private tilt = 0.3;
  private yawTo: number | null = null;
  private pxPerLy = 0; // 0 = fit the shell
  private w = 1;
  private h = 1;
  private shown: { pt: Pt; x: number; y: number }[] = [];
  private dirty = true;
  private active = false;
  private last = "";
  private shellNow = 0;
  private lastT = 0;
  onPick: (s: Star) => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private inputs: () => BubbleInputs) {
    this.ctx = canvas.getContext("2d")!;
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.bind();
  }

  setStars(stars: Star[]) {
    const systems = new Set<number>();
    this.pts = [];
    for (const s of stars) {
      if (s.ly == null || s.ly > MAX_LY) continue;
      const sys = s.primary || s.id;
      if (systems.has(sys)) continue; // brightest first: one dot per system
      systems.add(sys);
      const d = radecToVec(s.ra, s.dec);
      const c = starColor(s.ci, 0.5).map((x) => Math.round(x * 255));
      this.pts.push({
        s, p: [d[0] * s.ly, d[1] * s.ly, d[2] * s.ly], rgb: c.join(","),
        size: Math.max(0.9, 3.2 - 0.4 * s.mag),
        label: s.name && s.mag < 2.6 ? displayName(s) : "",
      });
    }
    this.dirty = true;
  }

  /** How many naked-eye star systems a shell has already passed. */
  reached(ly: number) {
    let n = 0;
    for (const p of this.pts) if (p.s.mag <= 6 && p.s.ly! <= ly) n++;
    return n;
  }

  setActive(on: boolean) {
    if (on === this.active) return;
    this.active = on;
    this.canvas.hidden = !on;
    if (on) { this.resize(); this.shellNow = 0; requestAnimationFrame(this.loop); }
  }

  zoom(f: number) {
    const cur = this.scale();
    this.pxPerLy = Math.max(0.8, Math.min(60, cur / f));
    this.dirty = true;
  }

  /** Zoom so that the chosen star and the shell both fit. */
  fit() {
    this.pxPerLy = 0;
    this.dirty = true;
  }

  /** Turn until a star is seen side-on, so its true distance shows. */
  face(s: Star) {
    const d = radecToVec(s.ra, s.dec);
    const to = Math.atan2(-d[1], d[0]), full = Math.PI * 2;
    this.yawTo = this.yaw + (((to - this.yaw + Math.PI) % full) + full) % full - Math.PI;
    this.dirty = true;
  }

  private viewH() {
    const i = this.inputs();
    return Math.max(160, this.h - i.bottomInset - i.topInset);
  }

  private scale() {
    if (this.pxPerLy) return this.pxPerLy;
    const i = this.inputs();
    const r = Math.max(8, Math.min(MAX_LY, Math.max(i.shell.ly, i.selected?.ly && i.selected.ly <= MAX_LY ? i.selected.ly : 0)));
    return (Math.min(this.w, this.viewH()) * 0.43) / r;
  }

  private resize() {
    const el = this.canvas.parentElement!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = el.clientWidth || 1;
    this.h = el.clientHeight || 1;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dirty = true;
  }

  private loop = (t: number) => {
    if (!this.active) return;
    requestAnimationFrame(this.loop);
    if (document.hidden) return;
    const dt = Math.min(0.5, (t - this.lastT) / 1000);
    this.lastT = t;
    const ease = 1 - Math.exp(-dt * 5);
    const i = this.inputs();
    // Let the shell grow out to its radius when the view opens or the year changes.
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gap = i.shell.ly - this.shellNow;
    if (still || Math.abs(gap) < 0.02) { if (this.shellNow !== i.shell.ly) this.dirty = true; this.shellNow = i.shell.ly; }
    else { this.shellNow += gap * ease; this.dirty = true; }
    if (this.yawTo != null) {
      const d = this.yawTo - this.yaw;
      if (still || Math.abs(d) < 0.002) { this.yaw = this.yawTo; this.yawTo = null; } else this.yaw += d * ease;
      this.dirty = true;
    }
    const key = `${i.shell.ly}|${i.shell.label}|${i.selected?.id}|${i.red}|${i.bottomInset}|${i.topInset}`;
    if (key !== this.last) { this.last = key; this.dirty = true; }
    if (!this.dirty) return;
    this.dirty = false;
    this.draw(i);
  };

  private draw(i: BubbleInputs) {
    const { ctx, w, h } = this;
    const ink = i.red ? "255,74,54" : "232,228,220";
    const amber = i.red ? "255,90,60" : "222,168,96";
    const k = this.scale();
    const cx = w / 2, cy = i.topInset + this.viewH() / 2;
    const sy = Math.sin(this.yaw), cyw = Math.cos(this.yaw), st = Math.sin(this.tilt), ct = Math.cos(this.tilt);
    // World: celestial north up. Returns screen x, y and depth (+ toward the viewer).
    const proj = (p: Vec3): [number, number, number] => {
      const x = p[0] * cyw - p[1] * sy, y = p[0] * sy + p[1] * cyw;
      return [cx + x * k, cy - (p[2] * ct - y * st) * k, -(y * ct + p[2] * st)];
    };

    ctx.fillStyle = i.red ? "#0a0101" : "#0b0e13";
    ctx.fillRect(0, 0, w, h);

    const ring = (ly: number, color: string, dash: number[], width = 1) => {
      ctx.beginPath();
      ctx.setLineDash(dash);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.arc(cx, cy, ly * k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const halo = (text: string, x: number, y: number) => {
      ctx.lineWidth = 4;
      ctx.lineJoin = "round";
      ctx.strokeStyle = i.red ? "#0a0101" : "#0b0e13";
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    };

    // Stars: inside the shell they have had this light, outside they have not.
    const shell = this.shellNow;
    this.shown = [];
    const labels: { x: number; y: number; text: string }[] = [];
    for (const pt of this.pts) {
      const [x, y, z] = proj(pt.p);
      if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue;
      const inside = pt.s.ly! <= shell;
      const depth = 0.72 + 0.28 * Math.max(-1, Math.min(1, z / Math.max(shell, 20)));
      const bright = Math.max(0.3, Math.min(1, 1.05 - pt.s.mag * 0.1));
      ctx.fillStyle = `rgba(${i.red ? "255,74,54" : pt.rgb},${(bright * depth * (inside ? 1 : 0.3)).toFixed(3)})`;
      const r = pt.size * (0.85 + 0.15 * depth);
      if (r < 1.2) ctx.fillRect(x - r / 2, y - r / 2, r, r);
      else { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
      if (pt.s.mag < 6) this.shown.push({ pt, x, y });
      if (pt.label && pt.s !== i.selected && (inside || pt.s.mag < 1.6)) labels.push({ x, y, text: pt.label });
    }

    // Distance rings, quiet, at round numbers that suit the zoom.
    const half = Math.min(w, this.viewH()) / 2 / k;
    const step = half > 120 ? 50 : half > 45 ? 25 : half > 18 ? 10 : 5;
    ctx.font = `10.5px ${MONO}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    for (let r = step; r <= Math.min(MAX_LY, half * 1.15); r += step) {
      ring(r, `rgba(${ink},0.075)`, []);
      ctx.fillStyle = `rgba(${ink},0.4)`;
      halo(`${r} ly`, cx, cy + r * k);
    }

    // Radio: how far scheduled broadcasts have got.
    ring(i.radio.ly, `rgba(${ink},0.34)`, [2, 5]);
    // The chosen year's light.
    ctx.beginPath();
    ctx.arc(cx, cy, shell * k, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${amber},0.035)`;
    ctx.fill();
    ring(shell, `rgba(${amber},0.9)`, [], 1.25);

    const onRing = (ly: number, ang: number, text: string, color: string) => {
      const x = cx + Math.cos(ang) * (ly * k + 13), y = cy + Math.sin(ang) * (ly * k + 13);
      if (y < i.topInset - 20 || y > h - i.bottomInset) return; // its ring is off the screen
      ctx.fillStyle = color;
      const half = ctx.measureText(text).width / 2;
      halo(text, Math.max(half + 10, Math.min(w - half - 10, x)), y);
    };
    ctx.font = `11.5px ${MONO}`;
    // Keep the two labels apart when the shells are close together.
    onRing(i.radio.ly, Math.abs(i.radio.ly - shell) * k < 26 ? -Math.PI * 0.22 : -Math.PI / 2, i.radio.label, `rgba(${ink},0.62)`);
    ctx.font = `12.5px ${MONO}`;
    onRing(shell, Math.abs(i.radio.ly - shell) * k < 26 ? -Math.PI * 0.72 : -Math.PI / 2, i.shell.label, `rgba(${amber},1)`);

    // Names, skipping any that would collide.
    ctx.font = `11px ${MONO}`;
    ctx.textAlign = "left";
    const boxes: [number, number, number, number][] = [[cx - 24, cy - 12, cx + 70, cy + 14]];
    const sel = i.selected && i.selected.ly != null && i.selected.ly <= MAX_LY ? i.selected : null;
    let selAt: [number, number] | null = null;
    if (sel) {
      const d = radecToVec(sel.ra, sel.dec);
      const [x, y] = proj([d[0] * sel.ly!, d[1] * sel.ly!, d[2] * sel.ly!]);
      selAt = [x, y];
      boxes.push([x - 18, y - 48, x + 170, y + 18]);
    }
    for (const l of labels) {
      const b: [number, number, number, number] = [l.x + 6, l.y - 14, l.x + 8 + l.text.length * 6.7, l.y + 1];
      if (b[2] > w || boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
      boxes.push(b);
      ctx.fillStyle = `rgba(${ink},0.5)`;
      ctx.fillText(l.text, l.x + 7, l.y - 7);
    }

    // Home.
    ctx.fillStyle = `rgba(${amber},1)`;
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `15px ${SERIF}`;
    halo("Earth", cx + 9, cy + 1);

    if (sel && selAt) {
      const [x, y] = selAt;
      ctx.strokeStyle = `rgba(${amber},0.4)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.strokeStyle = `rgba(${amber},0.95)`;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.stroke();
      const name = displayName(sel);
      ctx.font = `17px ${SERIF}`;
      const left = x + 20 + ctx.measureText(name).width > w;
      ctx.textAlign = left ? "right" : "left";
      ctx.fillStyle = `rgba(${amber},1)`;
      halo(name, x + (left ? -15 : 15), y - 16);
      ctx.font = `11px ${MONO}`;
      halo(`${sel.ly!.toFixed(1)} ly`, x + (left ? -15 : 15), y + 2);
    }
  }

  private bind() {
    const el = this.canvas;
    const pts = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch: { d: number; k: number } | null = null;
    const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    el.addEventListener("pointerdown", (e) => {
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      if (pts.size === 2) pinch = { d: spread(), k: this.scale() };
    });
    el.addEventListener("pointermove", (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2 && pinch) this.pxPerLy = Math.max(0.8, Math.min(60, (pinch.k * spread()) / Math.max(1, pinch.d)));
      else this.turn(dx * 0.006, dy * 0.006);
      this.dirty = true;
    });
    const end = (e: PointerEvent) => {
      const tap = pts.size === 1 && moved < 6 && e.type === "pointerup";
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!tap) return;
      const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      let best: Pt | null = null, score = Infinity;
      for (const s of this.shown) {
        const d = Math.hypot(s.x - x, s.y - y);
        const v = d + s.pt.s.mag * 1.6;
        if (d < 18 && v < score) { score = v; best = s.pt; }
      }
      if (best) this.onPick(best.s);
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("wheel", (e) => { e.preventDefault(); this.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    el.addEventListener("keydown", (e) => {
      const f = ({
        ArrowLeft: () => this.turn(-0.12, 0), ArrowRight: () => this.turn(0.12, 0),
        ArrowUp: () => this.turn(0, -0.1), ArrowDown: () => this.turn(0, 0.1),
        "+": () => this.zoom(0.85), "=": () => this.zoom(0.85), "-": () => this.zoom(1 / 0.85),
      } as Record<string, () => void>)[e.key];
      if (f) { e.preventDefault(); f(); }
    });
  }

  private turn(dx: number, dy: number) {
    this.yawTo = null;
    this.yaw += dx;
    this.tilt = Math.max(-1.5, Math.min(1.5, this.tilt + dy));
    this.dirty = true;
  }
}
