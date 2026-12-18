import "@fontsource-variable/newsreader/index.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./styles.css";

import * as A from "astronomy-engine";
import { constellationName, decodeCatalog, designation, displayName, starSearcher, type CatalogFile, type Star } from "./engine/catalog";
import { candidateFor, departure, matchDate, type Candidate, type MatchResult } from "./engine/match";
import { cap, fmtTime, planLook, type LookPlan } from "./engine/look";
import { fmtDate, fmtDateShort, precision, precisionNote, resultSummary, seeingNote, matchStory } from "./engine/story";
import type { Place } from "./engine/sky";
import { CITIES, defaultCity, searchCities, type City } from "./data/cities";
import { SKIES, type SkyKind, extinguished } from "./sky/conditions";
import { azAltFromDir, mulMV, radecToVec, skyline } from "./sky/math";
import { apparent, type Marker } from "./sky/overlay";
import { SkyView } from "./app/skyview";
import { BubbleView } from "./app/bubble";
import { arrivalAt, decodeEvents, echoOf, echoStory, orbitView, shellRadius, sunFrom, type Arrival, type EarthEvent, type Echo, type EventsFile } from "./engine/echo";
import { buildVantage, matchLines, type Vantage, type VStar } from "./sky/vantage";
import type { Vec3 } from "./sky/math";
import { exportMoments, importMoments, loadMoments, loadSettings, newId, saveMoments, saveSettings, type Moment, type Settings } from "./app/storage";
import { guidance, Pointer, pointingSupported } from "./app/pointing";
import { download, makeCard, makeEchoCard } from "./app/share";

type PlaceTz = Place & { tz?: string; region?: string };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const BASE = import.meta.env.BASE_URL;
const params = new URLSearchParams(location.search);
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const isMobile = () => matchMedia("(max-width: 860px)").matches;

// ── state ──────────────────────────────────────────────────
const settings: Settings = loadSettings();
let moments: Moment[] = loadMoments();
const browserTz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } })();

function cityPlace(c: City): PlaceTz {
  return { name: c[0], region: c[1], lat: c[2], lon: c[3], tz: c[4] };
}
let place: PlaceTz = settings.place ?? cityPlace(defaultCity());
if (params.get("place")) {
  const c = CITIES.find((x) => x[0].toLowerCase() === params.get("place")!.toLowerCase());
  if (c) place = cityPlace(c);
}
if (params.get("sky") && params.get("sky")! in SKIES) settings.sky = params.get("sky") as SkyKind;
if (params.get("red") === "1") settings.red = true;
const tz = () => place.tz ?? browserTz;
// URL parameters (used for testing and screenshots) override settings for this visit only.
const urlOverrides = ["place", "sky", "red", "t"].some((k) => params.has(k));
function persistSettings() {
  if (!urlOverrides) saveSettings(settings);
}

let live = !params.get("t");
let simTime = params.get("t") ? new Date(params.get("t")!) : new Date();
const realNow = () => (params.get("t") ? new Date(params.get("t")!) : new Date());
const currentTime = () => (live ? realNow() : simTime);

let stars: Star[] = [];
let starsById = new Map<number, Star>();
let milkyWay: HTMLImageElement | null = null;

interface Selection {
  label: string;
  dateStr: string;
  date: Date;
  cand: Candidate;
  result: MatchResult | null;
  momentId: string | null;
  plan: LookPlan | null;
}
let sel: Selection | null = null;
let inspected: Star | null = null;
let timeNotice = "";

// Earth's echo: the other direction.
type ViewKind = "earth" | "star" | "bubble";
let mode: "stars" | "echo" = "stars";
let viewKind: ViewKind = "earth";
let events: EarthEvent[] = [];
let echo: Echo | null = null;
let vantage: Vantage | null = null;
let vantagePick: VStar | null = null;
let lineCorners: (Star | Vec3)[][] = [];
let findStars: (q: string, n?: number) => Star[] = () => [];

// ── sky view ───────────────────────────────────────────────
const northern = place.lat >= 0;
const sky = new SkyView($<HTMLCanvasElement>("sky"), $<HTMLCanvasElement>("overlay"), () => ({
  time: currentTime(),
  place,
  sky: settings.sky,
  red: settings.red,
  lines: settings.lines,
  labels: settings.labels,
  markers: markers(),
  personal: mode === "stars" ? personal() : [],
  vantage: viewKind === "star" ? vantage : null,
  covered: viewKind === "bubble",
}), {
  az: Number(params.get("az") ?? (northern ? 180 : 0)),
  alt: Number(params.get("alt") ?? 32),
  fov: Number(params.get("fov") ?? (isMobile() ? 100 : 92)),
});

function markers(): Marker[] {
  const out: Marker[] = [];
  if (viewKind === "star" && vantage && echo) {
    out.push({ eqj: vantage.sun.dir, title: "The Sun, and us", sub: echo.vague ? "our home star" : `as we were ${echo.when}`, kind: "selected" });
    const v = vantagePick;
    if (v?.star) out.push({ eqj: v.dir, title: displayName(v.star), sub: v.ly != null ? `mag ${v.mag.toFixed(1)} · ${v.ly < 100 ? v.ly.toFixed(1) : Math.round(v.ly)} ly from ${vantage.name}` : `mag ${v.mag.toFixed(1)}`, kind: "inspect" });
    return out;
  }
  if (mode === "echo") {
    if (echo) out.push({ eqj: radecToVec(echo.star.ra, echo.star.dec), title: echo.name, sub: `receiving our light from ${bare(echo.when)}`, kind: "selected" });
    return out;
  }
  if (sel) {
    const p = precision(sel.cand.leftDate, sel.cand.sigmaDays);
    out.push({ eqj: radecToVec(sel.cand.star.ra, sel.cand.star.dec), title: sel.cand.name, sub: `light left ${p.when.replace(/^(around|in) /, "")}`, kind: "selected" });
  }
  if (inspected && inspected.id !== sel?.cand.star.id) {
    out.push({ eqj: radecToVec(inspected.ra, inspected.dec), title: displayName(inspected), sub: inspectSub(inspected), kind: "inspect" });
  }
  return out;
}

function inspectSub(s: Star): string {
  if (s.ly == null) return `mag ${s.mag.toFixed(1)} · distance unknown`;
  const d = departure(s, realNow());
  const p = precision(d.leftDate, d.sigmaDays);
  const y = d.leftDate.getUTCFullYear();
  const when = p.grain === "years" ? (y < 0 ? `${-y + 1} BCE` : `around ${y}`) : p.when.replace(/^(around|in) /, "");
  return `${s.ly < 100 ? s.ly.toFixed(1) : Math.round(s.ly)} ly · light left ${when}`;
}

function personal() {
  return moments
    .map((m) => ({ m, s: starsById.get(m.starId) }))
    .filter((x): x is { m: Moment; s: Star } => !!x.s)
    .sort((a, b) => a.m.date.localeCompare(b.m.date))
    .map(({ m, s }) => ({ eqj: radecToVec(s.ra, s.dec), label: m.label }));
}

/** "around 2 December 2001" → "2 December 2001" */
const bare = (when: string) => when.replace(/^(around|in) /, "");

