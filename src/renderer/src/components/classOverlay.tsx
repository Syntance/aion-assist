import { useContext, useEffect, useRef } from 'react';
import { DEFAULT_CLASS_OVERLAY, type BuffView, type ClassName, type ClassOverlaySettings, type CooldownView, type OverlaySnapshot } from '@shared/types';
import { CLASS_VAR, IconTile } from './effects';
import { speak } from './floaters';
import { GameIcon } from './GameIcon';
import { Panel, PreviewContext } from './Panel';
import { chime } from './popups';
import { useCatalog } from './settingsExtras';

/**
 * Class overlays (as in NotMeter): for the class you play, its main buff drawn big (icon, name, stack segments, time
 * and a bar) with the chosen skills and their cooldowns under it. Each class has its own settings.
 */

export const classOverlayCfg = (snap: OverlaySnapshot, cls: ClassName): ClassOverlaySettings => ({
  ...DEFAULT_CLASS_OVERLAY,
  ...snap.settings.classOverlays[cls],
});

export const selfClass = (snap: OverlaySnapshot): ClassName | null => snap.meter.rows.find((r) => r.isSelf)?.card.className ?? null;

const skillBase = (skill: number): number => Math.floor(skill / 10_000) * 10_000;

/** The main buff on you now (matched by its game-data key or its own id). */
export function mainBuff(self: BuffView[], cfg: ClassOverlaySettings): BuffView | null {
  if (cfg.mainKey === null) return null;
  return self.find((b) => b.key === cfg.mainKey || b.id === cfg.mainKey) ?? null;
}

export interface SkillState {
  skill: number;
  cd: CooldownView | null;
}

/** The chosen skills in their order, each with its running cooldown (null = ready). */
export function skillStates(cooldowns: CooldownView[], cfg: ClassOverlaySettings): SkillState[] {
  return cfg.skills.map((skill) => ({ skill, cd: cooldowns.find((c) => c.skill === skill || skillBase(c.skill) === skill) ?? null }));
}

export interface OverlayView {
  name: string;
  icon: string | null;
  /** Null = the buff is not on you. */
  leftMs: number | null;
  durationMs: number | null;
  stacks: number;
}

const timeText = (ms: number, decimal: boolean): string => (decimal && ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.ceil(ms / 1000)}s`);

/** Just the drawing, shared by the overlay on the game and the preview in the settings. */
export function ClassOverlayView({ cls, cfg, main, skills, skillInfo }: {
  cls: ClassName;
  cfg: ClassOverlaySettings;
  main: OverlayView | null;
  skills: SkillState[];
  skillInfo: (skill: number) => { name: string | null; icon: string | null };
}) {
  const accent = cfg.color ?? CLASS_VAR(cls);
  const active = main !== null && main.leftMs !== null;
  const full = active && cfg.stackSlots > 0 && main.stacks >= cfg.stackSlots;
  const expiring = active && main.leftMs !== null && main.leftMs <= cfg.expiringSec * 1000;
  const frac = active && main.durationMs ? Math.min(1, (main.leftMs ?? 0) / main.durationMs) : 0;
  const size = cfg.size;
  return (
    <div className="flex flex-col gap-2 p-1.5">
      {main && (
        <div className={`flex items-center gap-3 transition-opacity duration-200 ${active ? '' : 'opacity-45'}`}>
          <span
            className="on-game-icon relative block shrink-0 overflow-hidden rounded-[8px]"
            style={{ width: size, height: size, boxShadow: `0 0 0 ${full && cfg.highlightMax ? 2 : 1}px ${full && cfg.highlightMax ? 'oklch(0.84 0.14 85)' : accent}` }}
          >
            <GameIcon icon={main.icon} name={main.name} id={cfg.mainKey ?? 0} size={size} />
          </span>
          <span className="flex min-w-0 flex-col gap-1.5" style={{ width: size * 3 }}>
            <span className="flex items-baseline gap-2">
              {cfg.showName && (
                <span className="on-game min-w-0 truncate font-bold" style={{ color: accent, fontSize: Math.max(12, Math.round(size * 0.24)) }}>
                  {main.name}
                </span>
              )}
              <span
                className={`on-game num ml-auto font-extrabold leading-none ${expiring ? 'text-bad' : 'text-ink'}`}
                style={{ fontSize: Math.max(18, Math.round(size * 0.55)) }}
              >
                {active && main.leftMs !== null ? timeText(main.leftMs, cfg.decimal) : ''}
              </span>
            </span>
            {cfg.stackSlots > 0 && (
              <span className="flex gap-1" role="img" aria-label={`Stacki: ${active ? main.stacks : 0} z ${cfg.stackSlots}`}>
                {Array.from({ length: cfg.stackSlots }, (_, i) => (
                  <span
                    key={i}
                    className="h-[7px] flex-1 rounded-[2px]"
                    style={{ background: active && i < main.stacks ? (full && cfg.highlightMax ? 'oklch(0.84 0.14 85)' : accent) : 'oklch(0.45 0.02 250 / 0.7)' }}
                  />
                ))}
              </span>
            )}
            {cfg.showBar && (
              <span className="block h-[5px] overflow-hidden rounded-full bg-black/45" aria-hidden="true">
                <span className="block h-full" style={{ width: `${frac * 100}%`, background: expiring ? 'var(--color-bad)' : accent }} />
              </span>
            )}
          </span>
        </div>
      )}
      {skills.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {skills.map(({ skill, cd }) => {
            const info = skillInfo(skill);
            return (
              <IconTile
                key={skill}
                id={skill}
                icon={cd?.icon ?? info.icon}
                name={cd?.name ?? info.name}
                title={cd?.name ?? info.name ?? `#${skill}`}
                fraction={cd && cd.totalMs > 0 ? cd.leftMs / cd.totalMs : null}
                timeMs={cd?.leftMs ?? null}
                warnSec={0}
                size={cfg.skillSize}
                stacks={1}
                showTime
                showName={false}
                ready={cd === null}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Pop-up, sound and voice once when the main buff reaches full stacks; again only after they dropped. */
