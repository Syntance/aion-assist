import { DPS_MODES } from './dps';
import { EVENT_IDS } from './schedule';
import type { FieldBossState } from './fieldBosses';
import { z } from 'zod';
import type { PetRow, PetsSnapshot } from './pets';
import { DEFAULT_HOTKEYS, isValidAccelerator } from './keys';

export const CLASS_NAMES = [
  'gladiator',
  'templar',
  'ranger',
  'assassin',
  'spiritmaster',
  'sorcerer',
  'cleric',
  'chanter',
  'brawler',
] as const;
export type ClassName = (typeof CLASS_NAMES)[number];
export type Faction = 'elyos' | 'asmodian';

/**
 * Class code as sent in identity / roster packets. Assumed to share the official
 * site's `pcId` numbering (5-8 Gladiator ... 33-36 Chanter); unknown codes yield null.
 * Brawler (season 2) is 45-48, not the next free 37-40: the official site lists Lazfist (pcId 46) as "Brawler" (2026-12-21),
 * and the party finder list carries 45-48 only for players with fist names. 37-44 are unused.
 */
export function classFromCode(code: number | null | undefined): ClassName | null {
  if (code == null) return null;
  if (code >= 45 && code <= 48) return 'brawler';
  if (code < 5 || code > 36) return null;
  return CLASS_NAMES[Math.floor((code - 5) / 4)] ?? null;
}

/** The class that owns a skill id (8 digits, the first two name the class: 15xxxxxx = Sorcerer, 16xxxxxx = Spirit Master). */
const SKILL_CLASSES: Partial<Record<number, ClassName>> = {
  11: 'gladiator',
  12: 'templar',
  13: 'assassin',
  14: 'ranger',
  15: 'sorcerer',
  16: 'spiritmaster',
  17: 'cleric',
  18: 'chanter',
  19: 'brawler', // the official site's skill list of a Brawler: 19010000 Flurry, 19420000 Chain Fist (2026-12-21)
};
export function classFromSkill(skill: number): ClassName | null {
  return SKILL_CLASSES[Math.floor(skill / 1_000_000)] ?? null;
}

/** Server ids are <faction><region><slot>: 1xxx Elyos, 2xxx Asmodian. */
export function factionFromServer(server: number | null | undefined): Faction | null {
  if (server == null) return null;
  if (server >= 1000 && server <= 1999) return 'elyos';
  if (server >= 2000 && server <= 2999) return 'asmodian';
  return null;
}

/** The built-in colours of the class bars (hex versions of the CSS tokens), the colour of the "JA" tag and its text. */
export const DEFAULT_CLASS_COLORS: Record<ClassName, string> = {
  gladiator: '#d24d42',
  templar: '#4397be',
  ranger: '#40a35c',
  assassin: '#8951bf',
  spiritmaster: '#00a29f',
  sorcerer: '#367ad1',
  cleric: '#c0a241',
  chanter: '#db7d24',
  brawler: '#89ae37',
};
export const DEFAULT_TAG_BG = '#f269cb';
export const DEFAULT_TAG_TEXT = '#2a0a1d';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const colorsSchema = z.object({
  /** Bar colour per class; a class missing here keeps the built-in one. */
  classes: z.partialRecord(z.enum(CLASS_NAMES), hexColor).default({}),
  /** Bar colour of your own row; null = your class colour. */
  self: hexColor.nullable().default(null),
  /** The "JA" tag next to your name. */
  tagBg: hexColor.default(DEFAULT_TAG_BG),
  tagText: hexColor.default(DEFAULT_TAG_TEXT),
});
export type ColorSettings = z.infer<typeof colorsSchema>;
export const DEFAULT_COLORS: ColorSettings = { classes: {}, self: null, tagBg: DEFAULT_TAG_BG, tagText: DEFAULT_TAG_TEXT };

export const PANEL_IDS = ['meter', 'pvp', 'target', 'daily', 'pets', 'boss', 'stagger', 'popups', 'cdPopups', 'castLog', 'classOverlay', 'alerts', 'summary', 'buffs', 'partyBuffs', 'debuffs', 'cooldowns', 'pvpSession', 'timers', 'flight'] as const;
export type PanelId = (typeof PANEL_IDS)[number];

const panelBase = z.object({
  x: z.number().min(0).max(10_000),
  y: z.number().min(0).max(10_000),
  w: z.number().min(220).max(900),
  /** Zoom of the whole window (1 = normal). */
  scale: z.number().min(0.5).max(2.5),
  /** Fixed height (stretched downward; the list scrolls inside); null = as tall as the content. */
  h: z.number().min(60).max(3000).nullable(),
  visible: z.boolean(),
  pinned: z.boolean(),
});
// Settings files from before pinning lack the field. (The patch schema below is built from the
// base without the default: zod's partial() would otherwise reset `pinned` on every patch.)
const panelSchema = panelBase.extend({
  /** Pinned window ignores the cursor auto-hide: it stays while the game is in front. */
  pinned: z.boolean().default(false),
  scale: z.number().min(0.5).max(2.5).default(1),
  h: z.number().min(60).max(3000).nullable().default(null),
  /** Background opacity of this window alone (null = the global setting). */
  opacity: z.number().min(0.05).max(1).nullable().default(null),
  /** Shown only during a fight (and a few seconds after); off = all the time. */
  onlyInCombat: z.boolean().default(false),
});
export type PanelLayout = z.infer<typeof panelSchema>;

const idList = z.array(z.number().int().nonnegative()).max(500);

export const bossFloaterSchema = z.object({
  /** Only while a fight runs (otherwise the last boss stays until the next one). */
  onlyInCombat: z.boolean(),
  showValue: z.boolean(),
  showPct: z.boolean(),
  showTtk: z.boolean(),
  showStagger: z.boolean(),
  showPartyDps: z.boolean(),
  /** Bar height in px (before the window's own zoom). */
  barHeight: z.number().int().min(6).max(48),
  barColor: hexColor,
});
export type BossFloaterSettings = z.infer<typeof bossFloaterSchema>;
export const DEFAULT_BOSS_FLOATER: BossFloaterSettings = {
  onlyInCombat: false,
  showValue: true,
  showPct: true,
  showTtk: true,
  showStagger: true,
  showPartyDps: true,
  barHeight: 18,
  barColor: '#d2453c',
};

export const alertsSchema = z.object({
  /** Speak alerts aloud (Windows voices through the browser speech engine, offline). */
  voice: z.boolean(),
  /** Voice name as Windows lists it; empty = the system default. */
  voiceName: z.string().max(200),
  volume: z.number().min(0).max(1),
  rate: z.number().min(0.5).max(2),
  /** How long a banner stays in the alerts floater. */
  bannerSec: z.number().int().min(2).max(30),
  selfDeath: z.boolean(),
  partyDeath: z.boolean(),
  /** Boss HP crossing these percentages (each once per boss). */
  bossHp: z.boolean(),
  bossHpSteps: z.array(z.number().int().min(1).max(99)).max(10),
  staggerBreak: z.boolean(),
  /** The delay jumping above pingMs (at most once a minute). */
  pingSpike: z.boolean(),
  pingMs: z.number().int().min(50).max(2000),
  /** A new lobby member joined your party. */
  lobbyJoin: z.boolean(),
  /** One of your buffs is about to end (buffEndSec before; buffEndIds empty = every buff of yours lasting 10 s or more). */
  buffEnd: z.boolean().default(false),
  buffEndSec: z.number().int().min(0).max(30).default(3),
  buffEndIds: idList.default([]),
  /** A cooldown is ready again (cooldownIds empty = every tracked cooldown). */
  cooldownReady: z.boolean().default(false),
  cooldownIds: idList.default([]),
});
export type AlertSettings = z.infer<typeof alertsSchema>;
export const DEFAULT_ALERTS: AlertSettings = {
  voice: true,
  voiceName: '',
  volume: 0.8,
  rate: 1.1,
  bannerSec: 6,
  selfDeath: false,
  partyDeath: true,
  bossHp: true,
  bossHpSteps: [50, 30, 10],
  staggerBreak: true,
  pingSpike: false,
  pingMs: 250,
  lobbyJoin: false,
  buffEnd: false,
  buffEndSec: 3,
  buffEndIds: [],
  cooldownReady: false,
  cooldownIds: [],
};

