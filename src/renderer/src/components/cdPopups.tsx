import { useContext, useEffect, useRef, useState } from 'react';
import type { OverlaySnapshot, PopupSettings } from '@shared/types';
import { speak } from './floaters';
import { GameIcon } from './GameIcon';
import { Panel, PreviewContext } from './Panel';
import { chime } from './popups';

/**
 * Cooldown pop-ups: a tracked skill shows up when it is ready ("gotowe") — or, with a lead time set for it, that many
 * seconds before, counting down. Once you use it the line turns into a green tick and leaves shortly after.
 */

export type CdPhase = 'countdown' | 'ready' | 'used';

export interface CdPopup {
  id: number;
  /** Skill base id (what the settings store). */
  skill: number;
  name: string;
  icon: string | null;
  phase: CdPhase;
  /** When it is (or was) ready. */
  readyAt: number;
  /** When the phase last changed (for the timeouts). */
  since: number;
}

export interface CdState {
  popups: CdPopup[];
  /** Skills cooling down at the last snapshot. */
  cooling: Set<number>;
  primed: boolean;
  seq: number;
}

export const emptyCdState = (): CdState => ({ popups: [], cooling: new Set(), primed: false, seq: 0 });

export const skillBase = (skill: number): number => Math.floor(skill / 10_000) * 10_000;

export interface CdInput {
  /** Running cooldowns: skill base → ms left. */
  cooling: Map<number, number>;
  /** Names and icons by skill base. */
  info: (skill: number) => { name: string | null; icon: string | null };
  /** Skills that may raise a pop-up. */
  wanted: (skill: number) => boolean;
}

export const leadMs = (cfg: PopupSettings, skill: number): number => (cfg.skillLead[String(skill)] ?? 0) * 1000;

/** One step: new countdowns, skills that became ready, skills used again, and pop-ups that are done. */
export function cdStep(prev: CdState, input: CdInput, cfg: PopupSettings, now: number): { next: CdState; becameReady: CdPopup[] } {
  let seq = prev.seq;
  const becameReady: CdPopup[] = [];
  const bySkill = new Map(prev.popups.map((p) => [p.skill, p]));
  const out: CdPopup[] = [];
  const make = (skill: number, phase: CdPhase, readyAt: number): CdPopup => {
    const i = input.info(skill);
    return { id: ++seq, skill, name: i.name ?? `#${skill}`, icon: i.icon, phase, readyAt, since: now };
  };

  if (prev.primed && cfg.cooldownReady) {
    // a pop-up that is there already: move it on
    for (const p of prev.popups) {
      const left = input.cooling.get(p.skill);
      if (p.phase === 'countdown') {
        if (left === undefined || now >= p.readyAt) {
          const ready = { ...p, phase: 'ready' as const, readyAt: Math.min(p.readyAt, now), since: now };
          becameReady.push(ready);
          out.push(ready);
        } else out.push({ ...p, readyAt: now + left });
      } else if (p.phase === 'ready') {
        // cooling again = you used it
        if (left !== undefined && !prev.cooling.has(p.skill)) out.push({ ...p, phase: 'used', since: now });
        else if (cfg.readyMaxSec > 0 && now - p.since >= cfg.readyMaxSec * 1000) continue;
        else out.push(p);
      } else if (now - p.since < cfg.usedHideSec * 1000) out.push(p);
    }
    // countdowns that start now
    for (const [skill, left] of input.cooling) {
      if (bySkill.has(skill) && bySkill.get(skill)?.phase !== 'used') continue;
      const lead = leadMs(cfg, skill);
      if (lead > 0 && left <= lead && input.wanted(skill)) {
        if (bySkill.get(skill)?.phase === 'used') out.splice(out.findIndex((p) => p.skill === skill), 1);
        out.push(make(skill, 'countdown', now + left));
      }
    }
    // cooldowns that ended without a countdown
    for (const skill of prev.cooling) {
      if (input.cooling.has(skill) || out.some((p) => p.skill === skill) || !input.wanted(skill)) continue;
      const p = make(skill, 'ready', now);
      becameReady.push(p);
      out.push(p);
    }
  }
  return { next: { popups: out.slice(-cfg.maxShown * 2), cooling: new Set(input.cooling.keys()), primed: true, seq }, becameReady };
}

/** Which skills raise pop-ups: the ones picked here, else every tracked cooldown (as the cooldown bar). */
function wantedFor(snap: OverlaySnapshot): (skill: number) => boolean {
  const picked = snap.settings.popups.skillIds;
  const tracked = snap.settings.effectsUi.tracked;
  const list = picked.length > 0 ? picked : tracked;
  return (skill) => list.length === 0 || list.includes(skill);
}

