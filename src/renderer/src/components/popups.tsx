import { useContext, useEffect, useRef, useState } from 'react';
import type { AlertSettings, BuffView, OverlaySnapshot, PopupSettings } from '@shared/types';
import { speak } from './floaters';
import { GameIcon } from './GameIcon';
import { Panel, PreviewContext } from './Panel';

/**
 * Pop-ups like NotMeter's: when a buff starts on you a line with its icon, name and how long it lasts flashes up for a
 * moment ("Bloodlust · trwa 7 s"); optionally the same when a tracked skill is ready again.
 */

export interface Popup {
  id: number;
  kind: 'buff' | 'ready';
  icon: string | null;
  name: string;
  durationMs: number | null;
  at: number;
}

export interface PopupState {
  /** Buffs on you last time (instance id), and the skills cooling down. */
  buffs: Set<number>;
  cooling: Set<number>;
  /** False until the first snapshot was seen: what is already running then raises nothing. */
  primed: boolean;
}

export const emptyPopupState = (): PopupState => ({ buffs: new Set(), cooling: new Set(), primed: false });

const listed = (ids: number[], b: BuffView): boolean => ids.includes(b.key) || ids.includes(b.id);
const skillBase = (skill: number): number => Math.floor(skill / 10_000) * 10_000;

/** What is new since the last snapshot: buffs that started on you and tracked skills that became ready. */
export function popupEvents(prev: PopupState, snap: OverlaySnapshot, cfg: PopupSettings): { next: PopupState; fresh: Omit<Popup, 'id' | 'at'>[] } {
  const fresh: Omit<Popup, 'id' | 'at'>[] = [];
  const buffs = new Set<number>();
  for (const b of snap.effects.self) {
    buffs.add(b.id);
    if (!prev.primed || prev.buffs.has(b.id) || !cfg.buffStart) continue;
    if (b.durationMs === null || b.kind === 'debuff') continue;
    const wanted = cfg.buffIds.length > 0 ? listed(cfg.buffIds, b) : b.durationMs >= cfg.minSec * 1000;
    if (wanted) fresh.push({ kind: 'buff', icon: b.icon, name: b.name ?? `Efekt #${b.id}`, durationMs: b.durationMs });
  }
  const cooling = new Set<number>();
  for (const c of snap.effects.cooldowns) cooling.add(c.skill);
  if (prev.primed && cfg.cooldownReady) {
    for (const skill of prev.cooling) {
      if (cooling.has(skill)) continue;
      if (cfg.skillIds.length > 0 && !cfg.skillIds.includes(skill) && !cfg.skillIds.includes(skillBase(skill))) continue;
      const known = snap.effects.known.find((k) => k.skill === skill);
      fresh.push({ kind: 'ready', icon: known?.icon ?? null, name: known?.name ?? `#${skill}`, durationMs: null });
    }
  }
  return { next: { buffs, cooling, primed: true }, fresh };
}

/** A short two-note chime (generated, no sound files). */
export function chime(volume: number): void {
  const Ctx = window.AudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const gain = ctx.createGain();
  gain.connect(ctx.destination);
  const now = ctx.currentTime;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.01, 0.25 * volume), now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
  for (const [f, t] of [
    [880, 0],
    [1320, 0.09],
  ] as const) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = f;
    osc.connect(gain);
    osc.start(now + t);
    osc.stop(now + t + 0.25);
  }
  window.setTimeout(() => void ctx.close(), 600);
}

/** Pop-ups on screen now, fed by the snapshots; each one leaves after the set time. */
export function usePopups(snap: OverlaySnapshot | null): Popup[] {
  const state = useRef<PopupState>(emptyPopupState());
  const seq = useRef(0);
  const [list, setList] = useState<Popup[]>([]);
  useEffect(() => {
    if (!snap) return;
    const cfg = snap.settings.popups;
    const { next, fresh } = popupEvents(state.current, snap, cfg);
    state.current = next;
    if (fresh.length === 0 || !snap.settings.panels.popups.visible) return;
    const now = Date.now();
    const added = fresh.map((p) => ({ ...p, id: ++seq.current, at: now }));
    setList((cur) => [...added, ...cur].slice(0, cfg.maxShown));
    const alerts: AlertSettings = snap.settings.alerts;
    if (cfg.sound) chime(alerts.volume);
    if (cfg.voice) speak(added.map((p) => (p.kind === 'ready' ? `${p.name} gotowe` : p.name)).join(', '), alerts);
  }, [snap]);
  const showMs = (snap?.settings.popups.showSec ?? 2.5) * 1000;
  useEffect(() => {
    if (list.length === 0) return;
    const oldest = Math.min(...list.map((p) => p.at));
    const timer = window.setTimeout(() => setList((cur) => cur.filter((p) => Date.now() - p.at < showMs)), Math.max(50, oldest + showMs - Date.now()));
    return () => window.clearTimeout(timer);
  }, [list, showMs]);
  return list;
}

const SAMPLE: Popup[] = [
  { id: -1, kind: 'buff', icon: 'Common_Abnormal_AttackUp', name: 'Bloodlust', durationMs: 7000, at: 0 },
  { id: -2, kind: 'ready', icon: 'SO_SKILL_025', name: 'Bittercold Wind', durationMs: null, at: 0 },
];

export function PopupLine({ popup, cfg }: { popup: Popup; cfg: PopupSettings }) {
  const secs = popup.durationMs !== null ? Math.round(popup.durationMs / 1000) : null;
  return (
    <li
      className={`flex items-center gap-2 rounded-[8px] px-2 py-1 ${cfg.background ? 'bg-[oklch(0.17_0.02_255/0.72)] ring-1 ring-white/10' : ''} ${cfg.animate ? 'popup-in' : ''}`}
      style={{ fontSize: cfg.textSize }}
    >
      <span className="on-game-icon block shrink-0 overflow-hidden rounded-[5px]">
        <GameIcon icon={popup.icon} name={popup.name} id={popup.id} size={cfg.iconSize} />
      </span>
      <span className="on-game font-bold leading-none" style={{ color: cfg.nameColor }}>
        {popup.name}
      </span>
      <span className="on-game num font-semibold leading-none" style={{ color: cfg.timeColor, fontSize: '0.85em' }}>
        {popup.kind === 'ready' ? 'gotowe' : secs !== null ? `trwa ${secs} s` : ''}
      </span>
    </li>
  );
}

export function PopupsFloater({ snap, popups }: { snap: OverlaySnapshot; popups: Popup[] }) {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  const cfg = snap.settings.popups;
  const list = popups.length > 0 ? popups : editMode || preview ? SAMPLE.slice(0, cfg.maxShown) : [];
  if (list.length === 0) return null;
  return (
    <Panel id="popups" title="Powiadomienia o bufach" layout={snap.settings.panels.popups} editMode={editMode} bare>
      <ul className="m-0 flex list-none flex-col items-start gap-1 p-1" aria-live="polite">
        {list.map((p) => (
          <PopupLine key={p.id} popup={p} cfg={cfg} />
        ))}
      </ul>
    </Panel>
  );
}
