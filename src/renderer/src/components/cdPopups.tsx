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
  /** Charges ready now, for a skill with more than one (null = no charges set). */
  charges?: number | null;
  /** Its number of charges (set in the settings). */
  maxCharges?: number | null;
  /** When the next charge comes back (null = full or not known). */
  nextAt?: number | null;
}

export interface CdState {
  popups: CdPopup[];
  /** Skills cooling down at the last snapshot. */
  cooling: Set<number>;
  primed: boolean;
  seq: number;
  /** Charges of skills with more than one at the last step. */
  charges?: Map<number, number>;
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
  /** Charges ready now, how many it has and when the next comes back (ms, null = full), for skills with charges set. */
  charges?: (skill: number) => { now: number; max: number; nextMs: number | null } | null;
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

  const charged = (skill: number): { now: number; max: number; nextMs: number | null } | null => {
    const c = input.charges?.(skill) ?? null;
    return c && c.max > 1 ? c : null;
  };
  const seen = new Map<number, number>();
  if (prev.primed && cfg.cooldownReady) {
    // skills with charges: a line while charges come back, a tick on every use, "gotowe" once one is ready again
    const chargedSkills = new Set<number>();
    for (const p of prev.popups) if (charged(p.skill)) chargedSkills.add(p.skill);
    for (const skill of prev.charges?.keys() ?? []) if (charged(skill)) chargedSkills.add(skill);
    for (const skill of input.cooling.keys()) if (charged(skill)) chargedSkills.add(skill);
    for (const skill of chargedSkills) {
      const c = charged(skill);
      if (!c || !input.wanted(skill)) continue;
      seen.set(skill, c.now);
      const before = prev.charges?.get(skill) ?? c.max;
      const p = bySkill.get(skill);
      const nextAt = c.nextMs === null ? null : now + c.nextMs;
      const i = input.info(skill);
      const label = i.name ? { name: i.name, icon: i.icon ?? p?.icon ?? null } : {};
      const extra = { charges: c.now, maxCharges: c.max, nextAt, ...label };
      if (c.now < before) {
        out.push({ ...(p ?? make(skill, 'used', now)), ...extra, phase: 'used', since: now });
        continue;
      }
      if (p?.phase === 'used' && now - p.since < cfg.usedHideSec * 1000) {
        out.push({ ...p, ...extra });
        continue;
      }
      if (c.now === 0) {
        out.push({ ...(p ?? make(skill, 'countdown', now)), ...extra, phase: 'countdown', readyAt: nextAt ?? now });
        continue;
      }
      const rising = c.now > before;
      // no line and nothing changed: it left (unused for a while) and stays gone until a charge is used or comes back
      if (!p && !rising) continue;
      const fresh = rising || !p || p.phase !== 'ready';
      const ready: CdPopup = fresh ? { ...(p ?? make(skill, 'ready', now)), ...extra, phase: 'ready', readyAt: now, since: now } : { ...p, ...extra };
      if (fresh && before === 0) becameReady.push(ready);
      // full and unused for a while: it leaves like any ready line
      if (c.now === c.max && !fresh && cfg.readyMaxSec > 0 && now - ready.since >= cfg.readyMaxSec * 1000) continue;
      out.push(ready);
    }
    // a pop-up that is there already: move it on
    for (const p of prev.popups) {
      if (chargedSkills.has(p.skill)) continue;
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
      if (charged(skill)) continue;
      if (bySkill.has(skill) && bySkill.get(skill)?.phase !== 'used') continue;
      const lead = leadMs(cfg, skill);
      if (lead > 0 && left <= lead && input.wanted(skill)) {
        if (bySkill.get(skill)?.phase === 'used') out.splice(out.findIndex((p) => p.skill === skill), 1);
        out.push(make(skill, 'countdown', now + left));
      }
    }
    // cooldowns that ended without a countdown
    for (const skill of prev.cooling) {
      if (charged(skill)) continue;
      if (input.cooling.has(skill) || out.some((p) => p.skill === skill) || !input.wanted(skill)) continue;
      const p = make(skill, 'ready', now);
      becameReady.push(p);
      out.push(p);
    }
  }
  if (!prev.primed) {
    // remember where charges stand, so the first step after this does not count them as just used
    for (const skill of input.cooling.keys()) {
      const c = charged(skill);
      if (c) seen.set(skill, c.now);
    }
  }
  return { next: { popups: out.slice(-cfg.cdMaxShown * 2), cooling: new Set(input.cooling.keys()), primed: true, seq, charges: seen }, becameReady };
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
  const got = useRef<{ snap: OverlaySnapshot | null; at: number }>({ snap: null, at: 0 });
  const maxSeen = useRef(new Map<number, number>());
  /** Skills the game showed with a plain cooldown: no charges, whatever is set by hand. */
  const plain = useRef(new Set<number>());
  const lastFight = useRef(Date.now());
  const seen = useRef(new Map<number, { name: string; icon: string | null }>());
  const step = (): void => {
    const s = snapRef.current;
    if (!s) return;
    const cfg = s.settings.popups;
    const now = Date.now();
    const cooling = new Map<number, number>();
    const charges = new Map<number, { now: number; max: number; nextMs: number | null }>();
    // skills with charges are full unless the game says otherwise (counts set by hand or seen in the game)
    for (const c of s.effects.cooldowns) {
      const base = skillBase(c.skill);
      if (c.maxCharges !== undefined) {
        plain.current.delete(base);
        maxSeen.current.set(base, Math.max(maxSeen.current.get(base) ?? 0, c.maxCharges));
      } else {
        plain.current.add(base);
        maxSeen.current.delete(base);
      }
    }
    for (const [skill, max] of maxSeen.current) if (max > 1) charges.set(skill, { now: max, max, nextMs: null });
    if (got.current.snap !== s) got.current = { snap: s, at: now };
    const late = now - got.current.at;
    for (const c of s.effects.cooldowns) {
      const base = skillBase(c.skill);
      // a skill with charges: its line comes from the charge count, not from the cooldown
      if (c.maxCharges !== undefined && c.charges !== undefined) {
        charges.set(base, { now: c.charges, max: c.maxCharges, nextMs: c.leftMs > 0 ? Math.max(0, c.leftMs - late) : null });
        cooling.set(base, Math.max(0, c.leftMs - late));
        continue;
      }
      cooling.set(base, Math.min(cooling.get(base) ?? Infinity, Math.max(0, c.leftMs - late)));
    }
    const known = new Map(s.effects.known.map((k) => [skillBase(k.skill), k]));
    for (const k of [...s.effects.known, ...s.effects.cooldowns]) if (k.name) seen.current.set(skillBase(k.skill), { name: k.name, icon: k.icon ?? null });
    const names = new Map(s.effects.cooldowns.map((c) => [skillBase(c.skill), c]));
    const { next, becameReady } = cdStep(
      state.current,
      {
        cooling,
        wanted: wantedFor(s),
        charges: (skill) => charges.get(skill) ?? null,
        info: (skill) => {
          const k = known.get(skill) ?? names.get(skill);
          // a name seen once stays: a skill can drop off both lists for a moment (charges full, no timer)
          if (k?.name) seen.current.set(skill, { name: k.name, icon: k.icon ?? null });
          return seen.current.get(skill) ?? { name: k?.name ?? null, icon: k?.icon ?? null };
        },
      },
      cfg,
      now,
    );
    state.current = next;
    setList((cur) => (cur.length === 0 && next.popups.length === 0 ? cur : next.popups));
    if (s.meter.active || s.pvp.active) lastFight.current = now;
    const hideSec = cfg.cdHideAfterFightSec;
    const hidden = hideSec > 0 && !(s.meter.active || s.pvp.active) && now - lastFight.current >= hideSec * 1000;
    if (becameReady.length > 0 && s.settings.panels.cdPopups.visible && !hidden) {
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
      {popup.maxCharges && popup.maxCharges > 1 && popup.charges !== null && popup.charges !== undefined && (
        <span
          className="on-game num rounded-[4px] px-1 font-extrabold leading-none"
          style={{ fontSize: '0.8em', color: popup.charges > 0 ? 'oklch(0.9 0.12 85)' : 'oklch(0.7 0.02 250)', background: 'oklch(0.2 0.02 250 / 0.8)' }}
          aria-label={`Ładunki: ${popup.charges} z ${popup.maxCharges}`}
          title="Ładunki"
        >
          ×{popup.charges}
        </span>
      )}
      {used ? (
        <span className="on-game font-extrabold leading-none text-[oklch(0.98_0.01_150)]" aria-label="użyte">
          ✓
        </span>
      ) : popup.phase === 'countdown' && popup.nextAt === null && popup.maxCharges ? (
        <span className="on-game font-semibold leading-none text-[oklch(0.84_0.13_80)]" style={{ fontSize: '0.85em' }}>
          brak ładunków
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
      {!used && popup.phase === 'ready' && popup.nextAt !== null && popup.nextAt !== undefined && popup.nextAt > now && (
        <span className="on-game num font-semibold leading-none text-[oklch(0.84_0.13_80)]" style={{ fontSize: '0.75em' }}>
          +1 za {((popup.nextAt - now) / 1000).toFixed(1)} s
        </span>
      )}
    </li>
  );
}

const SAMPLE = (now: number): CdPopup[] => [
  { id: -1, skill: 13_060_000, name: 'Ambush', icon: 'AS_SKILL_006', phase: 'ready', readyAt: now, since: now, charges: 2, maxCharges: 3, nextAt: now + 11_300 },
  { id: -2, skill: 13_350_000, name: 'Heart Gore', icon: 'AS_SKILL_035', phase: 'countdown', readyAt: now + 2400, since: now },
  { id: -3, skill: 13_100_000, name: 'Savage Roar', icon: 'AS_SKILL_010', phase: 'used', readyAt: now, since: now },
];

/** Whether the cooldown pop-ups are out of the fight long enough to hide (the setting; 0 = never). */
function useHiddenAfterFight(snap: OverlaySnapshot | null): boolean {
  const last = useRef(Date.now());
  const fighting = snap !== null && (snap.meter.active || snap.pvp.active);
  const now = Date.now();
  if (fighting) last.current = now;
  const sec = snap?.settings.popups.cdHideAfterFightSec ?? 0;
  return sec > 0 && !fighting && now - last.current >= sec * 1000;
}

export function CdPopupsFloater({ snap, popups }: { snap: OverlaySnapshot; popups: CdPopup[] }) {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  const cfg = snap.settings.popups;
  const hidden = useHiddenAfterFight(snap);
  if (hidden && !editMode && !preview) return null;
  const now = Date.now();
  const list = popups.length > 0 ? popups.slice(-cfg.cdMaxShown) : editMode || preview ? SAMPLE(now).slice(0, cfg.cdMaxShown) : [];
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
