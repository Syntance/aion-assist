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
  /** Short name of the overlay, shown in the settings ("Nakładka Furor"). */
  title: string;
  /** The main buff's id in the game data (the overlay starts with it). */
  mainKey: number | null;
  /** Other ids of the same buff (the enhanced Spirit's Descent). */
  mainAlso: number[];
  /** The main stacks are separate copies of this effect, counted (Templar's preparation). */
  stackFrom: number | null;
  slots: number;
  /** The other main display you can pick instead (Sorcerer: Hellfire, Spiritmaster: Dimensional Control). */
  alt: { label: string; key: number } | null;
  /** Label of the default main display (when there is an alternative). */
  mainLabel: string;
  /** The Spiritmaster can show only the summons (no main element). */
  summons: boolean;
  /** Skills the overlay starts with (Brawler: the two beside Martial Spirit). */
  skills: number[];
  /** Segment colours by stage. */
  stages: string[];
  /** Seconds before the end that turn the time red. */
  expiringSec: number;
  /** 'hp': the party's HP is the main display; 'effects': chosen effects beside each member. */
  party: 'hp' | 'effects' | null;
  /** How "hide when inactive" reads for this class. */
  hideLabel: string;
  hideHint: string;
  /** Preview states in the settings: 'inactive', a stack count, or 'active'. */
  states: (number | 'inactive' | 'active' | 'enhanced')[];
  /** What the class's main display is, shown in the settings. */
  about: string;
  /** Something we can not show yet. */
  note: string | null;
}

/** Version of the built-in class buffs below; a save from an older version takes the current ones. */
export const CLASS_PRESET = 2;

const HIDE_INACTIVE = { hideLabel: 'Chowaj całą nakładkę, gdy buf nie jest aktywny', hideHint: 'Chowa też rząd umiejętności. Wraca, gdy buf wejdzie.' };
const HIDE_ZERO = { hideLabel: 'Chowaj przy 0 stackach', hideHint: 'Cała nakładka znika przy 0 stackach i wraca z pierwszym stackiem.' };

