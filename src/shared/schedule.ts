import { customNext } from './customTimers';
import { bossName, type FieldBossState } from './fieldBosses';
import type { CustomTimer } from './types';

/** The game's timetable (Global client): events run at fixed local times of the region's servers. */

export const EVENT_IDS = [
  'shugo', 'rift', 'invasion', 'battlefield', 'outland', 'dailyReset', 'weeklyReset', 'blackMarket',
  'kaira', 'argo', 'artifactSiege', 'siegeBosses', 'middleSiegeBosses', 'nahma',
] as const;
export type EventId = (typeof EVENT_IDS)[number];

export const EVENT_NAMES: Record<EventId, string> = {
  shugo: 'Shugo Festival',
  rift: 'Spacetime Rift',
  invasion: 'Dimensional Invasion',
  battlefield: 'Battlefield',
  outland: 'Abyss Outland',
  dailyReset: 'Reset dzienny',
  weeklyReset: 'Reset tygodniowy',
  blackMarket: 'Black Market',
  kaira: 'Watcher Kaira',
  argo: 'Argo, the Spirit King',
  artifactSiege: 'Artifact Siege',
  siegeBosses: 'Bossowie oblężenia',
  middleSiegeBosses: 'Bossowie oblężenia, Środkowa Reshanta',
  nahma: 'Guardian Lord Nahma',
};

/** What is on while the event is open: the battlefield's hours are its matchmaking time, not a battle under way. */
export const openText = (id: EventId): string => (id === 'battlefield' ? 'zapisy otwarte' : 'trwa');

export const SCHEDULE_REGIONS = {
  eu: { label: 'Europa', timeZone: 'Europe/Berlin' },
  nae: { label: 'Ameryka Płn. Wschód', timeZone: 'America/New_York' },
  naw: { label: 'Ameryka Płn. Zachód', timeZone: 'America/Los_Angeles' },
  sa: { label: 'Ameryka Południowa', timeZone: 'America/Sao_Paulo' },
  asia: { label: 'Azja', timeZone: 'Asia/Tokyo' },
} as const;
export type ScheduleRegion = keyof typeof SCHEDULE_REGIONS;

interface Rule {
  /** Minutes after local midnight. */
  times: readonly number[];
  /** Days of the week (0 = Sunday); missing = every day. */
  days?: readonly number[];
  /** How long you can enter it (else how long it lasts), per time or one for all. */
  openMin?: number | readonly number[];
  /** A fixed zone instead of the region's own. */
  timeZone?: string;
}

const at = (hour: number, minute = 0): number => hour * 60 + minute;
const every = (first: number, step: number): number[] => {
  const out: number[] = [];
  for (let m = first; m < 24 * 60; m += step) out.push(m);
  return out;
};

/** Abyss Outland: every full and half hour, or the match starts of the patch notes of 2026-12-30. */
export const OUTLAND_MODES = ['half', 'notes'] as const;
export type OutlandMode = (typeof OUTLAND_MODES)[number];
const OUTLAND_NOTES: Rule = { times: [...every(at(11, 10), 30).filter((m) => m <= at(13, 40)), ...every(at(20, 10), 30).filter((m) => m <= at(23, 40))] };

const RULES: Record<EventId, Rule> = {
  shugo: { times: every(0, 60), openMin: 3 },
  rift: { times: every(at(2), 180), openMin: 10 },
  invasion: { times: every(30, 60), openMin: 3 },
  battlefield: { times: [at(11), at(19)], openMin: [180, 120] },
  outland: { times: every(0, 30) },
  // the resets happen at one moment in the whole world: 16:00 in Seoul
  dailyReset: { times: [at(16)], timeZone: 'Asia/Seoul' },
  weeklyReset: { times: [at(16)], days: [3], timeZone: 'Asia/Seoul' },
  blackMarket: { times: every(0, 60) },
  kaira: { times: every(at(1), 180) },
  argo: { times: every(at(10, 30), 720) },
  artifactSiege: { times: [at(21)], days: [4, 6], openMin: 30 },
  siegeBosses: { times: [at(21, 30)], days: [4, 6], openMin: 30 },
  middleSiegeBosses: { times: [at(21, 30)], days: [1, 4, 6], openMin: 30 },
  nahma: { times: [at(21)], days: [0, 5], openMin: 30 },
};

const formats = new Map<string, Intl.DateTimeFormat>();
/** What the clocks in that zone show, as if it were UTC. */
function wallClock(ms: number, timeZone: string): number {
  let f = formats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formats.set(timeZone, f);
  }
  const part: Record<string, number> = {};
  for (const p of f.formatToParts(ms)) part[p.type] = Number(p.value);
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
}

