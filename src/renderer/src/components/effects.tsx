import { useContext } from 'react';
import type { BuffView, ClassName, CooldownView, EffectsUiSettings, OverlaySnapshot } from '@shared/types';
import { GameIcon } from './GameIcon';
import { MarkGlyph, type TileMark } from './marks';
import { Panel, PreviewContext } from './Panel';

/**
 * Buff bars (yours, the party's, the boss's) and the cooldown panel. Drawn bare on the game: icons with the time left,
 * no window around them (the frame shows only in layout-edit mode so they can be moved).
 */

export const secText = (ms: number): string => {
  const s = ms / 1000;
  if (s < 10) return s.toFixed(1);
  if (s < 60) return String(Math.ceil(s));
  return `${Math.floor(s / 60)}:${String(Math.ceil(s % 60) % 60).padStart(2, '0')}`;
};

const titleOf = (b: BuffView): string =>
  `${b.name ?? `Efekt #${b.id}`}${b.leftMs !== null ? ` · ${secText(b.leftMs)} s` : ''}${b.mine ? ' · twój' : ''} · nr ${b.key}`;

/** One icon with a clock wipe over it, the stack count and the time under it. */
export function IconTile({ id, icon, name, title, fraction, timeMs, warnSec, size, stacks, showTime, showName, debuff, ready, tone, mark, amount }: {
  id: number;
  icon: string | null;
  name: string | null;
  title: string;
  /** 0..1 of the time left; null = no end. */
  fraction: number | null;
  timeMs: number | null;
  warnSec: number;
  size: number;
  stacks: number;
  showTime: boolean;
  showName: boolean;
  debuff?: boolean;
  ready?: boolean;
  /** immune: cannot be hurt or stunned now; control: stunned, thrown, rooted. */
  tone?: 'immune' | 'control';
  /** What the effect does (a shield, invulnerability...), drawn as the settings want it. */
  mark?: TileMark | null;
  /** Written over the icon: what a shield still takes. */
  amount?: string | null;
}) {
  const warn = timeMs !== null && timeMs <= warnSec * 1000;
  const wipe = fraction === null ? 0 : 1 - Math.min(1, Math.max(0, fraction));
  const badge = Math.max(12, Math.round(size * 0.46));
  return (
    <li className="flex flex-col items-center gap-0.5" title={title} style={{ width: size }}>
      <span
        className={`on-game-icon relative block overflow-hidden rounded-[5px] bg-panel-head/70 text-ink ${debuff ? 'outline outline-1 outline-bad/80' : ''} ${ready ? 'outline outline-2 outline-good' : ''} ${tone === 'immune' ? 'outline outline-2 outline-accent' : tone === 'control' ? 'outline outline-2 outline-bad' : ''}`}
        style={{ width: size, height: size, ...(mark?.frame ? { outline: `${size >= 28 ? 3 : 2}px solid ${mark.color}` } : {}) }}
      >
        {mark?.replace ? (
          <span className="flex size-full items-center justify-center" style={{ color: mark.color }}>
            <MarkGlyph mark={mark.mark} size={Math.round(size * 0.7)} />
          </span>
        ) : (
          <GameIcon icon={icon} name={name} id={id} size={size} />
        )}
        {wipe > 0 && <span className="absolute inset-0" style={{ background: `conic-gradient(rgb(0 0 0 / 0.6) ${wipe * 360}deg, transparent 0)` }} aria-hidden="true" />}
        {mark?.badge && (
          <span className="absolute top-0 left-0 flex items-center justify-center rounded-br-[5px] text-black" style={{ width: badge, height: badge, background: mark.color }}>
            <MarkGlyph mark={mark.mark} size={badge - 3} />
          </span>
        )}
        {amount && <span className="num absolute inset-x-0 bottom-0 bg-black/70 text-center text-[9.5px] leading-[1.25] font-bold text-ink">{amount}</span>}
        {stacks > 1 && !amount && <span className="on-game num absolute right-0.5 bottom-0 text-[10px] font-bold text-ink">{stacks}</span>}
      </span>
      {showTime && timeMs !== null && <span className={`on-game num text-[11px] leading-none font-bold ${warn ? 'text-bad' : 'text-ink'}`}>{secText(timeMs)}</span>}
      {showName && name && <span className="on-game w-full truncate text-center text-[9px] leading-none font-semibold text-ink">{name}</span>}
    </li>
  );
}

