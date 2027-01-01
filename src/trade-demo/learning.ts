import { DAY } from "./performance";

/** What a trader learned and wrote down. Pure: the desk saves it, the panels show it. */
export const TAGS = ["Planned", "Followed my plan", "Too early", "Too late", "Chased the price", "Moved my stop", "Too big", "Good exit"] as const;
export const MOODS = ["Calm", "Unsure", "Rushed", "Frustrated"] as const;
export interface TradeNote { text: string; tags: string[]; mood?: (typeof MOODS)[number] }
export interface Learning {
  /** Ids of finished lessons. */
  done: string[];
  /** Chart rounds: how many, how many followed the better choice, and the sum of results in R. */
  rounds: { played: number; good: number; r: number };
  /** Days (UTC day number) on which something was learned, newest last. */
  days: number[];
  /** What was done today. */
  today: { day: number; lessons: number; rounds: number; notes: number };
  /** Notes on closed trades, by deal id. */
  notes: Record<string, TradeNote>;
}
export const dayOf = (t: number) => Math.floor(t / DAY);
export const emptyLearning = (): Learning => ({ done: [], rounds: { played: 0, good: 0, r: 0 }, days: [], today: { day: 0, lessons: 0, rounds: 0, notes: 0 }, notes: {} });

const count = (v: unknown) => (Number.isFinite(v) ? Math.max(0, Math.round(v as number)) : 0);
export function cleanLearning(raw: unknown): Learning {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<Learning>, notes: Learning["notes"] = {};
  for (const [id, n] of Object.entries(v.notes ?? {}).slice(-200)) if (n && typeof n.text === "string" && Array.isArray(n.tags)) notes[id.slice(0, 60)] = { text: n.text.slice(0, 600), tags: n.tags.filter(t => (TAGS as readonly string[]).includes(t)), ...(MOODS.includes(n.mood as never) ? { mood: n.mood } : {}) };
  return {
    done: Array.isArray(v.done) ? [...new Set(v.done.filter(d => typeof d === "string"))].slice(0, 200) : [],
    rounds: { played: count(v.rounds?.played), good: count(v.rounds?.good), r: Number.isFinite(v.rounds?.r) ? v.rounds!.r : 0 },
    days: Array.isArray(v.days) ? v.days.filter(d => Number.isInteger(d)).slice(-400) : [],
    today: { day: count(v.today?.day), lessons: count(v.today?.lessons), rounds: count(v.today?.rounds), notes: count(v.today?.notes) }, notes,
  };
}

/** Counts one more lesson, round or note for today. */
export function log(l: Learning, kind: "lessons" | "rounds" | "notes", now: number): Learning {
  const day = dayOf(now), today = l.today.day === day ? l.today : { day, lessons: 0, rounds: 0, notes: 0 };
  return { ...l, today: { ...today, [kind]: today[kind] + 1 }, days: l.days.includes(day) ? l.days : [...l.days, day] };
}
export const finishLesson = (l: Learning, id: string, now: number): Learning => (l.done.includes(id) ? l : { ...log(l, "lessons", now), done: [...l.done, id] });
export const finishRound = (l: Learning, good: boolean, r: number, now: number): Learning => ({ ...log(l, "rounds", now), rounds: { played: l.rounds.played + 1, good: l.rounds.good + (good ? 1 : 0), r: Math.round((l.rounds.r + r) * 100) / 100 } });
export function writeNote(l: Learning, id: string, note: TradeNote, now: number): Learning {
  const empty = !note.text.trim() && !note.tags.length && !note.mood, { [id]: before, ...rest } = l.notes;
  if (empty) return { ...l, notes: rest };
  return { ...(before ? l : log(l, "notes", now)), notes: { ...rest, [id]: note } };
}

/** Learning days in the last seven, oldest first. Missing a day takes nothing away. */
export const week = (l: Learning, now: number) => Array.from({ length: 7 }, (_, i) => { const day = dayOf(now) - 6 + i; return { day, on: l.days.includes(day) }; });
export const PLAN = [["lessons", "Read one lesson"], ["rounds", "Play one chart round"], ["notes", "Write a note on a closed trade"]] as const;
export const todayOf = (l: Learning, now: number) => (l.today.day === dayOf(now) ? l.today : { day: dayOf(now), lessons: 0, rounds: 0, notes: 0 });
