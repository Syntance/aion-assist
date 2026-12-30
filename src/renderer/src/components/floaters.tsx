import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AlertSettings, OverlaySnapshot, PlayerDetail } from '@shared/types';
import { clock, compact, percent, ttkText } from '../format';
import { Panel, PreviewContext } from './Panel';
import type { TimerBanner } from './timers';

/**
 * Floaters: small windows that sit on their own on the screen (boss HP, alerts, the fight summary).
 * Each is off until switched on in the settings; outside layout editing they only show when they have something to say.
 */


// --- boss HP --------------------------------------------------------------------------

export function BossFloater({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.bossFloater;
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  const focus = snap.meter.focus;
  const show = focus !== null && (!cfg.onlyInCombat || snap.meter.active);
  if (!show && !editMode && !preview) return null;
  const pct = focus?.hpPct ?? null;
  const label = focus ? (focus.name ?? (focus.code !== null ? `NPC #${focus.code}` : 'Boss')) : 'HP bossa';
  return (
    <Panel id="boss" title="HP bossa" layout={snap.settings.panels.boss} editMode={editMode}>
      <div className="px-3 py-2">
        <div className="flex items-baseline gap-2 text-[12px]">
          <span className="min-w-0 truncate text-[13px] font-bold text-ink">{label}</span>
          <span className="num ml-auto shrink-0 text-ink-dim">
            {cfg.showValue && focus?.hpCur != null && (
              <>
                {compact(focus.hpCur)}
                {focus.hpMax !== null && <span className="text-ink-mute"> / {compact(focus.hpMax)}</span>}
              </>
            )}
            {cfg.showPct && <b className="ml-2 font-bold text-ink">{pct !== null ? `${(pct * 100).toFixed(1)}%` : '—'}</b>}
          </span>
        </div>
        <div
          className="mt-1.5 overflow-hidden rounded-[5px] bg-panel-head"
          style={{ height: cfg.barHeight }}
          role="progressbar"
          aria-valuenow={pct === null ? undefined : Math.round(pct * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="HP bossa"
        >
          <span className="bar-fill block h-full w-full" style={{ transform: `scaleX(${pct ?? 0})`, transformOrigin: 'left', background: cfg.barColor }} />
        </div>
        {(cfg.showPartyDps || cfg.showTtk) && (
          <div className="mt-1 flex items-center gap-2 text-[11px] leading-none text-ink-mute">
            {cfg.showPartyDps && (
              <span>
                Party DPS <b className="num font-semibold text-ink">{compact(focus?.partyDps ?? null)}</b>
              </span>
            )}
            {cfg.showTtk && (
              <span className="num ml-auto" title="Przewidywany czas do zabicia przy obecnym DPS drużyny">
                Do zabicia <b className="font-semibold text-good">{ttkText(focus?.ttkSec ?? null)}</b>
              </span>
            )}
          </div>
        )}
        {cfg.showStagger && focus?.stagger && (
          <div className="mt-1.5 flex items-center gap-2 text-[10px] text-ink-mute">
            <span>Stagger</span>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-panel-head">
              <span
                className={`bar-fill block h-full w-full ${focus.stagger.broken ? 'bg-accent' : 'bg-cls-spiritmaster'}`}
                style={{ transform: `scaleX(${focus.stagger.broken ? 1 : focus.stagger.pct})`, transformOrigin: 'left' }}
              />
            </div>
            {focus.stagger.broken && <span className="font-bold text-accent">ZŁAMANY</span>}
          </div>
        )}
      </div>
    </Panel>
  );
}

// --- stagger --------------------------------------------------------------------------

/**
 * Pops up while the boss has a stagger gauge: how many points are still missing out of how many, and how soon the group
 * breaks it at the current pace. Once broken it counts down how long the boss stays staggered.
 */
export function StaggerFloater({ snap }: { snap: OverlaySnapshot }) {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  const focus = snap.meter.focus;
  const st = focus?.stagger ?? null;
  const show = st !== null && st.max > 0 && snap.meter.active;
  if (!show && !editMode && !preview) return null;
  const done = st ? (st.broken ? 1 : 1 - st.pct) : 0;
  const left = st?.windowLeftMs ?? null;
  return (
    <Panel id="stagger" title="Stagger bossa" layout={snap.settings.panels.stagger} editMode={editMode} bare>
      <div className="on-game px-2 py-1.5" aria-live="polite">
        {!st ? (
          <p className="m-0 text-[11.5px] text-ink-dim">Pokaże się, gdy boss ma pasek staggera.</p>
        ) : st.broken ? (
          <>
            <div className="flex items-baseline gap-2">
              <span className="text-[14px] font-extrabold tracking-[0.04em] text-accent">STAGGER!</span>
              <span className="text-[11px] text-ink-mute">bij teraz</span>
              <span className="num ml-auto text-[18px] font-bold text-ink">{left !== null ? `${(left / 1000).toFixed(1)} s` : '—'}</span>
            </div>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-black/45 ring-1 ring-white/10" role="progressbar" aria-label="Pozostały czas staggera" aria-valuemin={0} aria-valuemax={st.windowMs} aria-valuenow={left ?? 0}>
              <span className="block h-full w-full bg-accent" style={{ transform: `scaleX(${left !== null ? left / st.windowMs : 0})`, transformOrigin: 'left' }} />
            </div>
          </>
        ) : (
          <>
            <div className="flex items-baseline gap-2 text-[11.5px]">
              <span className="font-bold text-ink">Stagger</span>
              <span className="num text-ink-dim">
                brakuje <b className="font-bold text-ink">{st.rest.toLocaleString('pl-PL')}</b> / {st.max.toLocaleString('pl-PL')}
              </span>
              <span className="num ml-auto text-[15px] font-bold text-good" title="Przy obecnym tempie zbijania staggera przez drużynę">
                {st.etaSec !== null ? `${ttkText(st.etaSec)}` : '—'}
              </span>
            </div>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-black/45 ring-1 ring-white/10" role="progressbar" aria-label="Zbity stagger" aria-valuemin={0} aria-valuemax={st.max} aria-valuenow={st.max - st.rest}>
              <span className="bar-fill block h-full w-full bg-cls-spiritmaster" style={{ transform: `scaleX(${done})`, transformOrigin: 'left' }} />
            </div>
            <div className="num mt-1 flex text-[10.5px] text-ink-mute">
              <span>zbite {Math.round(done * 100)}%</span>
              <span className="ml-auto">{st.etaSec !== null ? 'do staggera' : 'nikt nie zbija'}</span>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}

// --- alerts ---------------------------------------------------------------------------

export interface Alert {
  id: number;
  text: string;
  /** What raised it, for the colour of the banner. */
  kind: 'death' | 'boss' | 'net' | 'party' | 'timer';
  at: number;
}

/** Speaks a line with the chosen Windows voice (the browser speech engine: offline, nothing is sent anywhere). */
export function speak(text: string, cfg: Pick<AlertSettings, 'voiceName' | 'volume' | 'rate'>): void {
  const synth = window.speechSynthesis;
  if (!synth) return;
  const u = new SpeechSynthesisUtterance(text);
  const voice = cfg.voiceName ? synth.getVoices().find((v) => v.name === cfg.voiceName) : undefined;
  if (voice) u.voice = voice;
  else u.lang = 'pl-PL';
  u.volume = cfg.volume;
  u.rate = cfg.rate;
  synth.speak(u);
}

interface Watch {
  deathAt: number | null;
  rowDeaths: Map<string, number>;
  bossId: number | null;
  bossPct: number | null;
  bossFired: Set<number>;
  broken: boolean;
  pingAt: number;
  runId: string | null;
  recordId: string | null;
  lobby: Set<string> | null;
  /** Your buffs (id -> ms left) and the cooldowns running. */
  buffs: Map<number, number>;
  buffWarned: Set<number>;
  cooling: Set<number>;
}

/**
 * Watches the snapshots for the events the alerts are set to and returns the banners still on screen.
 * Runs whether or not the alerts window is shown: the voice works on its own.
 */
export function useAlerts(snap: OverlaySnapshot | null, timerNotices: readonly TimerBanner[] = []): Alert[] {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const watch = useRef<Watch | null>(null);
  const nextId = useRef(1);

  useEffect(() => {
    if (!snap) return;
    const cfg = snap.settings.alerts;
    const now = Date.now();
    const raised: Alert[] = [];
    const raise = (text: string, kind: Alert['kind']): void => {
      raised.push({ id: nextId.current++, text, kind, at: now });
    };
    const focus = snap.meter.focus;
    const prev = watch.current;
    const next: Watch = {
      deathAt: snap.death?.at ?? null,
      rowDeaths: new Map(snap.meter.rows.filter((r) => !r.isSelf).map((r) => [r.card.name, r.deaths])),
      bossId: focus?.id ?? null,
      bossPct: focus?.hpPct ?? null,
      bossFired: prev && focus && prev.bossId === focus.id ? prev.bossFired : new Set(),
      broken: focus?.stagger?.broken ?? false,
      pingAt: prev?.pingAt ?? 0,
      runId: snap.training.last?.id ?? null,
      recordId: snap.record?.id ?? null,
      lobby: snap.lobby ? new Set(snap.lobby.members.filter((m) => !m.isSelf).map((m) => m.card.name)) : null,
      buffs: new Map(snap.effects.self.filter((b) => b.mine && b.leftMs !== null).map((b) => [b.id, b.leftMs ?? 0])),
      buffWarned: new Set(prev?.buffWarned ?? []),
      cooling: new Set(snap.effects.cooldowns.map((c) => c.skill)),
    };
    if (prev) {
      if (cfg.selfDeath && next.deathAt !== null && next.deathAt !== prev.deathAt) {
        raise(snap.death?.killer ? `Zginąłeś. Zabił cię ${snap.death.killer}` : 'Zginąłeś', 'death');
      }
      if (cfg.partyDeath) {
        for (const [name, n] of next.rowDeaths) {
          const before = prev.rowDeaths.get(name);
          if (before !== undefined && n > before) raise(`${name} nie żyje`, 'death');
        }
      }
      if (focus && prev.bossId === focus.id) {
        if (cfg.bossHp && next.bossPct !== null && prev.bossPct !== null) {
          for (const step of [...cfg.bossHpSteps].sort((a, b) => b - a)) {
            if (next.bossFired.has(step)) continue;
            if (prev.bossPct * 100 > step && next.bossPct * 100 <= step) {
              next.bossFired.add(step);
              raise(`${focus.name ?? 'Boss'}: ${step}% HP`, 'boss');
            }
          }
        }
        if (cfg.staggerBreak && next.broken && !prev.broken) raise('Stagger złamany', 'boss');
      }
      const ms = snap.ping.ms;
      if (cfg.pingSpike && ms !== null && ms > cfg.pingMs && now - prev.pingAt > 60_000) {
        next.pingAt = now;
        raise(`Ping ${Math.round(ms)} ms`, 'net');
      }
      if (cfg.buffEnd) {
        const only = new Set(cfg.buffEndIds);
        for (const b of snap.effects.self) {
          if (!b.mine || b.leftMs === null || b.durationMs === null) continue;
          if (only.size > 0 ? !(only.has(b.key) || only.has(b.id)) : b.durationMs < 10_000) continue;
          if (b.leftMs <= cfg.buffEndSec * 1000 && !next.buffWarned.has(b.id)) {
            next.buffWarned.add(b.id);
            raise(`${b.name ?? 'Buff'} się kończy`, 'boss');
          }
        }
        for (const id of next.buffWarned) if (!next.buffs.has(id) || (next.buffs.get(id) ?? 0) > cfg.buffEndSec * 1000) next.buffWarned.delete(id);
      }
      if (cfg.cooldownReady) {
        const only = new Set(cfg.cooldownIds);
        for (const skill of prev.cooling) {
          if (next.cooling.has(skill) || (only.size > 0 && !only.has(skill) && !only.has(Math.floor(skill / 10_000) * 10_000))) continue;
          const name = snap.effects.known.find((k) => k.skill === skill)?.name;
          raise(`${name ?? 'Umiejętność'} gotowa`, 'party');
        }
      }
      const run = snap.training.last;
      if (run && run.id !== prev.runId) raise(`Koniec próby: ${compact(run.dps)} DPS`, 'party');
      const record = snap.record;
      if (record && record.id !== prev.recordId && snap.settings.training.records) raise(`Nowy rekord: ${record.boss}, ${compact(record.dps)} DPS`, 'party');
      if (cfg.lobbyJoin && prev.lobby && next.lobby) {
        for (const name of next.lobby) if (!prev.lobby.has(name)) raise(`${name} dołączył do drużyny`, 'party');
      }
    }
    watch.current = next;
    if (raised.length === 0) return;
    if (cfg.voice) for (const a of raised) speak(a.text, cfg);
    setAlerts((list) => [...list, ...raised].slice(-6));
  }, [snap]);

  // banners leave after their time
  const bannerMs = (snap?.settings.alerts.bannerSec ?? 6) * 1000;
  useEffect(() => {
    if (alerts.length === 0) return;
    const oldest = Math.min(...alerts.map((a) => a.at));
    const t = window.setTimeout(() => setAlerts((list) => list.filter((a) => Date.now() - a.at < bannerMs)), Math.max(200, oldest + bannerMs - Date.now()));
    return () => window.clearTimeout(t);
  }, [alerts, bannerMs]);

  const banners = useMemo(() => timerNotices.map((n): Alert => ({ id: -n.id, text: n.text, kind: 'timer', at: n.at })), [timerNotices]);
  return banners.length > 0 ? [...alerts, ...banners] : alerts;
}

const KIND_CLASS: Record<Alert['kind'], string> = {
  death: 'border-bad text-bad',
  boss: 'border-accent text-accent',
  net: 'border-ink-mute text-ink',
  party: 'border-good text-good',
  timer: 'border-accent text-ink',
};

export function AlertsFloater({ snap, alerts }: { snap: OverlaySnapshot; alerts: Alert[] }) {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  if (alerts.length === 0 && !editMode && !preview) return null;
  return (
    <Panel id="alerts" title="Alerty" layout={snap.settings.panels.alerts} editMode={editMode}>
      <ul className="m-0 flex list-none flex-col gap-1 p-2" aria-live="assertive">
        {alerts.length === 0 && <li className="px-1 text-[11px] text-ink-mute">Tu pojawią się alerty (śmierć w drużynie, HP bossa, stagger, ping).</li>}
        {alerts.map((a) => (
          <li key={a.id} className={`rounded-[6px] border-l-[3px] bg-row px-2.5 py-1.5 text-[13px] font-bold ${KIND_CLASS[a.kind]}`}>
            {a.text}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// --- fight summary --------------------------------------------------------------------

export interface FightSummary {
  at: number;
  durationMs: number;
  damage: number;
  dps: number;
  share: number;
  rank: number;
  of: number;
  heal: number;
  hps: number;
  deaths: number;
  boss: string | null;
  detail: PlayerDetail | null;
}

/** Catches the end of a fight and keeps its summary for you until it times out or the next fight starts. */
export function useFightSummary(snap: OverlaySnapshot | null): FightSummary | null {
  const [summary, setSummary] = useState<FightSummary | null>(null);
  const wasActive = useRef(false);
  const lastBoss = useRef<string | null>(null);

  useEffect(() => {
    if (!snap) return;
    const { meter } = snap;
    if (meter.focus?.name) lastBoss.current = meter.focus.name;
    const cfg = snap.settings.summary;
    if (meter.active && !wasActive.current) setSummary(null);
    if (!meter.active && wasActive.current && meter.durationMs >= cfg.minFightSec * 1000) {
      const sorted = [...meter.rows].sort((a, b) => b.damage - a.damage);
      const idx = sorted.findIndex((r) => r.isSelf);
      const me = idx >= 0 ? sorted[idx] : null;
      if (me) {
        const base: FightSummary = {
          at: Date.now(),
          durationMs: meter.durationMs,
          damage: me.damage,
          dps: me.dps,
          share: me.share,
          rank: idx + 1,
          of: sorted.length,
          heal: me.heal,
          hps: me.hps,
          deaths: me.deaths,
          boss: lastBoss.current,
          detail: null,
        };
        setSummary(base);
        void window.overlay
          .getDetail(me.card.name, 'live')
          .then((detail) => setSummary((s) => (s && s.at === base.at ? { ...s, detail } : s)))
          .catch(() => undefined);
      }
    }
    wasActive.current = meter.active;
  }, [snap]);

  const hideMs = (snap?.settings.summary.autoHideSec ?? 30) * 1000;
  useEffect(() => {
    if (!summary || hideMs === 0) return;
    const t = window.setTimeout(() => setSummary(null), Math.max(0, summary.at + hideMs - Date.now()));
    return () => window.clearTimeout(t);
  }, [summary, hideMs]);

  return summary;
}

const rate = (n: number, of: number): string => (of > 0 ? percent(n / of) : '—');

export function SummaryFloater({ snap, summary }: { snap: OverlaySnapshot; summary: FightSummary | null }) {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  if (!summary && !editMode && !preview) return null;
  const cfg = snap.settings.summary;
  const d = summary?.detail ?? null;
  return (
    <Panel
      id="summary"
      title="Podsumowanie walki"
      layout={snap.settings.panels.summary}
      editMode={editMode}
      aside={summary && <span className="num">{clock(summary.durationMs)}</span>}
    >
      {!summary ? (
        <p className="m-0 px-3 py-3 text-[11px] text-ink-mute">Pojawi się po zakończonej walce.</p>
      ) : (
        <div className="flex flex-col gap-1.5 p-2.5">
          {summary.boss && <span className="truncate text-[13px] font-bold text-ink">{summary.boss}</span>}
          <dl className="num m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-[12px] text-ink-dim">
            <dt>Obrażenia</dt>
            <dd className="m-0 text-right font-semibold text-ink">{compact(summary.damage)}</dd>
            <dt>DPS</dt>
            <dd className="m-0 text-right font-semibold text-ink">{compact(summary.dps)}</dd>
            <dt>Wkład</dt>
            <dd className="m-0 text-right">{percent(summary.share)}</dd>
            {cfg.showRank && (
              <>
                <dt>Miejsce</dt>
                <dd className="m-0 text-right">
                  {summary.rank} / {summary.of}
                </dd>
              </>
            )}
            {cfg.showHeal && summary.heal > 0 && (
              <>
                <dt>Leczenie (HPS)</dt>
                <dd className="m-0 text-right">
                  {compact(summary.heal)} ({compact(summary.hps)})
                </dd>
              </>
            )}
            {summary.deaths > 0 && (
              <>
                <dt>Śmierci</dt>
                <dd className="m-0 text-right text-bad">{summary.deaths}</dd>
              </>
            )}
          </dl>
          {cfg.showHitRates && d && d.hits > 0 && (
            <dl className="num m-0 grid grid-cols-3 gap-1 text-center text-[11px]">
              {(
                [
                  ['Kryt', d.crit],
                  ['Z tyłu', d.back],
                  ['Parowane', d.parry],
                  ['Perfect', d.perfect],
                  ['Podwójne', d.double],
                  ['Z przodu', d.front],
                ] as const
              ).map(([label, n]) => (
                <div key={label} className="rounded-[6px] bg-row px-1 py-1">
                  <dt className="text-[10px] text-ink-mute">{label}</dt>
                  <dd className="m-0 font-semibold text-ink">{rate(n, d.hits)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </Panel>
  );
}
