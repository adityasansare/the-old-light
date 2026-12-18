// What the sky is doing at a given moment and place: sun, moon, planets,
// how bright the background is, and the faintest star you could see.
import * as A from "astronomy-engine";
import { refraction, type Mat3, type Vec3, dirFromAzAlt, airmass } from "./math";
import type { Place } from "../engine/sky";

export type SkyKind = "city" | "suburb" | "village" | "dark";

export interface SkySetting {
  label: string;
  bortle: string;
  /** zenith sky brightness from artificial light + natural sky, V mag/arcsec² */
  zenithSB: number;
  /** extinction coefficient, mag per air mass (haze rises with pollution) */
  k: number;
  /** strength of the coloured glow painted near the horizon */
  glow: number;
}

export const SKIES: Record<SkyKind, SkySetting> = {
  city: { label: "City", bortle: "Bortle 8–9", zenithSB: 17.6, k: 0.42, glow: 1 },
  suburb: { label: "Suburb", bortle: "Bortle 6–7", zenithSB: 19.2, k: 0.32, glow: 0.42 },
  village: { label: "Village", bortle: "Bortle 4", zenithSB: 20.8, k: 0.26, glow: 0.12 },
  dark: { label: "Dark site", bortle: "Bortle 2", zenithSB: 21.7, k: 0.2, glow: 0 },
};

const NATURAL_SB = 21.8;

// Schaefer-style relation between sky brightness and naked-eye limiting magnitude.
const nelmFromSB = (b: number) => 7.93 - 5 * Math.log10(Math.pow(10, 4.316 - b / 5) + 1);
const sbFromNelm = (n: number) => 5 * (4.316 - Math.log10(Math.max(1e-6, Math.pow(10, (7.93 - n) / 5) - 1)));
const flux = (sb: number) => Math.pow(10, -0.4 * sb);
const sbFromFlux = (f: number) => -2.5 * Math.log10(f);

