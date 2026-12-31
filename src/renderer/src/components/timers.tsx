import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { bossName, bossRegionName, bossStatus, deadText } from '@shared/fieldBosses';
import { customNext } from '@shared/customTimers';
import { BOSS_UP_TEXT, breakText, dueNotices, eventBoss, eventTime, EVENT_NAMES, openText, siegeDelay } from '@shared/schedule';
import { bossKey, customKey, inOrder } from '@shared/timerOrder';
import type { OverlaySnapshot } from '@shared/types';
import { compact } from '../format';
import { speak } from './floaters';
import { Panel, PreviewContext } from './Panel';
import { playChime } from './pvpSession';

/** Countdowns to the events and field bosses you follow, and the notices before they start. */

export interface TimerBanner {
  id: number;
  text: string;
  at: number;
}

/** "41 min 23 s", "2 h 41 min", "2 dni 10 h". */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s < 3600) return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
  const m = Math.floor(s / 60);
  if (m < 24 * 60) return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
  const days = Math.floor(m / 1440);
  return `${days} ${days === 1 ? 'dzień' : 'dni'} ${Math.floor((m % 1440) / 60)} h`;
}

/** The current time, renewed every second. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** The first colour of a highlighted timer. */
export const DEFAULT_TIMER_MARK = '#4fd8c8';

interface TimerRow {
  key: string;
  name: string;
  text: string;
  on: boolean;
  sort: number;
  /** Highlight colour. */
  mark?: string;
}

export function timerRows(snap: Pick<OverlaySnapshot, 'settings' | 'fieldBosses'>, now: number): TimerRow[] {
  const cfg = snap.settings.timers;
  const manual = cfg.sort === 'manual';
  const rows: TimerRow[] = cfg.shown.map((id) => {
    const t = eventTime(id, cfg.region, now, siegeDelay(id, cfg.region, snap.fieldBosses));
    const up = eventBoss(id, t.last, snap.fieldBosses, now);
    if (up) return { key: id, name: EVENT_NAMES[id], text: BOSS_UP_TEXT[up], on: true, sort: 0 };
    return t.openUntil !== null
      ? { key: id, name: EVENT_NAMES[id], text: `${openText(id)}, ${countdown(t.openUntil - now)}`, on: true, sort: 0 }
      : { key: id, name: EVENT_NAMES[id], text: breakText(id, t.next, now) ?? countdown(t.next - now), on: false, sort: t.next };
  });
  for (const t of cfg.custom) {
    const next = t.shown ? customNext(t, now) : null;
    if (next !== null) rows.push({ key: customKey(t.id), name: t.name, text: countdown(next - now), on: false, sort: next });
  }
  // bosses whose map was not opened yet, by region: the window says which one to open
  const unread = new Map<string, number[]>();
  for (const id of cfg.bossAlerts) {
    const status = bossStatus(snap.fieldBosses.find((b) => b.id === id), now);
    if (status.kind === 'unknown') {
      const region = bossRegionName(id);
      // in your own order each keeps its place
      if (manual) {
        rows.push({ key: bossKey(id), name: bossName(id), text: `otwórz mapę: ${region}`, on: false, sort: Infinity });
        continue;
      }
      unread.set(region, [...(unread.get(region) ?? []), id]);
      continue;
    }
    const waiting = status.kind === 'waiting';
    rows.push({
      key: bossKey(id),
      name: bossName(id),
      text: waiting ? countdown(status.leftMs) : status.kind === 'alive' ? BOSS_UP_TEXT.alive : status.kind === 'dead' ? deadText(status.killed) : BOSS_UP_TEXT.due,
      on: status.kind === 'alive' || status.kind === 'due',
      sort: waiting ? now + status.leftMs : status.kind === 'dead' ? Number.MAX_SAFE_INTEGER : 1,
    });
  }
  const hints = [...unread].map(([region, ids]): TimerRow => ({
    key: ids.length === 1 ? bossKey(ids[0]) : `unread:${region}`,
    name: ids.length === 1 ? bossName(ids[0]) : `Bossowie (${ids.length})`,
    text: `otwórz mapę: ${region}`,
    on: false,
    sort: Infinity,
  }));
  const soon = (r: TimerRow): boolean => !r.on && r.sort > now && r.sort - now <= cfg.soonMin * 60_000;
  const marked = (list: TimerRow[]): TimerRow[] => list.map((r) => ({ ...r, mark: soon(r) ? cfg.soonColor : cfg.marks[r.key] }));
  if (manual) {
    const byKey = new Map(rows.map((r) => [r.key, r]));
    return marked(inOrder([...byKey.keys()], cfg.order).flatMap((k) => byKey.get(k) ?? []).slice(0, cfg.rows));
  }
  // the hints keep their place even when the events fill the window
  return marked([...rows.sort((a, b) => a.sort - b.sort).slice(0, Math.max(1, cfg.rows - hints.length)), ...hints].slice(0, cfg.rows));
}

