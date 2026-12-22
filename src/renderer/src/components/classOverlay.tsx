import { useContext, useEffect, useRef } from 'react';
import { DEFAULT_CLASS_OVERLAY, type BuffView, type ClassName, type ClassOverlaySettings, type CooldownView, type GameCatalog, type OverlaySnapshot } from '@shared/types';
import { compact } from '../format';
import { ClassIcon } from './ClassIcon';
import { CLASS_VAR, IconTile } from './effects';
import { speak } from './floaters';
import { GameIcon } from './GameIcon';
import { Panel, PreviewContext } from './Panel';
import { chime } from './popups';
import { useCatalog } from './settingsExtras';

/**
 * Class overlays: each class has its own main display. Most are a buff with stacks drawn big
 * (Bloodlust, Inspiration, Winter's Fragment...), some add a second stack buff (Insignia, Elemental Fusion), the
 * Cleric gets the party's HP and the Chanter the chosen effects beside each party member. The chosen skills and
 * their cooldowns sit under it. Each class has its own settings.
 */

export interface ClassInfo {
  /** The main buff's name in the game data (picked for you when you switch the overlay on). */
  main: string | null;
  slots: number;
  /** A second buff with stacks, in a small row. */
  second: { name: string; slots: number } | null;
  /** Segment colours by stage (Sorcerer's fragments). */
  stages: string[];
  /** 'hp': the party's HP is the main display; 'effects': chosen effects beside each member. */
  party: 'hp' | 'effects' | null;
  /** What the class's main display is, shown in the settings. */
  about: string;
  /** Something we can not show yet. */
  note: string | null;
}

export const CLASS_INFO: Record<ClassName, ClassInfo> = {
  gladiator: { main: 'Attack Preparation', slots: 3, second: null, stages: [], party: null, about: 'Stacki przygotowania ataku. Może chować się przy 0 stackach.', note: null },
  templar: { main: 'Judgment', slots: 2, second: null, stages: ['#5aa0ff', '#5aa0ff'], party: null, about: 'Stacki przygotowania (niebieskie) i buf Judgment.', note: null },
  ranger: { main: 'Inspiration', slots: 0, second: { name: 'Barrage', slots: 3 }, stages: [], party: null, about: 'Buf Inspiration, a pod nim Barrage ze stackami.', note: null },
  assassin: { main: 'Bloodlust', slots: 3, second: { name: 'Insignia', slots: 5 }, stages: [], party: null, about: 'Bloodlust ze stackami i czasem oraz Insignia (do 5 stacków).', note: null },
  sorcerer: { main: "Winter's Fragment", slots: 3, second: { name: 'Hellfire', slots: 0 }, stages: ['#7fd3ff', '#4f9bff', '#b48cf0'], party: null, about: "Fragmenty Winter's Fragment w kolorach etapów, obok Hellfire (cooldown i czas bufa).", note: null },
  spiritmaster: { main: "Spirit's Descent", slots: 0, second: { name: 'Elemental Fusion', slots: 3 }, stages: [], party: null, about: "Spirit's Descent i Elemental Fusion ze stackami.", note: null },
  cleric: { main: null, slots: 0, second: null, stages: [], party: 'hp', about: 'HP drużyny: do 5 osób bez ciebie, z klasą, nickiem, HP i paskiem.', note: null },
  chanter: { main: null, slots: 0, second: null, stages: [], party: 'effects', about: 'Drużyna z wybranymi efektami (mantry, bufy) przy osobach, które je mają.', note: null },
  brawler: {
    main: 'Rampage',
    slots: 0,
    second: null,
    stages: [],
    party: null,
    about: 'Rampage i umiejętności z cooldownami.',
    note: 'Paska Rage jeszcze nie odczytujemy z pakietów gry. Pojawi się, gdy znajdziemy, gdzie gra go wysyła.',
  },
};

/** What a class starts with before you change anything (stack counts, stage colours, party display). */
export function classDefaults(cls: ClassName): ClassOverlaySettings {
  const info = CLASS_INFO[cls];
  return {
    ...DEFAULT_CLASS_OVERLAY,
    stackSlots: info.slots,
    secondSlots: info.second?.slots ?? 0,
    segmentColors: info.stages,
    party: { ...DEFAULT_CLASS_OVERLAY.party, show: info.party !== null },
  };
}

