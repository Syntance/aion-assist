import { customNext, localParts } from './customTimers';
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

const RULES: Record<EventId, Rule> = {
  shugo: { times: every(0, 60), openMin: 3 },
  rift: { times: every(at(2), 180), openMin: 10 },
  invasion: { times: every(30, 60), openMin: 3 },
  battlefield: { times: [at(11), at(19)], openMin: [180, 120] },
  // match starts: 11:10-13:40 and 20:10-23:40 (patch notes of 2026-12-30)
  outland: { times: [...every(at(11, 10), 30).filter((m) => m <= at(13, 40)), ...every(at(20, 10), 30)] },
  // the resets happen at one moment in the whole world: 16:00 in Seoul
  dailyReset: { times: [at(16)], timeZone: 'Asia/Seoul' },
  weeklyReset: { times: [at(16)], days: [3], timeZone: 'Asia/Seoul' },
  blackMarket: { times: every(0, 60) },
  kaira: { times: every(at(1), 180) },
  argo: { times: every(at(10, 30), 720) },
  artifactSiege: { times: [at(21)], days: [4, 6], openMin: 30 },
  siegeBosses: { times: [at(21, 30)], days: [4, 6], openMin: 30 },
  middleSiegeBosses: { times: [at(21, 30)], days: [4, 6], openMin: 30 },
  nahma: { times: [at(21)], days: [0, 5], openMin: 30 },
};

/** The Abyss siege events start some minutes later for some groups of servers. The world map gives the exact time of their bosses, and with it
 * the delay of your server: boss id of the map -> its hour without a delay. */
const SIEGE_EVENTS: readonly EventId[] = ['artifactSiege', 'siegeBosses', 'middleSiegeBosses', 'nahma'];
const SIEGE_BOSSES = new Map([
  ...[2003, 2004, 2005, 2201, 2202].map((id): [number, number] => [id, at(21)]),
  ...[2006, 2007, 2008, 2203, 2204, 2205].map((id): [number, number] => [id, at(21, 30)]),
]);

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
  /** The newest start up to now, from yesterday on; null = none. */
  last: number | null;
}

const DAY_MS = 86_400_000;

/** Minutes your server starts that event after its usual hour, from the newest world map read; 0 when none was read. */
export function siegeDelay(id: EventId, region: ScheduleRegion, bosses: readonly FieldBossState[]): number {
  if (!SIEGE_EVENTS.includes(id)) return 0;
  let delay = 0;
  let newest = -Infinity;
  for (const b of bosses) {
    const usual = SIEGE_BOSSES.get(b.id);
    if (usual === undefined || b.at === null || b.readAt <= newest) continue;
    const minute = Math.round((wallClock(b.at, SCHEDULE_REGIONS[region].timeZone) % DAY_MS) / 60_000);
    // further off is another region picked in the settings, or not a siege
    if (Math.abs(minute - usual) > 90) continue;
    delay = minute - usual;
    newest = b.readAt;
  }
  return delay;
}

const cache = new Map<string, EventTime & { from: number; until: number }>();

/** `slot` keeps apart callers that ask about different moments, so they do not throw out each other's result. */
export function eventTime(id: EventId, region: ScheduleRegion, now: number, delayMin = 0, slot = ''): EventTime {
  const key = `${region}:${id}:${delayMin}:${slot}`;
  const kept = cache.get(key);
  // good until the next start or close, unless the clock was turned back
  if (kept && now < kept.until && now >= kept.from) return { next: kept.next, openUntil: kept.openUntil, last: kept.last };
  const rule = RULES[id];
  const zone = rule.timeZone ?? SCHEDULE_REGIONS[region].timeZone;
  const midnight = Math.floor(wallClock(now, zone) / DAY_MS) * DAY_MS;
  let next = Infinity;
  let openUntil: number | null = null;
  let last: number | null = null;
  for (let d = -1; d <= 8 && next === Infinity; d++) {
    const day = midnight + d * DAY_MS;
    if (rule.days && !rule.days.includes(new Date(day).getUTCDay())) continue;
    rule.times.forEach((minutes, i) => {
      const start = fromWallClock(day + (minutes + delayMin) * 60_000, zone);
      const open = typeof rule.openMin === 'number' ? rule.openMin : (rule.openMin?.[i] ?? 0);
      if (start > now) {
        next = Math.min(next, start);
        return;
      }
      last = Math.max(last ?? start, start);
      if (start + open * 60_000 > now) openUntil = start + open * 60_000;
    });
  }
  cache.set(key, { next, openUntil, last, from: now, until: Math.min(next, openUntil ?? Infinity) });
  return { next, openUntil, last };
}

/** Events that are one boss of the world map: its map id. */
const EVENT_BOSS: Partial<Record<EventId, number>> = { kaira: 2002, argo: 2001 };
/** A boss is taken to stand this long after the map showed it, or after its hour while nobody looked. */
const BOSS_UP_MS = 30 * 60_000;

/**
 * Whether the boss behind the event stands there now, so its next hour is not what you want to see. What the world map (or its death next to
 * you) said since its last hour wins; not looked at since then, it is due for a while. null = down, or too long ago to tell.
 */
export function eventBoss(id: EventId, last: number | null, bosses: readonly FieldBossState[], now: number): 'alive' | 'due' | null {
  const boss = EVENT_BOSS[id];
  if (boss === undefined || last === null) return null;
  const seen = bosses.find((b) => b.id === boss);
  if (seen && seen.readAt >= last) return seen.alive && now - seen.readAt < BOSS_UP_MS ? 'alive' : null;
  return now - last < BOSS_UP_MS ? 'due' : null;
}
export const BOSS_UP_TEXT = { alive: 'żyje', due: 'powinien już być' } as const;

/** Abyss Outland runs every half hour, but only in two windows a day. Between them: "przerwa do 20:10" (this computer's clock), else null. */
export const breakText = (id: EventId, next: number, now: number): string | null => (id === 'outland' && next - now > 30 * 60_000 ? `przerwa do ${localParts(next).time}` : null);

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
  cfg: { region: ScheduleRegion; events: Partial<Record<EventId, EventAlert>>; bossAlerts: readonly number[]; bossLeadMin: number; custom?: readonly CustomTimer[] },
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
    if (a?.on) repeated(id, EVENT_NAMES[id], a, (after, slot) => eventTime(id, cfg.region, after, siegeDelay(id, cfg.region, bosses), slot).next, id === 'battlefield' ? 'otwiera zapisy' : 'właśnie się zaczyna');
  }
  for (const t of cfg.custom ?? []) if (t.alert.on) repeated(`custom:${t.id}`, t.name, t.alert, (after) => customNext(t, after), 'już teraz');
  for (const b of bosses) {
    if (!b.alive && b.at !== null && cfg.bossAlerts.includes(b.id)) check(`boss${b.id}`, bossName(b.id), b.at, cfg.bossLeadMin, true, 'właśnie się odradza');
  }
  return out;
}
