import type { BuffView, ClassName, CooldownView, EffectsUiSettings, OverlaySnapshot, PanelId } from '@shared/types';
import { Panel } from './Panel';

/** Buff bars (yours, the party's, the boss's) and the cooldown panel: tiles with a clock wipe and the time left. */

const secText = (ms: number): string => {
  const s = ms / 1000;
  if (s < 10) return s.toFixed(1);
  if (s < 60) return String(Math.ceil(s));
  return `${Math.floor(s / 60)}:${String(Math.ceil(s % 60) % 60).padStart(2, '0')}`;
};

/** Two letters for the tile (no icons: the game data with them is not read). */
const initials = (name: string | null, id: number): string => {
  if (!name) return String(id).slice(-3);
  const words = name.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
};

function Tile({ label, title, fraction, timeMs, warnSec, size, mine, stacks, showTime, showName, name, done }: {
  label: string;
  title: string;
  /** 0..1 of the time left; null = no end. */
  fraction: number | null;
  timeMs: number | null;
  warnSec: number;
  size: number;
  mine: boolean;
  stacks: number;
  showTime: boolean;
  showName: boolean;
  name: string | null;
  done?: boolean;
}) {
  const warn = timeMs !== null && timeMs <= warnSec * 1000;
  const wipe = fraction === null ? 0 : 1 - Math.min(1, Math.max(0, fraction));
  return (
    <li className="flex flex-col items-center gap-0.5" title={title} style={{ width: size }}>
      <span
        className={`relative grid place-items-center overflow-hidden rounded-[7px] font-bold ring-1 ${mine ? 'bg-accent/25 text-accent ring-accent/60' : 'bg-row text-ink ring-line'} ${done ? 'ring-2 ring-good' : ''}`}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }}
      >
        {label}
        {wipe > 0 && (
          <span className="absolute inset-0" style={{ background: `conic-gradient(rgb(0 0 0 / 0.55) ${wipe * 360}deg, transparent 0)` }} aria-hidden="true" />
        )}
        {stacks > 1 && <span className="num absolute right-0.5 bottom-0 text-[10px] text-ink">{stacks}</span>}
      </span>
      {showTime && timeMs !== null && <span className={`num text-[11px] leading-none font-semibold ${warn ? 'text-bad' : 'text-ink'}`}>{secText(timeMs)}</span>}
      {showName && name && <span className="w-full truncate text-center text-[9px] leading-none text-ink-mute">{name}</span>}
    </li>
  );
}

/** Filters and orders the effects as the settings say. */
export function arrangeBuffs(list: BuffView[], cfg: EffectsUiSettings, onlyMine: boolean): BuffView[] {
  const hidden = new Set(cfg.hidden);
  const pinned = new Set(cfg.pinned);
  const kept = list.filter((b) => !hidden.has(b.id) && (cfg.showPermanent || b.leftMs !== null || pinned.has(b.id)) && (!onlyMine || b.mine));
  const order = (a: BuffView, b: BuffView): number => {
    if (cfg.sort === 'name') return (a.name ?? '').localeCompare(b.name ?? '');
    if (cfg.sort === 'left') return (a.leftMs ?? Infinity) - (b.leftMs ?? Infinity);
    return 0; // newest: as the engine sends them
  };
  const first = kept.filter((b) => pinned.has(b.id)).sort(order);
  const rest = kept.filter((b) => !pinned.has(b.id)).sort(order);
  const limit = cfg.maxShown === 0 ? Infinity : Math.max(cfg.maxShown, first.length);
  return [...first, ...rest].slice(0, limit);
}

