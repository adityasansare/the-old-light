// The 2D layer above the WebGL sky: moon, constellation lines, compass,
// labels, the selection reticle and the personal constellation.
import type { Conditions } from "./conditions";
import { azAltFromDir, dirFromAzAlt, mulMV, norm, refraction, skyline, type Vec3, View, DEG, dot } from "./math";

export interface Palette {
  text: string;
  textDim: string;
  line: string;
  compass: string;
  compassDim: string;
  accent: string;
  accentDim: string;
  inspect: string;
  moonLit: string;
  moonDark: string;
}

export const PALETTE: Palette = {
  text: "rgba(232,228,220,0.82)",
  textDim: "rgba(232,228,220,0.42)",
  line: "rgba(170,186,214,0.11)",
  compass: "rgba(232,228,220,0.62)",
  compassDim: "rgba(232,228,220,0.30)",
  accent: "rgba(222,168,96,0.95)",
  accentDim: "rgba(222,168,96,0.5)",
  inspect: "rgba(232,228,220,0.75)",
  moonLit: "#e9e6dc",
  moonDark: "rgba(40,44,52,0.85)",
};
export const RED_PALETTE: Palette = {
  text: "rgba(255,70,50,0.8)",
  textDim: "rgba(255,70,50,0.42)",
  line: "rgba(255,60,40,0.14)",
  compass: "rgba(255,70,50,0.6)",
  compassDim: "rgba(255,70,50,0.3)",
  accent: "rgba(255,90,60,0.95)",
  accentDim: "rgba(255,90,60,0.5)",
  inspect: "rgba(255,70,50,0.75)",
  moonLit: "#ff5a40",
  moonDark: "rgba(40,6,4,0.85)",
};

const MONO = '"IBM Plex Mono", ui-monospace, monospace';
const SERIF = '"Newsreader Variable", "Newsreader", Georgia, serif';

export interface Marker {
  /** J2000 unit vector */
  eqj: Vec3;
  title: string;
  sub?: string;
  kind: "selected" | "inspect";
}

export interface PersonalStar {
  eqj: Vec3;
  label: string;
}

export interface OverlayInput {
  view: View;
  c: Conditions;
  palette: Palette;
  lines: Vec3[][] | null;
  showLines: boolean;
  labels: { eqj: Vec3; name: string; mag: number }[];
  showLabels: boolean;
  markers: Marker[];
  personal: PersonalStar[];
}

/** J2000 vector → apparent (refracted) ENU direction */
export function apparent(c: Conditions, eqj: Vec3): Vec3 {
  const d = mulMV(c.eqjToEnu, eqj);
  if (c.space) return d;
  const { az, alt } = azAltFromDir(d);
  return dirFromAzAlt(az, alt + refraction(alt));
}