/** The moment the zone's clocks show that wall time (summer time included). */
function fromWallClock(wall: number, timeZone: string): number {
  const guess = wall - (wallClock(wall, timeZone) - wall);
  return guess - (wallClock(guess, timeZone) - wall);
}

export interface EventTime {
  /** The next start after now. */
  next: number;
  /** While it is on: when it closes; null = not on now. */
  openUntil: number | null;
}

const DAY_MS = 86_400_000;
const cache = new Map<string, EventTime & { from: number; until: number }>();

/** `slot` keeps apart callers that ask about different moments, so they do not throw out each other's result. */
export function eventTime(id: EventId, region: ScheduleRegion, now: number, outland: OutlandMode = 'half', slot = ''): EventTime {
  const key = `${region}:${id}:${outland}:${slot}`;
  const kept = cache.get(key);
  // good until the next start or close, unless the clock was turned back
  if (kept && now < kept.until && now >= kept.from) return { next: kept.next, openUntil: kept.openUntil };
  const rule = id === 'outland' && outland === 'notes' ? OUTLAND_NOTES : RULES[id];
  const zone = rule.timeZone ?? SCHEDULE_REGIONS[region].timeZone;
  const midnight = Math.floor(wallClock(now, zone) / DAY_MS) * DAY_MS;
  let next = Infinity;
  let openUntil: number | null = null;
  for (let d = -1; d <= 8 && next === Infinity; d++) {
    const day = midnight + d * DAY_MS;
    if (rule.days && !rule.days.includes(new Date(day).getUTCDay())) continue;
    rule.times.forEach((minutes, i) => {
      const start = fromWallClock(day + minutes * 60_000, zone);
      const open = typeof rule.openMin === 'number' ? rule.openMin : (rule.openMin?.[i] ?? 0);
      if (start > now) next = Math.min(next, start);
      else if (start + open * 60_000 > now) openUntil = start + open * 60_000;
    });
  }
  cache.set(key, { next, openUntil, from: now, until: Math.min(next, openUntil ?? Infinity) });
  return { next, openUntil };
}

export interface EventAlert {
  on: boolean;
  /** Minutes before the start; 0 = only at the start. */
  leadMin: number;
  atStart: boolean;
}

export interface TimerNotice {
  key: string;
  text: string;
}

const minutes = (n: number): string => (n === 1 ? 'minutę' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? `${n} minuty` : `${n} minut`);

/** Notices whose moment lies between the last look and now. A long gap (sleep, first look) raises nothing old. */
export function dueNotices(
  cfg: { region: ScheduleRegion; events: Partial<Record<EventId, EventAlert>>; bossAlerts: readonly number[]; bossLeadMin: number; outland?: OutlandMode; custom?: readonly CustomTimer[] },
  bosses: readonly FieldBossState[],
  before: number,
  now: number,
): TimerNotice[] {
  if (now <= before || now - before > 60_000) return [];
  const out: TimerNotice[] = [];
  const crossed = (moment: number): boolean => moment > before && moment <= now;
  const check = (key: string, name: string, start: number, leadMin: number, atStart: boolean, begins: string): void => {
    if (leadMin > 0 && crossed(start - leadMin * 60_000)) out.push({ key: `${key}:lead`, text: `${name} za ${minutes(leadMin)}` });
    if (atStart && crossed(start)) out.push({ key: `${key}:start`, text: `${name} ${begins}` });
  };
  /** Each start on its own: the one a lead before it and the one happening now can be different (an event every 30 min, told 30 min ahead). */
  const repeated = (key: string, name: string, a: EventAlert, next: (after: number, slot: string) => number | null, begins: string): void => {
    const early = a.leadMin > 0 ? next(before + a.leadMin * 60_000, 'lead') : null;
    if (early !== null) check(key, name, early, a.leadMin, false, begins);
    const start = a.atStart || a.leadMin === 0 ? next(before, 'start') : null;
    if (start !== null) check(key, name, start, 0, true, begins);
  };
  for (const id of EVENT_IDS) {
    const a = cfg.events[id];
    if (a?.on) repeated(id, EVENT_NAMES[id], a, (after, slot) => eventTime(id, cfg.region, after, cfg.outland, slot).next, id === 'battlefield' ? 'otwiera zapisy' : 'właśnie się zaczyna');
  }
  for (const t of cfg.custom ?? []) if (t.alert.on) repeated(`custom:${t.id}`, t.name, t.alert, (after) => customNext(t, after), 'już teraz');
  for (const b of bosses) {
    if (!b.alive && b.at !== null && cfg.bossAlerts.includes(b.id)) check(`boss${b.id}`, bossName(b.id), b.at, cfg.bossLeadMin, true, 'właśnie się odradza');
  }
  return out;
}
