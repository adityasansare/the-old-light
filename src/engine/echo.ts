// Earth's echo: the same arithmetic as matching, run the other way. Light that
// leaves Earth and light that leaves the star take equally long, so the light
// reaching a star now left Earth exactly one distance ago.
import * as A from "astronomy-engine";
import { displayName, type Star } from "./catalog";
import { DAY_MS, departure, JULIAN_YEAR_MS } from "./match";
import { duration, fmtDate, precision } from "./story";
import { cross, dot, norm, radecToVec, type Vec3 } from "../sky/math";

export const PC_LY = 3.26156;
const AU_PER_LY = 63241.077;
const SUN_ABS_MAG = 4.83;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface EarthEvent {
  date: Date;
  /** days of slack because the source date is only a month or a year */
  slack: number;
  /** "20 July 1969", "October 1923" or "1924" */
  when: string;
  year: number;
  india: boolean;
  title: string;
  text: string;
  wiki: string;
}

export interface EventsFile { fields: string[]; events: [string, number, string, string, string][] }

export function decodeEvents(f: EventsFile): EarthEvent[] {
  return f.events.map(([iso, india, title, text, wiki]) => {
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(Date.UTC(y, m ? m - 1 : 6, d || (m ? 15 : 1), 12));
    return {
      date, year: y, india: !!india, title, text, wiki,
      slack: d ? 0 : m ? 15 : 183,
      when: d ? fmtDate(date) : m ? `${MONTHS[m - 1]} ${y}` : String(y),
    };
  });
}

/** Where an event's light is, relative to a star. */
export interface Arrival {
  event: EarthEvent;
  /** days until the event's light reaches the star; negative once it has passed */
  inDays: number;
  status: "passed" | "now" | "coming";
  /** "passed it five months ago", "arriving about now", "reaches it in two years" */
  text: string;
}

export interface Echo {
  star: Star;
  name: string;
  ly: number;
  leftDate: Date;
  sigmaDays: number;
  measured: boolean;
  /** "around 2 December 2001", "between 1946 and 1949", "roughly 1,400 years ago" */
  when: string;
  range: string;
  margin: string;
  /** too uncertain to name a year */
  vague: boolean;
  /** the closest event, if the list has one near enough to mean anything */
  main: Arrival | null;
  /** last event before it and next one after it */
  previous: Arrival | null;
  next: Arrival | null;
}

export function arrivalAt(date: Date, slack: number, leftDate: Date, sigmaDays: number): Pick<Arrival, "inDays" | "status" | "text"> {
  const inDays = (date.getTime() - leftDate.getTime()) / DAY_MS;
  const status = Math.abs(inDays) <= Math.max(1, sigmaDays) + slack ? "now" : inDays < 0 ? "passed" : "coming";
  const text = status === "now" ? "arriving about now" : status === "passed" ? `passed it ${duration(inDays)} ago` : `reaches it in ${duration(inDays)}`;
  return { inDays, status, text };
}

const roundish = (n: number) => { const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return Math.round(n / p) * p; };

export function echoOf(star: Star, now: Date, events: EarthEvent[]): Echo | null {
  if (star.ly == null) return null;
  const dep = departure(star, now);
  const { leftDate, sigmaDays } = dep;
  const p = precision(leftDate, sigmaDays);
  const vague = leftDate.getUTCFullYear() < 1 || dep.lyErr > 0.12 * star.ly || dep.lyErr > 100;
  const years = roundish(star.ly).toLocaleString("en-IN");

  const all: Arrival[] = vague ? [] : events.map((event) => ({ event, ...arrivalAt(event.date, event.slack, leftDate, sigmaDays) }));
  let main = all.reduce<Arrival | null>((a, b) => (!a || Math.abs(b.inDays) < Math.abs(a.inDays) ? b : a), null);
  if (main && Math.abs(main.inDays) > Math.max(15 * 365.25, sigmaDays)) main = null;
  const before = all.filter((a) => a !== main && a.inDays < (main?.inDays ?? 0));
  const after = all.filter((a) => a !== main && a.inDays >= (main?.inDays ?? 0));
  return {
    star, name: displayName(star), ly: star.ly, leftDate, sigmaDays, measured: dep.measured, vague,
    when: vague ? `roughly ${years} years ago` : p.when,
    range: vague ? "" : p.range,
    margin: vague ? "the distance is too uncertain for a date" : p.margin,
    main,
    previous: before.at(-1) ?? null,
    next: after[0] ?? null,
  };
}

