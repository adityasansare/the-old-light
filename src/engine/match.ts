// Matching a date to stars whose light left them around then.
//
// Light-year and "year" are both Julian here (365.25 days), which is how the
// light-year is defined, so years elapsed == light-years travelled, and a
// star's distance error in light-years is directly an error in time.

import type { Star } from "./catalog";
import { designation, displayName } from "./catalog";
import { tonight, trackTonight, type NightTrack, type Place } from "./sky";

export const JULIAN_YEAR_MS = 365.25 * 86400e3;
export const DAY_MS = 86400e3;
export const NAKED_EYE_MAG = 6.0;
export const BINOCULAR_MAG = 9.0;
/** Roughly the faintest star visible from a large Indian city (Bortle 8–9). */
export const CITY_MAG = 3.5;

export interface Candidate {
  star: Star;
  name: string;
  designation: string;
  ly: number;
  /** 1σ distance uncertainty, ly */
  lyErr: number;
  /** true if lyErr comes from a measured parallax error, false if estimated */
  measured: boolean;
  /** light-years beyond (+) or short of (−) the target */
  offset: number;
  /** best estimate of when tonight's light left the star */
  leftDate: Date;
  /** 1σ uncertainty of leftDate, days */
  sigmaDays: number;
  /** leftDate − event date, in days: + means the light left after the event */
  gapDays: number;
  /** the event lies inside the measurement's margin */
  onTheDay: boolean;
  /** this candidate is the one whose light left closest to the date */
  closest: boolean;
  nakedEye: boolean;
  /** bright enough to see from a city */
  cityVisible: boolean;
  tonight: NightTrack | null;
}

export interface NearestStar {
  star: Star;
  name: string;
  ly: number;
  /** when light that left on the given date arrives here */
  arrives: Date;
}

export interface LightReach {
  au: number;
  /** "past Neptune's orbit", etc. */
  phrase: string;
}

export type MatchResult =
  | { kind: "future"; elapsedYears: number; nearest: NearestStar }
  | { kind: "too-recent"; elapsedYears: number; reach: LightReach; nearest: NearestStar }
  | {
      kind: "match";
      elapsedYears: number;
      /** ±ly window that produced the match */
      window: number;
      tier: "naked-eye" | "binocular";
      best: Candidate;
      alternatives: Candidate[];
      /** every candidate considered, ranked (for "show more") */
      all: Candidate[];
    }
  | { kind: "none"; elapsedYears: number };

export interface MatchOptions {
  now?: Date;
  place?: Place;
  /** star ids already used by other saved moments */
  exclude?: Iterable<number>;
  alternatives?: number;
}

export const decimalYear = (d: Date) => {
  const y = d.getUTCFullYear();
  const start = Date.UTC(y, 0, 1), end = Date.UTC(y + 1, 0, 1);
  return y + (d.getTime() - start) / (end - start);
};

/**
 * 1σ distance uncertainty in light-years. Uses the measured parallax error
 * when the catalogue has one (Gaia DR3 or Hipparcos 2007). Otherwise it is
 * estimated from typical precision by brightness, generously.
 */
export function distanceError(s: Star): { err: number; measured: boolean } {
  if (s.ly == null) return { err: Infinity, measured: false };
  if (s.lyErr != null && s.lyErr > 0) return { err: s.lyErr, measured: true };
  const sigmaMas = !s.hip ? 3 : s.mag < 4 ? 0.5 : s.mag < 7 ? 0.9 : 1.5;
  const pc = s.ly / 3.26156;
  return { err: pc * pc * (sigmaMas / 1000) * 3.26156, measured: false };
}

/** System key: companions collapse onto their primary. */
const systemOf = (s: Star) => s.primary || s.id;

function brightnessClass(mag: number) {
  // Roughly: visible from city, suburb, village, dark site.
  return mag <= 1.5 ? 0 : mag <= 3 ? 1 : mag <= 4.5 ? 2 : mag <= 6 ? 3 : 4;
}