export const classOverlayCfg = (snap: OverlaySnapshot, cls: ClassName): ClassOverlaySettings => ({
  ...classDefaults(cls),
  ...snap.settings.classOverlays[cls],
});

/** The class's own buff by name in the game data (for the suggested main and second buff). */
export function findClassEffect(cat: GameCatalog | null, cls: ClassName, name: string | null): number | null {
  if (!cat || !name) return null;
  const own = cat.effects.filter((e) => e.name === name && e.kind !== 'debuff');
  return (own.find((e) => e.cls === cls) ?? own[0])?.key ?? null;
}

export const selfClass = (snap: OverlaySnapshot): ClassName | null => snap.meter.rows.find((r) => r.isSelf)?.card.className ?? null;

const skillBase = (skill: number): number => Math.floor(skill / 10_000) * 10_000;

/** A buff on you now (matched by its game-data key or its own id). */
export function findBuff(self: BuffView[], key: number | null): BuffView | null {
  if (key === null) return null;
  return self.find((b) => b.key === key || b.id === key) ?? null;
}

/** The main buff on you now. */
export const mainBuff = (self: BuffView[], cfg: ClassOverlaySettings): BuffView | null => findBuff(self, cfg.mainKey);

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

export interface PartyMemberView {
  name: string;
  className: ClassName | null;
  cur: number | null;
  max: number | null;
  /** The chosen effects this member has now. */
  effects: { key: number; name: string; icon: string | null; leftMs: number | null }[];
}

/** HP share 0..1, or null when the game has not sent it. */
export const hpShare = (m: Pick<PartyMemberView, 'cur' | 'max'>): number | null => (m.cur === null || !m.max ? null : Math.max(0, Math.min(1, m.cur / m.max)));

/** Low enough to pulse: at or below the threshold but still alive. */
export const isLowHp = (m: Pick<PartyMemberView, 'cur' | 'max'>, pct: number): boolean => {
  const s = hpShare(m);
  return s !== null && m.cur !== null && m.cur > 0 && s * 100 <= pct;
};

export const secs = (ms: number, tenths: boolean): string => (tenths ? (ms / 1000).toFixed(1) : String(Math.ceil(ms / 1000)));
const timeText = (ms: number, tenths: boolean): string => `${secs(ms, tenths)}s`;

const GOLD = 'oklch(0.84 0.14 85)';
const EMPTY_SEG = 'oklch(0.45 0.02 250 / 0.7)';

function Segments({ slots, stacks, active, accent, colors, full, gold, showEmpty, label, height = 7 }: {
  slots: number;
  stacks: number;
  active: boolean;
  accent: string;
  colors: string[];
  full: boolean;
  gold: boolean;
  showEmpty: boolean;
  label: string;
  height?: number;
}) {
  return (
    <span className="flex gap-1" role="img" aria-label={`${label}: ${active ? stacks : 0} z ${slots}`}>
      {Array.from({ length: slots }, (_, i) => {
        const on = active && i < stacks;
        return (
          <span
            key={i}
            className="flex-1 rounded-[2px]"
            style={{ height, background: on ? (full && gold ? GOLD : (colors[i] ?? accent)) : showEmpty ? EMPTY_SEG : 'transparent' }}
          />
        );
      })}
    </span>
  );
}

