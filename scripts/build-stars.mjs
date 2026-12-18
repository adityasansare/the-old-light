// Build-time preprocessing: HYG v4.x CSV  ->  public/data/stars.json
//
// The output serves two jobs from one file:
//   1. the sky renderer needs every star brighter than SKY_MAG_LIMIT, at any
//      distance (Rigel and Betelgeuse are hundreds of light-years away);
//   2. the matcher needs every star 1–120 ly away down to CANDIDATE_MAG_LIMIT
//      (binocular stars).
//
// Rows are positional arrays to keep the file small. Field order is written
// into the file header so the client never relies on a hidden convention.
//
// Source: HYG Database v4.1, David Nash / astronexus, CC BY-SA 4.0.
// Distances refined with measured parallaxes (data/raw/hip2.csv, gaia_hip.csv);
// see README for the queries that produce them.
// https://github.com/astronexus/HYG-Database

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = process.argv[2] ?? path.join(ROOT, "data/raw/hygdata_v41.csv");
const OUT = path.join(ROOT, "public/data/stars.json");

const PC_TO_LY = 3.26156;           // 1 parsec in light-years
const SKY_MAG_LIMIT = 6.8;          // a little past the naked-eye limit, for dark-site mode
const CANDIDATE_MAG_LIMIT = 9.0;    // binocular limit
const MIN_LY = 1, MAX_LY = 200;
const UNKNOWN_DIST_PC = 100000;     // HYG's placeholder for "no distance"

// --- minimal RFC-4180 CSV line parser (handles quoted fields) -------------
function parseLine(line) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

const text = fs.readFileSync(SRC, "utf8");
const lines = text.split(/\r?\n/);
const header = parseLine(lines[0]);
const col = Object.fromEntries(header.map((h, i) => [h, i]));
for (const need of ["id", "hip", "proper", "ra", "dec", "dist", "mag", "ci", "spect", "bayer", "flam", "con", "comp_primary", "gl"]) {
  if (!(need in col)) throw new Error(`HYG column missing: ${need}`);
}

// --- measured parallaxes: Gaia DR3 (via its Hipparcos-2 best neighbour) and
// Hipparcos 2007 new reduction. For each star keep whichever is more precise.
// Gaia saturates on the brightest stars, so Hipparcos usually wins there; Gaia
// wins (often by 10–50×) for everything fainter than about magnitude 5.
function readCsv(file) {
  if (!fs.existsSync(file)) { console.warn(`(missing ${path.relative(ROOT, file)}; skipping)`); return []; }
  const [head, ...rest] = fs.readFileSync(file, "utf8").trim().split(/\r?\n/);
  const h = head.split(",");
  return rest.map((l) => Object.fromEntries(l.split(",").map((v, i) => [h[i], v])));
}
const parallax = new Map(); // hip -> { plx, err, src }
for (const r of readCsv(path.join(ROOT, "data/raw/hip2.csv"))) {
  const plx = +r.plx, err = +r.e_plx;
  if (plx > 0 && err > 0) parallax.set(+r.hip, { plx, err, src: "H" });
}
let gaiaUsed = 0;
for (const r of readCsv(path.join(ROOT, "data/raw/gaia_hip.csv"))) {
  const plx = +r.parallax, err = +r.parallax_error, ruwe = +r.ruwe;
  if (!(plx > 0 && err > 0) || !(ruwe < 1.4)) continue; // RUWE ≥ 1.4: unreliable astrometry
  const cur = parallax.get(+r.hip);
  if (!cur || err / plx < cur.err / cur.plx) { parallax.set(+r.hip, { plx, err, src: "G" }); gaiaUsed++; }
}

// Literature values where both Gaia and Hipparcos struggle (very bright, wide binaries).
// α Centauri A/B: Akeson et al. 2021, AJ 162, 14 — parallax 747.17 ± 0.61 mas.
const OVERRIDES = new Map([
  [71683, { plx: 747.17, err: 0.61, src: "L" }],
  [71681, { plx: 747.17, err: 0.61, src: "L" }],
]);
for (const [hip, v] of OVERRIDES) parallax.set(hip, v);

const num = (s) => (s === "" || s == null ? null : Number(s));
const round = (x, d) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

const cons = [];
const conIndex = new Map();
const conIdx = (c) => {
  if (!c) return -1;
  if (!conIndex.has(c)) { conIndex.set(c, cons.length); cons.push(c); }
  return conIndex.get(c);
};

