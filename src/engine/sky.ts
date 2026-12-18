// Thin wrappers over astronomy-engine for "where is this star tonight".
import * as A from "astronomy-engine";
import type { Star } from "./catalog";

export interface Place {
  lat: number;
  lon: number;
  height?: number; // metres
  name?: string;
}

export const toObserver = (p: Place) => new A.Observer(p.lat, p.lon, p.height ?? 0);

/** Sun altitude in degrees (refraction-corrected) at a moment and place. */
export function sunAltitude(date: Date, place: Place): number {
  const obs = toObserver(place);
  const eq = A.Equator(A.Body.Sun, date, obs, true, true);
  return A.Horizon(date, obs, eq.ra, eq.dec, "normal").altitude;
}

/** Star J2000 position → RA/Dec of date (precession, nutation, aberration). */
export function starOfDate(star: Star, date: Date, place: Place): { ra: number; dec: number } {
  A.DefineStar(A.Body.Star1, star.ra, star.dec, star.ly ?? 1000);
  const eq = A.Equator(A.Body.Star1, date, toObserver(place), true, true);
  return { ra: eq.ra, dec: eq.dec };
}

export function horizonOf(ra: number, dec: number, date: Date, place: Place) {
  const h = A.Horizon(date, toObserver(place), ra, dec, "normal");
  return { alt: h.altitude, az: h.azimuth };
}

/** Darkness threshold used for "tonight": nautical twilight, when bright stars are plain to see. */
export const DARK_SUN_ALT = -12;

export interface NightWindow {
  start: Date;
  end: Date;
  /** true if the sun never gets this low (high-latitude summer) */
  noDarkness: boolean;
}

/**
 * The night we mean by "tonight": if it is already dark, from now until dawn;
 * otherwise from this evening's dusk until the following dawn.
 */
export function tonight(now: Date, place: Place): NightWindow {
  const obs = toObserver(place);
  const darkNow = sunAltitude(now, place) < DARK_SUN_ALT;
  const dusk = darkNow ? A.MakeTime(now) : A.SearchAltitude(A.Body.Sun, obs, -1, now, 1.5, DARK_SUN_ALT);
  if (!dusk) {
    // No real darkness: use the 8 hours around the sun's lowest point instead.
    const low = A.SearchHourAngle(A.Body.Sun, obs, 12, now, -1);
    const mid = low.time.date.getTime();
    return { start: new Date(mid - 4 * 3600e3), end: new Date(mid + 4 * 3600e3), noDarkness: true };
  }
  const dawn = A.SearchAltitude(A.Body.Sun, obs, +1, dusk, 1.5, DARK_SUN_ALT);
  return { start: dusk.date, end: dawn ? dawn.date : new Date(dusk.date.getTime() + 8 * 3600e3), noDarkness: false };
}

export interface NightTrack {
  maxAlt: number;
  maxAt: Date;
  /** first and last sample tonight with the star at least `minAlt` high, or null */
  upFrom: Date | null;
  upTo: Date | null;
  /** star is usefully placed at some point tonight */
  visible: boolean;
}

/** Sample the star's altitude through the night window. */
export function trackTonight(star: Star, win: NightWindow, place: Place, minAlt = 10, stepMin = 10): NightTrack {
  const mid = new Date((win.start.getTime() + win.end.getTime()) / 2);
  const { ra, dec } = starOfDate(star, mid, place); // precession is negligible across one night
  let maxAlt = -90, maxAt = win.start, upFrom: Date | null = null, upTo: Date | null = null;
  for (let t = win.start.getTime(); t <= win.end.getTime(); t += stepMin * 60e3) {
    const d = new Date(t);
    const { alt } = horizonOf(ra, dec, d, place);
    if (alt > maxAlt) { maxAlt = alt; maxAt = d; }
    if (alt >= minAlt) { upFrom ??= d; upTo = d; }
  }
  return { maxAlt, maxAt, upFrom, upTo, visible: upFrom !== null };
}