/** A smaller buff row: the second buff (with its stack segments) and each extra buff (stack count as ×N). */
function SecondRow({ cfg, second, accent, id, slots, small = false }: { cfg: ClassOverlaySettings; second: OverlayView; accent: string; id: number; slots: number; small?: boolean }) {
  const active = second.leftMs !== null;
  const size = Math.max(small ? 18 : 22, Math.round(cfg.size * (small ? 0.4 : 0.5)));
  const full = active && slots > 0 && second.stacks >= slots;
  return (
    <div className={`flex items-center gap-2 transition-opacity duration-200 ${active ? '' : 'opacity-45'}`}>
      <span className="on-game-icon relative block shrink-0 overflow-hidden rounded-[6px]" style={{ width: size, height: size, boxShadow: `0 0 0 1px ${full && cfg.highlightMax ? GOLD : accent}` }}>
        <GameIcon icon={second.icon} name={second.name} id={id} size={size} />
      </span>
      <span className="flex min-w-0 flex-col gap-1" style={{ width: cfg.size * 4 - size - 8 }}>
        <span className="flex items-baseline gap-2">
          {cfg.showName && (
            <span className="on-game min-w-0 truncate text-[12px] font-bold" style={{ color: accent }}>
              {second.name}
            </span>
          )}
          {slots === 0 && active && second.stacks > 1 && <span className="on-game num text-[11px] font-bold text-ink-dim">×{second.stacks}</span>}
          <span className={`on-game num ml-auto ${small ? 'text-[12px]' : 'text-[14px]'} font-extrabold leading-none text-ink`}>{active && second.leftMs !== null ? timeText(second.leftMs, cfg.tenths) : ''}</span>
        </span>
        {slots > 0 && (
          <Segments slots={slots} stacks={second.stacks} active={active} accent={accent} colors={[]} full={full} gold={cfg.highlightMax} showEmpty={cfg.showEmpty} label={`Stacki ${second.name}`} height={5} />
        )}
      </span>
    </div>
  );
}

function PartyMember({ cfg, m, horizontal }: { cfg: ClassOverlaySettings; m: PartyMemberView; horizontal: boolean }) {
  const p = cfg.party;
  const share = hpShare(m);
  const low = p.lowPulse && isLowHp(m, p.lowPct);
  const dead = m.cur === 0;
  const color = share === null ? 'transparent' : share * 100 <= p.lowPct ? 'oklch(0.64 0.2 25)' : share <= 0.6 ? 'oklch(0.78 0.15 80)' : 'oklch(0.72 0.17 150)';
  return (
    <li
      className={`flex min-w-0 flex-col gap-1 rounded-[7px] bg-black/35 px-2 py-1.5 ${low ? 'hp-low' : ''} ${dead ? 'opacity-55' : ''}`}
      style={{ width: horizontal ? Math.max(110, Math.round(p.width * 0.62)) : p.width }}
    >
      <span className="flex items-center gap-1.5">
        <ClassIcon className={m.className} size={16} />
        <span className="on-game min-w-0 flex-1 truncate text-[12px] font-bold text-ink">{m.name}</span>
        <span className="on-game num shrink-0 text-[11px] font-semibold text-ink-dim">
          {m.cur === null ? '—' : dead ? 'nie żyje' : m.max ? `${compact(m.cur)} / ${compact(m.max)}` : compact(m.cur)}
        </span>
      </span>
      <span
        className="block h-[6px] overflow-hidden rounded-full"
        style={{ background: p.emptyColor ?? 'oklch(0.3 0.02 250 / 0.85)' }}
        role="img"
        aria-label={`HP ${m.name}: ${share === null ? 'nieznane' : `${Math.round(share * 100)}%`}`}
      >
        <span className="block h-full transition-[width] duration-300" style={{ width: `${(share ?? 0) * 100}%`, background: color }} />
      </span>
      {m.effects.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {m.effects.map((e) => (
            <span key={e.key} className="flex items-center gap-0.5" title={e.name}>
              <span className="on-game-icon block overflow-hidden rounded-[3px]" style={{ width: 16, height: 16 }}>
                <GameIcon icon={e.icon} name={e.name} id={e.key} size={16} />
              </span>
              {e.leftMs !== null && <span className="on-game num text-[10px] font-bold text-ink">{secs(e.leftMs, cfg.tenths)}</span>}
            </span>
          ))}
        </span>
      )}
    </li>
  );
}

function PartyList({ cfg, members }: { cfg: ClassOverlaySettings; members: PartyMemberView[] }) {
  if (members.length === 0) return null;
  const horizontal = cfg.party.layout === 'row';
  return (
    <ul className={`m-0 flex list-none gap-1 p-0 ${horizontal ? 'flex-row flex-wrap' : 'flex-col'}`} aria-label="Drużyna">
      {members.map((m) => (
        <PartyMember key={m.name} cfg={cfg} m={m} horizontal={horizontal} />
      ))}
    </ul>
  );
}

