// Copy for results. Warm, specific, short; facts carry the emotion.
// Precision is stated exactly as far as the measurements allow, and no further.
import { DAY_MS, type Candidate, type MatchResult } from "./match";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = MONTHS.map((m) => m.slice(0, 3));
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const word = (n: number) => (n <= 12 ? WORDS[n] : String(n));

export const fmtDate = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
export const fmtDateShort = (d: Date) => `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** "3 days", "two weeks", "five months", "about a year and a half" */
export function duration(days: number): string {
  const d = Math.abs(days);
  if (d < 1.5) return "a day";
  if (d < 14) return `${Math.round(d)} days`;
  if (d < 7 * 8.5) { const w = Math.round(d / 7); return `${word(w)} weeks`; }
  const months = d / 30.44;
  if (months < 11.5) { const m = Math.round(months); return m === 1 ? "a month" : `${word(m)} months`; }
  const years = d / 365.25;
  if (years < 1.25) return "about a year";
  if (years < 1.75) return "about a year and a half";
  return `about ${word(Math.round(years))} years`;
}

export interface Precision {
  /** "around 2 December 2001", "in mid-December 2001", "in late 2001" */
  when: string;
  /** "give or take 3 days", "± 4 weeks" */
  margin: string;
  /** "26 Nov – 28 Dec 2001" or "2000–2003" */
  range: string;
  grain: "day" | "week" | "weeks" | "month" | "season" | "years";
}

/** Express a departure date to the precision the distance measurement supports. */
export function precision(left: Date, sigmaDays: number): Precision {
  const from = new Date(left.getTime() - sigmaDays * DAY_MS), to = new Date(left.getTime() + sigmaDays * DAY_MS);
  const range = sigmaDays <= 150
    ? `${fmtDateShort(from)} – ${fmtDateShort(to)}`
    : `${from.getUTCFullYear()}–${to.getUTCFullYear()}`;
  const m = MONTHS[left.getUTCMonth()], y = left.getUTCFullYear(), day = left.getUTCDate();
  if (sigmaDays <= 3.5) return { when: `around ${fmtDate(left)}`, margin: `give or take ${Math.max(1, Math.round(sigmaDays))} day${Math.round(sigmaDays) > 1 ? "s" : ""}`, range, grain: "day" };
  if (sigmaDays <= 10) return { when: `in the week around ${fmtDate(left)}`, margin: `give or take ${Math.round(sigmaDays)} days`, range, grain: "week" };
  if (sigmaDays <= 45) {
    const part = day <= 10 ? "early" : day <= 20 ? "mid-" : "late";
    return { when: `in ${part === "mid-" ? "mid-" : part + " "}${m} ${y}`, margin: `give or take ${duration(sigmaDays)}`, range, grain: "weeks" };
  }
  if (sigmaDays <= 120) return { when: `around ${m} ${y}`, margin: `give or take ${duration(sigmaDays)}`, range, grain: "month" };
  if (sigmaDays <= 400) {
    const mo = left.getUTCMonth();
    return { when: `in ${mo < 4 ? "early" : mo < 8 ? "mid-" : "late"}${mo >= 4 && mo < 8 ? "" : " "}${y}`, margin: `give or take ${duration(sigmaDays)}`, range, grain: "season" };
  }
  return { when: `between ${from.getUTCFullYear()} and ${to.getUTCFullYear()}`, margin: `give or take ${duration(sigmaDays)}`, range, grain: "years" };
}

interface Phrase {
  /** a clause: "you were born", "Meera was born", "you moved to Pune" */
  clause: string | null;
  /** a noun phrase: "your wedding", "“Graduation”" */
  noun: string;
  /** a closing sentence */
  tail: string;
}

const possessive = (name: string) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);
const VERBISH = /^(was|were|is|got|came|left|went|moved|met|married|started|finished|graduated|retired|arrived|joined|passed|won|became|bought|began|began|said|opened|died|turned)$|ed$/i;

/** Turn a user's label into grammatical phrases. Falls back to quoting it. */
export function phraseFor(label: string): Phrase {
  const l = label.trim().replace(/[.!]+$/, "");
  if (/^(my )?birth(day)?$|^i was born$|^born$|^me$/i.test(l)) {
    return { clause: "you were born", noun: "your birth", tail: "It has been travelling toward you your whole life." };
  }
  let m = l.match(/^(.+?) (was|were) born$/i);
  if (m) {
    const who = m[1].replace(/^(my|our) /i, "your ");
    return { clause: `${who} ${m[2]} born`, noun: `${possessive(who)} birth`, tail: `It has been travelling toward Earth for all of ${possessive(who)} life.` };
  }
  m = l.match(/^(my|our) (wedding|marriage)$/i);
  if (m) return { clause: "you were married", noun: "your wedding", tail: "It has been on its way for your whole marriage." };
  m = l.match(/^(my|our) (.+)$/i);
  if (m) return { clause: null, noun: `your ${m[2]}`, tail: "It has been travelling ever since." };
  m = l.match(/^(we|i) (.+)$/i);
  if (m) return { clause: `you ${m[2].replace(/\b(my|our)\b/gi, "your")}`, noun: `“${l}”`, tail: "It has been travelling ever since." };
  const words = l.split(/\s+/);
  if (words.length >= 2 && /^[A-Z]/.test(words[0]) && VERBISH.test(words[1])) {
    return { clause: l, noun: `“${l}”`, tail: "It has been travelling ever since." };
  }
  return { clause: null, noun: `“${l}”`, tail: "It has been travelling ever since." };
}

/** "within days of the day you were born" / "five months after your wedding" */
function relation(c: Candidate, p: Phrase): string {
  const theDay = p.clause ? `the day ${p.clause}` : `the day of ${p.noun}`;
  if (c.onTheDay) {
    const pr = precision(c.leftDate, c.sigmaDays);
    switch (pr.grain) {
      case "day": return `within days of ${theDay}`;
      case "week": return `in the very week ${p.clause ?? `of ${p.noun}`}`;
      case "weeks": return `within weeks of ${theDay}`;
      case "month": return `within a month or two of ${theDay}`;
      default: return `around the time ${p.clause ?? `of ${p.noun}`}`;
    }
  }
  const dir = c.gapDays > 0 ? "after" : "before";
  return `${duration(c.gapDays)} ${dir} ${p.clause ?? p.noun}`;
}

export function matchStory(c: Candidate, label: string): string {
  const p = phraseFor(label);
  const pr = precision(c.leftDate, c.sigmaDays);
  const lead = c.onTheDay
    ? `The light you see from ${c.name} tonight left it ${relation(c, p)}.`
    : `The light you see from ${c.name} tonight left it ${pr.when}, ${relation(c, p)}.`;
  return `${lead} ${p.tail}`;
}

/** One line for the share card. */
export function shareLine(c: Candidate, label: string): string {
  const p = phraseFor(label);
  return `Light that left ${c.name} ${relation(c, p)}`;
}

/** An honest note on how to see it. Empty string if nothing needs saying. */
export function seeingNote(c: Candidate): string {
  if (!c.nakedEye) return `${c.name} is too faint to see without help, but ordinary binoculars will show it.`;
  if (!c.cityVisible) return `At magnitude ${c.star.mag.toFixed(1)}, it is hard to pick out from a city; a darker sky makes it easy.`;
  return "";
}

/** How the date was worked out, in one plain sentence. */
export function precisionNote(c: Candidate): string {
  const src = c.star.src === "G" ? "The Gaia spacecraft" : c.star.src === "H" ? "The Hipparcos satellite" : c.star.src === "L" ? "Careful modern observations" : null;
  const margin = duration(c.sigmaDays);
  return src
    ? `${src} measured its distance to within ${c.lyErr < 0.01 ? c.lyErr.toFixed(4) : c.lyErr.toFixed(3)} light-years, so this date is good to ${margin} either way.`
    : `Its distance comes from older catalogues, so this date is only good to ${margin} either way.`;
}

export function resultSummary(r: MatchResult, label: string): string[] {
  switch (r.kind) {
    case "future":
      return [
        "That date hasn’t arrived yet.",
        `When it does, the nearest star you can see, ${r.nearest.name}, will send light that reaches us around ${MONTHS[r.nearest.arrives.getUTCMonth()]} ${r.nearest.arrives.getUTCFullYear()}. Save the date after it passes and we’ll find its star.`,
      ];
    case "too-recent": {
      const days = r.elapsedYears * 365.25;
      const n = Math.round(days), mo = Math.round(r.elapsedYears * 12);
      const age =
        days < 1 ? "today" : n === 1 ? "yesterday" : days < 60 ? `${n} days ago` :
        mo < 18 ? `about ${mo} months ago` : `about ${r.elapsedYears.toFixed(1)} years ago`;
      const still = r.elapsedYears < 1.6
        ? "It is still inside the Sun’s own neighbourhood, nowhere near another star."
        : "It is still crossing the dark gap between the stars.";
      return [
        `Light that left a star ${age} is now ${r.reach.phrase}, about ${fmtAU(r.reach.au)} out. ${still}`,
        `Starlight takes years to arrive. The nearest star you can see, ${r.nearest.name}, is ${r.nearest.ly.toFixed(2)} light-years away, so the light it sent on that day reaches us around ${MONTHS[r.nearest.arrives.getUTCMonth()]} ${r.nearest.arrives.getUTCFullYear()}.`,
      ];
    }
    case "none":
      return ["No star in our catalogue, even through binoculars, is at the right distance for that date."];
    case "match": {
      const lines = [matchStory(r.best, label)];
      const note = seeingNote(r.best);
      if (note) lines.push(note);
      if (r.tier === "binocular") lines.push("There is no naked-eye star at this distance, so this is the brightest one there is.");
      return lines;
    }
  }
}

function fmtAU(au: number) {
  if (au < 1) return `${Math.round(au * 149.6)} million km`;
  if (au < 10000) return `${Math.round(au).toLocaleString("en-IN")} times the Earth–Sun distance`;
  return `${(au / 63241).toFixed(2)} light-years`;
}