export const summarySchema = z.object({
  /** Seconds the summary stays after a fight (0 = until the next fight starts). */
  autoHideSec: z.number().int().min(0).max(600),
  /** Shortest fight worth a summary. */
  minFightSec: z.number().int().min(0).max(600),
  showRank: z.boolean(),
  showHitRates: z.boolean(),
  showHeal: z.boolean(),
});
export type SummarySettings = z.infer<typeof summarySchema>;
export const DEFAULT_SUMMARY: SummarySettings = { autoHideSec: 30, minFightSec: 15, showRank: true, showHitRates: true, showHeal: true };

/** The buff bars (yours, the party's, the boss's) and the cooldown panel. */
export const effectsUiSchema = z.object({
  /** Tile size in px (before the window's zoom). */
  iconSize: z.number().int().min(20).max(72),
  layout: z.enum(['row', 'column']),
  sort: z.enum(['left', 'newest', 'name']),
  showNames: z.boolean(),
  showTime: z.boolean(),
  /** The time turns red this many seconds before the end. */
  warnSec: z.number().int().min(0).max(60),
  /** Show effects without an end (passives, stances). */
  showPermanent: z.boolean(),
  /** Only while a fight runs. */
  onlyInCombat: z.boolean(),
  /** Most tiles per bar (0 = all). */
  maxShown: z.number().int().min(0).max(60),
  /** Effects never shown. */
  hidden: idList,
  /** Effects always first (and kept even past maxShown). */
  pinned: idList,
  /** Party bar: only effects you cast; the boss bar: only yours. */
  onlyMine: z.boolean(),
  /** Cooldowns: also list tracked skills that are ready. */
  showReady: z.boolean(),
  /** Cooldowns: only these skills (empty = every learned cooldown). */
  tracked: idList,
  /** Cooldowns shorter than this are left out. */
  minCooldownSec: z.number().int().min(3).max(300),
  /** `list`: the soonest-ending buff big on top, the rest as icon + name + time; `tiles`: icons only. */
  buffStyle: z.enum(['list', 'tiles']).default('list'),
  /** Food, scrolls, potions and other effects that come from no skill. */
  showScrolls: z.boolean().default(true),
  /** Effects shown on your bar and the party bar (keys from the game data; empty = all). */
  trackedBuffs: idList.default([]),
  /** Effects shown on the boss bar (empty = all). */
  trackedDebuffs: idList.default([]),
  /** List look: the big buff on top (its icon size), the rows below (icon size, text size, columns, time bars). */
  showLead: z.boolean().default(true),
  leadSize: z.number().int().min(20).max(96).default(40),
  rowIconSize: z.number().int().min(12).max(40).default(16),
  rowTextSize: z.number().int().min(9).max(18).default(11),
  listColumns: z.number().int().min(1).max(3).default(2),
  listBars: z.boolean().default(true),
});
export type EffectsUiSettings = z.infer<typeof effectsUiSchema>;

/** The skills you just used, as icons that fade out (the "Użyte umiejętności" floater). */
export const castLogSchema = z.object({
  /** Only these skills (base ids); empty = every skill you use. */
  skillIds: idList.default([]),
  /** Skip skills without a cooldown (fillers, basic attacks). */
  onlyWithCooldown: z.boolean().default(false),
  /** How long each one stays, in seconds. */
  showSec: z.number().min(1).max(30).default(5),
  maxShown: z.number().int().min(1).max(20).default(8),
  iconSize: z.number().int().min(20).max(80).default(36),
  /** row: side by side; column: one under the other with the name. */
  layout: z.enum(['row', 'column']).default('row'),
  newestFirst: z.boolean().default(true),
  showName: z.boolean().default(false),
  /** Seconds since you used it, under the icon. */
  showAgo: z.boolean().default(false),
  fade: z.boolean().default(true),
});
export type CastLogSettings = z.infer<typeof castLogSchema>;
export const DEFAULT_CAST_LOG: CastLogSettings = castLogSchema.parse({});

/** The opponent window: what the player you fight (or selected) has running and what they already used. */
/** What an effect does, in the order of importance: the first ones make your hits useless. */
export const EFFECT_MARKS = ['invincible', 'shield', 'ccImmune', 'reflect', 'evade', 'stealth', 'control', 'attack', 'defence', 'heal', 'speed'] as const;
export type EffectMark = (typeof EFFECT_MARKS)[number];

export const DEFAULT_MARK_COLORS: Record<EffectMark, string> = {
  invincible: '#ffd23e',
  shield: '#3fa2ff',
  ccImmune: '#c07bff',
  reflect: '#ff6fcf',
  evade: '#3fe0c5',
  stealth: '#aab4c8',
  control: '#ff4a4a',
  attack: '#ff8b33',
  defence: '#8fb4d9',
  heal: '#55d667',
  speed: '#d5ee52',
};

export const enemySchema = z.object({
  /** How shields, invulnerability and the like stand out: a frame in the kind's colour, a badge, both, or the kind's icon in place of the skill's. */
  markStyle: z.enum(['both', 'color', 'badge', 'replace', 'off']).default('both'),
  /** Kinds left without a mark. */
  marksOff: z.array(z.enum(EFFECT_MARKS)).default([]),
  /** Colours changed by the user; the others use DEFAULT_MARK_COLORS. */
  markColors: z.partialRecord(z.enum(EFFECT_MARKS), hexColor).default({}),
  /** Also mark the skills on cooldown and the ones just used. */
  markSkills: z.boolean().default(true),
  /** Only effects with one of the marks that are on. */
  onlyMarked: z.boolean().default(false),
  /** How much a shield still takes. */
  showShieldLeft: z.boolean().default(true),
  /** selected: only the player you selected; auto: with nobody selected also the one you trade damage with. */
  who: z.enum(['auto', 'selected']).default('auto'),
  /** Only players of the other faction, or ones you already fought (off = every selected player outside your party). */
  onlyFoes: z.boolean().default(false),
  showHp: z.boolean().default(true),
  /** Gear score and combat power. */
  showPower: z.boolean().default(true),
  showBuffs: z.boolean().default(true),
  showDebuffs: z.boolean().default(true),
  showCooldowns: z.boolean().default(true),
  /** Their last skill uses, also ones without a cooldown. */
  showUses: z.boolean().default(false),
  /** Food, scrolls and potions. */
  showItems: z.boolean().default(false),
  /** Effects without an end (passives, stances) and auras, which the game renews every second or two. */
  showPermanent: z.boolean().default(false),
  minCooldownSec: z.number().int().min(3).max(120).default(5),
  iconSize: z.number().int().min(18).max(64).default(32),
  showNames: z.boolean().default(false),
  hiddenBuffs: idList.default([]),
  hiddenDebuffs: idList.default([]),
  hiddenSkills: idList.default([]),
});
export type EnemySettings = z.infer<typeof enemySchema>;
export const DEFAULT_ENEMY: EnemySettings = enemySchema.parse({});

/** Parts of the PvP session window that fold: your side and the opponents. */
const pvpSectionSchema = z.enum(['mine', 'theirs']);
export type PvpSection = z.infer<typeof pvpSectionSchema>;

