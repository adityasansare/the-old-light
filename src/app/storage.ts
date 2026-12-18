// localStorage, defensively. Nothing here ever leaves the device.
import type { SkyKind } from "../sky/conditions";
import type { Place } from "../engine/sky";

export interface Moment {
  id: string;
  label: string;
  /** YYYY-MM-DD */
  date: string;
  /** HYG id of the star chosen for this moment */
  starId: number;
  createdAt: string;
}

export interface Settings {
  sky: SkyKind;
  place: (Place & { tz?: string; region?: string }) | null;
  lines: boolean;
  labels: boolean;
  red: boolean;
}

// The keys keep the app’s first name, Light Echo, so saved moments survive the rename.
const KEY_MOMENTS = "light-echo:moments:v1";
const KEY_SETTINGS = "light-echo:settings:v1";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // private mode, quota, or storage disabled
  }
}

const isDate = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export function validMoment(m: unknown): m is Moment {
  const x = m as Moment;
  return !!x && typeof x.label === "string" && isDate(x.date) && Number.isInteger(x.starId);
}

export function loadMoments(): Moment[] {
  const list = read<unknown[]>(KEY_MOMENTS, []);
  return Array.isArray(list) ? list.filter(validMoment) : [];
}
export const saveMoments = (m: Moment[]) => write(KEY_MOMENTS, m);

export const DEFAULT_SETTINGS: Settings = { sky: "city", place: null, lines: true, labels: true, red: false };
export function loadSettings(): Settings {
  const s = read<Partial<Settings>>(KEY_SETTINGS, {});
  return { ...DEFAULT_SETTINGS, ...(s && typeof s === "object" ? s : {}) };
}
export const saveSettings = (s: Settings) => write(KEY_SETTINGS, s);

export function newId() {
  try {
    return crypto.randomUUID();
  } catch {
    return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function exportMoments(moments: Moment[]) {
  const blob = new Blob([JSON.stringify({ app: "light-echo", version: 1, exported: new Date().toISOString(), moments }, null, 2)], {
    type: "application/json",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "the-old-light-moments.json";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Parse an exported file. Returns only well-formed moments, re-identified. */
export async function importMoments(file: File): Promise<Moment[]> {
  const text = await file.text();
  const data = JSON.parse(text);
  const list: unknown[] = Array.isArray(data) ? data : Array.isArray(data?.moments) ? data.moments : [];
  return list.filter(validMoment).map((m) => ({
    id: newId(),
    label: m.label.slice(0, 80),
    date: m.date,
    starId: m.starId,
    createdAt: typeof m.createdAt === "string" ? m.createdAt : new Date().toISOString(),
  }));
}