/** Limiting magnitude through twilight at a dark site, by sun altitude. */
const TWILIGHT_NELM: [number, number][] = [
  [10, -4.6], [0, -3.4], [-2, -2.2], [-4, -0.8], [-6, 0.9], [-8, 2.3], [-10, 3.5],
  [-12, 4.6], [-14, 5.6], [-16, 6.25], [-18, 6.6],
];
function interp(table: [number, number][], x: number) {
  if (x >= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i], [x0, y0] = table[i - 1];
    if (x >= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return table[table.length - 1][1];
}

type RGB = [number, number, number];
type Key = [number, RGB];
// Sky colours by sun altitude (display sRGB). Night ends on a near-black blue-grey.
const ZENITH: Key[] = [
  [12, [0.25, 0.43, 0.7]], [0, [0.2, 0.33, 0.55]], [-3, [0.14, 0.21, 0.37]], [-6, [0.075, 0.115, 0.215]],
  [-9, [0.04, 0.06, 0.112]], [-12, [0.026, 0.037, 0.064]], [-15, [0.022, 0.031, 0.052]], [-18, [0.02, 0.028, 0.046]],
];
const HORIZON: Key[] = [
  [12, [0.6, 0.7, 0.82]], [0, [0.62, 0.58, 0.55]], [-3, [0.46, 0.37, 0.35]], [-6, [0.27, 0.21, 0.23]],
  [-9, [0.1, 0.095, 0.12]], [-12, [0.045, 0.05, 0.068]], [-15, [0.036, 0.042, 0.058]], [-18, [0.033, 0.04, 0.055]],
];
const SUNGLOW: Key[] = [
  [12, [0.25, 0.22, 0.18]], [2, [0.6, 0.38, 0.16]], [0, [0.62, 0.32, 0.12]], [-3, [0.5, 0.22, 0.08]],
  [-6, [0.34, 0.14, 0.055]], [-9, [0.12, 0.05, 0.028]], [-12, [0.01, 0.005, 0.004]], [-18, [0, 0, 0]],
];
function interpRGB(keys: Key[], x: number): RGB {
  if (x >= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [x1, c1] = keys[i], [x0, c0] = keys[i - 1];
    if (x >= x1) {
      const t = (x - x0) / (x1 - x0);
      return [0, 1, 2].map((j) => c0[j] + t * (c1[j] - c0[j])) as RGB;
    }
  }
  return keys[keys.length - 1][1];
}

export interface Body {
  name: string;
  /** J2000 equatorial unit vector */
  eqj: Vec3;
  mag: number;
  bv: number;
}

export interface Conditions {
  time: Date;
  /** J2000 equatorial → local ENU */
  eqjToEnu: Mat3;
  sunDir: Vec3;
  sunAlt: number;
  moonDir: Vec3;
  moonAlt: number;
  /** illuminated fraction 0..1 */
  moonIllum: number;
  /** phase angle in degrees, 0 = full */
  moonPhaseAngle: number;
  /** naked-eye limiting magnitude at the zenith */
  nelm: number;
  /** zenith sky brightness, mag/arcsec² */
  zenithSB: number;
  sky: SkySetting;
  zenithColor: RGB;
  horizonColor: RGB;
  sunGlow: RGB;
  /** moonlight scattered into the sky, 0..~0.06 */
  moonSky: number;
  /** 0 = daylight, 1 = full astronomical night (for fading UI overlays) */
  night: number;
  planets: Body[];
  /** seen from open space beside another star: no air, no ground, no Sun or Moon */
  space?: boolean;
}

/** The sky from another star. Celestial north is up, so the figures stay recognisable. */
export function spaceConditions(time: Date): Conditions {
  const down: Vec3 = [0, 0, -1];
  return {
    time, space: true,
    eqjToEnu: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    sunDir: down, sunAlt: -90, moonDir: down, moonAlt: -90, moonIllum: 0, moonPhaseAngle: 180,
    nelm: 6.6, zenithSB: 22, sky: { ...SKIES.dark, k: 0 },
    zenithColor: [0, 0, 0], horizonColor: [0, 0, 0], sunGlow: [0, 0, 0],
    moonSky: 0, night: 1, planets: [],
  };
}

const PLANETS: [A.Body, string, number][] = [
  [A.Body.Mercury, "Mercury", 0.93],
  [A.Body.Venus, "Venus", 0.82],
  [A.Body.Mars, "Mars", 1.36],
  [A.Body.Jupiter, "Jupiter", 0.83],
  [A.Body.Saturn, "Saturn", 1.04],
];

function enuOf(body: A.Body, time: Date, obs: A.Observer): { dir: Vec3; alt: number } {
  const eq = A.Equator(body, time, obs, true, true);
  const h = A.Horizon(time, obs, eq.ra, eq.dec, "normal");
  return { dir: dirFromAzAlt(h.azimuth, h.altitude), alt: h.altitude };
}

export function computeConditions(time: Date, place: Place, kind: SkyKind): Conditions {
  const obs = new A.Observer(place.lat, place.lon, place.height ?? 0);
  const R = A.Rotation_EQJ_HOR(time, obs).rot; // HOR: x north, y west, z zenith; out_i = Σ_j rot[j][i] v_j
  const hor = (i: number, j: number) => R[j][i];
  const eqjToEnu: Mat3 = [
    -hor(1, 0), -hor(1, 1), -hor(1, 2), // east = −west
    hor(0, 0), hor(0, 1), hor(0, 2), // north
    hor(2, 0), hor(2, 1), hor(2, 2), // up
  ];

  const sun = enuOf(A.Body.Sun, time, obs);
  const moon = enuOf(A.Body.Moon, time, obs);
  const illum = A.Illumination(A.Body.Moon, time);
  const sky = SKIES[kind];

  // Background: twilight + artificial light + moonlight, added as flux.
  const twilightSB = sbFromNelm(interp(TWILIGHT_NELM, sun.alt));
  const lpFlux = Math.max(0, flux(sky.zenithSB) - flux(NATURAL_SB));
  const moonUp = Math.max(0, Math.sin(Math.max(0, moon.alt) * Math.PI / 180));
  const moonFlux = moonUp > 0 ? flux(18.3) * Math.pow(illum.phase_fraction, 2) * Math.sqrt(moonUp) : 0;
  const zenithSB = sbFromFlux(flux(twilightSB) + lpFlux + moonFlux);
  const nelm = Math.min(6.7, nelmFromSB(zenithSB));

  const planets: Body[] = [];
  for (const [b, name, bv] of PLANETS) {
    const eq = A.Equator(b, time, obs, false, true); // J2000 (EQJ), topocentric
    const ra = eq.ra * 15 * Math.PI / 180, dec = eq.dec * Math.PI / 180;
    planets.push({
      name,
      bv,
      eqj: [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)],
      mag: A.Illumination(b, time).mag,
    });
  }

  return {
    time,
    eqjToEnu,
    sunDir: sun.dir,
    sunAlt: sun.alt,
    moonDir: moon.dir,
    moonAlt: moon.alt,
    moonIllum: illum.phase_fraction,
    moonPhaseAngle: illum.phase_angle,
    nelm,
    zenithSB,
    sky,
    zenithColor: interpRGB(ZENITH, sun.alt),
    horizonColor: interpRGB(HORIZON, sun.alt),
    sunGlow: interpRGB(SUNGLOW, sun.alt),
    moonSky: 0.055 * Math.pow(illum.phase_fraction, 1.5) * moonUp,
    night: Math.max(0, Math.min(1, (-sun.alt - 3) / 12)),
    planets,
  };
}

/** Apparent magnitude after extinction at a given (true) altitude. */
export function extinguished(mag: number, altDeg: number, k: number) {
  const a = altDeg + refraction(altDeg);
  return mag + k * (airmass(a) - 1);
}

/** Limiting magnitude only (cheap): sun, moon and sky setting. */
export function nelmAt(time: Date, place: Place, kind: SkyKind): number {
  const obs = new A.Observer(place.lat, place.lon, place.height ?? 0);
  const sun = enuOf(A.Body.Sun, time, obs);
  const sky = SKIES[kind];
  const twilightSB = sbFromNelm(interp(TWILIGHT_NELM, sun.alt));
  const lpFlux = Math.max(0, flux(sky.zenithSB) - flux(NATURAL_SB));
  let moonFlux = 0;
  if (sun.alt < 0) {
    const moon = enuOf(A.Body.Moon, time, obs);
    if (moon.alt > 0) {
      const illum = A.Illumination(A.Body.Moon, time).phase_fraction;
      moonFlux = flux(18.3) * illum * illum * Math.sqrt(Math.sin(moon.alt * Math.PI / 180));
    }
  }
  return Math.min(6.7, nelmFromSB(sbFromFlux(flux(twilightSB) + lpFlux + moonFlux)));
}