/** The PvP session window and the sounds of a kill streak. */
export const pvpSessionSchema = z.object({
  showDamage: z.boolean().default(true),
  showAp: z.boolean().default(true),
  /** A sound for every kill of yours, higher with each one in a row. */
  streakSound: z.boolean().default(true),
  streakVolume: z.number().min(0).max(1).default(0.5),
  /** The sections shut by you. */
  folded: z.array(pvpSectionSchema).max(2).default([]),
});
export type PvpSessionSettings = z.infer<typeof pvpSessionSchema>;
export const DEFAULT_PVP_SESSION: PvpSessionSettings = pvpSessionSchema.parse({});

/** The wings' gauge as time left. */
export const flightSchema = z.object({
  /** Hidden while you are on the ground with a full gauge. */
  hideFull: z.boolean().default(true),
  /** The times for the other ways of moving under the main one. */
  showOthers: z.boolean().default(true),
  /** Red below this many seconds. */
  warnSec: z.number().int().min(0).max(60).default(10),
  /** Say it aloud when the time falls below warnSec in flight. */
  voice: z.boolean().default(false),
});
export type FlightSettings = z.infer<typeof flightSchema>;
export const DEFAULT_FLIGHT: FlightSettings = flightSchema.parse({});

const eventAlertSchema = z.object({
  on: z.boolean(),
  leadMin: z.number().int().min(0).max(60),
  atStart: z.boolean(),
});
/** A timer of the user's own; date and time as the computer's clock shows them. */
export const customTimerSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().min(1).max(40),
  /** once: at date and time; weekly: on `days` at time; every: from date and time on, each `every` `unit`. */
  repeat: z.enum(['once', 'weekly', 'every']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  /** 0 = Sunday. */
  days: z.array(z.number().int().min(0).max(6)).max(7),
  every: z.number().int().min(1).max(999),
  unit: z.enum(['min', 'hour', 'day']),
  shown: z.boolean(),
  alert: eventAlertSchema,
});
export type CustomTimer = z.infer<typeof customTimerSchema>;

/** Event and field boss timers: the window, and the notices before they start. */
export const timersSchema = z.object({
  region: z.enum(['eu', 'nae', 'naw', 'sa', 'asia']).default('eu'),
  /** Events listed in the window. */
  shown: z.array(z.enum(EVENT_IDS)).max(EVENT_IDS.length).default(['invasion', 'shugo', 'rift', 'outland', 'artifactSiege', 'siegeBosses']),
  /** Saved lists without it are from before Abyss Outland, see addOutland in store.ts. */
  hasOutland: z.literal(true).default(true),
  custom: z.array(customTimerSchema).max(50).default([]),
  events: z.partialRecord(z.enum(EVENT_IDS), eventAlertSchema).default({}),
  /** Field bosses with a notice; they are listed in the window too. */
  bossAlerts: idList.default([]),
  bossLeadMin: z.number().int().min(0).max(60).default(10),
  /** Most rows in the window. */
  rows: z.number().int().min(1).max(30).default(8),
  /** time: what is on, then the soonest; manual: as in `order` (keys of timerOrder.ts). */
  sort: z.enum(['time', 'manual']).default('time'),
  order: z.array(z.string().max(60)).max(600).default([]),
  /** Timers that stand out, by key, each with its colour. */
  marks: z.record(z.string().max(60), hexColor).default({}),
  /** A row lights up when this many minutes are left; 0 = never. */
  soonMin: z.number().int().min(0).max(60).default(0),
  soonColor: hexColor.default('#ffb020'),
  voice: z.boolean().default(true),
  chime: z.boolean().default(true),
  /** A Windows notification, seen also outside the game. */
  windows: z.boolean().default(false),
});
export type TimersSettings = z.infer<typeof timersSchema>;
export const DEFAULT_TIMERS: TimersSettings = timersSchema.parse({});

/** Timed runs on a training dummy, and the notice when you beat your best DPS on a boss. */
export const trainingSchema = z.object({
  enabled: z.boolean().default(true),
  seconds: z.number().int().min(10).max(600).default(60),
  records: z.boolean().default(true),
});
export type TrainingSettings = z.infer<typeof trainingSchema>;
export const DEFAULT_TRAINING: TrainingSettings = trainingSchema.parse({});

/** Pop-ups when a buff starts on you ("Bloodlust · trwa 7 s") or a tracked skill is ready again. */
export const popupsSchema = z.object({
  buffStart: z.boolean(),
  cooldownReady: z.boolean(),
  /** Only these buffs (keys from the game data); empty = every buff of yours lasting at least minSec. */
  buffIds: idList,
  /** Only these skills; empty = every tracked cooldown. */
  skillIds: idList,
  minSec: z.number().int().min(0).max(120),
  /** How long a pop-up stays, in seconds. */
  showSec: z.number().min(1).max(10),
  maxShown: z.number().int().min(1).max(6),
  iconSize: z.number().int().min(16).max(64),
  textSize: z.number().int().min(10).max(28),
  nameColor: hexColor,
  timeColor: hexColor,
  background: z.boolean(),
  animate: z.boolean(),
  sound: z.boolean(),
  voice: z.boolean(),
  /** Cooldown pop-ups: seconds before ready to show up and count down, per skill (skill base id → s; missing = 0). */
  skillLead: z.record(z.string().regex(/^\d+$/), z.number().min(0).max(30)).default({}),
  /** After you use the skill: the tick shows this long before the pop-up leaves. */
  usedHideSec: z.number().min(0).max(5).default(0.5),
  /** Cooldown pop-ups shown at once (buff pop-ups have their own maxShown). */
  cdMaxShown: z.number().int().min(1).max(20).default(6),
  /** The whole cooldown pop-up window hides this many seconds after a fight (0 = never). */
  cdHideAfterFightSec: z.number().int().min(0).max(600).default(0),
  /** The key each skill is bound to in the game, typed by the user (the game does not send it). */
  skillKeys: z.record(z.string().regex(/^\d+$/), z.string().max(12)).default({}),
  /** A "ready" pop-up leaves after this many seconds even if unused (0 = only once used). */
  readyMaxSec: z.number().int().min(0).max(300).default(30),
});
export type PopupSettings = z.infer<typeof popupsSchema>;

/**
 * One class's overlay: a main buff drawn big (icon, name, stack segments, time, bar) and a
 * row of chosen skills with their cooldowns under it. Shown only while you play that class.
 */