const inList = (list: number[], b: BuffView): boolean => list.includes(b.key) || list.includes(b.id);

/** Filters and orders the effects as the settings say. `tracked` empty = every effect. */
export function arrangeBuffs(list: BuffView[], cfg: EffectsUiSettings, onlyMine: boolean, tracked: number[] = []): BuffView[] {
  const kept = list.filter(
    (b) =>
      !inList(cfg.hidden, b) &&
      (tracked.length === 0 || inList(tracked, b) || inList(cfg.pinned, b)) &&
      (cfg.showScrolls || b.skill !== null || b.kind === 'debuff') &&
      (cfg.showPermanent || b.leftMs !== null || inList(cfg.pinned, b)) &&
      (!onlyMine || b.mine),
  );
  const order = (a: BuffView, b: BuffView): number => {
    if (cfg.sort === 'name') return (a.name ?? '').localeCompare(b.name ?? '');
    if (cfg.sort === 'left') return (a.leftMs ?? Infinity) - (b.leftMs ?? Infinity);
    return 0; // newest: as the engine sends them
  };
  // pinned ones keep the order they were picked in (the user arranges them in the settings)
  const rank = (b: BuffView): number => {
    const i = cfg.pinned.indexOf(b.key);
    return i >= 0 ? i : cfg.pinned.indexOf(b.id);
  };
  const first = kept.filter((b) => inList(cfg.pinned, b)).sort((a, b) => rank(a) - rank(b));
  const rest = kept.filter((b) => !inList(cfg.pinned, b)).sort(order);
  const limit = cfg.maxShown === 0 ? Infinity : Math.max(cfg.maxShown, first.length);
  return [...first, ...rest].slice(0, limit);
}

function IconRow({ buffs, cfg, size }: { buffs: BuffView[]; cfg: EffectsUiSettings; size?: number }) {
  return (
    <ul className={`m-0 flex list-none gap-1.5 p-0 ${cfg.layout === 'column' ? 'flex-col' : 'flex-wrap'}`}>
      {buffs.map((b) => (
        <IconTile
          key={b.id}
          id={b.id}
          icon={b.icon}
          name={b.name}
          title={titleOf(b)}
          fraction={b.leftMs !== null && b.durationMs ? b.leftMs / b.durationMs : null}
          timeMs={b.leftMs}
          warnSec={cfg.warnSec}
          size={size ?? cfg.iconSize}
          stacks={b.stacks}
          showTime={cfg.showTime}
          showName={cfg.showNames}
          debuff={b.kind === 'debuff'}
        />
      ))}
    </ul>
  );
}

const warnClass = (b: BuffView, cfg: EffectsUiSettings, calm: string): string => ((b.leftMs ?? Infinity) <= cfg.warnSec * 1000 ? 'text-bad' : calm);