/**
 * Ranking, in order of priority:
 *   naked-eye → has a proper name → brightness class → up tonight → closeness in time → magnitude.
 * Brightness is bucketed so "up tonight" and timing can matter between similar stars.
 */
function compare(a: Candidate, b: Candidate) {
  return (
    Number(b.nakedEye) - Number(a.nakedEye) ||
    Number(!!b.star.name) - Number(!!a.star.name) ||
    brightnessClass(a.star.mag) - brightnessClass(b.star.mag) ||
    Number(!!b.tonight?.visible) - Number(!!a.tonight?.visible) ||
    Math.round(Math.abs(a.gapDays) / 30) - Math.round(Math.abs(b.gapDays) / 30) ||
    a.star.mag - b.star.mag
  );
}

/** Light-travel distance (AU) to a phrase about where in the solar system that is. */
export function lightReach(elapsedYears: number, now: Date): LightReach {
  const C_AU_PER_DAY = 173.1446;
  const au = Math.max(0, elapsedYears) * 365.25 * C_AU_PER_DAY;
  // Voyager 1: ~159 AU at 2023.0, receding ~3.57 AU/yr (JPL). Good to a few AU.
  const voyager = 159 + 3.57 * (decimalYear(now) - 2023);
  const marks: [number, string][] = [
    [0.00257, "past the Moon"],
    [1.52, "past the orbit of Mars"],
    [5.2, "past Jupiter"],
    [9.5, "past Saturn"],
    [30.1, "past Neptune, the outermost planet"],
    [50, "beyond the Kuiper belt"],
    [voyager, "beyond Voyager 1, the most distant spacecraft"],
    [2000, "in the inner Oort cloud, the Sun’s faint shell of comets"],
    [100000, "past the outer edge of the Oort cloud"],
  ];
  let phrase = "still close to Earth";
  for (const [d, p] of marks) if (au >= d) phrase = p;
  return { au, phrase };
}

/** When the light we see tonight left a star, and how sure we are. */
export function departure(s: Star, now: Date) {
  const { err, measured } = distanceError(s);
  return {
    leftDate: new Date(now.getTime() - (s.ly ?? 0) * JULIAN_YEAR_MS),
    // ≥ 1 day: radial motion since the parallax epoch and the hour of the
    // event make anything finer meaningless.
    sigmaDays: Math.max(1, err * 365.25),
    measured,
    lyErr: err,
  };
}