const rows = [];
let nSky = 0, nCand = 0;
for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  if (!line) continue;
  const c = parseLine(line);
  const id = Number(c[col.id]);
  if (id === 0) continue; // the Sun

  const mag = num(c[col.mag]);
  if (mag == null) continue;
  const hip = num(c[col.hip]) ?? 0;
  const meas = hip ? parallax.get(hip) : undefined;
  // Measured parallax overrides HYG's distance when it is good to better than 10 %.
  const useMeas = meas && meas.err / meas.plx < 0.1;
  const distPc = useMeas ? 1000 / meas.plx : num(c[col.dist]);
  const distKnown = distPc != null && distPc > 0 && distPc < UNKNOWN_DIST_PC;
  const ly = distKnown ? distPc * PC_TO_LY : null;

  const isCandidate = distKnown && ly >= MIN_LY && ly <= MAX_LY && mag <= CANDIDATE_MAG_LIMIT;
  const isSky = mag <= SKY_MAG_LIMIT;
  if (!isCandidate && !isSky) continue;
  if (isSky) nSky++;
  if (isCandidate) nCand++;

  const primary = num(c[col.comp_primary]);
  rows.push([
    id,                                   // 0 HYG id
    num(c[col.hip]) ?? 0,                 // 1 Hipparcos id (0 = none)
    round(num(c[col.ra]), 5),             // 2 RA, hours, J2000
    round(num(c[col.dec]), 4),            // 3 Dec, degrees, J2000
    round(mag, 2),                        // 4 apparent V magnitude
    round(num(c[col.ci]), 3),             // 5 B–V colour index (null if unknown)
    round(ly, 2),                         // 6 distance, ly (null if unknown)
    c[col.spect] || "",                   // 7 spectral type
    conIdx(c[col.con]),                   // 8 constellation index into `cons`
    c[col.proper] || "",                  // 9 proper name
    c[col.bayer] || "",                   // 10 Bayer letter, e.g. "Alp", "Kap-1"
    c[col.flam] || "",                    // 11 Flamsteed number
    c[col.gl] || "",                      // 12 Gliese id
    primary != null && primary !== id ? primary : 0, // 13 primary's HYG id if this is a companion
    useMeas && ly ? round((meas.err / meas.plx) * ly, 4) : null, // 14 1σ distance error, ly (null = not measured)
    useMeas ? meas.src : "",              // 15 distance source: G = Gaia DR3, H = Hipparcos 2007, L = literature
  ]);
}

// Members of one system are at the same distance: give every member the
// best-measured distance in its system.
{
  const best = new Map();
  for (const r of rows) {
    const sys = r[13] || r[0];
    if (r[14] == null) continue;
    const cur = best.get(sys);
    if (!cur || r[14] / r[6] < cur[14] / cur[6]) best.set(sys, r);
  }
  let shared = 0;
  for (const r of rows) {
    const b = best.get(r[13] || r[0]);
    if (b && b !== r && (r[14] == null || b[14] / b[6] < r[14] / r[6])) { r[6] = b[6]; r[14] = b[14]; r[15] = b[15]; shared++; }
  }
  console.log(`system members given their system's best distance: ${shared}`);
}

rows.sort((a, b) => a[4] - b[4]); // brightest first: lets the renderer cap star count by slicing

const out = {
  v: 1,
  source: "HYG Database v4.1 (astronexus/David Nash), CC BY-SA 4.0; parallaxes from Gaia DR3 (ESA/Gaia/DPAC, CC BY-SA 3.0 IGO) and Hipparcos new reduction (van Leeuwen 2007)",
  fields: ["id", "hip", "ra", "dec", "mag", "ci", "ly", "spect", "con", "name", "bayer", "flam", "gl", "primary", "lyErr", "src"],
  cons,
  rows,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const json = JSON.stringify(out);
fs.writeFileSync(OUT, json);
console.log(`parallaxes: ${parallax.size} measured (${[...parallax.values()].filter((p) => p.src === "G").length} Gaia DR3, rest Hipparcos 2007)`);
console.log(`wrote ${path.relative(ROOT, OUT)}: ${rows.length} stars (${nSky} sky ≤ ${SKY_MAG_LIMIT}, ${nCand} candidates ${MIN_LY}–${MAX_LY} ly ≤ ${CANDIDATE_MAG_LIMIT}), ${(json.length / 1024).toFixed(0)} KiB`);