function useMaxStackAlert(snap: OverlaySnapshot, cls: ClassName | null, cfg: ClassOverlaySettings, main: BuffView | null): void {
  const wasFull = useRef(false);
  const full = main !== null && cfg.stackSlots > 0 && main.stacks >= cfg.stackSlots;
  useEffect(() => {
    if (full && !wasFull.current && cfg.alertMax && cls !== null) {
      const alerts = snap.settings.alerts;
      if (cfg.alertSound) chime(alerts.volume);
      if (cfg.alertVoice) speak(`${main?.name ?? 'Buf'}, pełne stacki`, alerts);
    }
    wasFull.current = full;
  }, [full, cfg.alertMax, cfg.alertSound, cfg.alertVoice, cls, main?.name, snap.settings.alerts]);
}

export function ClassOverlayFloater({ snap }: { snap: OverlaySnapshot }) {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  const cls = selfClass(snap);
  const cfg = cls ? classOverlayCfg(snap, cls) : DEFAULT_CLASS_OVERLAY;
  const buff = mainBuff(snap.effects.self, cfg);
  const cat = useCatalog();
  useMaxStackAlert(snap, cls, cfg, buff);
  if (!cls) return editMode ? <Hint snap={snap} text="Nakładka klasy pojawi się, gdy aplikacja rozpozna twoją klasę." /> : null;
  if (!cfg.enabled) return editMode ? <Hint snap={snap} text="Nakładka dla tej klasy jest wyłączona (Ustawienia → Nakładki klas)." /> : null;
  const inCombat = snap.meter.active || snap.pvp.active;
  const hidden = (cfg.onlyInCombat && !inCombat) || (cfg.hideInactive && buff === null);
  if (hidden && !editMode) return null;
  const known = new Map(snap.effects.known.map((k) => [skillBase(k.skill), k]));
  const entry = cat?.effects.find((e) => e.key === cfg.mainKey) ?? null;
  const main: OverlayView | null =
    cfg.mainKey === null
      ? null
      : buff
        ? { name: buff.name ?? entry?.name ?? 'Buf', icon: buff.icon ?? entry?.icon ?? null, leftMs: buff.leftMs, durationMs: buff.durationMs, stacks: buff.stacks }
        : { name: entry?.name ?? 'Główny buf', icon: entry?.icon ?? null, leftMs: null, durationMs: null, stacks: 0 };
  return (
    <Panel id="classOverlay" title="Nakładka klasy" layout={snap.settings.panels.classOverlay} editMode={editMode} bare>
      <ClassOverlayView
        cls={cls}
        cfg={cfg}
        main={main}
        skills={skillStates(snap.effects.cooldowns, cfg)}
        skillInfo={(skill) => {
          const k = known.get(skill);
          const c = cat?.skills.find((x) => x.skill === skill);
          return { name: k?.name ?? c?.name ?? null, icon: k?.icon ?? c?.icon ?? null };
        }}
      />
    </Panel>
  );
}

function Hint({ snap, text }: { snap: OverlaySnapshot; text: string }) {
  return (
    <Panel id="classOverlay" title="Nakładka klasy" layout={snap.settings.panels.classOverlay} editMode bare>
      <p className="m-0 p-2 text-[11.5px] text-ink-dim">{text}</p>
    </Panel>
  );
}
