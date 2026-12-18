// Dev-only check of public/data/events.json. For each event, confirm that its
// Wikipedia article mentions the date. The app itself never calls this.
//   npm run check:events
import fs from "node:fs";

const { events } = JSON.parse(fs.readFileSync("public/data/events.json", "utf8"));
const M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// Where the linked article doesn't give the full date, an article that does.
const ALSO = {
  "1687-07-05": "Isaac Newton",
  "1853-04-16": "Central Railway zone",
  "1904-10-27": "New York City Subway",
  "1906-09-11": "Asiatic Registration Act",
  "1915-01-09": "Pravasi Bharatiya Divas",
  "1915-11-25": "History of general relativity",
  "1921-12-23": "People associated with Santiniketan",
  "1936-08-15": "Field hockey at the 1936 Summer Olympics",
  "1956-08-04": "Nuclear power in India",
  "1979-12-09": "Eradication of infectious diseases",
  "1572-11-11": "Tycho Brahe",
};
// Confirmed outside Wikipedia's wording (checked December 2026).
const ELSEWHERE = {
  "1054-07-04": "SN 1054 gives c. 4 July 1054",
  "1910-04-20": "perihelion, historylink.org/File/9429 and others",
  "1923-10": "Carnegie Science: plate H335H, 5–6 October 1923",
  "1935-01-11": "MacTutor, The Chandrasekhar-Eddington dispute",
  "1995-07-31": "Business Standard, The Quint, Microsoft Devices blog",
};
const titles = [...new Set([...events.map((e) => e[4]), ...Object.values(ALSO)])];
const pages = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function batch(ts) {
  const u = new URL("https://en.wikipedia.org/w/api.php");
  const q = { action: "query", prop: "revisions", rvprop: "content", rvslots: "main", redirects: "1", format: "json", formatversion: "2", titles: ts.join("|") };
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  let r;
  for (let tries = 0; ; tries++) {
    r = await fetch(u, { headers: { "User-Agent": "event-date-check/1.0" } });
    if (r.ok) break;
    if (r.status !== 429 || tries >= 3) throw new Error(`Wikipedia: HTTP ${r.status}`);
    await sleep(1000 * Math.min(30, Number(r.headers.get("retry-after")) || 5));
  }
  const res = (await r.json()).query;
  const alias = new Map([...(res.normalized ?? []), ...(res.redirects ?? [])].map((x) => [x.from, x.to]));
  const byTitle = new Map(res.pages.map((p) => [p.title, p.revisions?.[0].slots.main.content]));
  for (const t of ts) {
    let k = t;
    for (let i = 0; i < 4 && alias.has(k); i++) k = alias.get(k);
    if (byTitle.get(k)) pages.set(t, byTitle.get(k));
  }
}
// One request at a time, as Wikipedia asks. Articles are cached in data/raw.
const CACHE = "data/raw/wiki-cache.json";
if (fs.existsSync(CACHE)) for (const [k, v] of JSON.parse(fs.readFileSync(CACHE, "utf8"))) pages.set(k, v);
const todo = titles.filter((t) => !pages.has(t));
for (let i = 0; i < todo.length; i += 20) {
  if (i) await sleep(1000);
  await batch(todo.slice(i, i + 20));
  fs.writeFileSync(CACHE, JSON.stringify([...pages]));
}

let bad = 0;
let prev = "";
for (const [date, , title, text, wiki] of events) {
  const fail = (why) => { bad++; console.log(`✗ ${date}  ${title}  [${wiki}]: ${why}`); };
  if (date < prev && !prev.startsWith(date)) fail(`out of order after ${prev}`);
  prev = date;
  if (text.length > 125) console.log(`  long (${text.length}): ${title}`);
  const src = pages.get(wiki);
  if (!src) { fail("article not found"); continue; }
  const s = `${src}\n${pages.get(ALSO[date]) ?? ""}`.replace(/&nbsp;|\{\{nbsp\}\}/g, " ").replace(/\[\[|\]\]/g, "");
  const [y, m, d] = date.split("-").map(Number);
  const mon = m && M[m - 1];
  const pats = !m ? [new RegExp(`\\b${y}\\b`)]
    : !d ? [new RegExp(`${mon},? ${y}`), new RegExp(`\\|\\s*${y}\\s*\\|\\s*0?${m}\\b`)]
    : [new RegExp(`\\b${d}(st|nd|rd|th)?( ?[–-] ?\\d+)? ${mon}( ―[^|\\n]{0,12})?,? ${y}`), new RegExp(`${mon} (\\d+[–-])?${d}(st|nd|rd|th)?,? ${y}`), new RegExp(`\\b${y}\\s*\\|\\s*0?${m}\\s*\\|\\s*0?${d}\\b`), new RegExp(date)];
  if (!ELSEWHERE[date] && !pats.some((p) => p.test(s))) {
    const near = mon && s.match(new RegExp(`.{0,60}(${d ? `\\b${d} ${mon}|${mon} ${d}\\b|` : ""}${mon}[^.]{0,20}${y}).{0,60}`));
    fail(near ? `only: “${near[0]}”` : "date not found");
  }
}
const years = new Set(events.map((e) => +e[0].slice(0, 4)));
const gaps = [];
for (let y = 1880; y <= 2025; y++) if (!years.has(y)) gaps.push(y);
console.log(`${events.length} events (${events.filter((e) => e[0] >= "1880").length} since 1880, ${events.filter((e) => e[1]).length} Indian). ${bad} to check by hand. Years since 1880 without one: ${gaps.join(", ") || "none"}`);