export const classOverlaySchema = z.object({
  enabled: z.boolean(),
  /** The main buff (effect key from the game data); null = only the skill row. */
  mainKey: z.number().int().nullable(),
  /** Skills under it, in this order (their cooldowns). */
  skills: idList,
  /** Stack segments of the main buff (0 = none). */
  stackSlots: z.number().int().min(0).max(10),
  /** Main icon size in px. */
  size: z.number().int().min(32).max(120),
  skillSize: z.number().int().min(20).max(64),
  /** Accent (name, segments, bar); null = the class colour. */
  color: hexColor.nullable(),
  /** Seconds as 4.3s; off: whole seconds. (Replaced `decimal`, which only did it under 10 s and was off by default.) */
  tenths: z.boolean().default(true),
  /** Gold frame when the stacks are full. */
  highlightMax: z.boolean(),
  /** The last seconds turn red. */
  expiringSec: z.number().int().min(0).max(15),
  onlyInCombat: z.boolean(),
  /** Off: when the buff is not on, the overlay stays dimmed instead of hiding. */
  hideInactive: z.boolean(),
  showName: z.boolean(),
  showBar: z.boolean(),
  /** Pop-up, sound and voice once the stacks are full (again after they drop). */
  alertMax: z.boolean(),
  alertSound: z.boolean(),
  alertVoice: z.boolean(),
  /** Off: only the filled stack segments are drawn. */
  showEmpty: z.boolean().default(true),
  /** Hide the skill row too while the main buff is not on. */
  hideSkillsInactive: z.boolean().default(false),
  /** "Only in combat": hide this long after the last fight. */
  combatHideSec: z.number().int().min(5).max(30).default(10),
  /** Colour of each stack segment in turn (e.g. the Sorcerer's fragment stages); empty = the accent. */
  segmentColors: z.array(hexColor).max(10).default([]),
  /** A second buff in a small row (Insignia, Power of Judgment, Elemental Fusion, Hellfire...). */
  secondKey: z.number().int().nullable().default(null),
  secondSlots: z.number().int().min(0).max(10).default(0),
  /** More buffs, each in its own small row under the second one. */
  extraKeys: idList.default([]),
  alertSecondMax: z.boolean().default(false),
  /** Party HP (Cleric) and the chosen effects beside each member (Chanter). */
  party: z
    .object({
      show: z.boolean(),
      layout: z.enum(['list', 'row', 'split']),
      width: z.number().int().min(120).max(400),
      lowPulse: z.boolean(),
      lowPct: z.number().int().min(1).max(100),
      emptyColor: hexColor.nullable(),
      effects: idList,
      /** A side list of who has a debuff you can cleanse (Cleric). */
      cleanse: z.boolean().default(false),
    })
    .default({ show: false, layout: 'list', width: 200, lowPulse: false, lowPct: 30, emptyColor: null, effects: [], cleanse: false }),
  /** Shown only while a boss (or a training dummy) is being fought. */
  onlyBossFights: z.boolean().default(false),
  /** Fade in / out and smooth changes; off: everything switches at once. */
  animations: z.boolean().default(true),
  /** What the big element shows: the class's main buff, its other one (Hellfire, Dimensional Control) or nothing (summons only). */
  mainDisplay: z.enum(['main', 'alt', 'summons']).default('main'),
  /** Only the main element, no skill row (the Brawler's "only Martial Spirit"). */
  mainOnly: z.boolean().default(false),
  /** A global shortcut that switches this class's overlay on and off. */
  hotkey: z.string().refine(isValidAccelerator, 'invalid shortcut').nullable().default(null),
  /** Which built-in defaults the saved buffs come from (older saves get the current class buffs). */
  preset: z.number().int().min(0).default(0),
});
export type ClassMainDisplay = 'main' | 'alt' | 'summons';
export type PartyHpLayout = 'list' | 'row' | 'split';
export type ClassOverlaySettings = z.infer<typeof classOverlaySchema>;
export const DEFAULT_CLASS_OVERLAY: ClassOverlaySettings = {
  enabled: false,
  mainKey: null,
  skills: [],
  stackSlots: 3,
  size: 56,
  skillSize: 30,
  color: null,
  tenths: true,
  highlightMax: true,
  expiringSec: 3,
  onlyInCombat: false,
  hideInactive: false,
  showName: true,
  showBar: true,
  alertMax: false,
  alertSound: false,
  alertVoice: false,
  showEmpty: true,
  hideSkillsInactive: false,
  combatHideSec: 10,
  segmentColors: [],
  secondKey: null,
  secondSlots: 0,
  extraKeys: [],
  alertSecondMax: false,
  party: { show: false, layout: 'list', width: 200, lowPulse: false, lowPct: 30, emptyColor: null, effects: [], cleanse: false },
  onlyBossFights: false,
  animations: true,
  mainDisplay: 'main',
  mainOnly: false,
  hotkey: null,
  preset: 0,
};
export const DEFAULT_POPUPS: PopupSettings = {
  buffStart: true,
  cooldownReady: false,
  buffIds: [],
  skillIds: [],
  minSec: 5,
  showSec: 2.5,
  maxShown: 3,
  iconSize: 26,
  textSize: 16,
  nameColor: '#f1ede4',
  timeColor: '#8fd9a8',
  background: true,
  animate: true,
  sound: false,
  voice: false,
  skillLead: {},
  usedHideSec: 0.5,
  cdMaxShown: 6,
  cdHideAfterFightSec: 0,
  skillKeys: {},
  readyMaxSec: 30,
};
export const DEFAULT_EFFECTS_UI: EffectsUiSettings = {
  iconSize: 36,
  layout: 'row',
  sort: 'left',
  showNames: false,
  showTime: true,
  warnSec: 5,
  showPermanent: false,
  onlyInCombat: false,
  maxShown: 16,
  hidden: [],
  pinned: [],
  onlyMine: true,
  showReady: false,
  tracked: [],
  minCooldownSec: 5,
  buffStyle: 'list',
  showScrolls: true,
  trackedBuffs: [],
  trackedDebuffs: [],
  showLead: true,
  leadSize: 40,
  rowIconSize: 16,
  rowTextSize: 11,
  listColumns: 2,
  listBars: true,
};

