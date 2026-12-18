// "Where to look tonight": plain-language direction and height, the window
// in which the star is genuinely visible from this sky, and rise/set times.
import * as A from "astronomy-engine";
import type { Star } from "./catalog";
import { toObserver, type Place } from "./sky";
import { extinguished, nelmAt, SKIES, type SkyKind } from "../sky/conditions";

const COMPASS8 = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const compass8 = (az: number) => COMPASS8[Math.round((((az % 360) + 360) % 360) / 45) % 8];

/** "low in the north-west, about a fist-width above the horizon" */
export function where(alt: number, az: number): string {
  const dir = compass8(az);
  if (alt >= 82) return "almost straight overhead";
  if (alt < 0) return `below the horizon in the ${dir}`;
  if (alt < 2) return `right on the horizon in the ${dir}, where buildings and haze will likely hide it`;
  if (alt < 5) return `very low in the ${dir}, just above the horizon`;
  if (alt < 15) return `low in the ${dir}, about a fist-width above the horizon`;
  if (alt < 25) return `low in the ${dir}, about two fist-widths above the horizon`;
  if (alt < 35) return `in the ${dir}, about three fist-widths up`;
  if (alt < 50) return `in the ${dir}, about halfway up the sky`;
  if (alt < 70) return `high in the ${dir}`;
  return `very high in the ${dir}, nearly overhead`;
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function fmtTime(d: Date, tz?: string): string {
  try {
    return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }).replace(/\s?([ap])\.?m\.?/i, " $1m").toLowerCase();
  } catch {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
}

export interface VisibleWindow {
  from: Date;
  to: Date;
  best: Date;
  bestAlt: number;
  bestAz: number;
  bestScore: number;
  /** position a little after the window opens, for the headline */
  startAlt: number;
  startAz: number;
}

export interface LookPlan {
  alt: number;
  az: number;
  /** above the skyline now */
  up: boolean;
  /** up, and bright enough against tonight's sky now */
  visibleNow: boolean;
  window: VisibleWindow | null;
  rise: Date | null;
  set: Date | null;
  transit: Date | null;
  transitAlt: number;
  circumpolar: boolean;
  neverRises: boolean;
  /** the star is too faint for this sky even at its best */
  tooFaint: boolean;
  headline: string;
  notes: string[];
}

const MIN_ALT = 8;

