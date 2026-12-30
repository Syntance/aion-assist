import { bossName } from './fieldBosses';
import { EVENT_IDS, EVENT_NAMES } from './schedule';
import type { TimersSettings } from './types';

/** The rows of the timers window by key: an event id, `custom:<id>` or `boss<id>`. The order and the highlight colours are kept by these keys. */

type Listed = Pick<TimersSettings, 'shown' | 'custom' | 'bossAlerts' | 'order'>;

export const customKey = (id: string): string => `custom:${id}`;
export const bossKey = (id: number): string => `boss${id}`;

/** Keys in your order; those it does not hold yet come last, as they were. */
export function inOrder(keys: readonly string[], order: readonly string[]): string[] {
  const place = new Map(order.map((k, i) => [k, i]));
  return [...keys].sort((a, b) => (place.get(a) ?? Infinity) - (place.get(b) ?? Infinity) || 0);
}

/** Everything the window can list with these settings, in your order. */
export function timerKeys(cfg: Listed): string[] {
  const keys = [...EVENT_IDS.filter((id) => cfg.shown.includes(id)), ...cfg.custom.filter((t) => t.shown).map((t) => customKey(t.id)), ...cfg.bossAlerts.map(bossKey)];
  return inOrder(keys, cfg.order);
}

export function timerName(key: string, custom: TimersSettings['custom']): string {
  const event = EVENT_IDS.find((id) => id === key);
  if (event) return EVENT_NAMES[event];
  return custom.find((t) => customKey(t.id) === key)?.name ?? bossName(Number(key.replace('boss', '')));
}

/** The list with one key moved to another place. */
export function moveKey(keys: readonly string[], key: string, to: number): string[] {
  const rest = keys.filter((k) => k !== key);
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, key);
  return rest;
}

/** The order to save: the listed keys as they are now, then the places of timers that are hidden at the moment. */
export const savedOrder = (keys: readonly string[], old: readonly string[]): string[] => [...keys, ...old.filter((k) => !keys.includes(k))].slice(0, 600);