function BuffRow({ buffs, cfg }: { buffs: BuffView[]; cfg: EffectsUiSettings }) {
  return (
    <ul className={`m-0 flex list-none gap-1.5 p-0 ${cfg.layout === 'column' ? 'flex-col' : 'flex-wrap'}`}>
      {buffs.map((b) => (
        <Tile
          key={b.id}
          label={initials(b.name, b.id)}
          title={`${b.name ?? `Efekt #${b.id}`}${b.leftMs !== null ? ` · ${secText(b.leftMs)} s` : ''}${b.mine ? ' · twój' : ''}`}
          fraction={b.leftMs !== null && b.durationMs ? b.leftMs / b.durationMs : null}
          timeMs={b.leftMs}
          warnSec={cfg.warnSec}
          size={cfg.iconSize}
          mine={b.mine}
          stacks={b.stacks}
          showTime={cfg.showTime}
          showName={cfg.showNames}
          name={b.name}
        />
      ))}
    </ul>
  );
}

function useShown(snap: OverlaySnapshot, hasContent: boolean): { show: boolean; editMode: boolean } {
  const editMode = snap.editMode || snap.altMode;
  const cfg = snap.settings.effectsUi;
  const show = hasContent && (!cfg.onlyInCombat || snap.meter.active || snap.pvp.active);
  return { show: show || editMode, editMode };
}

function BarPanel({ snap, id, title, buffs, empty }: { snap: OverlaySnapshot; id: PanelId; title: string; buffs: BuffView[]; empty: string }) {
  const { show, editMode } = useShown(snap, buffs.length > 0);
  if (!show) return null;
  return (
    <Panel id={id} title={title} layout={snap.settings.panels[id]} editMode={editMode}>
      <div className="p-2">{buffs.length === 0 ? <p className="m-0 text-[11px] text-ink-mute">{empty}</p> : <BuffRow buffs={buffs} cfg={snap.settings.effectsUi} />}</div>
    </Panel>
  );
}

export function BuffsFloater({ snap }: { snap: OverlaySnapshot }) {
  const buffs = arrangeBuffs(snap.effects.self, snap.settings.effectsUi, false);
  return <BarPanel snap={snap} id="buffs" title="Twoje bufy" buffs={buffs} empty="Tu pojawią się efekty na twojej postaci." />;
}

export function DebuffsFloater({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.effectsUi;
  const buffs = arrangeBuffs(snap.effects.target, cfg, cfg.onlyMine);
  return <BarPanel snap={snap} id="debuffs" title="Debuffy na bossie" buffs={buffs} empty="Tu pojawią się efekty na bossie, którego bijesz." />;
}

const CLASS_VAR = (c: ClassName | null): string => (c ? `var(--color-cls-${c})` : 'var(--color-ink-mute)');

export function PartyBuffsFloater({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.effectsUi;
  const members = snap.effects.party.map((m) => ({ ...m, buffs: arrangeBuffs(m.buffs, cfg, cfg.onlyMine) }));
  const { show, editMode } = useShown(snap, members.some((m) => m.buffs.length > 0));
  if (!show) return null;
  return (
    <Panel id="partyBuffs" title="Bufy drużyny" layout={snap.settings.panels.partyBuffs} editMode={editMode}>
      <div className="flex flex-col gap-1.5 p-2">
        {members.length === 0 && <p className="m-0 text-[11px] text-ink-mute">Tu pojawią się efekty na członkach twojej drużyny.</p>}
        {members.map((m) => (
          <div key={m.name} className="flex items-start gap-2">
            <span className="w-20 shrink-0 truncate pt-1 text-[11px] font-semibold" style={{ color: CLASS_VAR(m.className) }}>
              {m.name}
            </span>
            {m.buffs.length > 0 ? <BuffRow buffs={m.buffs} cfg={cfg} /> : <span className="pt-1 text-[11px] text-ink-mute">—</span>}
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
  const keep = (skill: number): boolean => tracked.size === 0 || tracked.has(skill);
  const running = snap.effects.cooldowns.filter((c) => keep(c.skill) && c.totalMs >= cfg.minCooldownSec * 1000 && !cfg.hidden.includes(c.skill));
  const out = running.map((cd) => ({ cd, ready: false }));
  if (cfg.showReady) {
    const busy = new Set(running.map((c) => c.skill));
    for (const k of snap.effects.known) {
      if (busy.has(k.skill) || !keep(k.skill) || k.cooldownMs < cfg.minCooldownSec * 1000 || cfg.hidden.includes(k.skill)) continue;
      out.push({ cd: { skill: k.skill, name: k.name, leftMs: 0, totalMs: k.cooldownMs }, ready: true });
    }
  }
  return out;
}

export function CooldownsFloater({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.effectsUi;
  const list = cooldownList(snap);
  const { show, editMode } = useShown(snap, list.length > 0);
  if (!show) return null;
  return (
    <Panel id="cooldowns" title="Cooldowny" layout={snap.settings.panels.cooldowns} editMode={editMode}>
      <div className="p-2">
        {list.length === 0 ? (
          <p className="m-0 text-[11px] text-ink-mute">Tu pojawią się twoje umiejętności na cooldownie. Długości cooldownów aplikacja uczy się z twoich użyć.</p>
        ) : (
          <ul className={`m-0 flex list-none gap-1.5 p-0 ${cfg.layout === 'column' ? 'flex-col' : 'flex-wrap'}`}>
            {list.map(({ cd, ready }) => (
              <Tile
                key={cd.skill}
                label={initials(cd.name, cd.skill)}
                title={`${cd.name ?? `Umiejętność #${cd.skill}`} · cooldown ${secText(cd.totalMs)} s`}
                fraction={ready ? null : cd.leftMs / cd.totalMs}
                timeMs={ready ? null : cd.leftMs}
                warnSec={cfg.warnSec}
                size={cfg.iconSize}
                mine
                stacks={1}
                showTime={cfg.showTime}
                showName={cfg.showNames}
                name={cd.name}
                done={ready}
              />
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
