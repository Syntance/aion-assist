import { useContext, useEffect, useRef, useState } from 'react';
import type { CastLogSettings, OverlaySnapshot } from '@shared/types';
import { GameIcon } from './GameIcon';
import { Panel, PreviewContext } from './Panel';

/** "Used skills": the skills you just used, as icons that stay for a few seconds and fade out. */

export interface CastEntry {
  id: number;
  skill: number;
  name: string | null;
  icon: string | null;
  agoMs: number;
}

const base = (skill: number): number => Math.floor(skill / 10_000) * 10_000;

/** What the floater shows: still in time, the picked skills only, newest first or last, at most maxShown. */
export function visibleCasts(casts: CastEntry[], cfg: CastLogSettings, hasCooldown: (skill: number) => boolean): CastEntry[] {
  const picked = new Set(cfg.skillIds);
  const kept = casts.filter(
    (c) => c.agoMs < cfg.showSec * 1000 && (picked.size === 0 || picked.has(base(c.skill)) || picked.has(c.skill)) && (!cfg.onlyWithCooldown || hasCooldown(base(c.skill))),
  );
  const newest = [...kept].sort((a, b) => b.id - a.id).slice(0, cfg.maxShown);
  return cfg.newestFirst ? newest : newest.reverse();
}

const SAMPLE: CastEntry[] = [
  { id: -1, skill: 13_060_000, name: 'Ambush', icon: 'AS_SKILL_006', agoMs: 300 },
  { id: -2, skill: 13_350_000, name: 'Heart Gore', icon: null, agoMs: 1200 },
  { id: -3, skill: 13_100_000, name: 'Savage Roar', icon: null, agoMs: 2300 },
  { id: -4, skill: 13_130_000, name: 'Shadow Walk', icon: null, agoMs: 3600 },
];

export function CastLogView({ casts, cfg }: { casts: CastEntry[]; cfg: CastLogSettings }) {
  const size = cfg.iconSize;
  const column = cfg.layout === 'column';
  return (
    <ul className={`m-0 flex list-none gap-1.5 p-1 ${column ? 'flex-col' : 'flex-row flex-wrap items-start'}`} aria-label="Użyte umiejętności">
      {casts.map((c) => {
        const life = Math.min(1, c.agoMs / (cfg.showSec * 1000));
        // fade over the last third of its time
        const opacity = cfg.fade ? Math.min(1, Math.max(0.15, (1 - life) * 3)) : 1;
        const name = c.name ?? `#${c.skill}`;
        return (
          <li key={c.id} className={`popup-in flex items-center gap-2 ${column ? '' : 'flex-col'}`} style={{ opacity, transition: 'opacity 200ms linear' }} title={name}>
            <span className="on-game-icon relative block shrink-0 overflow-hidden rounded-[7px] ring-1 ring-white/25" style={{ width: size, height: size }}>
              <GameIcon icon={c.icon} name={name} id={c.skill} size={size} />
            </span>
            {(cfg.showName || cfg.showAgo) && (
              <span className={`flex min-w-0 flex-col ${column ? '' : 'items-center'}`}>
                {cfg.showName && (
                  <span className="on-game truncate text-[11.5px] font-bold text-ink" style={{ maxWidth: column ? 220 : size + 24 }}>
                    {name}
                  </span>
                )}
                {cfg.showAgo && <span className="on-game num text-[10.5px] font-semibold text-ink-dim">{(c.agoMs / 1000).toFixed(1)} s temu</span>}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function CastLogFloater({ snap }: { snap: OverlaySnapshot }) {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  const cfg = snap.settings.castLog;
  const known = new Set(snap.effects.known.map((k) => base(k.skill)));
  // the times are from the snapshot: add what passed since it came, and keep a clock while something is shown
  const got = useRef({ casts: snap.effects.casts, at: Date.now() });
  if (got.current.casts !== snap.effects.casts) got.current = { casts: snap.effects.casts, at: Date.now() };
  const since = Date.now() - got.current.at;
  const live = visibleCasts(
    snap.effects.casts.map((c) => ({ ...c, agoMs: c.agoMs + since })),
    cfg,
    (skill) => known.has(skill),
  );
  const [, tick] = useState(0);
  const showing = live.length > 0;
  useEffect(() => {
    if (!showing) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 200);
    return () => window.clearInterval(timer);
  }, [showing]);
  const casts = live.length > 0 ? live : editMode || preview ? visibleCasts(SAMPLE, cfg, () => true) : [];
  if (casts.length === 0) return null;
  return (
    <Panel id="castLog" title="Użyte umiejętności" layout={snap.settings.panels.castLog} editMode={editMode} bare>
      <CastLogView casts={casts} cfg={cfg} />
    </Panel>
  );
}