/** "Right now, Vega is receiving the light that left Earth around 2 December 2001." */
export const echoStory = (e: Echo) => `Right now, ${e.name} is receiving the light that left Earth ${e.when}.`;

/** Apparent magnitude of the Sun from a distance. */
export const sunMagFrom = (ly: number) => SUN_ABS_MAG + 5 * Math.log10(ly / PC_LY / 10);

export interface SunFrom {
  mag: number;
  visible: "easy" | "faint" | "no";
  /** greatest Earth–Sun separation, arcseconds */
  sepArcsec: number;
  /** how far away a 25 mm coin would look as wide as the Earth–Sun gap, km */
  coinKm: number;
  /** IAU abbreviation of the constellation, as we draw it, behind the Sun */
  con: string;
  /** the Sun's J2000 position in that star's sky */
  ra: number;
  dec: number;
  /** latitude on Earth the star stands directly above */
  overLat: number;
}

export function sunFrom(star: Star): SunFrom {
  const ly = star.ly!;
  const mag = sunMagFrom(ly);
  const sepRad = 1 / (ly * AU_PER_LY);
  const ra = (star.ra + 12) % 24, dec = -star.dec;
  return {
    mag,
    visible: mag <= 4.5 ? "easy" : mag <= 6.2 ? "faint" : "no",
    sepArcsec: sepRad * 206264.806,
    coinKm: 0.025 / sepRad / 1000,
    con: A.Constellation(ra, dec).symbol,
    ra, dec,
    overLat: star.dec,
  };
}

export interface OrbitView {
  /** each orbit as points in AU on the star's sky: +x right, +y up (celestial north) */
  orbits: { name: string; pts: [number, number][] }[];
  earth: [number, number];
  /** fraction of the Earth's disc that is sunlit from there */
  lit: number;
  /** is Earth on the near side of the Sun? */
  near: boolean;
}

/** The inner Solar System as it looks from the star, on the date the light left. */
export function orbitView(star: Star, when: Date): OrbitView {
  const toStar = radecToVec(star.ra, star.dec);
  const n: Vec3 = [-toStar[0], -toStar[1], -toStar[2]]; // looking from the star to the Sun
  const pole: Vec3 = [0, 0, 1];
  const k = dot(pole, n);
  const up = norm([pole[0] - k * n[0], pole[1] - k * n[1], pole[2] - k * n[2]]);
  const right = cross(n, up);
  const helio = (b: A.Body, t: Date): Vec3 => { const v = A.HelioVector(b, t); return [v.x, v.y, v.z]; };
  const proj = (v: Vec3): [number, number] => [dot(v, right), dot(v, up)];
  const orbits = ([[A.Body.Mercury, 87.97], [A.Body.Venus, 224.7], [A.Body.Earth, 365.256], [A.Body.Mars, 686.98]] as const).map(([b, period]) => ({
    name: String(b),
    pts: Array.from({ length: 73 }, (_, i) => proj(helio(b, new Date(when.getTime() + (i / 72) * period * DAY_MS)))),
  }));
  const e = helio(A.Body.Earth, when);
  const r = Math.hypot(...e);
  return { orbits, earth: proj(e), lit: (1 - dot(e, toStar) / r) / 2, near: dot(e, toStar) > 0 };
}

/** Radius in light-years of the shell of light that left Earth on a date. */
export const shellRadius = (date: Date, now: Date) => (now.getTime() - date.getTime()) / JULIAN_YEAR_MS;