sky.onPick = (s) => {
  if (mode === "echo") {
    if (s && s.ly != null) chooseEcho(s, false);
    return;
  }
  inspected = s;
  const chip = $("pickChip");
  chip.hidden = !s || s.ly == null;
  if (s) chip.textContent = `See Earth from ${displayName(s)}`;
};
sky.onPickFrom = (v) => { vantagePick = v; };

// ── loading ────────────────────────────────────────────────
async function load() {
  const [cat, lines, ev] = await Promise.all([
    fetch(`${BASE}data/stars.json`).then((r) => r.json() as Promise<CatalogFile>),
    fetch(`${BASE}data/lines.json`).then((r) => r.json()),
    fetch(`${BASE}data/events.json`).then((r) => r.json() as Promise<EventsFile>),
  ]);
  stars = decodeCatalog(cat);
  starsById = new Map(stars.map((s) => [s.id, s]));
  sky.setStars(stars);
  sky.setLines(lines);
  lineCorners = matchLines(lines, stars);
  events = decodeEvents(ev);
  findStars = starSearcher(stars);
  bubble.setStars(stars);
  const img = new Image();
  img.decoding = "async";
  img.src = `${BASE}img/milkyway.jpg`;
  img.decode().then(() => { milkyWay = img; sky.setMilkyWay(img); }).catch(() => {});
  $("loading").classList.add("done");
  setTimeout(() => ($("loading").hidden = true), 1000);
  renderMoments();
  updateSkyNote();
  renderEcho();
  const want = params.get("echo");
  if (want != null) {
    setMode("echo");
    const s = findStars(want, 1)[0];
    if (s) chooseEcho(s);
    const v = params.get("view");
    if (v === "star" || v === "bubble") setView(v);
    if (params.get("year")) setYear(Number(params.get("year")));
    if (params.get("card") === "preview" && echo && vantage) showCard(await makeEchoCard({ echo, vantage, milkyWay: await img.decode().then(() => img).catch(() => null) }));
  }
  const q = params.get("q");
  if (q) {
    const [label, date] = q.split("|");
    $<HTMLInputElement>("label").value = label;
    $<HTMLInputElement>("date").value = date;
    find();
    // ?card=preview shows the share card on screen instead of downloading it (for checking layouts).
    if (params.get("card") === "preview" && sel) {
      showCard(await makeCard({ candidate: sel.cand, label: sel.label, date: sel.date, when: sel.plan?.window?.best ?? currentTime(), place, stars, lines: sky.figures, milkyWay: await img.decode().then(() => img).catch(() => null) }));
    }
  }
}
function showCard(blob: Blob) {
  const im = document.createElement("img");
  im.src = URL.createObjectURL(blob);
  im.style.cssText = "position:fixed;inset:0;z-index:99;height:100%;margin:auto;background:#000";
  document.body.append(im);
}

// ── find ───────────────────────────────────────────────────
const form = $<HTMLFormElement>("findForm");
const labelIn = $<HTMLInputElement>("label");
const dateIn = $<HTMLInputElement>("date");
dateIn.max = new Date(Date.now() + 365 * 86400e3 * 5).toISOString().slice(0, 10);

form.addEventListener("submit", (e) => {
  e.preventDefault();
  find();
});

function parseDate(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  return Number.isNaN(dt.getTime()) || dt.getUTCDate() !== d ? null : dt;
}

function find() {
  const err = $("formError");
  err.textContent = "";
  const label = labelIn.value.trim() || "My birth";
  const date = parseDate(dateIn.value);
  if (!date) { err.textContent = "Enter a date, like 15 June 2001."; dateIn.focus(); return; }
  if (date.getUTCFullYear() < 1830) { err.textContent = "Our star list reaches back about 200 years. Try a date after 1830."; return; }
  if (!stars.length) { err.textContent = "Still loading the stars. One moment."; return; }
  const used = moments.map((m) => m.starId);
  const r = matchDate(stars, date, { now: realNow(), place, exclude: used, alternatives: 3 });
  if (r.kind === "match") {
    select({ label, dateStr: dateIn.value, date, cand: r.best, result: r, momentId: null, plan: null });
  } else {
    sel = null;
    renderNoMatch(r, label, date);
  }
}

function select(s: Selection, fly = true) {
  sel = s;
  inspected = null;
  $("pickChip").hidden = true;
  sel.plan = planLook(s.cand.star, realNow(), place, settings.sky, tz());
  // If it can't be seen now but can later tonight, show the sky at its best time.
  timeNotice = "";
  if (!sel.plan.visibleNow && sel.plan.window) {
    live = false;
    simTime = sel.plan.window.best;
    timeNotice = `best for ${s.cand.name}`;
  } else if (!live) {
    live = true;
  }
  rebuildTimebar();
  renderResult();
  if (isMobile()) setSheet("half");
  if (fly) requestAnimationFrame(() => aimAt(s.cand.star));
  requestAnimationFrame(() => {
    const body = $("panelBody");
    body.scrollTo({ top: resultEl.offsetTop - 12, behavior: reducedMotion() ? "auto" : "smooth" });
  });
}

/** Fly to a star, placing it in the part of the sky the panel doesn't cover. */
function aimAt(s: Star) {
  const eqj = radecToVec(s.ra, s.dec);
  if (!isMobile()) { sky.flyToEqj(eqj, Math.min(sky.camera.fov, 80)); return; }
  const H = sky.size.h;
  const sheetH = app.dataset.sheet === "half" ? window.innerHeight * 0.54 : app.dataset.sheet === "peek" ? 138 : app.dataset.sheet === "closed" ? 30 : H;
  const visible = Math.max(160, H - sheetH - 96);
  sky.flyToEqj(eqj, Math.min(sky.camera.fov, 95), 44 + (visible - 44) * 0.5);
}

// ── result rendering ───────────────────────────────────────
const resultEl = $("result");

function renderNoMatch(r: MatchResult, label: string, date: Date) {
  const lines = resultSummary(r, label);
  const nearest = r.kind === "future" || r.kind === "too-recent" ? r.nearest : null;
  resultEl.hidden = false;
  resultEl.innerHTML = `
    <p class="eyebrow">${esc(label)} · ${esc(fmtDate(date))}</p>
    <p class="story">${esc(lines[0])}</p>
    ${lines.slice(1).map((l) => `<p class="story-2">${esc(l)}</p>`).join("")}
    ${nearest ? `<button type="button" class="link" id="showNearest">Show ${esc(nearest.name)} in the sky</button>` : ""}`;
  $("showNearest")?.addEventListener("click", () => {
    const s = nearest!.star;
    inspected = s;
    aimAt(s);
  });
  if (isMobile()) setSheet("half");
}