export function TimersFloater({ snap }: { snap: OverlaySnapshot }) {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  const now = useNow();
  const rows = timerRows(snap, now);
  const run = snap.training.live;
  if (rows.length === 0 && !run && !editMode && !preview) return null;
  return (
    <Panel id="timers" title="Timery" layout={snap.settings.panels.timers} editMode={editMode}>
      {run && (
        <p className="num m-0 flex justify-between gap-3 px-2.5 pt-2 text-[12px] font-bold text-ink">
          <span>Manekin, {compact(run.dps)} DPS</span>
          <span className="text-accent">{Math.ceil(run.leftMs / 1000)} s</span>
        </p>
      )}
      {rows.length === 0 ? (
        <p className="m-0 p-2.5 text-[11px] text-ink-mute">Wybierz wydarzenia i bossów w ustawieniach, w zakładce Timery.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 px-2.5 py-2">
          {rows.map((r) => (
            <li
              key={r.key}
              className={`flex items-baseline justify-between gap-3 text-[12px] ${r.mark ? '-mx-1.5 rounded-[5px] px-1.5 py-0.5' : ''}`}
              style={r.mark ? { background: `color-mix(in oklab, ${r.mark} 26%, transparent)`, boxShadow: `inset 0 0 0 1px ${r.mark}` } : undefined}
            >
              <span className="min-w-0 truncate font-semibold text-ink">{r.name}</span>
              <span className={`num shrink-0 font-bold ${r.mark ? 'text-ink' : r.on ? 'text-good' : 'text-accent'}`}>{r.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Raises the notices that are due (voice, chime, Windows notification) and returns the banners still up. Works with the window hidden too. */
export function useTimerNotices(snap: OverlaySnapshot | null): TimerBanner[] {
  const [banners, setBanners] = useState<TimerBanner[]>([]);
  const now = useNow();
  const before = useRef(now);
  const nextId = useRef(1);
  const latest = useRef(snap);
  latest.current = snap;
  useEffect(() => {
    const s = latest.current;
    const since = before.current;
    before.current = now;
    if (!s) return;
    const cfg = s.settings.timers;
    const due = dueNotices(cfg, s.fieldBosses, since, now);
    if (due.length === 0) return;
    if (cfg.chime) playChime(s.settings.alerts.volume);
    for (const n of due) {
      if (cfg.voice) speak(n.text, s.settings.alerts);
      if (cfg.windows) new Notification('Aion Assist', { body: n.text, silent: true });
    }
    setBanners((list) => [...list, ...due.map((n) => ({ id: nextId.current++, text: n.text, at: now }))].slice(-6));
  }, [now]);
  const keepMs = (snap?.settings.alerts.bannerSec ?? 6) * 1000;
  return useMemo(() => banners.filter((b) => now - b.at < keepMs), [banners, now, keepMs]);
}
