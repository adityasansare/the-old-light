// The sky from another star. Every catalogue star with a known distance is put
// at its place in space, then seen again from the chosen star: new direction,
// new brightness. The Sun joins as one more star.
import type { Star } from "../engine/catalog";
import { displayName } from "../engine/catalog";
import { sunMagFrom } from "../engine/echo";
import { dot, norm, radecToVec, type Vec3 } from "./math";

export interface VStar {
  star: Star | null; // null = the Sun
  dir: Vec3;
  mag: number;
  ci: number | null;
  /** distance from the vantage star, ly (null if unknown) */
  ly: number | null;
}

export interface Vantage {
  from: Star;
  name: string;
  stars: VStar[]; // brightest first
  sun: VStar;
  labels: { eqj: Vec3; name: string; mag: number }[];
  lines: Vec3[][];
  /** the star shares its system with others, which are left out of the view */
  hasCompanion: boolean;
}

const LIMIT = 6.8;

export function buildVantage(from: Star, stars: Star[], lineStars: (Star | Vec3)[][]): Vantage {
  const d0 = radecToVec(from.ra, from.dec);
  const p0: Vec3 = [d0[0] * from.ly!, d0[1] * from.ly!, d0[2] * from.ly!];
  const sys = from.primary || from.id;
  let hasCompanion = false;

  const see = (s: Star): VStar | null => {
    const d = radecToVec(s.ra, s.dec);
    if (s.ly == null) return { star: s, dir: d, mag: s.mag, ci: s.ci, ly: null };
    const v: Vec3 = [d[0] * s.ly - p0[0], d[1] * s.ly - p0[1], d[2] * s.ly - p0[2]];
    const r = Math.hypot(...v);
    if (s === from) return null;
    if ((s.primary || s.id) === sys || r < 0.05) { hasCompanion = true; return null; }
    return { star: s, dir: [v[0] / r, v[1] / r, v[2] / r], mag: s.mag + 5 * Math.log10(r / s.ly), ci: s.ci, ly: r };
  };

  const sun: VStar = { star: null, dir: [-d0[0], -d0[1], -d0[2]], mag: sunMagFrom(from.ly!), ci: 0.65, ly: from.ly! };
  const seen: VStar[] = [];
  for (const s of stars) {
    const v = see(s);
    if (v && v.mag <= LIMIT) seen.push(v);
  }
  seen.push(sun);
  seen.sort((a, b) => a.mag - b.mag);

  const lines = lineStars.map((l) => l.map((p) => (Array.isArray(p) ? p : see(p)?.dir ?? radecToVec(p.ra, p.dec))));
  const labels = seen.filter((v) => v.star?.name && v.mag < 1.3).slice(0, 28).map((v) => ({ eqj: v.dir, name: displayName(v.star!), mag: v.mag }));
  return { from, name: displayName(from), stars: seen, sun, labels, lines, hasCompanion };
}

/** Tie each corner of the constellation figures to a real star, so the figures bend with the view. */
export function matchLines(raw: [string, [number, number][]][], stars: Star[]): (Star | Vec3)[][] {
  const bright = stars.filter((s) => s.mag < 6.5).map((s) => ({ s, d: radecToVec(s.ra, s.dec) }));
  const cosMax = Math.cos((0.12 * Math.PI) / 180);
  const cache = new Map<string, Star | Vec3>();
  return raw.map(([, pts]) =>
    pts.map(([ra, dec]) => {
      const key = `${ra},${dec}`;
      let hit = cache.get(key);
      if (!hit) {
        const v = norm(radecToVec(ra / 15, dec));
        hit = bright.find((b) => dot(b.d, v) > cosMax)?.s ?? v; // brightest first, so the first hit is the right one
        cache.set(key, hit);
      }
      return hit;
    }),
  );
}
