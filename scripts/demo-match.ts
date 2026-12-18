// Engine check: run the matcher for sample dates from Mumbai and print results.
//   npm run demo:match
import fs from "node:fs";
import { decodeCatalog, constellationName, type CatalogFile } from "../src/engine/catalog";
import { matchDate, NAKED_EYE_MAG, type Candidate, type MatchResult } from "../src/engine/match";
import { precision, precisionNote, resultSummary, shareLine } from "../src/engine/story";
import { planLook, fmtTime } from "../src/engine/look";
import type { Place } from "../src/engine/sky";

const stars = decodeCatalog(JSON.parse(fs.readFileSync("public/data/stars.json", "utf8")) as CatalogFile);
const mumbai: Place = { lat: 19.076, lon: 72.8777, name: "Mumbai" };
const TZ = "Asia/Kolkata";
const now = process.env.NOW ? new Date(process.env.NOW) : new Date();
const D = (s: string) => new Date(`${s}T12:00:00+05:30`);

function row(c: Candidate) {
  const p = precision(c.leftDate, c.sigmaDays);
  const gap = c.onTheDay ? "ON THE DAY" : `${c.gapDays > 0 ? "+" : ""}${Math.round(c.gapDays)} d`;
  return [
    (c.closest ? "*" : " ") + c.name.padEnd(20),
    (c.designation || "").padEnd(19),
    `${c.ly.toFixed(3)} ± ${c.lyErr.toFixed(3)} ly ${c.star.src || "~"}`.padEnd(24),
    `mag ${c.star.mag.toFixed(2)}`.padEnd(10),
    constellationName(c.star.con).padEnd(15),
    `left ${p.range}`.padEnd(32),
    gap,
  ].join(" ");
}

function show(title: string, date: Date, label: string, r: MatchResult) {
  console.log(`\n━━ ${title}  (${date.toDateString()}, “${label}”)  elapsed ${r.elapsedYears.toFixed(3)} yr`);
  if (r.kind === "match") {
    console.log(`   tier: ${r.tier}, window ±${r.window} ly, ${r.all.length} candidates   (* = closest to the day)`);
    console.log(`   BEST ${row(r.best)}`);
    for (const a of r.alternatives) console.log(`   ALT  ${row(a)}`);
  }
  for (const line of resultSummary(r, label)) console.log(`   › ${line}`);
  if (r.kind === "match") {
    console.log(`   › ${precisionNote(r.best)}`);
    console.log(`   › card: “${shareLine(r.best, label)}”`);
    const look = planLook(r.best.star, now, mumbai, "city", TZ);
    console.log(`   ⌖ ${look.headline}`);
    for (const n of look.notes) console.log(`     ${n}`);
    console.log(`     rises ${look.rise ? fmtTime(look.rise, TZ) : "—"} · highest ${look.transit ? fmtTime(look.transit, TZ) : "—"} (${look.transitAlt.toFixed(0)}°) · sets ${look.set ? fmtTime(look.set, TZ) : "—"}`);
  }
}

console.log(`Catalogue: ${stars.length} stars (${stars.filter((s) => s.src).length} with measured parallax). Now: ${now.toISOString()}. Observer: Mumbai, city sky.`);

for (const [t, d, label] of [
  ["1960", "1960-06-15", "My birth"],
  ["1990", "1990-06-15", "Our wedding"],
  ["2001", "2001-06-15", "My birth"],
  ["2010", "2010-06-15", "Meera was born"],
  ["2016", "2016-02-14", "We moved to Pune"],
] as const) {
  show(t, D(d), label, matchDate(stars, D(d), { now, place: mumbai }));
}

console.log("\n━━ Scan 1906–2023 (monthly) for dates without a naked-eye star within ±2 ly:");
const gap: string[] = [];
for (let y = 1906; y <= 2023; y++) for (let m = 1; m <= 12; m++) {
  const r = matchDate(stars, D(`${y}-${String(m).padStart(2, "0")}-01`), { now });
  if (r.kind !== "match" || r.tier !== "naked-eye") gap.push(`${y}-${String(m).padStart(2, "0")}`);
}
console.log(`   ${gap.length} months: ${gap[0]} … ${gap.at(-1)}`);
const gd = D(`${gap[Math.floor(gap.length / 2)]}-15`);
show("No naked-eye match", gd, "Ishaan was born", matchDate(stars, gd, { now, place: mumbai }));

// How precise do dates get? Share of naked-eye candidates by precision grain.
const grains: Record<string, number> = {};
for (const s of stars.filter((s) => s.ly && s.ly <= 120 && s.mag <= NAKED_EYE_MAG)) {
  const r = matchDate([s], new Date(now.getTime() - s.ly! * 365.25 * 86400e3), { now });
  if (r.kind === "match") { const g = precision(r.best.leftDate, r.best.sigmaDays).grain; grains[g] = (grains[g] ?? 0) + 1; }
}
console.log("\n━━ Naked-eye stars 1–120 ly by date precision:", grains);

console.log("\n━━ Three saved moments in 2001, each a different star:");
const used: number[] = [];
for (const label of ["My birth", "Riya was born", "Our first home"]) {
  const r = matchDate(stars, D("2001-03-10"), { now, place: mumbai, exclude: used });
  if (r.kind === "match") { used.push(r.best.star.id); console.log(`   ${label.padEnd(16)} → ${r.best.name}`); }
}

const ago = (days: number) => new Date(now.getTime() - days * 86400e3);
for (const [title, d, label] of [
  ["Yesterday", ago(1), "My first day at work"],
  ["Two years ago", ago(730), "Kabir was born"],
  ["Future", new Date(now.getTime() + 90 * 86400e3), "Our wedding"],
] as [string, Date, string][]) show(title, d, label, matchDate(stars, d, { now, place: mumbai }));