export function drawOverlay(ctx: CanvasRenderingContext2D, o: OverlayInput) {
  const { view, c, palette: P } = o;
  ctx.clearRect(0, 0, view.width, view.height);
  const nightVis = 0.35 + 0.65 * c.night;

  // Moon (drawn here so its phase shape is exact and crisp)
  if (!c.space) drawMoon(ctx, view, c, P);

  // Constellation stick figures
  if (o.showLines && o.lines) {
    ctx.save();
    ctx.globalAlpha = nightVis;
    ctx.strokeStyle = P.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const line of o.lines) {
      let prev: [number, number] | null = null;
      for (let i = 0; i < line.length; i++) {
        const d = apparent(c, line[i]);
        const p = c.space || d[2] > -0.02 ? view.project(d) : null;
        if (p && prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < view.width) {
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(p[0], p[1]);
        }
        prev = p;
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Names of the brightest stars and planets
  if (o.showLabels) {
    ctx.save();
    ctx.font = `11px ${MONO}`;
    ctx.fillStyle = P.textDim;
    ctx.globalAlpha = nightVis;
    for (const l of o.labels) {
      if (l.mag > c.nelm - 0.3) continue;
      if (o.markers.some((m) => Math.abs(m.eqj[0] - l.eqj[0]) + Math.abs(m.eqj[1] - l.eqj[1]) + Math.abs(m.eqj[2] - l.eqj[2]) < 1e-4)) continue;
      const d = apparent(c, l.eqj);
      if (!c.space && d[2] < skyline(azAltFromDir(d).az) * DEG) continue;
      const p = view.project(d);
      if (!view.onScreen(p)) continue;
      ctx.fillText(l.name, p![0] + 7, p![1] - 6);
    }
    ctx.restore();
  }

  if (!c.space) drawCompass(ctx, view, P);
  if (!c.space) drawPersonal(ctx, view, c, o.personal, P);
  for (const m of o.markers) drawMarker(ctx, view, c, m, P);
}

function drawCompass(ctx: CanvasRenderingContext2D, view: View, P: Palette) {
  const names = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let az = 0; az < 360; az += 15) {
    const d = dirFromAzAlt(az, 0);
    const p = view.project(d);
    if (!view.onScreen(p, 20)) continue;
    const major = az % 45 === 0;
    // tick on the skyline
    const top = view.project(dirFromAzAlt(az, skyline(az)));
    if (!top) continue;
    ctx.strokeStyle = major ? P.compass : P.compassDim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(top[0], top[1] + 2);
    ctx.lineTo(top[0], top[1] + (major ? 9 : 5));
    ctx.stroke();
    if (major) {
      const cardinal = az % 90 === 0;
      ctx.font = `${cardinal ? 500 : 400} ${cardinal ? 13 : 11}px ${MONO}`;
      ctx.fillStyle = cardinal ? P.compass : P.compassDim;
      ctx.fillText(names[az / 45], top[0], top[1] + 13);
    }
  }
  ctx.restore();
}

function drawMoon(ctx: CanvasRenderingContext2D, view: View, c: Conditions, P: Palette) {
  if (c.moonAlt < -1) return;
  const { az, alt } = azAltFromDir(c.moonDir);
  if (alt < skyline(az)) return;
  const p = view.project(c.moonDir);
  if (!view.onScreen(p, 40)) return;
  const r = Math.max(5, 0.26 * view.pxPerDeg);
  // Bright limb faces the sun: find the sun's direction on screen from the moon.
  const toSun = norm(c.sunDir.map((s, i) => s - dot(c.sunDir, c.moonDir) * c.moonDir[i]) as Vec3);
  const q = view.project(norm(c.moonDir.map((m, i) => m + 0.02 * toSun[i]) as Vec3));
  const ang = q ? Math.atan2(q[1] - p![1], q[0] - p![0]) : 0;
  const k = c.moonIllum; // 0 new … 1 full

  ctx.save();
  ctx.translate(p![0], p![1]);
  // Aureole
  const g = ctx.createRadialGradient(0, 0, r, 0, 0, r * 6);
  g.addColorStop(0, "rgba(220,225,235,0.10)");
  g.addColorStop(1, "rgba(220,225,235,0)");
  ctx.fillStyle = g;
  ctx.globalAlpha = Math.max(0.2, k);
  ctx.fillRect(-r * 6, -r * 6, r * 12, r * 12);
  ctx.globalAlpha = 1;
  ctx.rotate(ang);
  // Dark disc (earthshine)
  ctx.fillStyle = P.moonDark;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  // Lit part: half-disc toward the sun (+x) plus/minus a terminator ellipse.
  ctx.fillStyle = P.moonLit;
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
  const e = Math.abs(1 - 2 * k) * r;
  ctx.ellipse(0, 0, e, r, 0, Math.PI / 2, -Math.PI / 2, k < 0.5);
  ctx.fill();
  ctx.restore();
}

function drawPersonal(ctx: CanvasRenderingContext2D, view: View, c: Conditions, stars: PersonalStar[], P: Palette) {
  if (!stars.length) return;
  ctx.save();
  ctx.strokeStyle = P.accentDim;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  // Great-circle arcs between consecutive moments (in date order).
  for (let i = 1; i < stars.length; i++) {
    const a = stars[i - 1].eqj, b = stars[i].eqj;
    ctx.beginPath();
    let prev: [number, number] | null = null;
    const N = 48;
    for (let j = 0; j <= N; j++) {
      const t = j / N;
      const v = norm([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      const d = apparent(c, v);
      // Stop at the skyline: the arc continues out of sight below it.
      const p = d[2] > Math.sin(skyline(azAltFromDir(d).az) * DEG) ? view.project(d) : null;
      if (p && prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < view.width / 2) ctx.lineTo(p[0], p[1]);
      else if (p) ctx.moveTo(p[0], p[1]);
      prev = p;
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.font = `11px ${MONO}`;
  ctx.fillStyle = P.accentDim;
  for (const s of stars) {
    const d = apparent(c, s.eqj);
    const p = view.project(d);
    if (!view.onScreen(p)) continue;
    ctx.strokeStyle = P.accentDim;
    ctx.beginPath();
    ctx.arc(p![0], p![1], 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillText(s.label, p![0] + 10, p![1] + 14);
  }
  ctx.restore();
}

function drawMarker(ctx: CanvasRenderingContext2D, view: View, c: Conditions, m: Marker, P: Palette) {
  const d = apparent(c, m.eqj);
  const { az, alt } = azAltFromDir(d);
  const below = !c.space && alt < skyline(az);
  const p = view.project(d);
  const color = m.kind === "selected" ? P.accent : P.inspect;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1;

  if (!view.onScreen(p, -12)) {
    // Point toward it from the edge of the screen.
    const cx = view.cx, cy = view.cy;
    const tgt = p ?? [cx + (d[0] - view.f[0]) * 1e4, cy - (d[2] - view.f[2]) * 1e4];
    const a = Math.atan2(tgt[1] - cy, tgt[0] - cx);
    const rx = view.width / 2 - 28, ry = view.height / 2 - 28;
    const t = Math.min(Math.abs(rx / Math.cos(a)), Math.abs(ry / Math.sin(a)));
    const ex = cx + Math.cos(a) * t, ey = cy + Math.sin(a) * t;
    ctx.translate(ex, ey);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(8, 0); ctx.lineTo(-4, -5); ctx.moveTo(8, 0); ctx.lineTo(-4, 5);
    ctx.stroke();
    ctx.rotate(-a);
    ctx.font = `12px ${MONO}`;
    ctx.textAlign = Math.cos(a) > 0 ? "right" : "left";
    ctx.fillText(m.title, Math.cos(a) > 0 ? -14 : 14, Math.sin(a) > 0 ? -10 : 18);
    ctx.restore();
    return;
  }

  const [x, y] = p!;
  ctx.globalAlpha = below ? 0.55 : 1;
  const R = m.kind === "selected" ? 15 : 11;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, Math.PI * 2);
  ctx.stroke();
  if (m.kind === "selected") {
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (R + 3), y + Math.sin(a) * (R + 3));
      ctx.lineTo(x + Math.cos(a) * (R + 8), y + Math.sin(a) * (R + 8));
      ctx.stroke();
    }
  }
  // Leader line to the label, on whichever side has room.
  ctx.font = `${m.kind === "selected" ? 17 : 15}px ${SERIF}`;
  let labelW = ctx.measureText(m.title).width;
  ctx.font = `11px ${MONO}`;
  if (m.sub) labelW = Math.max(labelW, ctx.measureText(below ? `${m.sub} · below the horizon` : m.sub).width);
  const need = R + 59 + labelW + 8;
  const roomR = view.width - x, roomL = x;
  const flipX = roomR < need && roomL > roomR, flipY = y < 90;
  // On a narrow screen, pull the label in so it stays on it.
  const reach = Math.min(R + 44, (flipX ? roomL : roomR) - labelW - 23);
  const lx = x + (flipX ? -1 : 1) * reach, ly = y + (flipY ? 1 : -1) * (R + 34);
  const sx = x + (flipX ? -1 : 1) * R * 0.72, sy = y + (flipY ? 1 : -1) * R * 0.72;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(lx, ly);
  ctx.lineTo(lx + (flipX ? -1 : 1) * 10, ly);
  ctx.stroke();
  ctx.textAlign = flipX ? "right" : "left";
  ctx.textBaseline = "middle";
  const tx = lx + (flipX ? -1 : 1) * 15;
  ctx.font = `${m.kind === "selected" ? 17 : 15}px ${SERIF}`;
  ctx.fillText(m.title, tx, ly - (m.sub ? 7 : 0));
  if (m.sub) {
    ctx.font = `11px ${MONO}`;
    ctx.globalAlpha *= 0.75;
    ctx.fillText(below ? `${m.sub} · below the horizon` : m.sub, tx, ly + 11);
  }
  ctx.restore();
}