/** List: the soonest-ending buff large on top, the others as icon + name + time with a thin bar, untimed ones last. */
function BuffList({ buffs, cfg }: { buffs: BuffView[]; cfg: EffectsUiSettings }) {
  const timed = buffs.filter((b) => b.leftMs !== null);
  const untimed = buffs.filter((b) => b.leftMs === null);
  const lead = cfg.showLead ? timed[0] : undefined;
  const rest = cfg.showLead ? timed.slice(1) : timed;
  const big = cfg.leadSize;
  const leadText = Math.max(12, Math.round(big * 0.38));
  const icon = cfg.rowIconSize;
  const text = cfg.rowTextSize;
  return (
    <div className="flex flex-col items-center gap-1.5">
      {lead && (
        <div className="flex items-center gap-2" title={titleOf(lead)}>
          <span className="on-game-icon relative block overflow-hidden rounded-[6px] ring-1 ring-accent/60" style={{ width: big, height: big }}>
            <GameIcon icon={lead.icon} name={lead.name} id={lead.id} size={big} />
            {lead.stacks > 1 && <span className="on-game num absolute right-0.5 bottom-0 text-[11px] font-bold text-ink">{lead.stacks}</span>}
          </span>
          <span className="flex flex-col">
            <span className="on-game leading-tight font-bold text-[oklch(0.86_0.12_85)]" style={{ fontSize: leadText }}>{lead.name ?? `Efekt #${lead.id}`}</span>
            <span className={`on-game num leading-tight font-bold ${warnClass(lead, cfg, 'text-ink')}`} style={{ fontSize: leadText - 1 }}>{secText(lead.leftMs ?? 0)}s</span>
          </span>
        </div>
      )}
      {rest.length > 0 && (
        <ul className="m-0 grid list-none gap-x-3 gap-y-1 p-0" style={{ gridTemplateColumns: `repeat(${cfg.listColumns}, minmax(0, auto))`, fontSize: text }}>
          {rest.map((b) => {
            const frac = b.durationMs ? Math.min(1, (b.leftMs ?? 0) / b.durationMs) : 1;
            return (
              <li key={b.id} className="flex min-w-0 flex-col gap-0.5" title={titleOf(b)}>
                <span className="flex min-w-0 items-center gap-1">
                  <span className="on-game-icon block shrink-0 overflow-hidden rounded-[3px]">
                    <GameIcon icon={b.icon} name={b.name} id={b.id} size={icon} />
                  </span>
                  <span className="on-game min-w-0 truncate font-bold text-ink">{b.name ?? `#${b.id}`}</span>
                  <span className={`on-game num ml-auto shrink-0 font-bold ${warnClass(b, cfg, 'text-ink-dim')}`}>{secText(b.leftMs ?? 0)}s</span>
                </span>
                {cfg.listBars && (
                  <span className="block h-[2px] overflow-hidden rounded-full bg-black/40" aria-hidden="true">
                    <span className="block h-full bg-accent" style={{ width: `${frac * 100}%` }} />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {untimed.map((b) => (
        <span key={b.id} className="flex items-center gap-1" title={titleOf(b)} style={{ fontSize: text }}>
          <span className="on-game-icon block overflow-hidden rounded-[3px]">
            <GameIcon icon={b.icon} name={b.name} id={b.id} size={icon} />
          </span>
          <span className="on-game font-bold text-ink">{b.name ?? `#${b.id}`}</span>
          <span className="on-game font-semibold text-good">stały</span>
        </span>
      ))}
    </div>
  );
}

function useShown(snap: OverlaySnapshot, hasContent: boolean): { show: boolean; editMode: boolean; hint: boolean } {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  const cfg = snap.settings.effectsUi;
  const show = hasContent && (!cfg.onlyInCombat || snap.meter.active || snap.pvp.active);
  return { show: show || editMode || preview, editMode, hint: editMode || preview };
}

const Empty = ({ text, show }: { text: string; show: boolean }) => (show ? <p className="on-game m-0 text-[11px] text-ink-dim">{text}</p> : null);

export function BuffsFloater({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.effectsUi;
  const buffs = arrangeBuffs(snap.effects.self, cfg, false, cfg.trackedBuffs);
  const { show, editMode, hint } = useShown(snap, buffs.length > 0);
  if (!show) return null;
  return (
    <Panel id="buffs" title="Twoje bufy" layout={snap.settings.panels.buffs} editMode={editMode} bare>
      <div className="p-1.5">
        {buffs.length === 0 ? (
          <Empty show={hint} text="Tu pojawią się efekty na twojej postaci." />
        ) : cfg.buffStyle === 'list' ? (
          <BuffList buffs={buffs} cfg={cfg} />
        ) : (
          <IconRow buffs={buffs} cfg={cfg} />
        )}
      </div>
    </Panel>
  );
}

export function DebuffsFloater({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.effectsUi;
  const buffs = arrangeBuffs(snap.effects.target, cfg, cfg.onlyMine, cfg.trackedDebuffs);
  const { show, editMode, hint } = useShown(snap, buffs.length > 0);
  if (!show) return null;
  return (
    <Panel id="debuffs" title="Debuffy na bossie" layout={snap.settings.panels.debuffs} editMode={editMode} bare>
      <div className="p-1.5">{buffs.length === 0 ? <Empty show={hint} text="Tu pojawią się efekty na bossie, którego bijesz." /> : <IconRow buffs={buffs} cfg={cfg} />}</div>
    </Panel>
  );
}

export const CLASS_VAR = (c: ClassName | null): string => (c ? `var(--color-cls-${c})` : 'var(--color-ink-dim)');

export function PartyBuffsFloater({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.effectsUi;
  const members = snap.effects.party.map((m) => ({ ...m, buffs: arrangeBuffs(m.buffs, cfg, cfg.onlyMine, cfg.trackedBuffs) })).filter((m) => m.buffs.length > 0);
  const { show, editMode, hint } = useShown(snap, members.some((m) => m.buffs.length > 0));
  if (!show) return null;
  const size = Math.max(20, Math.round(cfg.iconSize * 0.75));
  return (
    <Panel id="partyBuffs" title="Bufy drużyny" layout={snap.settings.panels.partyBuffs} editMode={editMode} bare>
      <div className="flex flex-col gap-1.5 p-1.5">
        {members.length === 0 && <Empty show={hint} text="Tu pojawią się efekty na członkach twojej drużyny." />}
        {members.map((m) => (
          <div key={m.name} className="flex items-center gap-2">
            <span className="on-game w-20 shrink-0 truncate text-[11px] font-bold" style={{ color: CLASS_VAR(m.className) }}>
              {m.name}
            </span>
            <IconRow buffs={m.buffs} cfg={{ ...cfg, layout: 'row' }} size={size} />
          </div>
        ))}
      </div>
    </Panel>
  );
}

/** Your cooldowns plus, when set, the tracked skills that are ready. */
export function cooldownList(snap: OverlaySnapshot): { cd: CooldownView; ready: boolean }[] {
  const cfg = snap.settings.effectsUi;
  const tracked = new Set(cfg.tracked);
  const keep = (skill: number): boolean => tracked.size === 0 || tracked.has(Math.floor(skill / 10_000) * 10_000) || tracked.has(skill);
  const running = snap.effects.cooldowns.filter((c) => keep(c.skill) && c.totalMs >= cfg.minCooldownSec * 1000 && !cfg.hidden.includes(c.skill));
  const out = running.map((cd) => ({ cd, ready: false }));
  if (cfg.showReady) {
    const busy = new Set(running.map((c) => c.skill));
    for (const k of snap.effects.known) {
      if (busy.has(k.skill) || !keep(k.skill) || k.cooldownMs < cfg.minCooldownSec * 1000 || cfg.hidden.includes(k.skill)) continue;
      out.push({ cd: { skill: k.skill, name: k.name, icon: k.icon, leftMs: 0, totalMs: k.cooldownMs }, ready: true });
    }
  }
  return out;
}

export function CooldownsFloater({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.effectsUi;
  const list = cooldownList(snap);
  const { show, editMode, hint } = useShown(snap, list.length > 0);
  if (!show) return null;
  return (
    <Panel id="cooldowns" title="Cooldowny" layout={snap.settings.panels.cooldowns} editMode={editMode} bare>
      <div className="p-1.5">
        {list.length === 0 ? (
          <Empty show={hint} text="Tu pojawią się twoje umiejętności na cooldownie." />
        ) : (
          <ul className={`m-0 flex list-none gap-1.5 p-0 ${cfg.layout === 'column' ? 'flex-col' : 'flex-wrap'}`}>
            {list.map(({ cd, ready }) => (
              <IconTile
                key={cd.skill}
                id={cd.skill}
                icon={cd.icon}
                name={cd.name}
                title={`${cd.name ?? `Umiejętność #${cd.skill}`} · cooldown ${secText(cd.totalMs)} s`}
                fraction={ready ? null : cd.leftMs / cd.totalMs}
                timeMs={ready ? null : cd.leftMs}
                warnSec={cfg.warnSec}
                size={cfg.iconSize}
                stacks={1}
                showTime={cfg.showTime}
                showName={cfg.showNames}
                ready={ready}
              />
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