/** Just the drawing, shared by the overlay on the game and the preview in the settings. */
export function ClassOverlayView({ cls, cfg, main, second = null, extras = [], party = [], skills, skillInfo }: {
  cls: ClassName;
  cfg: ClassOverlaySettings;
  main: OverlayView | null;
  second?: OverlayView | null;
  /** The extra buffs, in the order of cfg.extraKeys. */
  extras?: OverlayView[];
  party?: PartyMemberView[];
  skills: SkillState[];
  skillInfo: (skill: number) => { name: string | null; icon: string | null };
}) {
  const accent = cfg.color ?? CLASS_VAR(cls);
  const active = main !== null && main.leftMs !== null;
  const full = active && cfg.stackSlots > 0 && main.stacks >= cfg.stackSlots;
  const expiring = active && main.leftMs !== null && main.leftMs <= cfg.expiringSec * 1000;
  const frac = active && main.durationMs ? Math.min(1, (main.leftMs ?? 0) / main.durationMs) : 0;
  const size = cfg.size;
  const showParty = cfg.party.show && party.length > 0;
  const split = showParty && cfg.party.layout === 'split';
  const showSkills = skills.length > 0 && !(cfg.hideSkillsInactive && main !== null && !active);
  return (
    <div className="flex flex-col gap-2 p-1.5">
      {showParty && <PartyList cfg={cfg} members={split ? party.slice(0, 3) : party} />}
      {main && (
        <div className={`flex items-center gap-3 transition-opacity duration-200 ${active ? '' : 'opacity-45'}`}>
          <span
            className="on-game-icon relative block shrink-0 overflow-hidden rounded-[8px]"
            style={{ width: size, height: size, boxShadow: `0 0 0 ${full && cfg.highlightMax ? 2 : 1}px ${full && cfg.highlightMax ? GOLD : accent}` }}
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
              <span className={`on-game num ml-auto font-extrabold leading-none ${expiring ? 'text-bad' : 'text-ink'}`} style={{ fontSize: Math.max(18, Math.round(size * 0.55)) }}>
                {active && main.leftMs !== null ? timeText(main.leftMs, cfg.tenths) : ''}
              </span>
            </span>
            {cfg.stackSlots > 0 && (
              <Segments slots={cfg.stackSlots} stacks={main.stacks} active={active} accent={accent} colors={cfg.segmentColors} full={full} gold={cfg.highlightMax} showEmpty={cfg.showEmpty} label="Stacki" />
            )}
            {cfg.showBar && (
              <span className="block h-[5px] overflow-hidden rounded-full bg-black/45" aria-hidden="true">
                <span className="block h-full" style={{ width: `${frac * 100}%`, background: expiring ? 'var(--color-bad)' : accent }} />
              </span>
            )}
          </span>
        </div>
      )}
      {second && <SecondRow cfg={cfg} second={second} accent={accent} id={cfg.secondKey ?? 0} slots={cfg.secondSlots} />}
      {extras.map((x, i) => (
        <SecondRow key={cfg.extraKeys[i] ?? i} cfg={cfg} second={x} accent={accent} id={cfg.extraKeys[i] ?? 0} slots={0} small />
      ))}
      {showSkills && (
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
      {split && <PartyList cfg={cfg} members={party.slice(3)} />}
    </div>
  );
}

/** Pop-up, sound and voice once when a buff reaches full stacks; again only after they dropped. */
function useMaxStackAlert(snap: OverlaySnapshot, on: boolean, cfg: ClassOverlaySettings, buff: BuffView | null, slots: number): void {
  const wasFull = useRef(false);
  const full = buff !== null && slots > 0 && buff.stacks >= slots;
  useEffect(() => {
    if (full && !wasFull.current && on) {
      const alerts = snap.settings.alerts;
      if (cfg.alertSound) chime(alerts.volume);
      if (cfg.alertVoice) speak(`${buff?.name ?? 'Buf'}, pełne stacki`, alerts);
    }
    wasFull.current = full;
  }, [full, on, cfg.alertSound, cfg.alertVoice, buff?.name, snap.settings.alerts]);
}

/** "Only in combat" with a delay: true while fighting and for holdSec after. */
function useInCombat(fighting: boolean, holdSec: number): boolean {
  const last = useRef(0);
  const now = Date.now();
  if (fighting) last.current = now;
  return fighting || now - last.current < holdSec * 1000;
}

function buffView(buff: BuffView | null, key: number | null, cat: GameCatalog | null, fallback: string): OverlayView | null {
  if (key === null) return null;
  const entry = cat?.effects.find((e) => e.key === key) ?? null;
  return buff
    ? { name: buff.name ?? entry?.name ?? fallback, icon: buff.icon ?? entry?.icon ?? null, leftMs: buff.leftMs, durationMs: buff.durationMs, stacks: buff.stacks }
    : { name: entry?.name ?? fallback, icon: entry?.icon ?? null, leftMs: null, durationMs: null, stacks: 0 };
}

/** The party with the chosen effects each member has now. */
export function partyView(snap: OverlaySnapshot, cfg: ClassOverlaySettings, cat: GameCatalog | null): PartyMemberView[] {
  const wanted = new Set(cfg.party.effects);
  return snap.effects.partyHp.map((m) => {
    const buffs = snap.effects.party.find((p) => p.name === m.name)?.buffs ?? [];
    const effects =
      wanted.size === 0
        ? []
        : buffs
            .filter((b) => (b.key !== null && wanted.has(b.key)) || wanted.has(b.id))
            .map((b) => {
              const key = b.key ?? b.id;
              const entry = cat?.effects.find((e) => e.key === key);
              return { key, name: b.name ?? entry?.name ?? `#${key}`, icon: b.icon ?? entry?.icon ?? null, leftMs: b.leftMs };
            });
    return { ...m, effects };
  });
}

export function ClassOverlayFloater({ snap }: { snap: OverlaySnapshot }) {
  const preview = useContext(PreviewContext);
  const editMode = !preview && (snap.editMode || snap.altMode);
  const cls = selfClass(snap);
  const cfg = cls ? classOverlayCfg(snap, cls) : DEFAULT_CLASS_OVERLAY;
  const buff = mainBuff(snap.effects.self, cfg);
  const buff2 = findBuff(snap.effects.self, cfg.secondKey);
  const extraBuffs = cfg.extraKeys.map((k) => findBuff(snap.effects.self, k));
  const cat = useCatalog();
  const on = cls !== null && cfg.enabled;
  useMaxStackAlert(snap, on && cfg.alertMax, cfg, buff, cfg.stackSlots);
  useMaxStackAlert(snap, on && cfg.alertSecondMax, cfg, buff2, cfg.secondSlots);
  const inCombat = useInCombat(snap.meter.active || snap.pvp.active, cfg.combatHideSec);
  if (!cls) return editMode ? <Hint snap={snap} text="Nakładka klasy pojawi się, gdy aplikacja rozpozna twoją klasę." /> : null;
  if (!cfg.enabled) return editMode ? <Hint snap={snap} text="Nakładka dla tej klasy jest wyłączona (Ustawienia → Nakładki klas)." /> : null;
  const party = cfg.party.show ? partyView(snap, cfg, cat) : [];
  // "hide when not active" never hides a party display that has members to show
  const nothingOn = buff === null && buff2 === null && extraBuffs.every((b) => b === null) && (cfg.mainKey !== null || cfg.secondKey !== null || cfg.extraKeys.length > 0) && party.length === 0;
  const hidden = (cfg.onlyInCombat && !inCombat) || (cfg.hideInactive && nothingOn);
  if (hidden && !editMode) return null;
  const known = new Map(snap.effects.known.map((k) => [skillBase(k.skill), k]));
  return (
    <Panel id="classOverlay" title="Nakładka klasy" layout={snap.settings.panels.classOverlay} editMode={editMode} bare>
      <ClassOverlayView
        cls={cls}
        cfg={cfg}
        main={buffView(buff, cfg.mainKey, cat, 'Główny buf')}
        second={buffView(buff2, cfg.secondKey, cat, 'Drugi buf')}
        extras={cfg.extraKeys.flatMap((k, i) => buffView(extraBuffs[i] ?? null, k, cat, `#${k}`) ?? [])}
        party={party}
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