export function planLook(star: Star, now: Date, place: Place, sky: SkyKind, tz?: string): LookPlan {
  const obs = toObserver(place);
  A.DefineStar(A.Body.Star1, star.ra, star.dec, star.ly ?? 1000);
  const eq = A.Equator(A.Body.Star1, now, obs, true, true);
  const hz = (t: Date) => A.Horizon(t, obs, eq.ra, eq.dec, "normal");
  const k = SKIES[sky].k;

  const h0 = hz(now);
  const nelmNow = nelmAt(now, place, sky);
  const visibleAt = (alt: number, nelm: number) => alt >= MIN_ALT && extinguished(star.mag, alt, k) <= nelm - 0.15;
  const visibleNow = visibleAt(h0.altitude, nelmNow);

  // Sample the next 24 hours every 5 minutes; take the first visible stretch.
  const STEP = 5 * 60e3;
  let win: VisibleWindow | null = null;
  let inWin = false;
  let bestDarkNelm = -10;
  for (let t = now.getTime(); t <= now.getTime() + 24 * 3600e3; t += STEP) {
    const d = new Date(t);
    const h = hz(d);
    if (h.altitude < MIN_ALT && !inWin) continue;
    const nelm = nelmAt(d, place, sky);
    bestDarkNelm = Math.max(bestDarkNelm, nelm);
    const ok = visibleAt(h.altitude, nelm);
    if (ok && !inWin && !win) {
      inWin = true;
      const s = hz(new Date(t + 20 * 60e3));
      win = { from: d, to: d, best: d, bestAlt: h.altitude, bestAz: h.azimuth, bestScore: -1e9, startAlt: t === now.getTime() ? h.altitude : s.altitude, startAz: t === now.getTime() ? h.azimuth : s.azimuth };
    }
    if (inWin && win) {
      if (!ok) { inWin = false; break; }
      win.to = d;
      // Best: well up, but weighted toward a dark sky (a high star in dawn light is hard to see).
      const margin = Math.max(0, Math.min(3, nelm - extinguished(star.mag, h.altitude, k)));
      const score = Math.min(h.altitude, 50) + 10 * margin;
      if (score > win.bestScore) { win.bestScore = score; win.bestAlt = h.altitude; win.best = d; win.bestAz = h.azimuth; }
    }
  }

  // Rise, transit, set (geometric horizon, with refraction).
  const rise = A.SearchRiseSet(A.Body.Star1, obs, +1, now, 1)?.date ?? null;
  const set = A.SearchRiseSet(A.Body.Star1, obs, -1, now, 1)?.date ?? null;
  const tr = A.SearchHourAngle(A.Body.Star1, obs, 0, now, +1);
  const transitAlt = tr.hor.altitude;
  const circumpolar = !rise && !set && h0.altitude > 0;
  const neverRises = !rise && !set && h0.altitude <= 0;

  // Is it too faint for this sky even at its highest on a dark night?
  // Darkest point of the coming night ≈ local solar midnight.
  const midUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + (24 - place.lon / 15) * 3600e3;
  const mid = new Date(midUtc < now.getTime() ? midUtc + 86400e3 : midUtc);
  const darkNelm = Math.max(bestDarkNelm, nelmAt(mid, place, sky));
  const tooFaint = !win && extinguished(star.mag, Math.max(transitAlt, 1), k) > darkNelm - 0.15;

  const notes: string[] = [];
  let headline: string;
  if (neverRises) {
    headline = `From ${place.name ?? "here"}, ${starName(star)} never rises above the horizon.`;
    notes.push("It is too far south (or north) for your latitude. Travelling a few hundred kilometres toward the equator brings it into view.");
  } else if (win && visibleNow) {
    headline = `${cap(where(h0.altitude, h0.azimuth))}, right now.`;
  } else if (win) {
    headline = `${cap(where(win.startAlt, win.startAz))}, after ${fmtTime(win.from, tz)}.`;
  } else if (tooFaint) {
    headline = transitAlt > MIN_ALT
      ? `Too faint to pick out from a ${SKIES[sky].label.toLowerCase()} sky tonight.`
      : `It stays too low to see well from here tonight.`;
    notes.push(star.mag > 6 ? "Binoculars will show it from a dark spot." : "A darker sky, away from streetlights, will show it.");
  } else {
    headline = "It is in the sky only during daylight this time of year.";
    const ret = returnsToEvening(star, now, place);
    if (ret) notes.push(`It returns to the evening sky ${ret}.`);
  }

  if (win && win.best.getTime() - win.from.getTime() > 30 * 60e3) {
    notes.push(`Best around ${fmtTime(win.best, tz)}, ${where(win.bestAlt, win.bestAz)}.`);
  }
  if (win && win.to.getTime() < now.getTime() + 23.9 * 3600e3) {
    const after = win.to;
    notes.push(`Visible until about ${fmtTime(after, tz)}${set && Math.abs(set.getTime() - after.getTime()) < 40 * 60e3 ? ", when it sinks into the horizon haze" : ""}.`);
  }

  return {
    alt: h0.altitude,
    az: h0.azimuth,
    up: h0.altitude > 0,
    visibleNow,
    window: win,
    rise,
    set,
    transit: tr.time.date,
    transitAlt,
    circumpolar,
    neverRises,
    tooFaint,
    headline,
    notes,
  };
}

const starName = (s: Star) => s.name || "this star";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "in early March" — when the star is next well placed at 9 pm local solar time. */
function returnsToEvening(star: Star, now: Date, place: Place): string | null {
  const obs = toObserver(place);
  for (let day = 5; day <= 366; day += 3) {
    const base = new Date(now.getTime() + day * 86400e3);
    const utcHour = 21 - place.lon / 15; // 9 pm local solar time
    const t = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()) + utcHour * 3600e3);
    const eq = A.Equator(A.Body.Star1, t, obs, true, true);
    const h = A.Horizon(t, obs, eq.ra, eq.dec, "normal");
    if (h.altitude < 15) continue;
    const sun = A.Equator(A.Body.Sun, t, obs, true, true);
    if (A.Horizon(t, obs, sun.ra, sun.dec, "normal").altitude > -12) continue;
    const d = t.getUTCDate();
    return `in ${d <= 10 ? "early" : d <= 20 ? "mid-" : "late"}${d > 10 && d <= 20 ? "" : " "}${MONTHS[t.getUTCMonth()]}`;
  }
  return null;
}
