// Share card: a PNG with a realistic crop of the sky around the star, its
// reticle, the star's name, the moment's label, and one line. No logos.
import type { Candidate } from "../engine/match";
import { constellationName } from "../engine/catalog";
import type { Place } from "../engine/sky";
import { computeConditions, spaceConditions, type Conditions } from "../sky/conditions";
import { azAltFromDir, radecToVec, View, type Vec3 } from "../sky/math";
import { apparent } from "../sky/overlay";
import { SkyRenderer } from "../sky/renderer";
import type { Star } from "../engine/catalog";
import { echoStory, type Echo } from "../engine/echo";
import type { Vantage } from "../sky/vantage";
import { fmtDate, shareLine } from "../engine/story";

const W = 1080, H = 1350, SKY_H = 980;
const SERIF = '"Newsreader Variable", Newsreader, Georgia, serif';
const MONO = '"IBM Plex Mono", ui-monospace, monospace';

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

export interface CardInput {
  candidate: Candidate;
  label: string;
  date: Date;
  /** a time tonight when the star is well up and the sky dark */
  when: Date;
  place: Place;
  stars: Star[];
  milkyWay: HTMLImageElement | null;
  lines: Vec3[][] | null;
}

export interface EchoCardInput {
  echo: Echo;
  vantage: Vantage;
  milkyWay: HTMLImageElement | null;
}

interface Layout {
  sky: HTMLCanvasElement;
  view: View;
  c: Conditions;
  lines: Vec3[][] | null;
  /** where the reticle goes, and what it says */
  target: Vec3;
  mark: string;
  eyebrow: string;
  title: string;
  text: string;
  data: string;
  foot: string;
}

async function fonts() {
  await Promise.all([
    document.fonts.load(`400 64px ${SERIF}`),
    document.fonts.load(`400 30px ${MONO}`),
  ]).catch(() => {});
}

function offscreen() {
  const glc = document.createElement("canvas");
  glc.width = W;
  glc.height = SKY_H;
  return { glc, r: new SkyRenderer(glc, { preserveDrawingBuffer: true }) };
}

function compose(o: Layout): Promise<Blob> {
  const card = document.createElement("canvas");
  card.width = W;
  card.height = H;
  const ctx = card.getContext("2d")!;
  ctx.fillStyle = "#0b0e13";
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(o.sky, 0, 0);

  // The star chart: constellation figures, kept faint.
  if (o.lines) {
    ctx.strokeStyle = "rgba(190,203,226,0.24)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const line of o.lines) {
      let prev: [number, number] | null = null;
      for (const v of line) {
        const d = apparent(o.c, v);
        const p = o.c.space || d[2] > 0.01 ? o.view.project(d) : null;
        if (p && prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < W) { ctx.moveTo(...prev); ctx.lineTo(...p); }
        prev = p;
      }
    }
    ctx.stroke();
  }

  // Fade the sky into the text panel.
  const g = ctx.createLinearGradient(0, SKY_H - 220, 0, SKY_H);
  g.addColorStop(0, "rgba(11,14,19,0)");
  g.addColorStop(1, "rgba(11,14,19,1)");
  ctx.fillStyle = g;
  ctx.fillRect(0, SKY_H - 220, W, 220);
  ctx.fillStyle = "#0b0e13";
  ctx.fillRect(0, SKY_H, W, H - SKY_H);

  // Reticle + leader line.
  const p = o.view.project(o.target)!;
  const amber = "rgba(222,168,96,0.95)";
  ctx.strokeStyle = amber;
  ctx.lineWidth = 2;
  const R = 30;
  ctx.beginPath();
  ctx.arc(p[0], p[1], R, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(p[0] + Math.cos(a) * (R + 6), p[1] + Math.sin(a) * (R + 6));
    ctx.lineTo(p[0] + Math.cos(a) * (R + 16), p[1] + Math.sin(a) * (R + 16));
    ctx.stroke();
  }
  const flip = p[0] > W - 380;
  const lx = p[0] + (flip ? -1 : 1) * (R + 80), ly = p[1] - (R + 60);
  ctx.beginPath();
  ctx.moveTo(p[0] + (flip ? -1 : 1) * R * 0.72, p[1] - R * 0.72);
  ctx.lineTo(lx, ly);
  ctx.lineTo(lx + (flip ? -1 : 1) * 18, ly);
  ctx.stroke();
  ctx.fillStyle = amber;
  ctx.font = `400 34px ${SERIF}`;
  ctx.textAlign = flip ? "right" : "left";
  ctx.textBaseline = "middle";
  ctx.fillText(o.mark, lx + (flip ? -1 : 1) * 28, ly);

  // Text block.
  const left = 84, maxW = W - left * 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "rgba(236,231,221,0.56)";
  ctx.font = `500 24px ${MONO}`;
  ctx.fillText(o.eyebrow.length > 60 ? o.eyebrow.slice(0, 59) + "…" : o.eyebrow, left, SKY_H + 6);

  ctx.fillStyle = "rgba(236,231,221,0.95)";
  let size = 84;
  do ctx.font = `400 ${size}px ${SERIF}`; while (ctx.measureText(o.title).width > maxW && (size -= 4) > 44);
  ctx.fillText(o.title, left, SKY_H + 104);

  ctx.font = `400 38px ${SERIF}`;
  ctx.fillStyle = "rgba(236,231,221,0.85)";
  wrap(ctx, o.text, maxW).slice(0, 3).forEach((l, i) => ctx.fillText(l, left, SKY_H + 168 + i * 50));

  ctx.font = `400 23px ${MONO}`;
  ctx.fillStyle = "rgba(236,231,221,0.52)";
  ctx.fillText(o.data, left, H - 64);
  ctx.font = `400 19px ${MONO}`;
  ctx.fillStyle = "rgba(236,231,221,0.34)";
  ctx.fillText(o.foot, left, H - 32);

  return new Promise((res, rej) => card.toBlob((b) => (b ? res(b) : rej(new Error("toBlob failed"))), "image/png"));
}