export function useCdPopups(snap: OverlaySnapshot | null): CdPopup[] {
  const state = useRef<CdState>(emptyCdState());
  const [list, setList] = useState<CdPopup[]>([]);
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const step = (): void => {
    const s = snapRef.current;
    if (!s) return;
    const cfg = s.settings.popups;
    const now = Date.now();
    const cooling = new Map<number, number>();
    for (const c of s.effects.cooldowns) {
      const base = skillBase(c.skill);
      cooling.set(base, Math.min(cooling.get(base) ?? Infinity, c.leftMs));
    }
    const known = new Map(s.effects.known.map((k) => [skillBase(k.skill), k]));
    const names = new Map(s.effects.cooldowns.map((c) => [skillBase(c.skill), c]));
    const { next, becameReady } = cdStep(
      state.current,
      {
        cooling,
        wanted: wantedFor(s),
        info: (skill) => {
          const k = known.get(skill) ?? names.get(skill);
          return { name: k?.name ?? null, icon: k?.icon ?? null };
        },
      },
      cfg,
      now,
    );
    state.current = next;
    setList((cur) => (cur.length === 0 && next.popups.length === 0 ? cur : next.popups));
    if (becameReady.length > 0 && s.settings.panels.cdPopups.visible) {
      if (cfg.sound) chime(s.settings.alerts.volume);
      if (cfg.voice) speak(becameReady.map((p) => `${p.name} gotowe`).join(', '), s.settings.alerts);
    }
  };
  useEffect(step, [snap]);
  // countdowns and the short tick need a clock between snapshots
  const ticking = list.length > 0;
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(step, 100);
    return () => window.clearInterval(timer);
  }, [ticking]);
  return list;
}

export function CdPopupLine({ popup, cfg, now }: { popup: CdPopup; cfg: PopupSettings; now: number }) {
  const used = popup.phase === 'used';
  const left = Math.max(0, popup.readyAt - now);
  return (
    <li
      className={`flex items-center gap-2 rounded-[8px] px-2 py-1 transition-colors duration-150 ${
        used ? 'bg-[oklch(0.55_0.15_150/0.85)] ring-1 ring-[oklch(0.75_0.16_150)]' : cfg.background ? 'bg-[oklch(0.17_0.02_255/0.72)] ring-1 ring-white/10' : ''
      } ${cfg.animate ? 'popup-in' : ''}`}
      style={{ fontSize: cfg.textSize }}
    >
      <span className="on-game-icon block shrink-0 overflow-hidden rounded-[5px]">
        <GameIcon icon={popup.icon} name={popup.name} id={popup.skill} size={cfg.iconSize} />
      </span>
      <span className="on-game font-bold leading-none" style={{ color: used ? 'oklch(0.98 0.01 150)' : cfg.nameColor }}>
        {popup.name}
      </span>
      {cfg.skillKeys[String(popup.skill)] && (
        <kbd
          className="num rounded-[4px] bg-[oklch(0.26_0.02_250/0.9)] px-1.5 py-0.5 font-sans font-extrabold leading-none text-ink shadow-[inset_0_-2px_0_oklch(0.12_0.02_250)] ring-1 ring-white/20"
          style={{ fontSize: '0.75em' }}
          title="Klawisz w grze"
        >
          {cfg.skillKeys[String(popup.skill)]}
        </kbd>
      )}
      {used ? (
        <span className="on-game font-extrabold leading-none text-[oklch(0.98_0.01_150)]" aria-label="użyte">
          ✓
        </span>
      ) : popup.phase === 'countdown' ? (
        <span className="on-game num font-bold leading-none text-[oklch(0.84_0.13_80)]" style={{ fontSize: '0.85em' }}>
          {(left / 1000).toFixed(1)} s
        </span>
      ) : (
        <span className="on-game font-semibold leading-none" style={{ color: cfg.timeColor, fontSize: '0.85em' }}>
          gotowe
        </span>
      )}
    </li>
  );
}

const SAMPLE = (now: number): CdPopup[] => [
  { id: -1, skill: 13_060_000, name: 'Ambush', icon: 'AS_SKILL_006', phase: 'ready', readyAt: now, since: now },
  { id: -2, skill: 13_350_000, name: 'Heart Gore', icon: 'AS_SKILL_035', phase: 'countdown', readyAt: now + 2400, since: now },
  { id: -3, skill: 13_100_000, name: 'Savage Roar', icon: 'AS_SKILL_010', phase: 'used', readyAt: now, since: now },
];

export function CdPopupsFloater({ snap, popups }: { snap: OverlaySnapshot; popups: CdPopup[] }) {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  const cfg = snap.settings.popups;
  const now = Date.now();
  const list = popups.length > 0 ? popups.slice(-cfg.maxShown) : editMode || preview ? SAMPLE(now).slice(0, cfg.maxShown) : [];
  if (list.length === 0) return null;
  return (
    <Panel id="cdPopups" title="Powiadomienia o cooldownach" layout={snap.settings.panels.cdPopups} editMode={editMode} bare>
      <ul className="m-0 flex list-none flex-col items-start gap-1 p-1" aria-live="polite">
        {list.map((p) => (
          <CdPopupLine key={p.id} popup={p} cfg={cfg} now={now} />
        ))}
      </ul>
    </Panel>
  );
}
