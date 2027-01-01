/** Local calendar dates, midnight inclusive to midnight exclusive. No server clock. */
export interface EventDef {
  readonly id: string;
  readonly levelId: string;
  readonly startAt: string; // YYYY-MM-DD in the device's time zone
  readonly endAt: string;
}

function midnight(date: string): number {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date)) return NaN;
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? t.getTime() : NaN;
}

export function isEventActive(def: EventDef, now: Date | number = Date.now()): boolean {
  const t = +now;
  return midnight(def.startAt) <= t && t < midnight(def.endAt);
}

export function canEnterEvent(def: EventDef, prologueCleared: boolean, now: Date | number = Date.now()): boolean {
  return prologueCleared === true && isEventActive(def, now);
}

export const EVENT_KEY = 'crystalroute.event.v1';
type Scores = Record<string, Record<string, number>>;
const validId = (id: string) => /^[a-z][a-z0-9_-]{0,79}$/.test(id) && id !== 'constructor' && id !== 'prototype';
const validScore = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// A failed read must never turn into an overwrite of the whole score table.
function readScores(): Scores | null {
  try {
    const raw = localStorage.getItem(EVENT_KEY);
    if (raw === null) return {};
    const data: unknown = JSON.parse(raw);
    if (!record(data)) return null;
    for (const [event, levels] of Object.entries(data)) {
      if (!validId(event) || !record(levels)) return null;
      for (const [id, score] of Object.entries(levels)) {
        if (!validId(id) || !validScore(score)) return null;
      }
    }
    return data as Scores;
  } catch { return null; }
}

export function loadEventBest(eventId: string, levelId: string): number {
  if (!validId(eventId) || !validId(levelId)) return 0;
  return readScores()?.[eventId]?.[levelId] ?? 0;
}

/** Returns the retained best, or null if the result could not be saved. */
export function saveEventBest(eventId: string, levelId: string, score: number): number | null {
  if (!validId(eventId) || !validId(levelId) || !validScore(score)) return null;
  const data = readScores();
  if (!data) return null;
  const levels = data[eventId] ??= {};
  if (levels[levelId] >= score) return levels[levelId];
  levels[levelId] = score;
  try {
    localStorage.setItem(EVENT_KEY, JSON.stringify(data));
    return score;
  } catch { return null; }
}