export async function makeCard(o: CardInput): Promise<Blob> {
  await fonts();
  // The card shows the sky away from city lights ("village"), and says so, so
  // the star sits among its neighbours.
  const { glc, r } = offscreen();
  r.setStars(o.stars);
  if (o.milkyWay) r.setMilkyWay(o.milkyWay);
  const c = computeConditions(o.when, o.place, "village");
  r.setPlanets(c);
  const s = o.candidate.star;
  const target = apparent(c, radecToVec(s.ra, s.dec));
  const { az, alt } = azAltFromDir(target);
  // Centre a little above the star when it is low, so the horizon frames it.
  const view = new View({ az, alt: alt < 22 ? Math.max(alt + 9, 14) : alt, fov: 58 }, W, SKY_H);
  r.render(view, c, { twinkle: false, redMode: false, dpr: 1, starScale: 1.7 });
  const out = compose({
    sky: glc, view, c, lines: o.lines, target,
    mark: o.candidate.name,
    eyebrow: `${o.label.toUpperCase()} · ${fmtDate(o.date).toUpperCase()}`,
    title: o.candidate.name,
    text: shareLine(o.candidate, o.label) + ".",
    data: [`${o.candidate.ly.toFixed(2)} light-years`, `magnitude ${s.mag.toFixed(2)}`, constellationName(s.con)].join("  ·  "),
    foot: `Sky simulated away from city lights, ${o.place.name ?? ""}`.trim(),
  });
  r.gl.getExtension("WEBGL_lose_context")?.loseContext();
  return out;
}

/** The other direction: the sky from the star, with the Sun marked in it. */
export async function makeEchoCard(o: EchoCardInput): Promise<Blob> {
  await fonts();
  const { glc, r } = offscreen();
  r.setVantage(o.vantage.stars);
  if (o.milkyWay) r.setMilkyWay(o.milkyWay);
  const c = spaceConditions(new Date());
  const target = o.vantage.sun.dir;
  const { az, alt } = azAltFromDir(target);
  const view = new View({ az, alt, fov: 62 }, W, SKY_H);
  r.render(view, c, { twinkle: false, redMode: false, dpr: 1, starScale: 1.7 });
  const e = o.echo;
  const out = compose({
    sky: glc, view, c, lines: o.vantage.lines, target,
    mark: "The Sun, and us",
    eyebrow: `OUR SUN, SEEN FROM ${e.name.toUpperCase()}`,
    title: e.name,
    text: echoStory(e),
    data: [`${e.ly.toFixed(2)} light-years`, `our Sun at magnitude ${o.vantage.sun.mag.toFixed(1)}`].join("  ·  "),
    foot: `The sky as it would look from ${e.name}`,
  });
  r.gl.getExtension("WEBGL_lose_context")?.loseContext();
  return out;
}

export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