export function matchDate(stars: Star[], date: Date, opts: MatchOptions = {}): MatchResult {
  const now = opts.now ?? new Date();
  const nAlt = opts.alternatives ?? 2;
  const elapsedYears = (now.getTime() - date.getTime()) / JULIAN_YEAR_MS;

  // Exclude the stars of other saved moments, and their whole system.
  const byId = new Map(stars.map((s) => [s.id, s]));
  const excludedSystems = new Set<number>();
  for (const id of opts.exclude ?? []) {
    const s = byId.get(id);
    excludedSystems.add(s ? systemOf(s) : id);
  }

  const usable = stars.filter(
    (s) => s.ly != null && s.ly >= 1 && s.mag <= BINOCULAR_MAG && !excludedSystems.has(systemOf(s)),
  );

  const nearestNaked = usable
    .filter((s) => s.mag <= NAKED_EYE_MAG)
    .reduce((a, b) => (a.ly! <= b.ly! ? a : b));
  const nearest: NearestStar = {
    star: nearestNaked,
    name: displayName(nearestNaked),
    ly: nearestNaked.ly!,
    arrives: new Date(date.getTime() + nearestNaked.ly! * JULIAN_YEAR_MS),
  };

  if (elapsedYears < 0) return { kind: "future", elapsedYears, nearest };

  const minLy = Math.min(...usable.map((s) => s.ly!));
  if (elapsedYears < minLy - 2) {
    return { kind: "too-recent", elapsedYears, reach: lightReach(elapsedYears, now), nearest };
  }

  const win = opts.place ? tonight(now, opts.place) : null;

  const build = (s: Star): Candidate => {
    const dep = departure(s, now);
    const gapDays = (dep.leftDate.getTime() - date.getTime()) / DAY_MS;
    return {
      star: s,
      name: displayName(s),
      designation: designation(s),
      ly: s.ly!,
      lyErr: dep.lyErr,
      measured: dep.measured,
      offset: s.ly! - elapsedYears,
      leftDate: dep.leftDate,
      sigmaDays: dep.sigmaDays,
      gapDays,
      onTheDay: Math.abs(gapDays) <= Math.max(dep.sigmaDays, 1),
      closest: false,
      nakedEye: s.mag <= NAKED_EYE_MAG,
      cityVisible: s.mag <= CITY_MAG,
      tonight: win && opts.place ? trackTonight(s, win, opts.place) : null,
    };
  };

  // Widen gradually; a naked-eye star 2 ly off beats a binocular star 1 ly off.
  const passes: [number, number, "naked-eye" | "binocular"][] = [
    [1, NAKED_EYE_MAG, "naked-eye"],
    [2, NAKED_EYE_MAG, "naked-eye"],
    [1, BINOCULAR_MAG, "binocular"],
    [2, BINOCULAR_MAG, "binocular"],
  ];
  for (const [w, magLimit, tier] of passes) {
    const inWindow = usable.filter((s) => Math.abs(s.ly! - elapsedYears) <= w && s.mag <= magLimit);
    if (!inWindow.length) continue;

    // One entry per system: the brightest member.
    const bySystem = new Map<number, Star>();
    for (const s of inWindow) {
      const k = systemOf(s);
      const cur = bySystem.get(k);
      if (!cur || s.mag < cur.mag) bySystem.set(k, s);
    }
    const ranked = [...bySystem.values()].map(build).sort(compare);
    const best = ranked[0];

    // Always offer the star whose light left closest to the day itself.
    const closest = ranked.reduce((a, b) => (Math.abs(b.gapDays) < Math.abs(a.gapDays) ? b : a));
    closest.closest = true;
    const alternatives = ranked.slice(1);
    if (closest !== best) {
      alternatives.splice(alternatives.indexOf(closest), 1);
      alternatives.unshift(closest);
    }
    return {
      kind: "match",
      elapsedYears,
      window: w,
      tier,
      best,
      alternatives: alternatives.slice(0, nAlt),
      all: ranked,
    };
  }
  return { kind: "none", elapsedYears };
}

/** Rebuild a candidate for one specific star (e.g. a saved moment's star). */
export function candidateFor(star: Star, date: Date, now: Date, place?: Place): Candidate {
  const dep = departure(star, now);
  const gapDays = (dep.leftDate.getTime() - date.getTime()) / DAY_MS;
  const win = place ? tonight(now, place) : null;
  return {
    star,
    name: displayName(star),
    designation: designation(star),
    ly: star.ly ?? 0,
    lyErr: dep.lyErr,
    measured: dep.measured,
    offset: (star.ly ?? 0) - (now.getTime() - date.getTime()) / JULIAN_YEAR_MS,
    leftDate: dep.leftDate,
    sigmaDays: dep.sigmaDays,
    gapDays,
    onTheDay: Math.abs(gapDays) <= Math.max(dep.sigmaDays, 1),
    closest: false,
    nakedEye: star.mag <= NAKED_EYE_MAG,
    cityVisible: star.mag <= CITY_MAG,
    tonight: win && place ? trackTonight(star, win, place) : null,
  };
}

/** "2001" or "2000–2002" */
export function yearRange(from: number, to: number): string {
  const a = Math.floor(from), b = Math.floor(to);
  return a === b ? `${a}` : `${a}–${b}`;
}
