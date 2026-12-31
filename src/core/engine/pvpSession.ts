import type { PvpSessionView } from '@shared/types';

/**
 * Your PvP session: what you dealt and took, kills, deaths, assists and Abyss Points. It is saved and only starts over when
 * you press its reset button; a map change, another character, a new day or a restart of the app does not end it.
 */

/** Pauses longer than this do not count as fighting time. */
const FIGHT_GAP_MS = 10_000;

export interface PvpSessionRecord {
  startedAt: number;
  dealt: number;
  taken: number;
  /** Time spent trading blows, for the DPS. */
  activeMs: number;
  /** The last trade of blows; null = none yet. */
  lastAt: number | null;
  kills: number;
  deaths: number;
  assists: number;
  /** Kills in a row since your last death. */
  streak: number;
  lastKiller: string | null;
  apGained: number;
}

export const newSession = (now: number): PvpSessionRecord => ({
  startedAt: now, dealt: 0, taken: 0, activeMs: 0, lastAt: null, kills: 0, deaths: 0, assists: 0, streak: 0, lastKiller: null, apGained: 0,
});

export function addTrade(s: PvpSessionRecord, dealt: number, taken: number, now: number): void {
  s.activeMs += Math.min(Math.max(0, now - (s.lastAt ?? now)), FIGHT_GAP_MS);
  s.lastAt = now;
  s.dealt += dealt;
  s.taken += taken;
}

export function addKill(s: PvpSessionRecord, kind: 'kill' | 'death' | 'assist', killer: string): void {
  if (kind === 'assist') s.assists++;
  else if (kind === 'kill') {
    s.kills++;
    s.streak++;
  } else {
    s.deaths++;
    s.streak = 0;
    s.lastKiller = killer;
  }
}

export const sessionView = (s: PvpSessionRecord): PvpSessionView => ({
  startedAt: s.startedAt,
  durationMs: s.activeMs,
  dealt: s.dealt,
  taken: s.taken,
  dps: Math.round((s.dealt * 1000) / Math.max(1000, s.activeMs)),
  kills: s.kills,
  deaths: s.deaths,
  assists: s.assists,
  streak: s.streak,
  lastKiller: s.lastKiller,
  apGained: s.apGained,
});