export const CLASS_INFO: Record<ClassName, ClassInfo> = {
  gladiator: {
    title: 'Furor', mainKey: 111000071, mainAlso: [], stackFrom: null, slots: 2, alt: null, mainLabel: 'Furor', summons: false, skills: [], stages: [], expiringSec: 1, party: null, ...HIDE_ZERO,
    states: ['inactive', 1, 2], about: 'Furor: 2 stacki, czas i pasek.', note: null,
  },
  templar: {
    title: 'Power of Judgment', mainKey: 122400502, mainAlso: [], stackFrom: 122400501, slots: 2, alt: null, mainLabel: 'Power of Judgment', summons: false, skills: [], stages: ['#5aa0ff', '#5aa0ff'], expiringSec: 3, party: null,
    hideLabel: 'Chowaj bez stacków i bez aktywnego bufa', hideHint: 'Chowa tylko przy 0 stackach przygotowania i nieaktywnym Power of Judgment. Gdy buf trwa, nakładka zostaje.',
    states: ['inactive', 1, 2, 'active'], about: 'Stacki przygotowania (do 2) i aktywny Power of Judgment z czasem.', note: null,
  },
  ranger: {
    title: 'Inspiration', mainKey: 140800071, mainAlso: [], stackFrom: null, slots: 0, alt: null, mainLabel: 'Inspiration', summons: false, skills: [], stages: [], expiringSec: 3, party: null, ...HIDE_INACTIVE,
    states: ['inactive', 'active'], about: 'Inspiration: czas i pasek.', note: null,
  },
  assassin: {
    title: 'Insignia', mainKey: 130000021, mainAlso: [], stackFrom: null, slots: 3, alt: null, mainLabel: 'Bloodlust', summons: false, skills: [], stages: [], expiringSec: 3, party: null, ...HIDE_ZERO,
    states: ['inactive', 1, 2, 3], about: 'Bloodlust: do 3 stacków insygniów z czasem.', note: null,
  },
  sorcerer: {
    title: "Winter's Fragment", mainKey: 151100301, mainAlso: [], stackFrom: null, slots: 1, alt: { label: 'Hellfire', key: 15060000 }, mainLabel: "Winter's Fragment", summons: false, skills: [], stages: ['#98e8ff'], expiringSec: 3, party: null,
    hideLabel: 'Chowaj przy 0 fragmentach', hideHint: 'Cała nakładka znika, gdy nie masz fragmentu.',
    states: ['inactive', 1], about: "Winter's Fragment (fragment i czas) albo Hellfire.", note: null,
  },
  spiritmaster: {
    title: "Spirit's Descent", mainKey: 167300011, mainAlso: [167300012], stackFrom: null, slots: 0, alt: { label: 'Dimensional Control', key: 16330000 }, mainLabel: "Spirit's Descent", summons: true, skills: [], stages: [], expiringSec: 3, party: null,
    hideLabel: 'Chowaj całą nakładkę, gdy buf nie jest aktywny', hideHint: "Chowa też rząd umiejętności, gdy nie ma ani zwykłego, ani wzmocnionego Spirit's Descent.",
    states: ['inactive', 'active', 'enhanced'], about: "Spirit's Descent (zwykły i wzmocniony), Dimensional Control albo tylko przywołańce.", note: null,
  },
  cleric: {
    title: 'HP drużyny', mainKey: null, mainAlso: [], stackFrom: null, slots: 0, alt: null, mainLabel: '', summons: false, skills: [], stages: [], expiringSec: 3, party: 'hp', ...HIDE_INACTIVE,
    states: ['inactive', 'active'], about: 'HP drużyny: do 5 osób bez ciebie, z klasą, nickiem, HP i paskiem.', note: null,
  },
  chanter: {
    title: 'HP drużyny', mainKey: null, mainAlso: [], stackFrom: null, slots: 0, alt: null, mainLabel: '', summons: false, skills: [], stages: [], expiringSec: 3, party: 'effects', ...HIDE_INACTIVE,
    states: ['inactive', 'active'], about: 'HP drużyny z wybranymi efektami (mantry, bufy) przy osobach, które je mają.', note: null,
  },
  brawler: {
    title: 'Martial Spirit', mainKey: 190900001, mainAlso: [], stackFrom: null, slots: 0, alt: null, mainLabel: 'Martial Spirit', summons: false, skills: [19160000, 19200000], stages: [], expiringSec: 3, party: null,
    hideLabel: 'Chowaj, gdy buf i główne cooldowny są nieaktywne', hideHint: 'Chowa też rząd umiejętności, gdy obie główne umiejętności są gotowe, a buf nie trwa.',
    states: ['inactive', 'active'], about: 'Martial Spirit, a obok cooldowny Ascending Blow i Exploding Fist.', note: null,
  },
};

/** What a class starts with before you change anything (its buff, stacks, stage colours, party display). */
export function classDefaults(cls: ClassName): ClassOverlaySettings {
  const info = CLASS_INFO[cls];
  return {
    ...DEFAULT_CLASS_OVERLAY,
    mainKey: info.mainKey,
    stackSlots: info.slots,
    skills: info.skills,
    expiringSec: info.expiringSec,
    segmentColors: info.stages,
    party: { ...DEFAULT_CLASS_OVERLAY.party, show: info.party !== null, cleanse: cls === 'cleric' },
    preset: CLASS_PRESET,
  };
}

/** The class's settings: saved ones over the defaults; a save made with older built-in buffs gets the current ones. */
export const classOverlayCfg = (snap: Pick<OverlaySnapshot, 'settings'>, cls: ClassName): ClassOverlaySettings => {
  const base = classDefaults(cls);
  const saved = snap.settings.classOverlays[cls];
  if (!saved) return base;
  if (saved.preset >= CLASS_PRESET) return { ...base, ...saved };
  return {
    ...base,
    ...saved,
    mainKey: base.mainKey,
    secondKey: null,
    secondSlots: 0,
    stackSlots: base.stackSlots,
    segmentColors: base.segmentColors,
    expiringSec: base.expiringSec,
    skills: saved.skills.length > 0 ? saved.skills : base.skills,
    preset: CLASS_PRESET,
  };
};