export const settingsSchema = z.object({
  panels: z.object({
    meter: panelSchema,
    pvp: panelSchema,
    target: panelSchema,
    daily: panelSchema,
    // added later: older settings files lack it
    pets: panelSchema.default({ x: 1100, y: 220, w: 300, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false }),
    // floaters (added in 0.1.87, off until switched on)
    boss: panelSchema.default({ x: 760, y: 24, w: 420, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    alerts: panelSchema.default({ x: 760, y: 140, w: 320, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    summary: panelSchema.default({ x: 420, y: 300, w: 300, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    stagger: panelSchema.default({ x: 420, y: 230, w: 300, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    popups: panelSchema.default({ x: 700, y: 380, w: 300, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    cdPopups: panelSchema.default({ x: 700, y: 460, w: 300, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false }),
    castLog: panelSchema.default({ x: 700, y: 620, w: 340, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    classOverlay: panelSchema.default({ x: 760, y: 520, w: 300, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    buffs: panelSchema.default({ x: 760, y: 420, w: 360, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    partyBuffs: panelSchema.default({ x: 24, y: 760, w: 360, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    debuffs: panelSchema.default({ x: 760, y: 90, w: 360, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    cooldowns: panelSchema.default({ x: 760, y: 520, w: 360, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false }),
    pvpSession: panelSchema.default({ x: 420, y: 620, w: 260, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false }),
    timers: panelSchema.default({ x: 1100, y: 480, w: 260, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false }),
    flight: panelSchema.default({ x: 820, y: 800, w: 240, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false }),
  }),
  opacity: z.number().min(0.05).max(1),
  /** Hide the overlay while the system cursor is visible (in-game menus). */
  hideOnCursor: z.boolean(),
  /** Case-insensitive substring of the game window title. */
  gameTitle: z.string().min(1).max(64),
  /** Look up CP / item level / Abyss rank on the official character page. */
  armoryLookup: z.boolean(),
  region: z.enum(['eu', 'nae', 'naw', 'sa', 'asia']),
  /** Seconds without damage before a fight is closed. */
  fightIdleSec: z.number().min(3).max(120),
  /** Seconds without damage after which the PvP window starts a new fight. */
  pvpIdleSec: z.number().min(5).max(120).default(20),
  /** Show the expedition lobby / party list inside the DPS window (between fights). */
  showLobby: z.boolean().default(true),
  historyBossOnly: z.boolean().default(true),
  /** Pet tracker: which list the pet window shows, how many rows, and whether maxed pets are hidden. */
  petsMode: z.enum(['recent', 'nearby']).default('recent'),
  petsRows: z.number().int().min(1).max(8).default(5),
  petsHideMaxed: z.boolean().default(true),
  /** List the pets closest to the MAX rank first (otherwise the newest first). */
  petsSortMax: z.boolean().default(true),
  /** Healing in the DPS table (the game's heal records between you and your party): off until switched on. */
  showHeal: z.boolean().default(false),
  /** ... your own healing, and the healing of the other players. */
  healSelf: z.boolean().default(true),
  healOthers: z.boolean().default(true),
  /** What the heal badge of a row shows: the amount healed, the heal per second, or both. */
  healValue: z.enum(['total', 'hps', 'both']).default('total'),
  /** How DPS is timed: see dpsSeconds in shared/dps. */
  dpsMode: z.enum(DPS_MODES).default('own'),
  /** Leave out token healing (below 5% of what the whole party healed, e.g. lifesteal of a damage dealer). */
  healHideSmall: z.boolean().default(true),
  /** Look for a newer version on GitHub in the background and download it. */
  autoUpdate: z.boolean().default(true),
  /** Detailed log lines (event counts, timings) in app.log. */
  debugLog: z.boolean().default(false),
  /** The "you died" pop-up (who killed you, K/D buttons) and when it closes: after a respawn, or only by hand. */
  /** Most players listed per side in the DPS / PvP window (0 = no limit): in mass PvP only the top ones show. */
  maxPlayerRows: z.number().int().min(0).max(100).default(10),
  /** The same for the PvP window; unset = as in the boss window (the one shared limit of older versions). */
  maxPlayerRowsPvp: z.number().int().min(0).max(100).optional(),
  /** Custom colours of the class bars, your row and the "JA" tag. */
  colors: colorsSchema.default(DEFAULT_COLORS),
  /** Which set of class emblems to show: the first (from the class list) or the second (coloured crests). */
  classIcons: z.enum(['game', 'alt']).default('game'),
  deathPopup: z.boolean().default(true),
  deathPopupClose: z.enum(['respawn', 'manual']).default('respawn'),
  /** Record raw game packets to raw_tcp_ours.log (needs a restart; large file, advanced). */
  rawCapture: z.boolean().default(false),
  /** Show the ping (round trip to the game server, from captured TCP acknowledgements) in the DPS window footer. */
  showPing: z.boolean().default(false),
  /** Show the game's FPS beside the ping (Windows event tracing of the game's frames; passive). */
  showFps: z.boolean().default(true),
  /** The current time at the right end of the DPS window's footer. */
  showClock: z.boolean().default(true),
  /** Global shortcuts (work while the game is in front). pin = toolbar pin (everything stays visible), edit = move windows. */
  hotkeys: z
    .object({
      pin: z.string().refine(isValidAccelerator, 'invalid shortcut'),
      edit: z.string().refine(isValidAccelerator, 'invalid shortcut'),
      hideAll: z.string().refine(isValidAccelerator, 'invalid shortcut').default(DEFAULT_HOTKEYS.hideAll),
    })
    .default(DEFAULT_HOTKEYS),
  /** One global shortcut per window that pins / unpins just that window (missing = no shortcut). */
  panelHotkeys: z.partialRecord(z.enum(PANEL_IDS), z.string().refine(isValidAccelerator, 'invalid shortcut')).default({}),
  /** The boss HP floater: what it shows and the bar colour. */
  bossFloater: bossFloaterSchema.default(DEFAULT_BOSS_FLOATER),
  /** Alerts: which events raise one, the banner and the voice. */
  alerts: alertsSchema.default(DEFAULT_ALERTS),
  /** The fight summary floater shown when a fight ends. */
  summary: summarySchema.default(DEFAULT_SUMMARY),
  /** Buff bars and the cooldown panel. */
  effectsUi: effectsUiSchema.default(DEFAULT_EFFECTS_UI),
  popups: popupsSchema.default(DEFAULT_POPUPS),
  castLog: castLogSchema.default(DEFAULT_CAST_LOG),
  enemy: enemySchema.default(DEFAULT_ENEMY),
  pvpSession: pvpSessionSchema.default(DEFAULT_PVP_SESSION),
  flight: flightSchema.default(DEFAULT_FLIGHT),
  timers: timersSchema.default(DEFAULT_TIMERS),
  training: trainingSchema.default(DEFAULT_TRAINING),
  /** Per-class overlays; a class missing here uses DEFAULT_CLASS_OVERLAY. */
  classOverlays: z.partialRecord(z.enum(CLASS_NAMES), classOverlaySchema).default({}),
  /** All class overlays hide while you are dead and come back once you are up again. */
  classOverlayHideDead: z.boolean().default(false),
  /** Size of the settings opened from the toolbar (inside the overlay), kept between runs. */
  settingsDialog: z
    .object({ w: z.number().int().min(640).max(8000), h: z.number().int().min(420).max(8000), maximized: z.boolean() })
    .default({ w: 1180, h: 820, maximized: false }),
  /** Size of the settings (app) window, kept between runs. */
  controlWindow: z
    .object({ w: z.number().int().min(600).max(8000), h: z.number().int().min(400).max(8000), maximized: z.boolean() })
    .default({ w: 1180, h: 820, maximized: false }),
  /** Toolbar position (always-visible settings bar). */
  toolbar: z
    .object({ x: z.number().min(0).max(10_000), y: z.number().min(0).max(10_000) })
    .default({ x: 1100, y: 24 }),
});
export type Settings = z.infer<typeof settingsSchema>;

export const settingsPatchSchema = settingsSchema.omit({ panels: true }).partial().strict();
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const panelPatchSchema = z.object({
  id: z.enum(PANEL_IDS),
  layout: panelBase.extend({ opacity: z.number().min(0.05).max(1).nullable(), onlyInCombat: z.boolean() }).partial().strict(),
});
export type PanelPatch = z.infer<typeof panelPatchSchema>;

export const DEFAULT_SETTINGS: Settings = {
  panels: {
    meter: { x: 24, y: 220, w: 360, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false },
    pvp: { x: 24, y: 540, w: 380, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false },
    target: { x: 420, y: 420, w: 340, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false },
    daily: { x: 24, y: 24, w: 260, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false },
    pets: { x: 1100, y: 220, w: 300, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false },
    boss: { x: 760, y: 24, w: 420, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    alerts: { x: 760, y: 140, w: 320, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    summary: { x: 420, y: 300, w: 300, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    stagger: { x: 420, y: 230, w: 300, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    popups: { x: 700, y: 380, w: 300, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    cdPopups: { x: 700, y: 460, w: 300, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false },
    castLog: { x: 700, y: 620, w: 340, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    classOverlay: { x: 760, y: 520, w: 300, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    buffs: { x: 760, y: 420, w: 360, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    partyBuffs: { x: 24, y: 760, w: 360, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    debuffs: { x: 760, y: 90, w: 360, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    cooldowns: { x: 760, y: 520, w: 360, scale: 1, h: null, visible: false, pinned: false, opacity: null, onlyInCombat: false },
    pvpSession: { x: 420, y: 620, w: 260, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false },
    timers: { x: 1100, y: 480, w: 260, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false },
    flight: { x: 820, y: 800, w: 240, scale: 1, h: null, visible: true, pinned: false, opacity: null, onlyInCombat: false },
  },
  opacity: 0.94,
  hideOnCursor: true,
  gameTitle: 'AION2',
  armoryLookup: true,
  region: 'eu',
  fightIdleSec: 8,
  pvpIdleSec: 20,
  showLobby: true,
  historyBossOnly: true,
  petsMode: 'recent',
  petsRows: 5,
  petsHideMaxed: true,
  petsSortMax: true,
  showHeal: false,
  healSelf: true,
  healOthers: true,
  healValue: 'total',
  dpsMode: 'own',
  healHideSmall: true,
  autoUpdate: true,
  debugLog: false,
  maxPlayerRows: 10,
  colors: DEFAULT_COLORS,
  classIcons: 'game',
  deathPopup: true,
  deathPopupClose: 'respawn',
  rawCapture: false,
  showPing: false,
  showFps: true,
  showClock: true,
  hotkeys: DEFAULT_HOTKEYS,
  panelHotkeys: {},
  bossFloater: DEFAULT_BOSS_FLOATER,
  alerts: DEFAULT_ALERTS,
  summary: DEFAULT_SUMMARY,
  effectsUi: DEFAULT_EFFECTS_UI,
  toolbar: { x: 1100, y: 24 },
  popups: DEFAULT_POPUPS,
  castLog: DEFAULT_CAST_LOG,
  enemy: DEFAULT_ENEMY,
  pvpSession: DEFAULT_PVP_SESSION,
  flight: DEFAULT_FLIGHT,
  timers: DEFAULT_TIMERS,
  training: DEFAULT_TRAINING,
  classOverlays: {},
  classOverlayHideDead: false,
  controlWindow: { w: 1180, h: 820, maximized: false },
  settingsDialog: { w: 1180, h: 820, maximized: false },
};

export type LookupState = 'off' | 'idle' | 'loading' | 'ok' | 'notfound' | 'error';

export interface PlayerCard {
  name: string;
  server: number | null;
  faction: Faction | null;
  className: ClassName | null;
  level: number | null;
  legion: string | null;
  gearScore: number | null;
  combatPower: number | null;
  itemLevel: number | null;
  abyssRank: number | null;
  abyssPoints: number | null;
  lookup: LookupState;
}

export interface MeterRow {
  card: PlayerCard;
  isSelf: boolean;
  damage: number;
  dps: number;
  share: number;
  critRate: number;
  /** Deaths of this player in the current run (dungeon). */
  deaths: number;
  /** Healing this player did to your side in the fight, and per second over his own heal window (0 when he did not heal). */
  heal: number;
  hps: number;
}

/** Per-skill damage of one player in one fight (skill = base id: packet code minus its last four digits). */
export interface SkillRow {
  skill: number;
  damage: number;
  hits: number;
  crits: number;
  max: number;
  casts: number;
  parry: number;
}

export interface EncounterRow {
  name: string;
  /** PvP fights only: which side the player was on. */
  side?: 'mine' | 'theirs';
  /** Ms after the fight started that this player first dealt damage: his DPS counts from there (absent in older saves = from the start). */
  joinedMs?: number;
  /** Ms after the fight started that this player last dealt damage: his DPS of a finished fight ends there (absent in older saves = the end of the fight). */
  lastMs?: number;
  /** Healing done to the player's side (absent when none), and when, in ms after the fight started, he first and last healed. */
  heal?: number;
  healJoinedMs?: number;
  healLastMs?: number;
  className: ClassName | null;
  level: number | null;
  gearScore: number | null;
  combatPower: number | null;
  isSelf: boolean;
  damage: number;
  hits: number;
  crits: number;
  casts: number;
  back: number;
  front: number;
  parry: number;
  perfect: number;
  double: number;
  deaths: number;
  skills: SkillRow[];
}

/** A finished fight, saved to the history. Names (npc / map / dungeon / skills) are resolved at display time. */
export interface EncounterRecord {
  id: string;
  /** Absent in older saves = boss fight. */
  kind?: 'boss' | 'pvp';
  /** PvP: damage dealt by the opposing side (total is your side's). */
  theirsTotal?: number;
  startedAt: number;
  durationMs: number;
  total: number;
  npcCode: number | null;
  npcMaxHp: number | null;
  mapId: number | null;
  dungeonId: number | null;
  rows: EncounterRow[];
}

export interface PlayerDetail {
  name: string;
  title: string;
  className: ClassName | null;
  level: number | null;
  gearScore: number | null;
  combatPower: number | null;
  durationMs: number;
  total: number;
  dps: number;
  /** Healing done to the player's side and per second over his own heal window (0 when he did not heal). */
  heal: number;
  hps: number;
  casts: number;
  hits: number;
  crit: number;
  back: number;
  front: number;
  parry: number;
  perfect: number;
  double: number;
  deaths: number;
  skills: {
    skill: number;
    name: string | null;
    icon: string | null;
    damage: number;
    pct: number;
    casts: number;
    hits: number;
    critPct: number;
    max: number;
    avg: number;
    parryPct: number;
  }[];
}

export type NameKind = 'skills' | 'npcs' | 'maps' | 'dungeons';
export const nameKindSchema = z.enum(['skills', 'npcs', 'maps', 'dungeons']);

/** User-editable dictionary: ids (as strings) to names. Skill names are filled from the official site. */
export interface NamesData {
  skills: Record<string, string>;
  npcs: Record<string, string>;
  maps: Record<string, string>;
  dungeons: Record<string, string>;
}

export interface EncounterSummary {
  id: string;
  startedAt: number;
  durationMs: number;
  total: number;
  npcCode: number | null;
  npcMaxHp: number | null;
  players: number;
  top: { name: string; dps: number } | null;
  /** PvP only. */
  theirsTotal?: number;
  opponents?: string[];
}

export interface RunSummary {
  id: string;
  startedAt: number;
  endedAt: number;
  mapId: number | null;
  dungeonId: number | null;
  /** "Dungeon · Conquest [Normal]" when the catalog knows the dungeon. */
  tag?: string;
  /** Open-world fights (world bosses): no dungeon behind them. */
  world?: boolean;
  /** Sum of the fights' damage and durations, and how many different players took part. */
  total: number;
  durationMs: number;
  players: number;
  /** Newest first. */
  encounters: EncounterSummary[];
}

/** One day's player-fight totals (from the daily statistics, saved across restarts). */
export interface DaySummary {
  kills: number;
  deaths: number;
  assists: number;
  /** Abyss Points gained that day, null when unknown. */
  ap: number | null;
}

export interface TrainingRun {
  id: string;
  at: number;
  seconds: number;
  className: ClassName | null;
  damage: number;
  hits: number;
  crits: number;
  skills: { skill: number; name: string | null; icon: string | null; damage: number; hits: number }[];
}

export interface TrainingLive {
  leftMs: number;
  damage: number;
  dps: number;
}

/** Your best DPS on a boss was just beaten. */
export interface BossRecord {
  id: string;
  boss: string;
  dps: number;
  previous: number;
}

export interface HistoryData {
  /** Runs on the training dummy, newest first. */
  training: TrainingRun[];
  /** Statistics per local day ("2026-11-16"). */
  daily: Record<string, DaySummary>;
  /** Kills, deaths and assists with names, newest first (the most recent ones are kept). */
  kills: KillEntry[];
  /** Newest first. */
  runs: RunSummary[];
  /** PvP fights, newest first. */
  pvp: EncounterSummary[];
  /** Battlefields, newest first. */
  battles: PvpBattle[];
  names: NamesData;
  /** Lifetime record per player (kills = wins, deaths = losses, assists); never reset. */
  rivals: Record<string, RivalRecord>;
}

export interface FocusSnapshot {
  /** Entity id of the NPC being hit (the game's target is not observable, so: the one you last hit). */
  id: number;
  /** NPC code (what the name dictionary is keyed by) and the user-given name, when there is one. */
  code: number | null;
  name: string | null;
  /** The group's current DPS (the boss bar shows it as "Party DPS"). */
  partyDps: number;
  hpCur: number | null;
  hpMax: number | null;
  /** 0..1 */
  hpPct: number | null;
  /** Predicted seconds to kill at the group's current DPS; null when unknown. */
  ttkSec: number | null;
  /** Stagger gauge of the boss; null when the game sent none. */
  stagger: StaggerView | null;
}

export interface StaggerView {
  /** What is still missing, 0..1 (rest / max). */
  pct: number;
  broken: boolean;
  /** Stagger points the boss needs in all, and how many are still missing. */
  max: number;
  rest: number;
  /** Seconds to break it at the group's current rate; null when nobody is hitting it. */
  etaSec: number | null;
  /** How long the boss stays staggered, and how much of that is left while it is. */
  windowMs: number;
  windowLeftMs: number | null;
}

/** The game's official icon server: icons are file names there (`ICON_<icon>.png`). */
export const ICON_BASE = 'https://assets.playnccdn.com/static-aion2-gamedata/resources/';
export const iconUrl = (icon: string | null | undefined): string | null => (icon ? `${ICON_BASE}ICON_${icon}.png` : null);

export interface BuffView {
  /** Effect id as the game sends it (names can be given to it like to skills). */
  id: number;
  /** The effect's entry in the game data (one key for all its levels): what the tracked / hidden / pinned lists hold. */
  key: number;
  /** The skill the effect comes from (base id), or null for food, potions and other non-skill effects. */
  skill: number | null;
  name: string | null;
  icon: string | null;
  /** buff / debuff / passive, when the game data knows it. */
  kind: 'buff' | 'debuff' | 'passive' | null;
  /** null = no end (passive, stance). */
  leftMs: number | null;
  durationMs: number | null;
  /** You cast it. */
  mine: boolean;
  /** Copies of the same effect on the entity (stacks). */
  stacks: number;
  /** What is left of an effect with an amount: a shield's HP, healing over time. */
  amount?: number;
}

/** Skill prefix (first two digits of the id) of each class. */
export const SKILL_CLASS: Record<string, ClassName> = {
  '11': 'gladiator',
  '12': 'templar',
  '13': 'assassin',
  '14': 'ranger',
  '15': 'sorcerer',
  '16': 'spiritmaster',
  '17': 'cleric',
  '18': 'chanter',
  '19': 'brawler',
};

/** Every class skill and effect the game data names, for the pickers in the settings. */
export interface GameCatalog {
  skills: { skill: number; name: string; icon: string | null; cls: ClassName; passive: boolean }[];
  /** cls null = not from a class skill (food, scrolls, items, bosses). */
  effects: { key: number; name: string; icon: string | null; kind: 'buff' | 'debuff' | 'passive'; cls: ClassName | null }[];
}

export interface CooldownView {
  skill: number;
  name: string | null;
  icon: string | null;
  leftMs: number;
  totalMs: number;
  /** For a skill with charges: how many are ready now and how many it has. */
  charges?: number;
  maxCharges?: number;
}

/** What an effect means for the one fighting its owner. */
export type EffectGroup = 'immune' | 'control' | 'debuff' | 'buff' | 'item' | 'aura';

export interface EnemyEffect extends BuffView {
  group: EffectGroup;
  /** What it does, for those who do not know the skill; null = nothing worth a mark. */
  mark: EffectMark | null;
  /** You or your party put it there. */
  ours: boolean;
}

/** The player you selected or fight. Cooldowns are the ones the game sends with their presses; later cuts are not sent for others, so leftMs is the latest it can be. */
export interface EnemySnapshot {
  card: PlayerCard;
  /** selected = your target in the game; fight = the one you last traded damage with. */
  source: 'selected' | 'fight';
  /** You already fought this player. */
  foe: boolean;
  hpCur: number | null;
  hpMax: number | null;
  effects: EnemyEffect[];
  /** mark: what the skill gives its owner (a shield, invulnerability...). */
  cooldowns: (CooldownView & { mark?: EffectMark | null })[];
  /** Their last skill uses, newest first. */
  uses: (EffectsSnapshot['casts'][number] & { mark?: EffectMark | null })[];
}

export interface EffectsSnapshot {
  self: BuffView[];
  party: { name: string; className: ClassName | null; buffs: BuffView[] }[];
  /** Your party (without you) in slot order with the last HP the game sent; null = not seen yet. */
  partyHp: { name: string; className: ClassName | null; cur: number | null; max: number | null }[];
  /** Your last skill uses, newest last (id = running number, agoMs = how long ago at this snapshot). */
  casts: { id: number; skill: number; name: string | null; icon: string | null; agoMs: number }[];
  /** Effects on the boss you hit (debuffs). */
  target: BuffView[];
  /** The player you selected or fight; null = none. */
  enemy: EnemySnapshot | null;
  cooldowns: CooldownView[];
  /** Your skills with a learned cooldown (the settings pick which to track). */
  known: { skill: number; name: string | null; icon: string | null; cooldownMs: number }[];
}

/** All in ms, null when there is no recent estimate. */
export interface PingSnapshot {
  /** The real delay: net + late. */
  ms: number | null;
  /** TCP round trip to the game server (close to an ICMP ping). */
  net: number | null;
  /** How late the server's stream runs on top of that (smoothed; stalls and retransmission waits). */
  late: number | null;
  /** Worst single heartbeat of the last 10 s. */
  peak: number | null;
}

export interface MeterSnapshot {
  active: boolean;
  durationMs: number;
  total: number;
  rows: MeterRow[];
  focus: FocusSnapshot | null;
  /** Deaths of you and your party since the last loading screen (the current run). */
  deaths: number;
}

export const overlayModeSchema = z.enum(['auto', 'show', 'hide']);
export interface UpdateSnapshot {
  /** The installed version. */
  version: string;
  /** off: not an installed build (dev / demo); current: checked, nothing newer. */
  state: 'off' | 'idle' | 'checking' | 'downloading' | 'ready' | 'current' | 'error';
  /** The newer version being downloaded or waiting to be installed. */
  available: string | null;
  percent: number | null;
  error: string | null;
  checkedAt: number | null;
}

export type OverlayMode = z.infer<typeof overlayModeSchema>;

export interface RivalRecord {
  wins: number;
  losses: number;
  dealt: number;
  taken: number;
  encounters: number;
  lastSeen: number;
  /** Assists on this player (added later: older saves lack it). */
  assists?: number;
}

export interface PvpRow {
  card: PlayerCard;
  isSelf: boolean;
  damage: number;
  dps: number;
  share: number;
  /** Lifetime record against this player (opponents only). */
  record: RivalRecord | null;
  /** HP exchange with this opponent in the current fight (null for the unknown source). */
  duel: PvpDuel | null;
}

/** One opponent against you: how much of whose HP each took. What you took of theirs is capped at 1; what they took of yours is the real share and can pass 1. */
export interface PvpDuel {
  /** The opponent's HP left at the end of the exchange (0..1); 0 once they died; null while their HP is unknown. */
  remainingPct: number | null;
  /** Your HP left at the end of the exchange (0..1); 0 once they killed you; null while your HP is unknown. */
  selfRemainingPct: number | null;
  /** What you took of the opponent's max HP; null while their HP is unknown. */
  dealtPct: number | null;
  /** What they really took of your max HP (not capped: you can be healed or die and return); null while your HP is unknown. */
  takenPct: number | null;
  dead: boolean;
  /** Raw damage you dealt them and they dealt you in this fight. */
  dealtDmg: number;
  takenDmg: number;
  /** Kill records with this opponent in this fight: you killed them, they killed you, you assisted. */
  kills: number;
  deaths: number;
  assists: number;
}

/** One kill involving you: you killed someone, someone killed you, or you assisted. */
export interface KillEntry {
  /** Unix ms. */
  at: number;
  kind: 'kill' | 'death' | 'assist';
  killer: string;
  victim: string;
  /** Skill id of the killing blow when the game sent it. */
  skill: number | null;
}

/** Your last final death, shown in a pop-up for a short while. */
export interface DeathSnapshot {
  at: number;
  /** Who killed you, when known (kill record, or the player who hit you last). */
  killer: string | null;
  killerCard: PlayerCard | null;
  /** The death is already counted in your K/D/A. */
  registered: boolean;
  /** When the killer is unknown: foes active just before, to pick from. */
  candidates: string[];
}


/** One player of the battlefield's score list; name null = not seen (or hidden by the game). */
export interface PvpScore {
  id: number;
  name: string | null;
  className: ClassName | null;
  isSelf: boolean;
  kills: number;
  deaths: number;
  assists: number;
}

export interface PvpSessionView {
  durationMs: number;
  dealt: number;
  taken: number;
  /** Damage dealt per second of actual fighting. */
  dps: number;
  kills: number;
  deaths: number;
  assists: number;
  /** Kills in a row since your last death. */
  streak: number;
  lastKiller: string | null;
  /** Abyss Points gained on this map. */
  apGained: number;
}

/** A battlefield's score list, saved in the PvP history; best first. */
export interface PvpBattle {
  id: string;
  startedAt: number;
  /** The last change of the scores seen. */
  endedAt: number;
  mapId: number | null;
  scores: PvpScore[];
}

export type FlightMode = 'glide' | 'forward' | 'sprint';
export interface FlightView {
  /** 0..1 */
  pct: number;
  flying: boolean;
  /** How you move right now; null = on the ground or not known yet. */
  mode: FlightMode | null;
  leftMs: Record<FlightMode, number>;
  totalMs: Record<FlightMode, number>;
}

export interface PvpSnapshot {
  /** This PvP outing; null = none yet. */
  session: PvpSessionView | null;
  /** Today's kills, deaths and assists with names, newest first. */
  feed: KillEntry[];
  active: boolean;
  durationMs: number;
  kills: number;
  deaths: number;
  assists: number;
  mine: PvpRow[];
  theirs: PvpRow[];
  mineTotal: number;
  theirsTotal: number;
}


export interface LobbyMember {
  card: PlayerCard;
  isSelf: boolean;
  leader: boolean;
  ready: boolean;
  slot: number;
}

export interface LobbySnapshot {
  title: string | null;
  members: LobbyMember[];
  readyCount: number;
}

export interface DailySnapshot {
  date: string;
  apGained: number | null;
  apWeek: { points: number; limit: number } | null;
  rankPointsGained: number | null;
  rankPoints: number | null;
  abyssRank: number | null;
  kills: number;
  deaths: number;
  assists: number;
}

export interface HitRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const hitRectsSchema = z
  .array(z.object({ x: z.number().finite(), y: z.number().finite(), w: z.number().finite().min(0), h: z.number().finite().min(0) }))
  .max(24);

export type CaptureState = 'starting' | 'searching' | 'locked' | 'error' | 'demo';
export interface CaptureStatus {
  state: CaptureState;
  detail: string | null;
  port: number | null;
}

export interface OverlaySnapshot {
  visible: boolean;
  editMode: boolean;
  /** The game window is in the foreground (the toolbar shows even while menus are open). */
  gameFocused: boolean;
  /** Alt held over the game: the whole overlay is visible, clickable and movable. */
  altMode: boolean;
  /** Manual override of auto-hide: follow the game window (auto), always show, or always hide. */
  overlayMode: OverlayMode;
  death: DeathSnapshot | null;
  /** You died and have not acted, loaded or got HP back since. */
  selfDead: boolean;
  pets: PetsSnapshot;
  update: UpdateSnapshot;
  /** Odyle energy (basic + charged bonus) as last reported by the game; null until seen. */
  odyle: { basic: number; charged: number; at: number } | null;
  /** Shortcuts the OS refused to register (taken by another app). */
  hotkeyConflicts: string[];
  /** The delay the player really has (network + server lateness), in ms. */
  ping: PingSnapshot;
  /** The game's frames per second; state tells whether the measurement runs or why it cannot. */
  fps: { value: number | null; state: 'off' | 'running' | 'denied' | 'error' };
  pinned: boolean;
  capture: CaptureStatus;
  self: PlayerCard | null;
  meter: MeterSnapshot;
  pvp: PvpSnapshot;
  lobby: LobbySnapshot | null;
  effects: EffectsSnapshot;
  daily: DailySnapshot;
  flight: FlightView | null;
  training: { live: TrainingLive | null; last: { id: string; dps: number; seconds: number } | null };
  /** The latest beaten record since the start of the app. */
  record: BossRecord | null;
  /** Field bosses as the world map last showed them, on your server. */
  fieldBosses: FieldBossState[];
  settings: Settings;
}

/** API exposed to the renderer through the preload bridge. */
export interface OverlayApi {
  onSnapshot(listener: (snapshot: OverlaySnapshot) => void): () => void;
  updateSettings(patch: SettingsPatch): void;
  updatePanel(patch: PanelPatch): void;
  resetMeter(): void;
  resetPvp(): void;
  exitEditMode(): void;
  /** Keep the mouse captured (during a drag) even if the pointer leaves its rectangle. */
  setMouseCapture(on: boolean): void;
  /** Rectangles (window DIP coordinates) that should catch clicks; the rest stays click-through. */
  setHitRects(rects: HitRect[]): void;
  /** Toggle layout editing: every panel and the toolbar can be moved. */
  toggleEditMode(): void;
  setPinned(on: boolean): void;
  /** Per-skill detail of one player: "live" (current fight) or a saved encounter id. */
  getDetail(name: string, source: string): Promise<PlayerDetail | null>;
  /** Class skills and effects with names and icons (game data). */
  gameCatalog(): Promise<GameCatalog>;
  getHistory(): Promise<HistoryData>;
  getEncounter(id: string): Promise<EncounterRecord | null>;
  setName(kind: NameKind, key: string, name: string): void;
  /** Deletes a saved boss run, a single fight, a PvP fight, a battlefield, or all PvP of one day ("2026-11-16") from the history. */
  deleteHistory(kind: 'run' | 'encounter' | 'pvpday' | 'battle' | 'training', id: string): void;
  /** A text box has (or lost) focus: the overlay window becomes focusable so it can take keystrokes. */
  setTextInput(on: boolean): void;
  /** Quits the whole app (from the taskbar window). */
  quitApp(): void;
  /** Every pet with its rank, souls and how to get it (the pet finder window). */
  getPets(): Promise<PetRow[]>;
  /** Opens the folder with the app's data and logs. */
  openLogFolder(): void;
  /** A window the user opened (settings, history, finder, map, detail) is on screen: the mouse works over it without Alt. */
  setWindowsOpen(open: boolean): void;
  /** Frame-tracing permission: check whether the user is in the "Performance Log Users" group, add them (one UAC prompt), or sign out of Windows. */
  fpsAccess(action: 'check' | 'grant' | 'logoff'): Promise<'member' | 'notMember' | 'unknown' | 'granted' | 'cancelled' | 'error'>;
  /** Asks where to save a diagnostic report (versions, state, settings, recent log); resolves to the saved path or null. */
  saveReport(): Promise<string | null>;
  checkUpdate(): void;
  installUpdate(): void;
  /** Copies ranks and souls from the PetTracker app's saved profile; resolves to how many pets were imported. */
  importPetTracker(): Promise<number>;
  togglePetPin(id: number): void;
  resetPetSession(): void;
  dismissDeath(): void;
  setOverlayMode(mode: OverlayMode): void;
  /** Builds the NPC / dungeon name catalog from another installed DPS meter (read-only file read). */
  importCatalog(): Promise<{ ok: boolean; message: string }>;
}