function renderResult() {
  if (!sel) { resultEl.hidden = true; resultEl.innerHTML = ""; return; }
  const { cand: c, label, date, plan } = sel;
  const s = c.star;
  const p = precision(c.leftDate, c.sigmaDays);
  const r = sel.result?.kind === "match" ? sel.result : null;
  const extra: string[] = [];
  const note = seeingNote(c);
  if (note) extra.push(note);
  if (r?.tier === "binocular" && c === r.best) extra.push("There is no naked-eye star at this distance, so this is the brightest one there is.");

  const used = new Set(moments.filter((m) => m.id !== sel!.momentId).map((m) => m.starId));
  const alts = r ? [r.best, ...r.alternatives].filter((a) => a.star.id !== c.star.id && !used.has(a.star.id)).slice(0, 3) : [];
  const saved = sel.momentId != null;
  const T = (d: Date | null) => (d ? fmtTime(d, tz()) : "—");

  resultEl.hidden = false;
  resultEl.innerHTML = `
    <p class="eyebrow">${esc(label)} · ${esc(fmtDate(date))}</p>
    <p class="story">${esc(matchStory(c, label))}</p>
    <div class="star-head"><h2 class="star-name">${esc(c.name)}</h2>${c.designation && c.designation !== c.name ? `<span class="desig">${esc(c.designation)}</span>` : ""}</div>
    <dl class="log">
      <div><dt>Light left</dt><dd>${esc(cap(p.when.replace(/^(around|in) /, "")))}<small>${esc(p.range)}, ${esc(p.margin)}</small></dd></div>
      <div><dt>${c.onTheDay ? "On the day" : c.gapDays > 0 ? "After" : "Before"}</dt><dd>${c.onTheDay ? "Within the margin" : `${Math.round(Math.abs(c.gapDays)).toLocaleString("en-IN")} days`}<small>${c.onTheDay ? "the date sits inside the uncertainty" : `${c.gapDays > 0 ? "after" : "before"} ${esc(fmtDateShort(date))}`}</small></dd></div>
      <div><dt>Distance</dt><dd>${c.ly.toFixed(3)} ± ${c.lyErr < 0.01 ? c.lyErr.toFixed(4) : c.lyErr.toFixed(3)} ly<small>${s.src === "G" ? "Gaia DR3 parallax" : s.src === "H" ? "Hipparcos parallax, 2007" : s.src === "L" ? "Akeson et al. 2021" : "catalogue distance, estimated error"}</small></dd></div>
      <div><dt>Magnitude</dt><dd>${s.mag.toFixed(2)}</dd></div>
      ${s.spect ? `<div><dt>Type</dt><dd>${esc(s.spect)}</dd></div>` : ""}
      <div><dt>Constellation</dt><dd>${esc(constellationName(s.con))}</dd></div>
    </dl>
    <p class="fine">${esc(precisionNote(c))}</p>
    <p class="note">It works both ways. The light that left Earth ${esc(p.when)} is reaching ${esc(c.name)} now.</p>
    <p class="fine"><button type="button" class="link" id="toEcho">See Earth from ${esc(c.name)}</button></p>
    ${extra.map((e) => `<p class="note">${esc(e)}</p>`).join("")}
    ${plan ? `
    <div class="look">
      <h3 class="sub">Where to look tonight</h3>
      <p class="look-main">${esc(plan.headline)}</p>
      ${plan.notes.length ? `<ul class="look-notes">${plan.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
      <dl class="log compact">
        <div><dt>Now</dt><dd>${plan.up ? `${Math.round(plan.az)}° azimuth, ${Math.round(plan.alt)}° up` : "below the horizon"}</dd></div>
        ${plan.circumpolar ? `<div><dt>Rises</dt><dd>never sets from here</dd></div>` : plan.neverRises ? "" : `
        <div><dt>Rises</dt><dd>${T(plan.rise)}</dd></div>
        <div><dt>Highest</dt><dd>${T(plan.transit)} <small>${Math.round(plan.transitAlt)}° above the horizon</small></dd></div>
        <div><dt>Sets</dt><dd>${T(plan.set)}</dd></div>`}
      </dl>
      ${plan.window ? `<button type="button" class="link" id="showBest">Show the sky at ${T(plan.window.best)}</button>` : ""}
    </div>` : ""}
    ${alts.length ? `
    <div class="alts">
      <h3 class="sub">Other stars at this distance</h3>
      <ul>${alts.map((a) => {
        const ap = precision(a.leftDate, a.sigmaDays);
        const rel = a.onTheDay ? "on the day, within the margin" : `${Math.round(Math.abs(a.gapDays))} days ${a.gapDays > 0 ? "after" : "before"}`;
        return `<li><button type="button" class="alt" data-id="${a.star.id}">
          <span class="alt-name">${esc(a.name)}</span>${a.closest ? `<span class="alt-tag">Closest to the day</span>` : `<span></span>`}
          <span class="alt-meta">left ${esc(ap.when.replace(/^(around|in) /, ""))} · ${esc(rel)} · mag ${a.star.mag.toFixed(1)}</span>
        </button></li>`;
      }).join("")}</ul>
    </div>` : ""}
    <div class="actions">
      ${saved ? `<button type="button" class="btn quiet" id="removeBtn">Remove moment</button>` : `<button type="button" class="btn primary" id="saveBtn">Save this moment</button>`}
      <button type="button" class="btn quiet" id="shareBtn">Download share card</button>
    </div>
    <p class="saved-note" id="savedNote" role="status"></p>`;

  $("toEcho")?.addEventListener("click", () => { setMode("echo"); chooseEcho(s); setView("star"); });
  $("showBest")?.addEventListener("click", () => {
    if (!sel?.plan?.window) return;
    live = false;
    simTime = sel.plan.window.best;
    timeNotice = `best for ${sel.cand.name}`;
    updateTimebar();
    aimAt(sel.cand.star);
  });
  resultEl.querySelectorAll<HTMLButtonElement>(".alt").forEach((b) =>
    b.addEventListener("click", () => {
      const a = r && [r.best, ...r.alternatives, ...r.all].find((x) => x.star.id === Number(b.dataset.id));
      if (a && sel) select({ ...sel, cand: a, plan: null });
    }),
  );
  $("saveBtn")?.addEventListener("click", saveCurrent);
  $("removeBtn")?.addEventListener("click", () => {
    if (!sel?.momentId) return;
    const removed = moments.find((m) => m.id === sel!.momentId);
    moments = moments.filter((m) => m.id !== sel!.momentId);
    persistMoments();
    sel = { ...sel, momentId: null };
    renderResult();
    renderMoments();
    $("savedNote").textContent = removed ? `Removed “${removed.label}”.` : "";
  });
  $("shareBtn")?.addEventListener("click", shareCurrent);
}

function saveCurrent() {
  if (!sel) return;
  if (moments.some((m) => m.starId === sel!.cand.star.id)) {
    $("savedNote").textContent = `${sel.cand.name} already belongs to another moment. Pick another star above.`;
    return;
  }
  const m: Moment = { id: newId(), label: sel.label, date: sel.dateStr, starId: sel.cand.star.id, createdAt: new Date().toISOString() };
  moments.push(m);
  const ok = persistMoments();
  sel = { ...sel, momentId: m.id };
  renderResult();
  renderMoments();
  $("savedNote").textContent = ok
    ? moments.length > 1 ? `Saved. ${moments.length} moments now joined in the sky.` : "Saved on this device."
    : "Saved for now, but this browser won’t keep it. Use Export to keep a copy.";
}

async function shareCurrent() {
  if (!sel) return;
  const note = $("savedNote");
  note.textContent = "Drawing the card…";
  try {
    const when = sel.plan?.window?.best ?? currentTime();
    const blob = await makeCard({ candidate: sel.cand, label: sel.label, date: sel.date, when, place, stars, lines: sky.figures, milkyWay });
    download(blob, `the-old-light-${sel.cand.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`);
    note.textContent = "Card downloaded.";
  } catch {
    note.textContent = "Couldn’t draw the card in this browser.";
  }
}

// ── moments ────────────────────────────────────────────────
function persistMoments() {
  return saveMoments(moments);
}

function renderMoments() {
  const list = $("momentList");
  const sorted = [...moments].sort((a, b) => a.date.localeCompare(b.date));
  $("momentsEmpty").hidden = sorted.length > 0;
  list.innerHTML = sorted
    .map((m) => {
      const s = starsById.get(m.starId);
      const d = parseDate(m.date);
      return `<li><button type="button" class="moment${sel?.momentId === m.id ? " active" : ""}" data-id="${esc(m.id)}">
        <span class="m-label">${esc(m.label)}</span>
        <span class="m-star">${esc(s ? displayName(s) : "unknown star")}</span>
        <span class="m-date">${d ? esc(fmtDate(d)) : esc(m.date)}</span>
      </button></li>`;
    })
    .join("");
  list.querySelectorAll<HTMLButtonElement>(".moment").forEach((b) =>
    b.addEventListener("click", () => {
      const m = moments.find((x) => x.id === b.dataset.id);
      const s = m && starsById.get(m.starId);
      const d = m && parseDate(m.date);
      if (!m || !s || !d) return;
      select({ label: m.label, dateStr: m.date, date: d, cand: candidateFor(s, d, realNow(), place), result: null, momentId: m.id, plan: null });
      renderMoments();
    }),
  );
}

$("exportBtn").addEventListener("click", () => exportMoments(moments));
$("importLabel").addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("importFile").click(); }
});
$<HTMLInputElement>("importFile").addEventListener("change", async (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = "";
  if (!f) return;
  try {
    const incoming = await importMoments(f);
    const usedStars = new Set(moments.map((m) => m.starId));
    const fresh = incoming.filter((m) => starsById.has(m.starId) && !usedStars.has(m.starId) && !moments.some((x) => x.date === m.date && x.label === m.label));
    moments.push(...fresh);
    persistMoments();
    renderMoments();
    $("momentsEmpty").hidden = moments.length > 0;
    $("momentsEmpty").textContent = "";
    alertQuiet(`Imported ${fresh.length} moment${fresh.length === 1 ? "" : "s"}${incoming.length > fresh.length ? ` (${incoming.length - fresh.length} skipped as duplicates)` : ""}.`);
  } catch {
    alertQuiet("That file isn’t an export from The Old Light.");
  }
});
function alertQuiet(msg: string) {
  const p = document.createElement("p");
  p.className = "fine";
  p.setAttribute("role", "status");
  p.textContent = msg;
  $("momentsBlock").append(p);
  setTimeout(() => p.remove(), 6000);
}

// ── time scrubber ──────────────────────────────────────────
interface Night { start: Date; end: Date; marks: { t: Date; label: string; star?: boolean }[] }
let night: Night | null = null;
const scrub = $<HTMLInputElement>("scrub");

function computeNight(now: Date): Night {
  const obs = new A.Observer(place.lat, place.lon, 0);
  const sunAlt = (() => {
    const eq = A.Equator(A.Body.Sun, now, obs, true, true);
    return A.Horizon(now, obs, eq.ra, eq.dec, "normal").altitude;
  })();
  let sunset: Date | null, sunrise: Date | null;
  if (sunAlt > -0.83) {
    sunset = A.SearchRiseSet(A.Body.Sun, obs, -1, now, 1)?.date ?? null;
    sunrise = sunset ? A.SearchRiseSet(A.Body.Sun, obs, +1, sunset, 1)?.date ?? null : null;
  } else {
    sunset = A.SearchRiseSet(A.Body.Sun, obs, -1, now, -1)?.date ?? null;
    sunrise = A.SearchRiseSet(A.Body.Sun, obs, +1, now, 1)?.date ?? null;
  }
  if (!sunset || !sunrise) {
    return { start: new Date(now.getTime() - 3600e3), end: new Date(now.getTime() + 15 * 3600e3), marks: [] };
  }
  const start = new Date(Math.min(now.getTime(), sunset.getTime() - 3600e3));
  const end = new Date(sunrise.getTime() + 3600e3);
  const marks: Night["marks"] = [{ t: sunset, label: "sunset" }, { t: sunrise, label: "sunrise" }];
  const dusk = A.SearchAltitude(A.Body.Sun, obs, -1, sunset, 1, -12);
  const dawn = A.SearchAltitude(A.Body.Sun, obs, +1, sunset, 1, -12);
  if (dusk && dusk.date < sunrise) marks.push({ t: dusk.date, label: "dark" });
  if (dawn && dawn.date < sunrise) marks.push({ t: dawn.date, label: "dawn" });
  return { start, end, marks };
}

function rebuildTimebar() {
  night = computeNight(realNow());
  const ticks = $("ticks");
  const span = night.end.getTime() - night.start.getTime();
  const pos = (t: Date) => ((t.getTime() - night!.start.getTime()) / span) * 100;
  const marks = [...night.marks];
  if (sel?.plan) {
    const nm = sel.cand.name;
    if (sel.plan.rise) marks.push({ t: sel.plan.rise, label: `${nm} rises`, star: true });
    if (sel.plan.set) marks.push({ t: sel.plan.set, label: `${nm} sets`, star: true });
  }
  const dark = night.marks.find((m) => m.label === "dark"), dawn = night.marks.find((m) => m.label === "dawn");
  ticks.innerHTML =
    (dark && dawn ? `<div class="night-band" style="left:${pos(dark.t)}%;width:${pos(dawn.t) - pos(dark.t)}%"></div>` : "") +
    marks
      .filter((m) => m.t >= night!.start && m.t <= night!.end)
      .map((m) => `<div class="tick${m.star ? " star" : ""}" style="left:${pos(m.t).toFixed(2)}%" title="${esc(m.label)} ${fmtTime(m.t, tz())}">${m.star || m.label === "sunset" || m.label === "sunrise" ? `<span>${m.star ? esc(m.label) : esc(fmtTime(m.t, tz()))}</span>` : ""}</div>`)
      .join("");
  updateTimebar();
}

function updateTimebar() {
  if (!night) return;
  const t = currentTime();
  if (live && t > night.end) rebuildTimebar();
  const span = night.end.getTime() - night.start.getTime();
  const v = Math.max(0, Math.min(1000, ((t.getTime() - night.start.getTime()) / span) * 1000));
  if (document.activeElement !== scrub) scrub.value = String(Math.round(v));
  const day = t.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: tz() });
  $("timeLabel").textContent = live ? `Now · ${fmtTime(t, tz())}` : `${day} · ${fmtTime(t, tz())}${timeNotice ? ` · ${timeNotice}` : ""}`;
  scrub.setAttribute("aria-valuetext", `${fmtTime(t, tz())}`);
  $("nowBtn").hidden = live;
}

scrub.addEventListener("input", () => {
  if (!night) return;
  const span = night.end.getTime() - night.start.getTime();
  simTime = new Date(night.start.getTime() + (Number(scrub.value) / 1000) * span);
  live = false;
  timeNotice = "";
  updateTimebar();
});
$("nowBtn").addEventListener("click", () => {
  live = true;
  timeNotice = "";
  updateTimebar();
});
setInterval(() => { updateTimebar(); updateHud(); }, 1000);

// ── HUD & sky note ─────────────────────────────────────────
let visibleCount = 0;
let lastCount = 0;
function countVisible() {
  const c = sky.conditions;
  if (!c || !stars.length) return;
  let n = 0;
  for (const s of stars) {
    if (s.mag > c.nelm + 0.5) break; // stars are sorted brightest first
    const d = mulMV(c.eqjToEnu, radecToVec(s.ra, s.dec));
    const { az, alt } = azAltFromDir(d);
    if (alt < Math.max(skyline(az), 1)) continue;
    if (extinguished(s.mag, alt, c.sky.k) <= c.nelm - 0.1) n++;
  }
  visibleCount = n;
}
sky.onFrame = (_v, c) => {
  const t = performance.now();
  if (t - lastCount > 1500) {
    lastCount = t;
    countVisible();
    updateHud();
    updateSkyNote();
  }
  if (pointer.active && pointTarget()) updateGuide();
  void c;
};

function updateHud() {
  $("hudPlace").hidden = viewKind !== "earth";
  document.querySelector<HTMLElement>(".hud-sep")!.hidden = viewKind !== "earth";
  if (viewKind === "star" && vantage) {
    $("hudSky").textContent = `the sky from ${vantage.name}, ${vantage.from.ly!.toFixed(1)} light-years from home`;
    return;
  }
  if (viewKind === "bubble") { $("hudSky").textContent = "Earth’s light, to scale"; return; }
  $("hudPlace").textContent = place.name ?? "Your location";
  const c = sky.conditions;
  const sunAlt = c?.sunAlt ?? 0;
  const phase = sunAlt > 0 ? "daylight" : sunAlt > -6 ? "twilight" : sunAlt > -12 ? "deepening twilight" : sunAlt > -18 ? "nearly dark" : "night";
  $("hudSky").textContent = `${SKIES[settings.sky].label.toLowerCase()} sky, ${phase} · ${visibleCount.toLocaleString("en-IN")} star${visibleCount === 1 ? "" : "s"} visible`;
}

function updateSkyNote() {
  const k = settings.sky;
  const notes: Record<SkyKind, string> = {
    city: "Most Indian cities show only a few dozen stars: streetlight and haze wash out everything fainter than about magnitude 3.5. This view is what you’ll really see from a rooftop.",
    suburb: "On the edge of a town you can pick out the main constellation shapes, a few hundred stars in all.",
    village: "Away from towns the sky fills in: over a thousand stars, and a hint of the Milky Way on moonless nights.",
    dark: "A truly dark site, like Hanle in Ladakh: a few thousand stars and the Milky Way casting faint detail.",
  };
  $("skyNote").textContent = `${notes[k]} Right now: ${visibleCount.toLocaleString("en-IN")} stars above the horizon are bright enough to see.`;
}

// ── settings controls ──────────────────────────────────────
const seg = $("skySeg");
(Object.keys(SKIES) as SkyKind[]).forEach((k) => {
  const b = document.createElement("button");
  b.type = "button";
  b.setAttribute("role", "radio");
  b.dataset.k = k;
  b.textContent = SKIES[k].label;
  b.title = SKIES[k].bortle;
  b.addEventListener("click", () => setSky(k));
  b.addEventListener("keydown", (e) => {
    const keys = Object.keys(SKIES) as SkyKind[];
    const i = keys.indexOf(settings.sky);
    if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); setSky(keys[(i + 1) % 4], true); }
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); setSky(keys[(i + 3) % 4], true); }
  });
  seg.append(b);
});
function setSky(k: SkyKind, focus = false, persist = true) {
  settings.sky = k;
  if (persist) persistSettings();
  seg.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
    const on = b.dataset.k === k;
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  });
  lastCount = 0;
  if (sel) { sel.plan = planLook(sel.cand.star, realNow(), place, settings.sky, tz()); renderResult(); rebuildTimebar(); }
}
setSky(settings.sky, false, false);

const bindToggle = (id: string, key: "lines" | "labels" | "red", after?: () => void) => {
  const el = $<HTMLInputElement>(id);
  el.checked = settings[key];
  el.addEventListener("change", () => {
    settings[key] = el.checked;
    persistSettings();
    after?.();
  });
};
bindToggle("tLines", "lines");
bindToggle("tLabels", "labels");
bindToggle("tRed", "red", applyRed);
function applyRed() {
  document.documentElement.classList.toggle("red", settings.red);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", settings.red ? "#0a0101" : "#0b0e13");
}
applyRed();

const zoomBy = (f: number) => (viewKind === "bubble" ? bubble.zoom(f) : sky.zoom(f));
$("zoomIn").addEventListener("click", () => zoomBy(0.8));
$("zoomOut").addEventListener("click", () => zoomBy(1.25));

// ── location ───────────────────────────────────────────────
function setPlace(p: PlaceTz) {
  place = p;
  settings.place = p;
  persistSettings();
  renderLoc();
  rebuildTimebar();
  lastCount = 0;
  if (sel) select({ ...sel, cand: sel.momentId ? candidateFor(sel.cand.star, sel.date, realNow(), place) : sel.cand, plan: null }, false);
  if (echo) renderEcho();
}
function renderLoc() {
  const lat = `${Math.abs(place.lat).toFixed(2)}° ${place.lat >= 0 ? "N" : "S"}`;
  const lon = `${Math.abs(place.lon).toFixed(2)}° ${place.lon >= 0 ? "E" : "W"}`;
  $("locNow").textContent = `${place.name ?? "Your location"}${place.region ? `, ${place.region}` : ""} · ${lat}, ${lon}`;
  updateHud();
}
renderLoc();

/** A text box with a keyboard-friendly list of matches under it. */
function combo<T>(input: HTMLInputElement, list: HTMLUListElement, search: (q: string) => T[], row: (t: T) => string, choose: (t: T) => void) {
  let results: T[] = [];
  let active = -1;
  const mark = () => {
    list.querySelectorAll("li").forEach((li, i) => li.setAttribute("aria-selected", String(i === active)));
    input.setAttribute("aria-activedescendant", active >= 0 ? `${list.id}-${active}` : "");
  };
  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); };
  const pick = (i: number) => {
    const t = results[i];
    if (!t) return;
    input.value = "";
    close();
    choose(t);
  };
  input.addEventListener("input", () => {
    results = search(input.value);
    active = results.length ? 0 : -1;
    list.innerHTML = results.map((t, i) => `<li role="option" id="${list.id}-${i}" data-i="${i}">${row(t)}</li>`).join("");
    list.hidden = !results.length;
    input.setAttribute("aria-expanded", String(!!results.length));
    mark();
  });
  input.addEventListener("keydown", (e) => {
    if (list.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      mark();
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(active);
    } else if (e.key === "Escape") close();
  });
  input.addEventListener("blur", close);
  list.addEventListener("pointerdown", (e) => {
    const li = (e.target as HTMLElement).closest("li");
    if (li) { e.preventDefault(); pick(Number(li.dataset.i)); }
  });
}

const cityIn = $<HTMLInputElement>("citySearch");
combo<City>(cityIn, $<HTMLUListElement>("cityList"), searchCities, (c) => `${esc(c[0])} <small>${esc(c[1])}</small>`, (c) => {
  setPlace(cityPlace(c));
  $("geoMsg").textContent = "";
});

$("geoBtn").addEventListener("click", () => {
  const msg = $("geoMsg");
  if (!("geolocation" in navigator)) { msg.textContent = "This browser can’t share its location. Search for a city instead."; return; }
  msg.textContent = "Finding you…";
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      // Name it after the nearest bundled city, if one is close.
      let near: City | null = null, nd = Infinity;
      for (const c of CITIES) {
        const d = Math.hypot(c[2] - latitude, (c[3] - longitude) * Math.cos((latitude * Math.PI) / 180));
        if (d < nd) { nd = d; near = c; }
      }
      const name = near && nd < 0.5 ? `Near ${near[0]}` : "Your location";
      setPlace({ name, region: near && nd < 0.5 ? near[1] : undefined, lat: latitude, lon: longitude, tz: browserTz });
      msg.textContent = "Location set. It stays on this device.";
    },
    () => { msg.textContent = "Location wasn’t shared. Search for a city instead."; },
    { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 },
  );
});
$("hudPlace").addEventListener("click", () => {
  if (isMobile()) setSheet("full");
  else showPanel(true);
  $("locBlock").scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  setTimeout(() => cityIn.focus(), 300);
});

// ── panel / sheet ──────────────────────────────────────────
const app = $("app");
function showPanel(on: boolean) {
  app.classList.toggle("panel-hidden", !on);
  $("panelOpen").hidden = on;
}
$("panelClose").addEventListener("click", () => { showPanel(false); $("panelOpen").focus(); });
$("panelOpen").addEventListener("click", () => { showPanel(true); $("panelClose").focus(); });
if (params.get("panel") === "0") showPanel(false);

const SHEETS = ["closed", "peek", "half", "full"] as const;
type Sheet = (typeof SHEETS)[number];
function setSheet(s: Sheet) {
  app.dataset.sheet = s;
  $("sheetToggle").setAttribute("aria-label", s === "full" ? "Shrink panel" : "Expand panel");
}
if (params.get("panel") === "0") setSheet("closed");
$("sheetToggle").addEventListener("click", () => {
  const cur = app.dataset.sheet as Sheet;
  setSheet(cur === "full" ? "peek" : SHEETS[SHEETS.indexOf(cur) + 1]);
});
// Drag the sheet by its handle.
(() => {
  const handle = document.querySelector<HTMLElement>(".sheet-handle")!;
  let y0 = 0, h0 = 0, moved = 0;
  handle.addEventListener("pointerdown", (e) => {
    if (!isMobile()) return;
    handle.setPointerCapture(e.pointerId);
    y0 = e.clientY;
    h0 = $("panel").getBoundingClientRect().height;
    moved = 0;
    app.classList.add("dragging");
  });
  handle.addEventListener("pointermove", (e) => {
    if (!app.classList.contains("dragging")) return;
    moved = Math.abs(e.clientY - y0);
    const h = Math.max(30, Math.min(window.innerHeight - 56, h0 + (y0 - e.clientY)));
    app.style.setProperty("--sheet-h", `${h}px`);
  });
  const end = () => {
    if (!app.classList.contains("dragging")) return;
    app.classList.remove("dragging");
    const h = $("panel").getBoundingClientRect().height;
    app.style.removeProperty("--sheet-h");
    if (moved < 5) return;
    const vh = window.innerHeight;
    setSheet(h < 80 ? "closed" : h < vh * 0.33 ? "peek" : h < vh * 0.72 ? "half" : "full");
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
})();

// ── phone pointing ─────────────────────────────────────────
const pointer = new Pointer();
if (pointingSupported()) $("pointBtn").hidden = false;
const pointTarget = () => (mode === "echo" ? echo && { star: echo.star, name: echo.name } : sel && { star: sel.cand.star, name: sel.cand.name });
$("pointBtn").addEventListener("click", async () => {
  const res = await pointer.start();
  if (res !== "ok") {
    $("pointBtn").textContent = res === "denied" ? "Motion access was declined" : "This phone has no compass";
    return;
  }
  setView("earth");
  live = true;
  timeNotice = "";
  sky.orientationCamera = () => pointer.camera(sky.camera.fov);
  $("guide").hidden = false;
  setSheet("closed");
  $("guideText").textContent = pointTarget() ? "Hold the phone up toward the sky." : "Hold the phone up toward the sky. Find a star first to get a guide arrow.";
});
$("guideExit").addEventListener("click", () => {
  pointer.stop();
  sky.orientationCamera = null;
  $("guide").hidden = true;
  setSheet("half");
});
function updateGuide() {
  const c = sky.conditions;
  const target = pointTarget();
  if (!c || !target) return;
  const d = apparent(c, radecToVec(target.star.ra, target.star.dec));
  const { az, alt } = azAltFromDir(d);
  const arrow = $("guideArrow");
  if (alt < 0) {
    $("guideText").textContent = `${target.name} is below the horizon right now.`;
    arrow.style.display = "none";
    return;
  }
  const g = guidance(sky.camera, az, alt);
  $("guideText").textContent = g.onTarget ? `${target.name}: ${g.text}` : g.text;
  arrow.style.display = "";
  arrow.classList.toggle("on-target", g.onTarget);
  // The chevron points right at 0°; rotate it toward the star and push it out from the centre.
  arrow.style.transform = g.onTarget ? "" : `rotate(${g.angle}deg) translateX(90px)`;
}

// ── Earth's echo ───────────────────────────────────────────
const bubble = new BubbleView($<HTMLCanvasElement>("bubble"), () => {
  const now = realNow();
  const radio = new Date(Date.UTC(1920, 10, 2));
  return {
    shell: { ly: shellLy(now), label: yearPicked == null && echo && onMap(echo) ? `our light from ${bare(echo.when)}` : `our light from ${shellYear()}` },
    radio: { ly: shellRadius(radio, now), label: "first scheduled radio, 1920" },
    selected: echo?.star ?? null,
    red: settings.red,
    bottomInset: isMobile() ? $("panel").getBoundingClientRect().height + 122 : 122,
    topInset: isMobile() ? 108 : 60,
  };
});
bubble.onPick = (s) => chooseEcho(s, false);

/** null while the shell follows the chosen star */
let yearPicked: number | null = null;
const MAP_LY = 200;
const onMap = (e: Echo | null) => !!e && !e.vague && e.ly <= MAP_LY;
const shellYear = () => yearPicked ?? (onMap(echo) ? echo!.leftDate.getUTCFullYear() : 1969);
const midYear = (y: number) => new Date(Date.UTC(y, 6, 1));
const shellLy = (now: Date) => (yearPicked == null && onMap(echo) ? echo!.ly : Math.max(0, shellRadius(midYear(shellYear()), now)));

function updateYearbar() {
  const y = shellYear(), now = realNow(), input = $<HTMLInputElement>("yearScrub");
  input.min = String(now.getUTCFullYear() - MAP_LY);
  input.max = String(now.getUTCFullYear() - 1);
  input.value = String(y);
  const ly = shellLy(now);
  const n = bubble.reached(ly);
  $("yearLabel").textContent = `${y} · ${ly.toFixed(ly < 10 ? 1 : 0)} light-years out`;
  const ev = events.filter((e) => e.year === y);
  const first = (yearPicked == null && echo?.main?.event.year === y ? echo.main.event : null) ?? ev.find((e) => e.india) ?? ev[0];
  $("yearNote").textContent = `${echo && echo.ly > MAP_LY ? `${echo.name} is far beyond this map. ` : ""}${first ? `${first.title}. ` : ""}${n ? `${n.toLocaleString("en-IN")} star${n === 1 ? "" : "s"} you could see without a telescope ${n === 1 ? "has" : "have"} had this light.` : "This light has not reached another star yet."}`;
  const reset = $("yearReset");
  reset.hidden = yearPicked == null || !onMap(echo);
  if (echo) reset.textContent = `Back to ${echo.name}`;
}
function setYear(y: number) {
  if (!Number.isFinite(y)) return;
  const max = realNow().getUTCFullYear();
  yearPicked = Math.max(max - MAP_LY, Math.min(max - 1, Math.round(y)));
  updateYearbar();
}
$("yearScrub").addEventListener("input", (e) => setYear(Number((e.target as HTMLInputElement).value)));
$("yearReset").addEventListener("click", () => { yearPicked = null; bubble.fit(); updateYearbar(); });

const TRY = ["Rigil Kentaurus", "Sirius", "Vega", "Arcturus", "Aldebaran", "Regulus"];
const echoEl = $("echo");

function setMode(next: typeof mode) {
  mode = next;
  for (const [tab, pane, on] of [["tabStars", "paneStars", next === "stars"], ["tabEcho", "paneEcho", next === "echo"]] as const) {
    $(tab).setAttribute("aria-selected", String(on));
    $(tab).tabIndex = on ? 0 : -1;
    $(pane).hidden = !on;
  }
  $("views").hidden = next !== "echo";
  $("pickChip").hidden = true;
  setView("earth");
  if (next === "stars") inspected = null;
  else if (!echo) {
    const s = inspected ?? sel?.cand.star;
    if (s?.ly != null) chooseEcho(s, false);
  }
  $("panelBody").scrollTo({ top: 0 });
}
$("tabStars").addEventListener("click", () => setMode("stars"));
$("tabEcho").addEventListener("click", () => setMode("echo"));
document.querySelector(".tabs")!.addEventListener("keydown", (e) => {
  const k = (e as KeyboardEvent).key;
  if (k !== "ArrowLeft" && k !== "ArrowRight") return;
  e.preventDefault();
  setMode(mode === "echo" ? "stars" : "echo");
  $(mode === "echo" ? "tabEcho" : "tabStars").focus();
});
$("pickChip").addEventListener("click", () => {
  const s = inspected;
  if (!s) return;
  setMode("echo");
  chooseEcho(s, false);
  setView("star");
});

let earthCamera = { ...sky.camera };
function setView(v: ViewKind) {
  if (v === "star" && !vantage) return;
  if (pointer.active && v !== "earth") $("guideExit").click();
  if (viewKind === "earth" && v !== "earth") earthCamera = { ...sky.camera };
  const was = viewKind;
  viewKind = v;
  // On a phone, give the picture the room.
  if (isMobile() && v !== "earth") setSheet("peek");
  if (v === "star") faceSun();
  else if (v === "earth" && was !== "earth") {
    sky.setVantage(null);
    sky.camera = { ...earthCamera };
    if (echo && mode === "echo") requestAnimationFrame(() => requestAnimationFrame(() => echo && viewKind === "earth" && aimAt(echo.star)));
  }
  bubble.setActive(v === "bubble");
  $("timebar").hidden = v !== "earth";
  $("yearbar").hidden = v !== "bubble";
  if (v === "bubble") { bubble.fit(); if (echo) bubble.face(echo.star); updateYearbar(); }
  document.querySelectorAll<HTMLButtonElement>("#views button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
  updateHud();
}
document.querySelectorAll<HTMLButtonElement>("#views button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view as ViewKind)));

/** Turn to the Sun in the star's sky, above the sheet on a phone, easing in from a wide view. */
function faceSun() {
  if (!vantage) return;
  const { alt } = azAltFromDir(vantage.sun.dir);
  const fov = isMobile() ? 80 : 66;
  let off = 0;
  if (isMobile()) {
    const top = 90, bottom = window.innerHeight - 138; // the sheet is on its way to "peek"
    const px = sky.view({ ...sky.camera, fov }).pxPerDeg;
    off = (sky.size.h / 2 - (top + bottom) / 2) / px;
  }
  sky.lookFrom(vantage, vantage.sun.dir, fov * 1.7);
  sky.flyTo({ alt: alt - off, fov }, 1600);
}

function chooseEcho(s: Star, fly = true) {
  const e = echoOf(s, realNow(), events);
  if (!e) return;
  echo = e;
  vantage = buildVantage(s, stars, lineCorners);
  vantagePick = null;
  yearPicked = null;
  renderEcho();
  $("viewStar").textContent = `From ${e.name.length > 16 ? "the star" : e.name}`;
  if (viewKind === "star") faceSun();
  else if (viewKind === "bubble") { bubble.fit(); bubble.face(s); updateYearbar(); }
  else if (fly) requestAnimationFrame(() => viewKind === "earth" && aimAt(s));
  if (isMobile() && viewKind === "earth") setSheet("half");
  $("panelBody").scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
}

const eventCard = (a: Arrival, small = false) => `
  <article class="event${small ? " small" : ""}">
    <p class="when"><span>${esc(a.event.when)}</span><b>${esc(a.text)}</b></p>
    <h3>${esc(a.event.title)}</h3>
    ${small ? "" : `<p class="what">${esc(a.event.text)}</p>`}
  </article>`;

const deg = (x: number) => `${Math.round(Math.abs(x))}° ${x >= 0 ? "north" : "south"}`;

function facing(lat: number, over: number, name: string) {
  const here = place.name?.replace(/^Near /, "") ?? "Your location";
  const above = `${name} stands straight above latitude ${deg(over)}.`;
  if (Math.abs(lat - over) >= 90) return `${above} ${here} never turns into its view.`;
  if (Math.abs(lat + over) >= 90) return `${above} ${here} never leaves its view.`;
  return `${above} ${here} turns into its view once a day.`;
}

function renderEcho() {
  ($("viewStar") as HTMLButtonElement).disabled = !echo;
  $("echoIntro").hidden = !!echo;
  if (!echo) {
    const rows = TRY.map((n) => stars.find((s) => s.name === n)).filter((s): s is Star => !!s);
    echoEl.innerHTML = `
      <h3 class="sub">Some to start with</h3>
      <div class="alts" style="margin-top:0;padding-top:0;border:0"><ul>${rows.map((s) => {
        const e = echoOf(s, realNow(), events)!;
        return `<li><button type="button" class="alt" data-id="${s.id}"><span class="alt-name">${esc(e.name)}</span><span></span><span class="alt-meta">${s.ly!.toFixed(1)} ly · our light from ${esc(bare(e.when))}</span></button></li>`;
      }).join("")}</ul></div>`;
    echoEl.querySelectorAll<HTMLButtonElement>(".alt").forEach((b) => b.addEventListener("click", () => chooseEcho(starsById.get(Number(b.dataset.id))!)));
    return;
  }
  const e = echo, s = e.star, sun = sunFrom(s);
  const des = designation(s);
  const placed = !e.vague && e.sigmaDays <= 45; // is the date good enough to place Earth on its orbit?
  const orb = orbitView(s, placed ? e.leftDate : realNow());
  const path = (pts: [number, number][]) => "M" + pts.map(([x, y]) => `${x.toFixed(3)} ${(-y).toFixed(3)}`).join("L") + "Z";
  const coin = sun.coinKm < 10 ? sun.coinKm.toFixed(1) : Math.round(sun.coinKm).toLocaleString("en-IN");
  const sunLine = {
    easy: `It is an ordinary star there, magnitude ${sun.mag.toFixed(1)}, visible without a telescope.`,
    faint: `At magnitude ${sun.mag.toFixed(1)}, eyes like ours could just find it on a dark night.`,
    no: `At magnitude ${sun.mag.toFixed(1)}, it is too faint for eyes like ours. ${sun.mag < 9 ? "Binoculars would show it." : "It would take a telescope."}`,
  }[sun.visible];
  const mine = [...moments.map((m) => ({ label: m.label, date: parseDate(m.date) })), ...(sel && !sel.momentId ? [{ label: sel.label, date: sel.date }] : [])]
    .filter((m): m is { label: string; date: Date } => !!m.date)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  echoEl.innerHTML = `
    <div class="star-head" style="margin-top:0"><h2 class="star-name">${esc(e.name)}</h2>${des && des !== e.name ? `<span class="desig">${esc(des)}</span>` : ""}</div>
    <p class="story">${esc(echoStory(e))}</p>
    ${e.main ? eventCard(e.main) : `<p class="story-2">${e.vague ? "Its distance isn’t known well enough to name a year." : "Nothing on our short list of events falls near then."}</p>`}
    ${e.previous ? eventCard(e.previous, true) : ""}
    ${e.next ? eventCard(e.next, true) : ""}
    <div class="actions" style="margin-top:14px">
      <button type="button" class="btn primary" id="goStar">See the sky from ${esc(e.name)}</button>
      <button type="button" class="btn quiet" id="goBubble">See the light bubble</button>
    </div>
    ${mine.length && !e.vague ? `
    <div class="look">
      <h3 class="sub">Your moments, from there</h3>
      <ul class="arrivals">${mine.map((m) => `<li><span>${esc(m.label)}</span><span>${esc(arrivalAt(m.date, 0, e.leftDate, e.sigmaDays).text)}</span></li>`).join("")}</ul>
    </div>` : ""}
    <div class="look">
      <h3 class="sub">How it sees us</h3>
      <figure class="orbit-fig">
        <svg viewBox="-1.8 -1.8 3.6 3.6" role="img" aria-label="The orbits of Mercury, Venus, Earth and Mars around the Sun, as seen from ${esc(e.name)}">
          <circle class="frame" r="1.78" />
          ${orb.orbits.map((o) => `<path class="ring${o.name === "Earth" ? " home" : ""}" d="${path(o.pts)}" />`).join("")}
          <circle class="sun" r="0.07" />
          ${placed ? `<circle class="earth" cx="${orb.earth[0].toFixed(3)}" cy="${(-orb.earth[1]).toFixed(3)}" r="0.055" /><text x="${(orb.earth[0] + (orb.earth[0] > 0.6 ? -0.1 : 0.1)).toFixed(3)}" y="${(-orb.earth[1] - 0.1).toFixed(3)}" text-anchor="${orb.earth[0] > 0.6 ? "end" : "start"}">Earth</text>` : ""}
        </svg>
        <figcaption>${placed
          ? `The inner planets as they stood ${esc(e.when)}, seen through an impossibly sharp telescope. ${Math.round(orb.lit * 100)}% of Earth’s disc was in daylight from there.`
          : "The orbits of the inner planets, with Earth’s in amber. The date isn’t exact enough to say where along it Earth was."}</figcaption>
      </figure>
      <dl class="log compact">
        <div><dt>Light left</dt><dd>${esc(cap(bare(e.when)))}<small>${esc([e.range, e.margin].filter(Boolean).join(", "))}</small></dd></div>
        <div><dt>Distance</dt><dd>${e.ly < 200 ? e.ly.toFixed(2) : Math.round(e.ly).toLocaleString("en-IN")} ly<small>${e.measured ? "from a measured parallax" : "catalogue distance, estimated error"}</small></dd></div>
        <div><dt>Our Sun</dt><dd>In ${esc(constellationName(sun.con))}<small>${esc(sunLine)}</small></dd></div>
        <div><dt>Earth</dt><dd>${sun.sepArcsec < 0.1 ? sun.sepArcsec.toFixed(3) : sun.sepArcsec.toFixed(2)}″ from the Sun<small>at most: the width of a 25 mm coin seen from ${coin} km</small></dd></div>
      </dl>
      <p class="fine">${esc(facing(place.lat, sun.overLat, e.name))}</p>
      <p class="fine">In the sky from ${esc(e.name)}, stars near it have moved and the constellations bend. Only stars in our catalogue are drawn, so a few faint neighbours are missing${s.ly! > 200 ? ", and from this far out many are" : ""}.${vantage?.hasCompanion ? " Its companion star would be dazzling there; we leave it out." : ""}</p>
    </div>
    <div class="actions">
      <button type="button" class="btn quiet" id="echoShare">Download share card</button>
    </div>
    <p class="saved-note" id="echoNote" role="status"></p>`;
  $("goStar").addEventListener("click", () => setView("star"));
  $("goBubble").addEventListener("click", () => setView("bubble"));
  $("echoShare").addEventListener("click", async () => {
    const note = $("echoNote");
    if (!vantage) return;
    note.textContent = "Drawing the card…";
    try {
      download(await makeEchoCard({ echo: e, vantage, milkyWay }), `earth-from-${e.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`);
      note.textContent = "Card downloaded.";
    } catch {
      note.textContent = "Couldn’t draw the card in this browser.";
    }
  });
}

combo<Star>($<HTMLInputElement>("starSearch"), $<HTMLUListElement>("starList"), (q) => findStars(q), (s) => `${esc(displayName(s))} <small>${s.ly! < 100 ? s.ly!.toFixed(1) : Math.round(s.ly!).toLocaleString("en-IN")} ly, ${esc(constellationName(s.con))}</small>`, (s) => chooseEcho(s));

// ── offline ────────────────────────────────────────────────
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${BASE}sw.js`).catch(() => {});
  });
}

rebuildTimebar();
updateHud();
load().catch(() => {
  $("loading").textContent = "The star catalogue didn’t load. Check your connection and reload.";
});