/** The class's own buff by name in the game data. */
export function findClassEffect(cat: GameCatalog | null, cls: ClassName, name: string | null): number | null {
  if (!cat || !name) return null;
  const own = cat.effects.filter((e) => e.name === name && e.kind !== 'debuff');
  return (own.find((e) => e.cls === cls) ?? own[0])?.key ?? null;
}

export const selfClass = (snap: OverlaySnapshot): ClassName | null => snap.meter.rows.find((r) => r.isSelf)?.card.className ?? null;

const skillBase = (skill: number): number => Math.floor(skill / 10_000) * 10_000;
/** A skill id (ends in 0000, under 100M) rather than an effect id: match the buff that skill gives. */
const isSkillKey = (key: number): boolean => key < 100_000_000 && key % 10_000 === 0;

/** A buff on you now (matched by its game-data key, its own id, or the skill it comes from). */
export function findBuff(self: BuffView[], key: number | null, also: number[] = []): BuffView | null {
  if (key === null) return null;
  const ids = [key, ...also];
  return self.find((b) => ids.includes(b.key) || ids.includes(b.id) || (isSkillKey(key) && b.skill === key)) ?? null;
}

/** The big element's buff for the picked main display (null = none: summons only). */
export function mainKeyOf(cls: ClassName | null, cfg: ClassOverlaySettings): number | null {
  if (cfg.mainDisplay === 'summons') return null;
  const alt = cls ? CLASS_INFO[cls].alt : null;
  return cfg.mainDisplay === 'alt' && alt ? alt.key : cfg.mainKey;
}

/** The main buff on you now; for counted stacks (Templar) a stand-in carries the count while the buff is off. */
export function mainBuff(self: BuffView[], cfg: ClassOverlaySettings, cls: ClassName | null = null): BuffView | null {
  const info = cls ? CLASS_INFO[cls] : null;
  const key = mainKeyOf(cls, cfg);
  const usesDefault = info !== null && key === info.mainKey;
  const buff = findBuff(self, key, usesDefault ? info.mainAlso : []);
  if (!usesDefault || info.stackFrom === null) return buff;
  const count = Math.min(cfg.stackSlots || Infinity, self.filter((b) => b.id === info.stackFrom || b.key === info.stackFrom).reduce((n, b) => n + Math.max(1, b.stacks), 0));
  return buff ? { ...buff, stacks: count } : count > 0 ? { ...STAND_IN, stacks: count } : null;
}

/** Stacks without the buff itself (Templar preparation before Power of Judgment). */
const STAND_IN: BuffView = { id: 0, key: 0, skill: null, name: null, icon: null, kind: 'buff', leftMs: null, durationMs: null, mine: true, stacks: 0 };

/** The enhanced form of the main buff is on (Spirit's Descent). */
export const isEnhanced = (buff: BuffView | null, cls: ClassName | null): boolean => buff !== null && cls !== null && CLASS_INFO[cls].mainAlso.includes(buff.id);

/** Debuffs a Cleric can cleanse from the party (effect ids from the game data, both regions). */
export const CLEANSABLE: ReadonlySet<number> = new Set([
  12000001, 15056201, 100000031, 100000042, 100000061, 100000111, 100000121, 100000131, 100000202, 100000301, 100000302, 100000312, 100000701, 100000901, 137300071, 140500001,
  140500002, 140500201, 150900001, 152800031, 152800431, 153400001,
]);

export interface CleanseTarget {
  name: string;
  className: ClassName | null;
  debuffs: { id: number; name: string; icon: string | null; leftMs: number | null }[];
}

