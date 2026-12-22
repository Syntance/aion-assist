/**
 * How a player's DPS is timed (Settings -> DPS meter). Damage totals are never touched, only the seconds they are divided by.
 *
 * - `own` (default): HIS window, from his first hit. While the fight is on it runs to "now", so the number falls when he stops
 *   hitting; once it is over it ends at his last hit. A late joiner is not divided by time he was not there, nor somebody who
 *   died early by the time after.
 * - `firstLast`: from his first hit to his last one, also while the fight is on: what he dealt while he was dealing it, the
 *   number does not sink while he is between pulls or dead.
 * - `fight`: the whole fight, the same seconds for everyone (as most meters and rankings do).
 *
 * `joinedMs` / `lastMs` are how long after the fight started the player first / last dealt damage (absent in older saves: the
 * whole fight). The window never gets shorter than 3 s (or the fight itself when that is shorter): one hit right before the end
 * must not read as a six-figure DPS.
 */
export const DPS_MODES = ['own', 'firstLast', 'fight'] as const;
export type DpsMode = (typeof DPS_MODES)[number];

export const MIN_DPS_WINDOW_MS = 3000;

export function dpsSeconds(
  fightMs: number,
  joinedMs?: number | null,
  lastMs?: number | null,
  { ended = true, mode = 'own' }: { ended?: boolean; mode?: DpsMode } = {},
): number {
  const floor = Math.min(MIN_DPS_WINDOW_MS, Math.max(1000, fightMs));
  if (mode === 'fight') return Math.max(floor, fightMs) / 1000;
  const joined = Math.max(0, joinedMs ?? 0);
  const useLast = lastMs !== null && lastMs !== undefined && (ended || mode === 'firstLast');
  const end = useLast ? Math.min(fightMs, Math.max(joined, lastMs)) : fightMs;
  return Math.max(floor, end - joined) / 1000;
}