/** Who has a debuff you can cleanse now, with those debuffs (you first, then the party). */
export function cleanseTargets(snap: Pick<OverlaySnapshot, 'effects' | 'self'>, cat: GameCatalog | null): CleanseTarget[] {
  const pick = (buffs: BuffView[]): CleanseTarget['debuffs'] =>
    buffs
      .filter((b) => CLEANSABLE.has(b.id) || CLEANSABLE.has(b.key))
      .map((b) => {
        const entry = cat?.effects.find((e) => e.key === b.key || e.key === b.id);
        return { id: b.id, name: b.name ?? entry?.name ?? `#${b.id}`, icon: b.icon ?? entry?.icon ?? null, leftMs: b.leftMs };
      });
  const out: CleanseTarget[] = [];
  const own = pick(snap.effects.self);
  if (own.length > 0) out.push({ name: snap.self?.name ?? 'Ty', className: snap.self?.className ?? null, debuffs: own });
  for (const m of snap.effects.party) {
    const d = pick(m.buffs);
    if (d.length > 0) out.push({ name: m.name, className: m.className, debuffs: d });
  }
  return out;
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

/** Who has a debuff you can cleanse, beside the party (Cleric). */
function CleansePanel({ cfg, targets }: { cfg: ClassOverlaySettings; targets: CleanseTarget[] }) {
  const count = targets.reduce((n, t) => n + t.debuffs.length, 0);
  return (
    <section aria-label="Do oczyszczenia" className="flex w-[150px] flex-col gap-1 rounded-[7px] bg-black/40 px-2 py-1.5">
      <span className="flex items-center gap-1 text-[11px] font-bold text-good">
        <span aria-hidden="true">+</span>
        <span className="on-game flex-1">Do oczyszczenia</span>
        <span className="on-game num text-ink">{count}</span>
      </span>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {targets.map((t) => (
          <li key={t.name} className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1">
              <ClassIcon className={t.className} size={12} />
              <span className="on-game min-w-0 truncate text-[11px] font-bold text-ink">{t.name}</span>
            </span>
            {t.debuffs.map((d) => (
              <span key={d.id} className="flex items-center gap-1 pl-3">
                <span className="on-game-icon block shrink-0 overflow-hidden rounded-[3px]" style={{ width: 14, height: 14 }}>
                  <GameIcon icon={d.icon} name={d.name} id={d.id} size={14} />
                </span>
                <span className="on-game min-w-0 flex-1 truncate text-[10.5px] font-semibold text-bad">{d.name}</span>
                {d.leftMs !== null && <span className="on-game num text-[10.5px] font-bold text-ink">{secs(d.leftMs, cfg.tenths)}s</span>}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One of the Brawler's two main skills beside Martial Spirit: name, icon and the seconds left. */
function SideSkill({ s, info, size }: { s: SkillState; info: { name: string | null; icon: string | null }; size: number }) {
  const name = s.cd?.name ?? info.name ?? `#${s.skill}`;
  const left = s.cd?.leftMs ?? null;
  const frac = s.cd && s.cd.totalMs > 0 ? Math.min(1, s.cd.leftMs / s.cd.totalMs) : 0;
  return (
    <span className="flex flex-col items-center gap-1" style={{ width: Math.max(size + 24, 104) }}>
      <span className="on-game w-full truncate text-center text-[11px] font-bold text-ink">{name}</span>
      <span className={`on-game-icon relative block overflow-hidden rounded-[6px] ${left === null ? 'outline outline-2 outline-good' : ''}`} style={{ width: size, height: size }}>
        <GameIcon icon={s.cd?.icon ?? info.icon} name={name} id={s.skill} size={size} />
        {frac > 0 && <span className="absolute inset-0" style={{ background: `conic-gradient(rgb(0 0 0 / 0.6) ${frac * 360}deg, transparent 0)` }} aria-hidden="true" />}
      </span>
      <span className="on-game num text-[20px] leading-none font-extrabold text-ink">{left === null ? '' : `${Math.ceil(left / 1000)}s`}</span>
    </span>
  );
}

/** Martial Spirit in a ring gauge, its two main skills either side. */
function BrawlerMain({ cfg, main, accent, left, right, skillInfo, fade }: {
  cfg: ClassOverlaySettings;
  main: OverlayView;
  accent: string;
  left: SkillState | null;
  right: SkillState | null;
  skillInfo: (skill: number) => { name: string | null; icon: string | null };
  fade: string;
}) {
  const active = main.leftMs !== null;
  const frac = active && main.durationMs ? Math.min(1, (main.leftMs ?? 0) / main.durationMs) : 0;
  const size = cfg.size;
  return (
    <div className="flex items-start gap-2">
      {left && <SideSkill s={left} info={skillInfo(left.skill)} size={Math.round(size * 0.8)} />}
      <span className={`flex flex-col items-center gap-1 ${fade} ${active ? '' : 'opacity-45'}`}>
        <span className="on-game text-[11px] font-bold" style={{ color: accent }}>
          {cfg.showName ? main.name : ''}
          {active ? ' · aktywny' : ''}
        </span>
        <span className="relative grid place-items-center rounded-full" style={{ width: size + 8, height: size + 8, background: `conic-gradient(${accent} ${frac * 360}deg, oklch(0.3 0.02 250 / 0.8) 0)` }}>
          <span className="on-game-icon block overflow-hidden rounded-full" style={{ width: size, height: size }}>
            <GameIcon icon={main.icon} name={main.name} id={cfg.mainKey ?? 0} size={size} />
          </span>
        </span>
        <span className="on-game num text-[16px] leading-none font-extrabold" style={{ color: accent }}>
          {active && main.leftMs !== null ? timeText(main.leftMs, cfg.tenths) : ''}
        </span>
      </span>
      {right && <SideSkill s={right} info={skillInfo(right.skill)} size={Math.round(size * 0.8)} />}
    </div>
  );
}

/** Just the drawing, shared by the overlay on the game and the preview in the settings. */
export function ClassOverlayView({ cls, cfg, main, second = null, extras = [], party = [], skills, skillInfo, enhanced = false, cleanse = [] }: {
  cls: ClassName;
  cfg: ClassOverlaySettings;
  main: OverlayView | null;
  second?: OverlayView | null;
  /** The extra buffs, in the order of cfg.extraKeys. */
  extras?: OverlayView[];
  party?: PartyMemberView[];
  skills: SkillState[];
  skillInfo: (skill: number) => { name: string | null; icon: string | null };
  /** The enhanced form of the main buff is on (Spirit's Descent). */
  enhanced?: boolean;
  /** Who has a cleansable debuff (shown beside the party when the class asks for it). */
  cleanse?: CleanseTarget[];
}) {
  const brawler = cls === 'brawler' && main !== null;
  const rowSkills = brawler ? skills.slice(2) : skills;
  const fade = cfg.animations ? 'transition-opacity duration-200' : '';
  const accent = cfg.color ?? CLASS_VAR(cls);
  const active = main !== null && main.leftMs !== null;
  const full = active && cfg.stackSlots > 0 && main.stacks >= cfg.stackSlots;
  const expiring = active && main.leftMs !== null && main.leftMs <= cfg.expiringSec * 1000;
  const frac = active && main.durationMs ? Math.min(1, (main.leftMs ?? 0) / main.durationMs) : 0;
  const size = cfg.size;
  const showParty = cfg.party.show && party.length > 0;
  const split = showParty && cfg.party.layout === 'split';
  const showSkills = rowSkills.length > 0 && !cfg.mainOnly && !(cfg.hideSkillsInactive && main !== null && !active);
  const stacksOn = active || (main !== null && main.stacks > 0);
  const showCleanse = cfg.party.cleanse && cleanse.length > 0;
  return (
    <div className="flex items-start gap-2 p-1.5">
    <div className="flex flex-col gap-2">
      {showParty && <PartyList cfg={cfg} members={split ? party.slice(0, 3) : party} />}
      {brawler && main && (
        <BrawlerMain
          cfg={cfg}
          main={main}
          accent={accent}
          left={cfg.mainOnly ? null : (skills[0] ?? null)}
          right={cfg.mainOnly ? null : (skills[1] ?? null)}
          skillInfo={skillInfo}
          fade={fade}
        />
      )}
      {main && !brawler && (
        <div className={`flex items-center gap-3 ${fade} ${stacksOn ? '' : 'opacity-45'}`}>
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
              {enhanced && active && (
                <span className="on-game shrink-0 text-[11px] font-bold" style={{ color: GOLD }}>
                  wzmocniony
                </span>
              )}
              <span className={`on-game num ml-auto font-extrabold leading-none ${expiring ? 'text-bad' : 'text-ink'}`} style={{ fontSize: Math.max(18, Math.round(size * 0.55)) }}>
                {active && main.leftMs !== null ? timeText(main.leftMs, cfg.tenths) : ''}
              </span>
            </span>
            {cfg.stackSlots > 0 && (
              <Segments slots={cfg.stackSlots} stacks={main.stacks} active={stacksOn} accent={accent} colors={cfg.segmentColors} full={full} gold={cfg.highlightMax} showEmpty={cfg.showEmpty} label="Stacki" />
            )}
            {cfg.showBar && (
              <span className="block h-[5px] overflow-hidden rounded-full bg-black/45" aria-hidden="true">
                <span className={`block h-full ${cfg.animations ? 'transition-[width] duration-200' : ''}`} style={{ width: `${frac * 100}%`, background: expiring ? 'var(--color-bad)' : accent }} />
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
          {rowSkills.map(({ skill, cd }) => {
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
    {showCleanse && <CleansePanel cfg={cfg} targets={cleanse} />}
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
  const info = cls ? CLASS_INFO[cls] : null;
  const key = mainKeyOf(cls, cfg);
  const buff = mainBuff(snap.effects.self, cfg, cls);
  const buff2 = findBuff(snap.effects.self, cfg.secondKey);
  const extraBuffs = cfg.extraKeys.map((k) => findBuff(snap.effects.self, k));
  const cat = useCatalog();
  const on = cls !== null && cfg.enabled;
  useMaxStackAlert(snap, on && cfg.alertMax, cfg, buff, cfg.stackSlots);
  useMaxStackAlert(snap, on && cfg.alertSecondMax, cfg, buff2, cfg.secondSlots);
  const inCombat = useInCombat(snap.meter.active || snap.pvp.active, cfg.combatHideSec);
  const bossFight = useInCombat(snap.meter.active && snap.meter.focus !== null, cfg.combatHideSec);
  if (!cls) return editMode ? <Hint snap={snap} text="Nakładka klasy pojawi się, gdy aplikacja rozpozna twoją klasę." /> : null;
  if (!cfg.enabled) return editMode ? <Hint snap={snap} text="Nakładka dla tej klasy jest wyłączona (Ustawienia → Nakładki klas)." /> : null;
  const party = cfg.party.show ? partyView(snap, cfg, cat) : [];
  // "hide when not active" never hides a party display that has members to show
  const skills = skillStates(snap.effects.cooldowns, cfg);
  // the Brawler's overlay also stays while one of its main skills is on cooldown
  const mainSkillsBusy = cls === 'brawler' && skills.slice(0, 2).some((s) => s.cd !== null);
  const nothingOn = buff === null && buff2 === null && extraBuffs.every((b) => b === null) && (key !== null || cfg.secondKey !== null || cfg.extraKeys.length > 0) && party.length === 0 && !mainSkillsBusy;
  const hidden =
    (cfg.onlyInCombat && !inCombat) || (cfg.onlyBossFights && !bossFight) || (snap.settings.classOverlayHideDead && snap.selfDead) || (cfg.hideInactive && nothingOn);
  if (hidden && !editMode) return null;
  const known = new Map(snap.effects.known.map((k) => [skillBase(k.skill), k]));
  return (
    <Panel id="classOverlay" title="Nakładka klasy" layout={snap.settings.panels.classOverlay} editMode={editMode} bare>
      <ClassOverlayView
        cls={cls}
        cfg={cfg}
        main={buffView(buff, key, cat, info?.title ?? 'Główny buf')}
        enhanced={isEnhanced(buff, cls)}
        cleanse={cfg.party.cleanse ? cleanseTargets(snap, cat) : []}
        second={buffView(buff2, cfg.secondKey, cat, 'Drugi buf')}
        extras={cfg.extraKeys.flatMap((k, i) => buffView(extraBuffs[i] ?? null, k, cat, `#${k}`) ?? [])}
        party={party}
        skills={skills}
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
