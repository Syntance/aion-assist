import { UNKNOWN_SOURCE } from '@shared/opponents';
import { dayKey } from '@shared/day';
import { dpsSeconds, type DpsMode } from '@shared/dps';
import type { GameEvent, PlayerPower, PlayerState } from '../protocol/events';
import { baseSkill, buffSkill, EffectTracker, isPressRecord } from './effects';
import { FlightGauge } from './flight';
import { FoeSkills } from './foeSkills';
import { characterKey } from '../protocol/decoders';
import { PvpSession } from './pvpSession';
import { TrainingRuns } from './training';
import {
  classFromCode,
  classFromSkill,
  factionFromServer,
  type ClassName,
  type DailySnapshot,
  type BuffView,
  type StaggerView,
  type EffectsSnapshot,
  type EnemySnapshot,
  type EncounterRecord,
  type TrainingLive,
  type TrainingRun,
  type EncounterRow,
  type PlayerDetail,
  type Faction,
  type LookupState,
  type FocusSnapshot,
  type LobbySnapshot,
  type MeterSnapshot,
  type PlayerCard,
  type PvpRow,
  type DeathSnapshot,
  type KdaAction,
  type KillEntry,
  type PingSnapshot,
  type PvpDuel,
  type PvpSnapshot,
  type RivalRecord,
  type FlightView,
} from '../../shared/types';

/** Turns decoded game events into meter / PvP / target / daily state. Pure: no I/O. */

const KILL_WINDOW_MS = 10_000;
/** How long a final death of yours waits for its kill record before it is counted from the last attacker. */
const DEATH_FALLBACK_MS = 2_500;
/** How long the death pop-up stays up. */
const DEATH_SHOW_MS = 30_000;
const PVP_IDLE_DEFAULT_MS = 20_000;
/** A fight that ended with your kill or death is saved about a second after its last hit, not after the full idle time. */
const PVP_DONE_MS = 1_000;
const ENCOUNTER_GAP_MS = 5 * 60_000;
const TARGET_HOLD_MS = 10_000;
const DAILY_KEEP_DAYS = 120;
const SELF_FALLBACK_NAME = 'Ty';
const FOE_ACTIVE_MS = 60_000;
const FOCUS_MS = 12_000;
/** How long the opponent window keeps a player after the last hit between you, with nobody selected. */
const OPPONENT_HOLD_MS = 15_000;
const HP_KEEP = 400;

/**
 * Players whose names the game hides in PvP areas get a stand-in with their entity number. A real name has no space, so
 * the two never mix; nothing about them is looked up or remembered between fights.
 */
const HIDDEN_NAME = 'Anonim ';
const hiddenName = (id: number): string => `${HIDDEN_NAME}${id}`;
const isHiddenName = (name: string): boolean => name.startsWith(HIDDEN_NAME);

export interface DailyRecord {
  apStart: number | null;
  apLast: number | null;
  apBanked: number;
  apLimit: number | null;
  rpStart: number | null;
  rpLast: number | null;
  kills: number;
  deaths: number;
  assists: number;
}

export interface EngineStore {
  rivals: Record<string, RivalRecord>;
  daily: Record<string, DailyRecord>;
  /** Who killed whom (only kills involving you), oldest first, capped; saved with the other statistics. */
  killLog?: KillEntry[];
  /** Last known Odyle energy per character (the game only sends it at login and when it changes). */
  odyle?: Record<string, { basic: number; charged: number; at: number }>;
  /** Last max HP the game reported per character (it arrives rarely, so PvP percentages need it remembered). */
  maxHp?: Record<string, number>;
  /** Learned cooldown (ms) per skill of yours, from the gaps between your presses. */
  cooldowns?: Record<string, number>;
  /** 4 = the game's own timers; older values were guessed from presses and are dropped once. */
  cooldownsVersion?: number;
  /** Field bosses per server as the world map last showed them: boss id -> state, times on this computer's clock. */
  fieldBosses?: Record<string, Record<string, { alive: boolean; at: number | null; readAt: number }>>;
  /** Runs on the training dummy, oldest first. */
  training?: TrainingRun[];
  /** Your best DPS per way of timing it and boss (`own:2300001`). */
  bests?: Record<string, number>;
  /** The character played last: lets Odyle and max HP come back at startup, before the game names the character again. */
  lastSelf?: string;
}

const KILL_LOG_MAX = 400;
const PVP_FEED_SHOWN = 12;

export interface LookupResult {
  combatPower: number | null;
  itemLevel: number | null;
  abyssRank: number | null;
  abyssPoints: number | null;
  className: PlayerCard['className'];
  level: number | null;
  legion: string | null;
  /** From the profile search (race); used when the server id never arrived in packets. */
  faction?: Faction | null;
  /** Home server from the profile search; fills in a server the packets did not carry. */
  server?: number | null;
}

/** What the game announced at zone load and the app cannot rebuild after a restart. */
export interface EngineContext {
  players: Extract<GameEvent, { t: 'player' }>[];
  party: Extract<GameEvent, { t: 'party' }> | null;
  /** Which NPC code each entity in view has (so a target keeps its name after a restart). */
  npcs: { id: number; code: number }[];
}

export interface EngineOptions {
  store: EngineStore;
  fightIdleMs: () => number;
  /** Silence after which a player fight (PvP window) is over and the next hit starts a new one; default 20 s. */
  pvpIdleMs?: () => number;
  /** History keeps only boss fights (high-HP targets), never regular mobs. */
  bossOnly?: () => boolean;
  /** User-given name of an NPC code (shown on the boss bar). */
  npcName?: (code: number) => string | null;
  /** Whether a map id is a dungeon (true), an open-world map (false) or unknown (null, no catalog). */
  knownDungeon?: (mapId: number) => boolean | null;
  /** Whether a catalog says an NPC code is a boss (true), not one (false) or is unknown (null); beats the HP guess. */
  npcBoss?: (code: number) => boolean | null;
  /** Whether an NPC code is a training dummy, and how long a run on it lasts (null = runs are off). */
  npcDummy?: (code: number) => boolean;
  trainingSec?: () => number | null;
  /** Called once for every finished fight (saved to the history). */
  onEncounter?: (record: EncounterRecord) => void;
  /** Starts a character lookup; returns false when lookups are switched off. */
  requestLookup?: (name: string, server: number | null) => boolean;
  /** How DPS is timed (the settings); default `own`. */
  dpsMode?: () => DpsMode;
  /** A line for the app log: your skills' timers as the game sends them (to check cooldowns against the game). */
  debugLog?: (text: string) => void;
}

interface Profile {
  name: string;
  server: number | null;
  faction: Faction | null;
  className: PlayerCard['className'];
  level: number | null;
  legion: string | null;
  gearScore: number | null;
  combatPower: number | null;
  itemLevel: number | null;
  abyssRank: number | null;
  abyssPoints: number | null;
  lookup: LookupState;
  /** Gear score and combat power came from the game: fresher than the official page. */
  fromGame?: boolean;
  /** Class skills seen from this player, and the class they point to (it wins over what the records say). */
  skillsSeen?: Set<number>;
  skillClass?: PlayerCard['className'];
}

/** How many different skills of one class it takes to trust them (a single borrowed or triggered effect is not enough). */
const SKILLS_FOR_CLASS = 3;

interface SkillTally {
  damage: number;
  hits: number;
  crits: number;
  max: number;
  casts: number;
  parry: number;
}

class PlayerTally {
  /** When this player first dealt damage in the fight: his DPS counts from here, not from the first hit of anyone. */
  first: number | null = null;
  /** ... and when he last did: the end of his DPS window once the fight is over. */
  last: number | null = null;
  /** Healing done to your side (yourself and the party): the heal window works like the damage one. */
  heal = 0;
  healHits = 0;
  healFirst: number | null = null;
  healLast: number | null = null;
  damage = 0;
  hits = 0;
  crits = 0;
  casts = 0;
  back = 0;
  front = 0;
  parry = 0;
  perfect = 0;
  double = 0;
  readonly skills = new Map<number, SkillTally>();
}

interface HitInfo {
  skill?: number;
  targetId?: number;
  back?: boolean;
  front?: boolean;
  parry?: boolean;
  perfect?: boolean;
  double?: boolean;
}

/** Packet skill codes carry a variant in the last four digits (13010240 -> 13010000 = Quick Slice). */
export const skillBase = (skill: number): number => skill - (skill % 10_000);

const newSkill = (): SkillTally => ({ damage: 0, hits: 0, crits: 0, max: 0, casts: 0, parry: 0 });

class Fight {
  readonly rows = new Map<string, PlayerTally>();
  /** Damage dealt per target entity: the biggest one is the encounter's boss. */
  readonly targets = new Map<number, number>();
  last: number;
  /** The boss went back to full HP (a wipe / reset): this attempt is over, the next hit starts a new fight. */
  closed = false;
  /** Monsters of this fight that went down with a non-final death record (flag 1). */
  readonly down = new Set<number>();
  constructor(readonly start: number) {
    this.last = start;
  }
  private tally(name: string): PlayerTally {
    let t = this.rows.get(name);
    if (!t) this.rows.set(name, (t = new PlayerTally()));
    return t;
  }
  /** Lists a player in this fight without damage (a foe you hit who never hit back). */
  touch(name: string): void {
    this.tally(name);
  }
  /** Ms after the fight started that this player first dealt damage (0 when he was there from the start or has not hit yet). */
  joinedMs(t: PlayerTally): number {
    return t.first === null ? 0 : Math.max(0, t.first - this.start);
  }
  /** Ms after the fight started that this player last dealt damage (the fight's own end when he has not hit yet). */
  leftMs(t: PlayerTally): number {
    return t.last === null ? this.last - this.start : Math.max(0, t.last - this.start);
  }
  add(name: string, amount: number, crit: boolean, now: number, info: HitInfo = {}): void {
    const t = this.tally(name);
    if (t.first === null) t.first = now;
    t.last = now;
    t.damage += amount;
    t.hits += 1;
    if (crit) t.crits += 1;
    if (info.back) t.back += 1;
    if (info.front) t.front += 1;
    if (info.parry) t.parry += 1;
    if (info.perfect) t.perfect += 1;
    if (info.double) t.double += 1;
    if (info.skill !== undefined) {
      const key = skillBase(info.skill);
      let sk = t.skills.get(key);
      if (!sk) t.skills.set(key, (sk = newSkill()));
      sk.damage += amount;
      sk.hits += 1;
      if (crit) sk.crits += 1;
      if (info.parry) sk.parry += 1;
      if (amount > sk.max) sk.max = amount;
    }
    if (info.targetId !== undefined) this.targets.set(info.targetId, (this.targets.get(info.targetId) ?? 0) + amount);
    this.last = now;
  }
  /** A heal on your side. It never starts a fight and never extends one (`last` is the last damage). */
  addHeal(name: string, amount: number, now: number): void {
    const t = this.tally(name);
    if (t.healFirst === null) t.healFirst = now;
    t.healLast = now;
    t.heal += amount;
    t.healHits += 1;
  }
  /** Ms after the fight started that this player first healed (0 when he has not). */
  healJoinedMs(t: PlayerTally): number {
    return t.healFirst === null ? 0 : Math.max(0, t.healFirst - this.start);
  }
  /** Ms after the fight started that this player last healed (the fight's own end when he has not). */
  healLeftMs(t: PlayerTally): number {
    return t.healLast === null ? this.last - this.start : Math.max(0, t.healLast - this.start);
  }
  cast(name: string, skill: number): void {
    const t = this.tally(name);
    t.casts += 1;
    const key = skillBase(skill);
    let sk = t.skills.get(key);
    if (!sk) t.skills.set(key, (sk = newSkill()));
    sk.casts += 1;
  }
  total(): number {
    let sum = 0;
    for (const tally of this.rows.values()) sum += tally.damage;
    return sum;
  }
}

/** Turns one saved/live player row into the numbers shown in the detail window. */
export function buildDetail(row: EncounterRow, durationMs: number, title: string, ended = true, mode: DpsMode = 'own'): PlayerDetail {
  const seconds = dpsSeconds(durationMs, row.joinedMs, row.lastMs, { ended, mode });
  const heal = row.heal ?? 0;
  const frac = (n: number): number => (row.hits > 0 ? n / row.hits : 0);
  return {
    name: row.name,
    title,
    className: row.className,
    level: row.level,
    gearScore: row.gearScore,
    combatPower: row.combatPower,
    durationMs,
    total: row.damage,
    dps: row.damage / seconds,
    heal,
    hps: heal > 0 ? heal / dpsSeconds(durationMs, row.healJoinedMs, row.healLastMs, { ended, mode }) : 0,
    casts: row.casts,
    hits: row.hits,
    crit: frac(row.crits),
    back: frac(row.back),
    front: frac(row.front),
    parry: frac(row.parry),
    perfect: frac(row.perfect),
    double: frac(row.double),
    deaths: row.deaths,
    skills: row.skills
      .filter((sk) => sk.damage > 0 || sk.casts > 0)
      .sort((a, b) => b.damage - a.damage)
      .map((sk) => ({
        skill: sk.skill,
        name: null,
      icon: null,
        damage: sk.damage,
        pct: row.damage > 0 ? sk.damage / row.damage : 0,
        casts: sk.casts,
        hits: sk.hits,
        critPct: sk.hits > 0 ? sk.crits / sk.hits : 0,
        max: sk.max,
        avg: sk.hits > 0 ? sk.damage / sk.hits : 0,
        parryPct: sk.hits > 0 ? sk.parry / sk.hits : 0,
      })),
  };
}

export { dayKey };

const emptyDaily = (): DailyRecord => ({
  apStart: null,
  apLast: null,
  apBanked: 0,
  apLimit: null,
  rpStart: null,
  rpLast: null,
  kills: 0,
  deaths: 0,
  assists: 0,
});

/** A map reload within this long of the last real event continues the same dungeon run. */
const RUN_GAP_MS = 45 * 60_000;

/** A target with at least this much HP counts as a boss for the history (regular mobs are far below). */
const BOSS_MIN_HP = 1_500_000;
/** Hits this soon after a foe's death still count for the life that just ended. */
const DUEL_DEATH_GRACE_MS = 5000;
/** HP frames this soon after the last exchange with a foe still belong to the fight (the final blow's HP arrives right after it). */
const DUEL_HP_TRACK_MS = 3000;

interface DuelEntry {
  id: number;
  dealt: number;
  taken: number;
  dead: boolean;
  deadAt: number;
  kills: number;
  deaths: number;
  assists: number;
  /** Time of the last hit either way. */
  lastAt: number;
  /** HP (absolute) of you and of the foe as of the end of the exchange; null until a frame was seen. */
  selfHp: number | null;
  foeHp: number | null;
}

/** Open-world NPCs (world bosses and mobs) have codes 21xxxxx; dungeon NPCs are 23xxxxx and up. */
export const isWorldNpc = (code: number): boolean => code >= 2_100_000 && code < 2_200_000;
/**
 * A fight against a living boss stays open while the boss lives, however long its mechanics last;
 * this is only a safety net for a boss that vanished without a death record (reset, left the zone).
 */
const BOSS_HOLD_MS = 15 * 60_000;
/** How far back the HP loss of a monster is measured for the time to kill. */
const HP_RATE_WINDOW_MS = 30_000;
/** Seconds to kill at a damage rate (null without HP or damage). */
const ttk = (cur: number | null, perSec: number): number | null => (cur !== null && cur > 0 && perSec > 0 ? cur / perSec : null);

/** Stagger gauge of one NPC: the game sends what is still missing; the samples give the rate the group breaks it at. */
export interface StaggerState {
  max: number;
  rest: number;
  broken: boolean;
  at: number;
  brokenAt: number | null;
  /** (time, rest) over the last few seconds, oldest first. */
  samples: [number, number][];
}

/** How long a boss stays staggered, by NPC code; every other boss: 5 s. */
const STAGGER_WINDOW_MS: Readonly<Record<number, number>> = { 2090719: 10_000, 2300290: 10_000, 2301014: 10_000, 2320171: 8000 };
export const staggerWindowMs = (code: number | null): number => (code !== null ? (STAGGER_WINDOW_MS[code] ?? 5000) : 5000);
/** The rate is taken over this window: long enough to smooth single hits, short enough to follow a burst. */
const STAGGER_RATE_MS = 8000;

export function nextStagger(prev: StaggerState | undefined, ev: { max: number; rest: number; broken: boolean }, now: number): StaggerState {
  if (ev.broken) return { max: prev?.max ?? 0, rest: 0, broken: true, at: now, brokenAt: prev?.broken ? prev.brokenAt : now, samples: [] };
  // a full gauge after a break (or a fresh boss) starts the count again
  const samples = prev && !prev.broken && ev.rest <= prev.rest ? prev.samples.filter(([t]) => now - t <= STAGGER_RATE_MS) : [];
  samples.push([now, ev.rest]);
  return { max: ev.max, rest: ev.rest, broken: false, at: now, brokenAt: null, samples };
}

export function staggerView(st: StaggerState, code: number | null, now: number): StaggerView {
  const windowMs = staggerWindowMs(code);
  if (st.broken) {
    const since = st.brokenAt !== null ? now - st.brokenAt : 0;
    return { pct: 0, broken: true, max: st.max, rest: 0, etaSec: null, windowMs, windowLeftMs: Math.max(0, windowMs - since) };
  }
  const recent = st.samples.filter(([t]) => now - t <= STAGGER_RATE_MS);
  let etaSec: number | null = null;
  if (recent.length >= 2) {
    const [t0, r0] = recent[0]!;
    // the rate runs to now, so a pause in the damage makes the estimate grow
    const rate = (r0 - st.rest) / Math.max(1, now - t0);
    if (rate > 0) etaSec = st.rest / rate / 1000;
  }
  return { pct: st.max > 0 ? st.rest / st.max : 0, broken: false, max: st.max, rest: st.rest, etaSec, windowMs, windowLeftMs: null };
}

export class Engine {
  /** Set whenever persisted data (rivals, daily) changed; the host clears it after saving. */
  dirty = false;

  private selfId: number | null = null;
  private selfName: string | null = null;
  private readonly entities = new Map<number, string>();
  private readonly profiles = new Map<string, Profile>();
  private party = new Set<string>();
  private readonly effects: EffectTracker;
  /** Your last skill uses (for the used-skills floater). */
  private readonly casts: { id: number; skill: number; at: number }[] = [];
  /** Last press per skill base: a press sends a record or two at once, counted once. */
  private readonly lastPress = new Map<number, number>();
  private castSeq = 0;
  /** Player records and the roster as received, kept so a restart can restore them (see EngineContext). */
  private readonly playerRecords = new Map<number, Extract<GameEvent, { t: 'player' }>>();
  private lastParty: Extract<GameEvent, { t: 'party' }> | null = null;
  /** Context changed since the host last saved it. */
  contextDirty = false;
  /** The latest party / expedition-lobby roster with ready flags. */
  private lobby: {
    title: string | null;
    leaderId: number | null;
    members: Extract<GameEvent, { t: 'party' }>['members'];
    /** Hidden once the expedition started (map load / first fight); a ready flip or a new party shows it again. */
    dismissed: boolean;
  } | null = null;
  /** Players currently in view (entity id -> name), minus self. */
  /** Players who exchanged damage with my side this session: certainly enemies. */
  private readonly foes = new Set<string>();
  /** Summon entity id -> the player who summoned it. */
  private readonly summonOwners = new Map<number, number>();
  /** NPC code by entity id (from the spawn record), for naming bosses in the history. */
  private readonly npcCodes = new Map<number, number>();
  private mapId: number | null = null;
  private dungeonId: number | null = null;
  /** Deaths of me and my party since the last loading screen, per player. */
  private readonly runDeaths = new Map<string, number>();
  private readonly lastDeathAt = new Map<number, number>();
  private lastZoneAt = -Infinity;
  /** Map of the current run and the time of the latest event (a long silence also ends a run). */
  private runMapId: number | null = null;
  private lastEventAt = 0;
  private archived: Fight | null = null;
  private encounterSeq = 0;
  /** Latest HP / stagger of NPCs and players by entity id (from the game's HP and stagger packets). */
  private readonly hp = new Map<number, { cur: number | null; max: number | null; at: number }>();
  /** Highest HP value ever seen per entity (survives its death record; cleared on zone change). */
  private readonly hpPeak = new Map<number, number>();
  /** Recent HP of the monsters this fight hits, for how fast they really lose it (everyone's damage, also strangers'). */
  private readonly hpTrail = new Map<number, { at: number; cur: number }[]>();
  private readonly stagger = new Map<number, StaggerState>();
  /** The NPC I hit last: the closest observable thing to "my target". */
  private focus: { id: number; at: number } | null = null;
  /** Foe name -> last time they traded damage with my side (the death pop-up offers the latest ones). */
  private readonly foeActive = new Map<string, number>();
  /** target entity id -> attacker entity id -> last hit time */
  private readonly lastHits = new Map<number, Map<number, number>>();

  private meter: Fight | null = null;
  private pvpMine: Fight | null = null;
  private pvpTheirs: Fight | null = null;
  /** Per opponent (by name) in the current player fight: damage you dealt them, damage they dealt you, and whether they died. */
  private duels = new Map<string, DuelEntry>();
  private archivedPvp: Fight | null = null;
  private ping: { ms: number; net: number | null; late: number | null; peak: number | null; at: number } | null = null;
  /** Entities that died (players and NPCs): a dead boss no longer holds its fight open. */
  private readonly deadIds = new Set<number>();

  private lastTraining: { id: string; dps: number; seconds: number } | null = null;
  private readonly training = new TrainingRuns(
    () => this.opts.store.training ?? [],
    (runs) => {
      this.opts.store.training = runs;
      this.dirty = true;
    },
  );
  private target: { id: number; name: string; source: 'attacked' | 'attackedBy'; at: number } | null = null;
  /** The entity selected in the game (player, NPC, anything), as the game says. */
  private selected: number | null = null;
  /** Skills used by the players around, for the opponent window. */
  private readonly foeSkills = new FoeSkills();
  /** Server clock minus ours, from the last heartbeat. */
  private clockOffset: number | null = null;
  /** Teleport pairing: `entityPlaced` + `mapLoad` within a few ms identify the local character. */
  private lastPlaced: { id: number; at: number } | null = null;
  private lastMapLoad = -Infinity;

  /** Your own final death, waiting for the kill record that normally names the killer. */
  private pendingDeath: { at: number; killer: string } | null = null;
  /** Player deaths I took part in, waiting for their kill record (victim entity id -> what to count if none comes). */
  private readonly pendingKills = new Map<number, { at: number; victim: string; kind: 'kill' | 'assist'; killer: string }>();
  private lastDeathLoggedAt = 0;
  private lastDeath: { at: number; killer: string | null; registered: boolean } | null = null;
  private deathDismissed = false;
  /** You are back in action since this death (loading screen, casting, HP again). */
  private deathRespawned = false;
  /** Last time you killed or were killed by a player: a short fight that ended this way is still worth saving. */
  private lastDuelEndAt = 0;

  private dpsMode(): DpsMode {
    return this.opts.dpsMode?.() ?? 'own';
  }

  constructor(private readonly opts: EngineOptions) {
    // 5: only cooldowns the game sent (older ones were partly guessed from the gaps between presses)
    if (opts.store.cooldownsVersion !== 5) {
      opts.store.cooldowns = {};
      opts.store.cooldownsVersion = 5;
    }
    this.effects = new EffectTracker((opts.store.cooldowns ??= {}));
    const last = opts.store.lastSelf;
    if (last) {
      this.restoreOdyle(last);
      this.selfMaxHp = opts.store.maxHp?.[last] ?? 0;
    }
  }

  private pvpIdleMs(): number {
    return this.opts.pvpIdleMs?.() ?? PVP_IDLE_DEFAULT_MS;
  }

  /**
   * Some deaths arrive without a kill record we can read (seen live in the Abyss: died to a player, K/D/A stayed).
   * When the final death of yours is not followed by a record, count it against the player who hit you last.
   */
  private setLastDeath(at: number, killer: string | null, registered: boolean): void {
    // a kill record for the same death replaces the provisional entry without bringing the pop-up back
    const same = this.lastDeath !== null && at - this.lastDeath.at <= DEATH_FALLBACK_MS + 1_000;
    this.lastDeath = { at: same && this.lastDeath ? this.lastDeath.at : at, killer, registered };
    if (!same) {
      this.deathDismissed = false;
      this.deathRespawned = false;
    }
  }

  /** Respawned (a loading screen, or you act / have HP again): the "who killed me" pop-up has done its job. */
  private checkRespawn(ev: GameEvent, now: number): void {
    const d = this.lastDeath;
    if (!d || this.deathRespawned || now - d.at < 2_000) return;
    const alive =
      ev.t === 'zone' ||
      ev.t === 'mapLoad' ||
      ev.t === 'self' ||
      (ev.t === 'cast' && ev.actor === this.selfId) ||
      (ev.t === 'damage' && ev.actor === this.selfId) ||
      (ev.t === 'hp' && ev.id === this.selfId && ev.cur !== null && ev.cur > 0);
    if (alive) this.deathRespawned = true;
  }

  /** You died and are not back in action yet. */
  selfDead(): boolean {
    return this.lastDeath !== null && !this.deathRespawned;
  }

  dismissDeath(): void {
    this.deathDismissed = true;
  }

  /** `autoClose`: hide the pop-up after a respawn (or 30 s); otherwise it stays until it is closed by hand. */
  deathSnapshot(now: number, autoClose = true): DeathSnapshot | null {
    const d = this.lastDeath;
    if (!d || this.deathDismissed) return null;
    if (autoClose && (this.deathRespawned || now - d.at > DEATH_SHOW_MS)) return null;
    const candidates =
      d.killer === null
        ? [...this.foeActive].filter(([, t]) => d.at - t <= FOE_ACTIVE_MS).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name]) => name)
        : [];
    if (d.killer === null && candidates.length === 0) return null; // a death with no player behind it (a monster, a fall)
    return { at: d.at, killer: d.killer, killerCard: d.killer ? this.card(d.killer) : null, registered: d.registered, candidates };
  }

  /** Your max HP: the last one the game reported (kept across zones and restarts), never lowered by a partial HP frame. */
  private selfMaxHp = 0;
  private selfCharId: number | null = null;
  private readonly session = new PvpSession();
  private readonly flight = new FlightGauge();
  private odyleNow: { basic: number; charged: number; at: number } | null = null;

  private restoreOdyle(name: string): void {
    const saved = this.opts.store.odyle?.[name];
    if (saved && (this.odyleNow === null || this.odyleNow.at < saved.at)) this.odyleNow = saved;
    if (this.odyleNow) this.saveOdyle(name);
  }

  private saveOdyle(name: string): void {
    if (!this.odyleNow) return;
    const book = (this.opts.store.odyle ??= {});
    book[name] = this.odyleNow;
    this.dirty = true;
  }

  private onOdyle(ev: Extract<GameEvent, { t: 'odyle' }>, now: number): void {
    const prev = this.odyleNow;
    // A pool the packet does not mention keeps its last value. Other packets of the same kind (not only the login
    // list) arrive without an Odyle entry, so a missing entry is "no news", never "zero".
    if (ev.basic === null && ev.charged === null) return;
    // a change naming only one pool, without a known starting point (the app started after the login list), would show a made-up zero
    if (!ev.snapshot && prev === null && (ev.basic === null || ev.charged === null)) return;
    const basic = ev.basic ?? prev?.basic ?? 0;
    const charged = ev.charged ?? prev?.charged ?? 0;
    this.odyleNow = { basic, charged, at: now };
    const owner = this.selfName ?? this.opts.store.lastSelf;
    if (owner) this.saveOdyle(owner);
  }

  odyleSnapshot(): { basic: number; charged: number; at: number } | null {
    return this.odyleNow;
  }

  /** Hand-entered correction against one player: +1 kill, +1 death, +1 assist, or undo the last manual entry of that kind. */
  manualKda(name: string, action: KdaAction, now: number): void {
    const me = this.selfName ?? SELF_FALLBACK_NAME;
    if (action === 'undo') {
      const log = (this.opts.store.killLog ??= []);
      for (let i = log.length - 1; i >= 0; i--) {
        const k = log[i];
        if (!k || !k.manual || (k.kind === 'death' ? k.killer : k.victim) !== name) continue;
        log.splice(i, 1);
        this.markDuel(k, -1);
        const day = this.opts.store.daily[dayKey(k.at)];
        const rival = this.opts.store.rivals[name];
        if (k.kind === 'kill') {
          if (day) day.kills = Math.max(0, day.kills - 1);
          if (rival) rival.wins = Math.max(0, rival.wins - 1);
        } else if (k.kind === 'assist') {
          if (day) day.assists = Math.max(0, day.assists - 1);
          if (rival) rival.assists = Math.max(0, (rival.assists ?? 0) - 1);
        } else {
          if (day) day.deaths = Math.max(0, day.deaths - 1);
          if (rival) rival.losses = Math.max(0, rival.losses - 1);
        }
        this.dirty = true;
        return;
      }
      return;
    }
    const rival = this.rival(name, now);
    if (action === 'kill') {
      this.day(now).kills++;
      rival.wins++;
      this.logKill({ at: now, kind: 'kill', killer: me, victim: name, skill: null, manual: true });
    } else if (action === 'assist') {
      this.day(now).assists++;
      rival.assists = (rival.assists ?? 0) + 1;
      this.logKill({ at: now, kind: 'assist', killer: me, victim: name, skill: null, manual: true });
    } else {
      this.day(now).deaths++;
      rival.losses++;
      this.logKill({ at: now, kind: 'death', killer: name, victim: me, skill: null, manual: true });
    }
    this.dirty = true;
  }

  private settlePendingKills(now: number): void {
    for (const [id, p] of this.pendingKills) {
      if (now - p.at < DEATH_FALLBACK_MS) continue;
      this.pendingKills.delete(id);
      const rival = this.rival(p.victim, p.at);
      if (p.kind === 'kill') {
        this.day(p.at).kills++;
        this.lastDuelEndAt = p.at;
        rival.wins++;
      } else {
        this.day(p.at).assists++;
        rival.assists = (rival.assists ?? 0) + 1;
      }
      this.logKill({ at: p.at, kind: p.kind, killer: p.killer, victim: p.victim, skill: null });
      this.dirty = true;
    }
  }

  private settlePendingDeath(now: number): void {
    this.settlePendingKills(now);
    const p = this.pendingDeath;
    if (!p || now - p.at < DEATH_FALLBACK_MS) return;
    this.pendingDeath = null;
    this.day(p.at).deaths++;
    this.lastDeathLoggedAt = p.at;
    this.lastDuelEndAt = p.at;
    this.setLastDeath(p.at, p.killer, true);
    this.logKill({ at: p.at, kind: 'death', killer: p.killer, victim: this.selfName ?? SELF_FALLBACK_NAME, skill: null });
    this.rival(p.killer, p.at).losses++;
    this.dirty = true;
  }

  apply(ev: GameEvent, now: number): void {
    this.settlePendingDeath(now);
    this.checkRespawn(ev, now);
    const idleBefore = now - this.lastEventAt; // how long nothing but heartbeats happened before this event
    if (ev.t !== 'heartbeat' && ev.t !== 'ping') this.lastEventAt = now;
    switch (ev.t) {
      case 'self':
        this.selfId = ev.id;
        if (ev.flight) this.flight.update(ev.flight.fp, ev.flight.maxFp, ev.flight.costCut, now);
        if (ev.charId !== undefined) {
          this.selfCharId = ev.charId;
          this.session.character(ev.charId, ev.name ?? SELF_FALLBACK_NAME, classFromCode(ev.classCode));
        }
        if (ev.name) {
          this.selfName = ev.name;
          this.opts.store.lastSelf = ev.name;
          this.restoreOdyle(ev.name);
          this.selfMaxHp = Math.max(this.selfMaxHp, this.opts.store.maxHp?.[ev.name] ?? 0);
          const profile = this.profile(ev.name);
          profile.server = ev.server ?? profile.server;
          profile.className = classFromCode(ev.classCode) ?? profile.className;
          profile.level = ev.level ?? profile.level;
          profile.gearScore = ev.gearScore ?? profile.gearScore;
          this.lookup(profile);
        }
        break;
      case 'player': {
        this.entities.set(ev.id, ev.name);
        this.playerRecords.set(ev.id, { t: 'player', id: ev.id, name: ev.name, classCode: ev.classCode, server: ev.server, legion: ev.legion });
        if (this.playerRecords.size > 600) this.playerRecords.delete(this.playerRecords.keys().next().value as number);
        this.contextDirty = true;
        const profile = this.profile(ev.name);
        profile.server = ev.server ?? profile.server;
        profile.className = classFromCode(ev.classCode) ?? profile.className;
        profile.legion = ev.legion ?? profile.legion;
        if (ev.charId !== undefined) this.session.character(ev.charId, ev.name, profile.className);
        this.applyState(ev.id, ev.state, now);
        // ev.gearScore is NOT used: compared with the game it is another stat (Aeryn: 3783 in
        // the record vs 2873 in game). The game's own GS and CP are in ev.power.
        if (ev.power) this.applyPower(profile, ev.power);
        break;
      }
      case 'stranger': {
        const name = hiddenName(ev.id);
        this.entities.set(ev.id, name);
        this.contextDirty = true;
        const profile = this.profile(name);
        profile.className = classFromCode(ev.classCode) ?? profile.className;
        profile.lookup = 'off';
        if (ev.power) this.applyPower(profile, ev.power);
        this.applyState(ev.id, ev.state, now);
        break;
      }
      case 'flight':
        if (ev.id === this.selfId) this.flight.update(ev.fp, ev.maxFp, ev.costCut, now);
        break;
      case 'fieldBosses': {
        const key = String((this.selfName ? this.profile(this.selfName).server : null) ?? 0);
        const known = ((this.opts.store.fieldBosses ??= {})[key] ??= {});
        const offset = this.clockOffset ?? 0;
        for (const b of ev.bosses) known[b.id] = { alive: b.alive, at: b.at !== null ? b.at - offset : null, readAt: now };
        this.dirty = true;
        break;
      }
      case 'arenaScore':
        this.session.score(ev.scores);
        break;
      case 'partyList': {
        // the party finder list carries your own party before its roster comes (other meters fill their lobby from it):
        // take your entry as the party, unless the roster already named the same people (it is the better source)
        const me = this.selfName ?? this.opts.store.lastSelf;
        if (!me) break;
        const mine = ev.parties.find((p) => p.members.some((m) => m.name === me));
        if (!mine) break;
        // the party finder is open with your party in it: that is a lobby again (after a dungeon, a fight or a load)
        if (this.lobby) this.lobby.dismissed = false;
        const known = this.lastParty?.members.map((m) => m.name).sort().join('|');
        if (known === mine.members.map((m) => m.name).sort().join('|')) break;
        this.apply({ t: 'party', ...mine }, now);
        break;
      }
      case 'party':
        this.party = new Set(ev.members.map((m) => m.name));
        this.lastParty = ev;
        this.dungeonId = ev.dungeonId ?? this.dungeonId;
        this.contextDirty = true;
        {
          const prev = this.lobby?.members;
          let reset = !prev;
          if (prev) {
            const was = new Map(prev.map((m) => [m.name, m.ready]));
            let overlap = 0;
            for (const m of ev.members) {
              const before = was.get(m.name);
              if (before === undefined) continue;
              overlap++;
              if (before !== m.ready) reset = true; // someone (un)readied: we are in a lobby again
            }
            if (overlap === 0) reset = true; // a different party
            if (ev.title !== null && ev.title !== this.lobby?.title) reset = true; // a new recruitment title: a new lobby
          }
          this.lobby = {
            title: ev.title,
            leaderId: ev.leaderId,
            members: ev.members,
            dismissed: reset ? false : (this.lobby?.dismissed ?? false),
          };
        }
        for (const m of ev.members) {
          const profile = this.profile(m.name);
          profile.server = m.server;
          profile.className = classFromCode(m.classCode) ?? profile.className;
          this.session.character(characterKey(m.server, m.characterId), m.name, profile.className);
          profile.level = m.level;
          profile.gearScore = m.gearScore ?? profile.gearScore;
          profile.combatPower = m.combatPower ?? profile.combatPower;
        }
        break;
      case 'partyLeft':
        this.party.clear();
        this.lastParty = null;
        this.contextDirty = true;
        this.lobby = null;
        break;
      case 'zone':
        this.effects.clear();
        // entity ids are only meaningful inside one zone
        this.entities.clear();
        this.playerRecords.clear();
        this.contextDirty = true;
        this.lastHits.clear();
        this.hp.clear();
        this.hpPeak.clear();
        this.stagger.clear();
        this.npcCodes.clear();
        this.deadIds.clear();
        this.focus = null;
        this.selected = null;
        this.foeSkills.clear();
        this.markZoneLoad(now); // a teleport: the run (and its death count) continues until the map changes
        break;
      case 'damage':
        this.onDamage(ev, now);
        break;
      case 'death':
        // K/D/A comes from the kill record; a death only cleans up the hit history
        this.countRunDeath(ev.id, ev.flag, now);
        if (ev.flag === 3) {
          // final death only: flag 1 can be a temporary state (a player down, a boss phase)
          this.deadIds.add(ev.id);
          if (this.deadIds.size > 500) this.deadIds.delete(this.deadIds.values().next().value as number);
        }
        this.closeIfCleared(ev.id, ev.flag);
        if (ev.flag === 3 && ev.id === this.selfId && now - this.lastDeathLoggedAt > DEATH_FALLBACK_MS) {
          // the foe who hit me last (within the kill window), if any: this is a PvP death
          let killer: string | null = null;
          let at = 0;
          for (const [actorId, t] of this.lastHits.get(ev.id) ?? []) {
            const name = this.playerName(actorId);
            if (name && t > at && now - t <= KILL_WINDOW_MS) {
              killer = name;
              at = t;
            }
          }
          if (killer) this.pendingDeath = { at: now, killer };
          this.setLastDeath(now, killer, false);
        }
        if (ev.flag === 3 && ev.id !== this.selfId && this.selfId !== null) {
          // a player I hit died: count it as my kill (or assist) unless a kill record names the killer
          const victim = this.playerName(ev.id);
          const hits = this.lastHits.get(ev.id);
          const mine = hits?.get(this.selfId);
          if (victim && hits && mine !== undefined && now - mine <= KILL_WINDOW_MS && !this.isMySide(victim, ev.id)) {
            let lastId = this.selfId;
            let lastAt = mine;
            for (const [actorId, t] of hits) {
              if (t > lastAt) {
                lastAt = t;
                lastId = actorId;
              }
            }
            const iKilled = lastId === this.selfId;
            this.pendingKills.set(ev.id, {
              at: now,
              victim,
              kind: iKilled ? 'kill' : 'assist',
              killer: iKilled ? (this.selfName ?? SELF_FALLBACK_NAME) : (this.playerName(lastId) ?? '?'),
            });
          }
        }
        if (ev.flag === 3) {
          for (const d of this.duels.values()) {
            if (d.id === ev.id) {
              d.dead = true;
              d.deadAt = now;
            }
          }
          this.lastHits.delete(ev.id);
          if (this.focus?.id === ev.id) this.focus = null;
          this.hp.delete(ev.id);
          this.stagger.delete(ev.id);
        }
        break;
      case 'kill':
        this.onKill(ev, now);
        break;
      case 'odyle':
        this.onOdyle(ev, now);
        break;
      case 'mobKill':
        this.countRunDeath(ev.target, 1, now); // a monster killed one of ours (or a stranger: filtered by side)
        break;
      case 'hp': {
        const prev = this.hp.get(ev.id);
        const nextCur = ev.cur ?? prev?.cur ?? null;
        // A boss that was hurt and is suddenly back at full HP has reset (wipe): that attempt is finished.
        const peak = Math.max(this.hpPeak.get(ev.id) ?? 0, ev.max ?? 0);
        if (
          this.meter &&
          !this.meter.closed &&
          this.meter.targets.has(ev.id) &&
          this.isBossEntity(ev.id, peak) &&
          peak > 0 &&
          prev?.cur != null &&
          nextCur !== null &&
          prev.cur <= peak * 0.9 &&
          nextCur >= peak * 0.98
        ) {
          this.meter.closed = true;
        }
        this.hp.set(ev.id, { cur: nextCur, max: ev.max ?? prev?.max ?? null, at: now });
        if (nextCur !== null && this.meter?.targets.has(ev.id)) this.noteHp(ev.id, nextCur, now);
        if (ev.cur !== null) {
          for (const d of this.duels.values()) {
            if (now - d.lastAt > DUEL_HP_TRACK_MS) continue; // regeneration after the fight is not part of its result
            if (ev.id === this.selfId) d.selfHp = ev.cur;
            else if (ev.id === d.id) d.foeHp = ev.cur;
          }
        }
        if (ev.id === this.selfId && ev.max !== null && ev.max > 0) {
          this.selfMaxHp = ev.max;
          if (this.selfName) (this.opts.store.maxHp ??= {})[this.selfName] = ev.max;
          this.dirty = true;
        }
        // Most HP frames carry only the current value: the highest one seen stands in for the max.
        const seen = Math.max(ev.cur ?? 0, ev.max ?? 0);
        if (seen > (this.hpPeak.get(ev.id) ?? 0)) {
          this.hpPeak.set(ev.id, seen);
          if (this.hpPeak.size > HP_KEEP * 4) this.hpPeak.delete(this.hpPeak.keys().next().value as number);
        }
        if (this.hp.size > HP_KEEP) this.pruneHp(now);
        break;
      }
      case 'stagger':
        this.stagger.set(ev.id, nextStagger(this.stagger.get(ev.id), ev, now));
        break;
      case 'abyssPoints':
        this.onAbyssPoints(ev.points, ev.limit, now);
        break;
      // Recorded for diagnostics only. Pairing `entityPlaced` with a map load to guess the local
      // character proved wrong: a debug capture of a teleport shows `47 36` carrying another
      // player's id. Only the identity packet (33 36) sets the local character.
      case 'mapLoad':
        this.lastMapLoad = now;
        this.mapId = ev.mapId;
        this.session.map(ev.mapId);
        // A dungeon reloads its map after a wipe and between bosses: that is still the same run, so the
        // death count carries on. Only a different map, or a long gap, starts a new run.
        if (this.runMapId !== ev.mapId || idleBefore > RUN_GAP_MS) this.startRun(now);
        else this.markZoneLoad(now);
        this.runMapId = ev.mapId;
        if (this.lobby) this.lobby.dismissed = true; // loading screen: the expedition is starting
        break;
      case 'npc':
        if (this.npcCodes.get(ev.id) !== ev.code) this.contextDirty = true;
        this.npcCodes.set(ev.id, ev.code);
        if (this.npcCodes.size > 800) this.npcCodes.delete(this.npcCodes.keys().next().value as number);
        // an entity id can be reused: a spawn without an owner is no longer anyone's summon
        if (ev.owner != null) this.summonOwners.set(ev.id, ev.owner);
        else this.summonOwners.delete(ev.id);
        if (this.summonOwners.size > 400) this.summonOwners.delete(this.summonOwners.keys().next().value as number);
        break;
      case 'buffAdd':
        this.effects.add(ev.target, ev.slot, ev.id, ev.durationMs, ev.caster, now, ev.expiresAt);
        break;
      case 'buffEnd':
        this.effects.remove(ev.target, ev.slots);
        break;
      case 'buffRefresh':
        this.effects.refresh(ev.target, ev.slot, ev.id, ev.durationMs, ev.expiresAt);
        break;
      case 'effectLeft':
        for (const e of ev.list) this.effects.amountLeft(ev.target, e.slot, e.left);
        break;
      case 'skillCharges':
        this.opts.debugLog?.(`cd charges ${ev.skill} n=${ev.charges ?? '-'} next=${ev.nextMs ?? '-'}`);
        this.effects.chargesChanged(baseSkill(ev.skill), ev.charges, ev.nextMs, now);
        this.dirty = true;
        break;
      case 'cooldownChange':
        if (ev.leftMs <= 0 && this.effects.cooldowns(now).some((c) => c.skill === baseSkill(ev.skill))) this.opts.debugLog?.(`cd cut ${ev.skill} left=${ev.leftMs}`);
        this.effects.cooldownLeft(baseSkill(ev.skill), ev.leftMs, now);
        break;
      case 'cast': {
        // only the press itself: its follow-up hits, clone attacks and passive procs would count one click many times
        if (ev.actor === this.selfId && isPressRecord(ev.skill, ev) && now - (this.lastPress.get(baseSkill(ev.skill)) ?? -Infinity) >= 250) {
          this.lastPress.set(baseSkill(ev.skill), now);
          if ((ev.cdMs ?? 0) >= 3000 || ev.nextMs !== undefined) this.opts.debugLog?.(`cd press ${ev.skill} cd=${ev.cdMs ?? '-'} n=${ev.charges ?? '-'} next=${ev.nextMs ?? '-'}`);
          this.effects.cast(baseSkill(ev.skill), now, { cdMs: ev.cdMs, charges: ev.charges, nextMs: ev.nextMs });
          this.casts.push({ id: ++this.castSeq, skill: ev.skill, at: now });
          if (this.casts.length > 80) this.casts.shift();
          this.dirty = true;
        }
        if (ev.actor !== this.selfId) this.foeSkills.press(ev.actor, ev.skill, now, ev);
        // my side's casts feed the per-skill Casts column
        const name = this.playerName(ev.actor);
        if (name && this.meter && this.isMySide(name, ev.actor)) this.meter.cast(name, ev.skill);
        break;
      }
      case 'entityPlaced':
        this.lastPlaced = { id: ev.id, at: now };
        break;
      case 'targetSelect':
        this.selected = ev.id;
        break;
      case 'targetReset':
        if (ev.id === null || ev.id === this.selected) this.selected = null;
        break;
      case 'heartbeat':
        this.clockOffset = ev.clock - now;
        break;
      case 'ping':
        this.ping = { ms: ev.ms, net: ev.net, late: ev.late, peak: ev.peak, at: now };
        break;
    }
  }

  /** The real delay and its parts in ms; all null when no estimate arrived recently. */
  pingSnapshot(now: number): PingSnapshot {
    if (!this.ping || now - this.ping.at > 10_000) return { ms: null, net: null, late: null, peak: null };
    return { ms: this.ping.ms, net: this.ping.net, late: this.ping.late, peak: this.ping.peak };
  }


  applyLookup(name: string, result: LookupResult | 'notfound' | 'error' | 'busy', now: number): void {
    const profile = this.profile(name);
    if (result === 'busy') {
      profile.lookup = 'idle'; // queue was full: retried on a later snapshot
      return;
    }
    if (result === 'notfound' || result === 'error') {
      profile.lookup = result;
      return;
    }
    profile.lookup = 'ok';
    profile.faction = result.faction ?? profile.faction;
    profile.server = profile.server ?? result.server ?? null;
    if (!profile.fromGame) profile.combatPower = result.combatPower ?? profile.combatPower;
    profile.itemLevel = result.itemLevel ?? profile.itemLevel;
    // The game's "GS" is the profile's item level; own GS stays the identity packet's value.
    if (name !== this.selfName && result.itemLevel != null && !profile.fromGame) profile.gearScore = result.itemLevel;
    profile.abyssRank = result.abyssRank;
    profile.abyssPoints = result.abyssPoints;
    profile.className = profile.className ?? result.className;
    profile.level = profile.level ?? result.level;
    profile.legion = profile.legion ?? result.legion;
    if (name === this.selfName && result.abyssPoints !== null) {
      const day = this.day(now);
      day.rpStart ??= result.abyssPoints;
      day.rpLast = result.abyssPoints;
      this.dirty = true;
    }
  }

  get selfCharacter(): { name: string; server: number | null } | null {
    return this.selfName ? { name: this.selfName, server: this.profile(this.selfName).server } : null;
  }

  /** Diagnostics for the discovery log: what the engine believes right now. */
  debugState(now: number): string {
    const meter = this.meterSnapshot(now);
    return [
      `selfId=${this.selfId ?? '-'}`,
      `selfName=${this.selfName ?? '-'}`,
      `knownPlayers=${this.entities.size}`,
      `party=${this.party.size}`,
      `meterRows=${meter.rows.length}`,
      `meterTotal=${meter.total}`,
    ].join(' ');
  }

  exportContext(): EngineContext {
    return { players: [...this.playerRecords.values()], party: this.lastParty, npcs: [...this.npcCodes].map(([id, code]) => ({ id, code })) };
  }

  /** Replays saved records as if they had just arrived (same connection, app restarted). */
  restoreContext(ctx: EngineContext, now: number): void {
    for (const rec of ctx.players) this.apply(rec, now);
    for (const n of ctx.npcs) this.apply({ t: 'npc', id: n.id, code: n.code }, now);
    if (ctx.party) this.apply(ctx.party, now);
    this.contextDirty = false;
  }

  resetMeter(): void {
    this.meter = null;
  }

  /** Clears the current player fight and the session. Today's K/D/A is kept: it only starts over on a new day. */
  resetPvp(): void {
    this.session.reset();
    this.pvpMine = null;
    this.pvpTheirs = null;
    this.duels.clear();
  }

  // --- event handlers -------------------------------------------------------------

  private playerName(id: number): string | null {
    if (id === this.selfId) return this.selfName ?? SELF_FALLBACK_NAME;
    return this.entities.get(id) ?? null;
  }

  private isMySide(name: string, id: number): boolean {
    return id === this.selfId || this.party.has(name);
  }

  /** Healing counts in the fight that is on (heals before the first hit or after the fight are not part of it). */
  private onHeal(healer: string, amount: number, now: number): void {
    const fight = this.meter;
    if (!fight || now - fight.last > this.idleLimit(fight)) return;
    fight.addHeal(healer, amount, now);
  }

  private onDamage(ev: Extract<GameEvent, { t: 'damage' }>, now: number): void {
    const { target: targetId, amount, crit } = ev;
    // a summon's hits count for the player who summoned it (as in the game's own meter)
    const owner = this.summonOwners.get(ev.actor);
    const actorId = owner !== undefined && this.playerName(owner) !== null ? owner : ev.actor;
    const info: HitInfo = { skill: ev.skill, targetId, back: ev.back, front: ev.front, parry: ev.parry, perfect: ev.perfect, double: ev.double };
    // Until the local player is known, "my side" is unknown: counting would present
    // strangers' damage as ours (seen live when the app started after the world was loaded).
    if (this.selfId === null) return;
    const actor = this.playerName(actorId);
    if (!actor) {
      // Mobs' damage is not tracked, except what lands on you while a player fight is on: someone we never got a
      // record for may be hitting you, and leaving it out makes the fight look one-sided.
      const mine = this.pvpMine;
      const theirs = this.pvpTheirs;
      if (targetId === this.selfId && mine && theirs && now - Math.max(mine.last, theirs.last) <= this.pvpIdleMs()) {
        theirs.add(UNKNOWN_SOURCE, amount, crit, now, info);
        this.session.trade(0, amount, now);
        this.duel(UNKNOWN_SOURCE, -1, now).taken += amount; // shown as a share of your HP like the named opponents
      }
      return;
    }
    const target = this.playerName(targetId);
    if (actorId !== this.selfId) this.noteSkill(actor, ev.skill); // your own class comes from the game itself

    // Healing comes in the same record as damage. A player's summon is no player itself, so healing it used to read as a
    // monster being hit (spirits recover up to 110k at a time: half of a Spiritmaster's "damage" on 2026-12-27).
    // Nothing that lands on a player's summon, friend or foe, is damage on a monster. Summons owned by an NPC (a boss's
    // adds) are ordinary targets and keep counting.
    const targetOwner = this.summonOwners.get(targetId);
    if (targetOwner !== undefined && this.playerName(targetOwner) !== null) return;

    // a boss fight ends with the killing blow: hits that land after the boss's HP already read 0 (projectiles in flight,
    // summons, damage over time) are not counted. Ordinary monsters keep them (other meters count those too).
    if (!target && this.hp.get(targetId)?.cur === 0 && this.isBossEntity(targetId, this.hpPeak.get(targetId) ?? 0)) return;

    if (!target) {
      const include = this.selfId === null || this.isMySide(actor, actorId);
      if (!include) return;
      const held = this.meter ? this.heldBoss(this.meter) : null;
      const idle = this.meter ? now - this.meter.last : Infinity;
      // A fight against a living boss survives long pauses (phases, untargetable moments); hitting a
      // different target after the normal idle time starts a new fight instead of merging into it.
      if (!this.meter || idle > this.idleLimit(this.meter) || (held !== null && idle > this.opts.fightIdleMs() && targetId !== held)) {
        this.meter = new Fight(now);
        // a boss fight means the lobby phase is over; a stray monster hit while waiting in town does not
        if (this.lobby && this.isBossEntity(targetId, this.hpPeak.get(targetId) ?? 0)) this.lobby.dismissed = true;
      }
      this.meter.add(actor, amount, crit, now, info);
      if (actorId === this.selfId) {
        this.focus = { id: targetId, at: now };
        const code = this.npcCodes.get(targetId);
        const seconds = this.opts.trainingSec?.() ?? null;
        if (seconds !== null && code !== undefined && this.opts.npcDummy?.(code)) this.trained(this.training.hit(baseSkill(ev.skill), amount, crit, seconds, this.ownClass(), now));
      }
      return;
    }

    if (this.selfId === null) return; // sides are unknown until we know who we are
    const actorMine = this.isMySide(actor, actorId);
    const targetMine = this.isMySide(target, targetId);
    if (actorMine && targetMine) {
      // a record between two members of your side (or on yourself) is a heal, not damage: it counts as healing and nowhere else.
      // Over-time ticks between allies are left out (its healing totals match this to the hit: 2772623 in 705
      // records for the cleric of 2026-11-19, where his ticks of one skill alone were another 2.57 million)
      if (!ev.dot) this.onHeal(actor, amount, now);
      return;
    }
    if (actorMine === targetMine) return; // two strangers
    const foe = actorMine ? target : actor;
    const foeId = actorMine ? targetId : actorId;
    this.foes.add(foe);
    this.foeActive.set(foe, now);

    let hits = this.lastHits.get(targetId);
    if (!hits) this.lastHits.set(targetId, (hits = new Map()));
    hits.set(actorId, now);

    const pvpIdle = !this.pvpMine || !this.pvpTheirs || this.pvpMine === this.archivedPvp || now - Math.max(this.pvpMine.last, this.pvpTheirs.last) > this.pvpIdleMs();
    if (pvpIdle) {
      this.pvpMine = new Fight(now);
      this.pvpTheirs = new Fight(now);
      this.duels.clear();
    }

    if (actorMine) {
      (this.pvpMine as Fight).add(actor, amount, crit, now, info);
      (this.pvpTheirs as Fight).touch(target); // the opponent shows up (and is saved) even if they never hit back
      if (actorId === this.selfId) {
        this.touchDuel(this.duel(foe, foeId, now), now).dealt += amount;
        this.session.trade(amount, 0, now);
        this.rival(target, now).dealt += amount;
        this.target = { id: foeId, name: target, source: 'attacked', at: now };
        this.lookup(this.profile(target));
      }
    } else {
      (this.pvpTheirs as Fight).add(actor, amount, crit, now, info);
      if (targetId === this.selfId) {
        this.touchDuel(this.duel(foe, foeId, now), now).taken += amount;
        this.session.trade(0, amount, now);
        this.rival(actor, now).taken += amount;
        if (!this.target || this.target.source === 'attackedBy' || now - this.target.at > TARGET_HOLD_MS) {
          this.target = { id: foeId, name: actor, source: 'attackedBy', at: now };
        }
        this.lookup(this.profile(actor));
      }
    }
  }

  /** K/D/A from the kill record (who killed whom), not from guessing the last hit. */
  private onKill(ev: Extract<GameEvent, { t: 'kill' }>, now: number): void {
    if (this.selfId === null) return;
    const hits = this.lastHits.get(ev.target);
    this.lastHits.delete(ev.target);
    this.pendingKills.delete(ev.target);

    if (ev.target === this.selfId) {
      // I died to another player
      if (ev.killerId === this.selfId) return;
      const killer = this.profile(ev.killerName);
      killer.server = ev.killerServer;
      this.foes.add(ev.killerName);
      this.foeActive.set(ev.killerName, now);
      this.pendingDeath = null;
      this.lastDeathLoggedAt = now;
      this.setLastDeath(now, ev.killerName, true);
      this.lastDuelEndAt = now;
      this.day(now).deaths++;
      this.logKill({ at: now, kind: 'death', killer: ev.killerName, victim: this.selfName ?? SELF_FALLBACK_NAME, skill: ev.skill > 0 ? ev.skill : null });
      this.rival(ev.killerName, now).losses++;
      this.dirty = true;
      return;
    }

    // Is the victim a player? Known from its record, or from PvP damage seen on it.
    const victim = this.playerName(ev.target);
    if (!victim) return;
    const iKilled = ev.killerId === this.selfId;
    const myHitAt = hits?.get(this.selfId);
    if (iKilled) {
      this.day(now).kills++;
      this.lastDuelEndAt = now;
      this.logKill({ at: now, kind: 'kill', killer: this.selfName ?? SELF_FALLBACK_NAME, victim, skill: ev.skill > 0 ? ev.skill : null });
      this.rival(victim, now).wins++;
    } else if (myHitAt !== undefined && now - myHitAt <= KILL_WINDOW_MS && !this.isMySide(victim, ev.target)) {
      this.day(now).assists++;
      const rival = this.rival(victim, now);
      rival.assists = (rival.assists ?? 0) + 1;
      this.logKill({ at: now, kind: 'assist', killer: ev.killerName, victim, skill: ev.skill > 0 ? ev.skill : null });
    } else {
      return;
    }
    this.dirty = true;
  }

  private onAbyssPoints(points: number, limit: number, now: number): void {
    this.session.abyssPoints(points);
    const day = this.day(now);
    if (day.apStart === null || day.apLast === null) {
      day.apStart = points;
    } else if (points < day.apLast) {
      // weekly counter reset: bank what was earned before it
      day.apBanked += day.apLast - day.apStart;
      day.apStart = points;
    }
    day.apLast = points;
    day.apLimit = limit;
    this.dirty = true;
  }

  // --- state helpers --------------------------------------------------------------

  private profile(name: string): Profile {
    let profile = this.profiles.get(name);
    if (!profile) {
      profile = {
        name,
        server: null,
        faction: null,
        className: null,
        level: null,
        legion: null,
        gearScore: null,
        combatPower: null,
        itemLevel: null,
        abyssRank: null,
        abyssPoints: null,
        lookup: this.opts.requestLookup ? 'idle' : 'off',
      };
      this.profiles.set(name, profile);
    }
    return profile;
  }

  /** The class of another player from the skills he uses: the records have named a Sorcerer a Spirit Master (seen 2026-12-08). */
  private noteSkill(name: string, skill: number): void {
    if (classFromSkill(skill) === null) return;
    const profile = this.profile(name);
    const seen = (profile.skillsSeen ??= new Set());
    if (seen.has(skill)) return;
    seen.add(skill);
    const counts = new Map<ClassName, number>();
    for (const id of seen) {
      const cls = classFromSkill(id) as ClassName;
      counts.set(cls, (counts.get(cls) ?? 0) + 1);
    }
    const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
    if (first[1] >= SKILLS_FOR_CLASS && first[1] > (second?.[1] ?? 0)) profile.skillClass = first[0];
  }

  private lookup(profile: Profile): void {
    if (!this.opts.requestLookup || profile.lookup !== 'idle') return;
    // set first: the host may answer synchronously from its cache
    profile.lookup = 'loading';
    if (!this.opts.requestLookup(profile.name, profile.server)) profile.lookup = 'off';
  }

  private rival(name: string, now: number): RivalRecord {
    // an entity number means someone else next time: no lifetime record
    if (isHiddenName(name)) return { wins: 0, losses: 0, dealt: 0, taken: 0, encounters: 0, lastSeen: 0 };
    const rivals = this.opts.store.rivals;
    let record = rivals[name];
    if (!record) record = rivals[name] = { wins: 0, losses: 0, dealt: 0, taken: 0, encounters: 0, lastSeen: 0 };
    if (now - record.lastSeen > ENCOUNTER_GAP_MS) record.encounters++;
    record.lastSeen = now;
    this.dirty = true;
    return record;
  }

  private logKill(entry: KillEntry): void {
    const log = (this.opts.store.killLog ??= []);
    log.push(entry);
    if (entry.kind === 'kill') this.session.kill(entry.at);
    else if (entry.kind === 'assist') this.session.assist(entry.at);
    else this.session.death(entry.killer, entry.at);
    if (log.length > KILL_LOG_MAX) log.splice(0, log.length - KILL_LOG_MAX);
    this.markDuel(entry, 1);
    this.dirty = true;
  }

  /** Who killed whom in the current player fight, shown as markers on the opponent's row (delta -1 undoes a manual entry). */
  private markDuel(entry: KillEntry, delta: number): void {
    const foe = entry.kind === 'death' ? entry.killer : entry.victim;
    if (this.isSelfName(foe)) return;
    const d = this.duel(foe, this.duels.get(foe)?.id ?? -3, entry.at);
    if (entry.kind === 'kill') d.kills = Math.max(0, d.kills + delta);
    else if (entry.kind === 'death') {
      d.deaths = Math.max(0, d.deaths + delta);
      if (delta > 0) d.selfHp = 0;
    }
    else d.assists = Math.max(0, d.assists + delta);
  }

  private day(now: number): DailyRecord {
    const key = dayKey(now);
    const daily = this.opts.store.daily;
    let record = daily[key];
    if (!record) {
      record = daily[key] = emptyDaily();
      const keys = Object.keys(daily).sort();
      for (const old of keys.slice(0, Math.max(0, keys.length - DAILY_KEEP_DAYS))) delete daily[old];
    }
    return record;
  }

  private card(name: string): PlayerCard {
    const p = this.profile(name);
    return {
      name: p.name,
      server: p.server,
      faction: factionFromServer(p.server) ?? p.faction,
      className: p.skillClass ?? p.className,
      level: p.level,
      legion: p.legion,
      gearScore: p.gearScore,
      combatPower: p.combatPower,
      itemLevel: p.itemLevel,
      abyssRank: p.abyssRank,
      abyssPoints: p.abyssPoints,
      lookup: p.lookup,
    };
  }

  // --- snapshots ------------------------------------------------------------------

  private isSelfName(name: string): boolean {
    return name === (this.selfName ?? SELF_FALLBACK_NAME) && this.selfId !== null;
  }

  private rows(fight: Fight, durationMs: number, withRecord: boolean, ended: boolean): PvpRow[] {
    const total = fight.total();
    return [...fight.rows.entries()]
      .sort((a, b) => b[1].damage - a[1].damage)
      .map(([name, tally]) => ({
        card: this.card(name),
        isSelf: this.isSelfName(name),
        damage: tally.damage,
        dps: tally.damage / dpsSeconds(durationMs, fight.joinedMs(tally), fight.leftMs(tally), { ended, mode: this.dpsMode() }),
        share: total > 0 ? tally.damage / total : 0,
        record: withRecord ? (this.opts.store.rivals[name] ?? null) : null,
        duel: withRecord ? this.duelOf(name) : null,
      }))
      // opponents: whoever took the most of your HP first
      .sort((a, b) => (withRecord ? (b.duel?.takenDmg ?? -1) - (a.duel?.takenDmg ?? -1) : 0));
  }

  private startRun(now: number): void {
    this.runDeaths.clear();
    this.markZoneLoad(now);
  }

  /** A loading screen: the "dead on arrival" records it sends must not count as deaths. */
  private markZoneLoad(now: number): void {
    this.lastDeathAt.clear();
    this.lastZoneAt = now;
  }

  /** Counts a death of me or a party member (not mobs); loading-screen leftovers and repeats are ignored. */
  private countRunDeath(id: number, flag: number, now: number): void {
    if (flag !== 1 && flag !== 3) return;
    if (now - this.lastZoneAt < 3000) return; // "dead on arrival" records sent at zone load
    const name = this.playerName(id);
    if (!name || !this.isMySide(name, id)) return;
    if (now - (this.lastDeathAt.get(id) ?? -Infinity) < 5000) return;
    this.lastDeathAt.set(id, now);
    this.runDeaths.set(name, (this.runDeaths.get(name) ?? 0) + 1);
  }

  /**
   * A pull is over once every monster hit in it is dead: the next hit starts a new fight (a group of
   * mobs killed a second before the next pull is not merged into it). Flag 3 is a final death; flag 1 also ends a
   * monster (seen live) but not a boss, where it can be a phase.
   */
  private closeIfCleared(id: number, flag: number): void {
    const fight = this.meter;
    if (!fight || fight.closed || !fight.targets.has(id)) return;
    if (flag === 1 && !this.isBossEntity(id, this.hpPeak.get(id) ?? 0)) fight.down.add(id);
    else if (flag !== 3) return;
    for (const target of fight.targets.keys()) if (!this.deadIds.has(target) && !fight.down.has(target)) return;
    fight.closed = true;
  }

  /** The boss a fight is held open for: its top target while that target is a living, big-HP NPC. */
  private heldBoss(fight: Fight): number | null {
    let top: number | null = null;
    let best = -1;
    for (const [id, dmg] of fight.targets) {
      if (dmg > best) {
        top = id;
        best = dmg;
      }
    }
    if (top === null || this.deadIds.has(top)) return null;
    const hp = this.hp.get(top);
    if (!hp || !this.isBossEntity(top, this.hpPeak.get(top) ?? hp.max ?? 0)) return null;
    return hp.cur === null || hp.cur > 0 ? top : null;
  }

  /** A boss by the catalog when it knows the NPC, otherwise by its HP pool. */
  private isBossEntity(id: number, hpPeak: number): boolean {
    const code = this.npcCodes.get(id);
    const known = code !== undefined ? (this.opts.npcBoss?.(code) ?? null) : null;
    return known ?? hpPeak >= BOSS_MIN_HP;
  }

  /** How long a fight may go without damage before it counts as finished. */
  private idleLimit(fight: Fight): number {
    if (fight.closed) return 0;
    const base = this.opts.fightIdleMs();
    return this.heldBoss(fight) !== null ? Math.max(base, BOSS_HOLD_MS) : base;
  }

  private deathsTotal(): number {
    let n = 0;
    for (const v of this.runDeaths.values()) n += v;
    return n;
  }

  /** Archives a finished fight once (call about once a second). */
  pollHistory(now: number): void {
    this.pollBossHistory(now);
    this.pollPvpHistory(now);
  }

  private pollPvpHistory(now: number): void {
    const mine = this.pvpMine;
    const theirs = this.pvpTheirs;
    if (!mine || !theirs || mine === this.archivedPvp) return;
    const last = Math.max(mine.last, theirs.last);
    const ended = this.lastDuelEndAt >= mine.start;
    if (now - last <= (ended ? PVP_DONE_MS : this.pvpIdleMs())) return;
    this.archivedPvp = mine;
    const durationMs = Math.max(1, last - mine.start);
    const total = mine.total();
    const theirsTotal = theirs.total();
    if (total + theirsTotal < 500 || (durationMs < 3000 && this.lastDuelEndAt < mine.start) || !this.opts.onEncounter) return;
    this.encounterSeq++;
    this.opts.onEncounter({
      id: `${mine.start}-pvp-${this.encounterSeq}`,
      kind: 'pvp',
      startedAt: mine.start,
      durationMs,
      total,
      theirsTotal,
      npcCode: null,
      npcMaxHp: null,
      mapId: this.mapId,
      dungeonId: this.dungeonId,
      rows: [...this.encounterRows(mine, 'mine'), ...this.encounterRows(theirs, 'theirs')],
    });
  }

  private pollBossHistory(now: number): void {
    const fight = this.meter;
    if (!fight || fight === this.archived) return;
    if (now - fight.last <= this.idleLimit(fight)) return;
    this.archived = fight;
    const durationMs = Math.max(1, fight.last - fight.start);
    const total = fight.total();
    if (total < 500 || durationMs < 3000 || !this.opts.onEncounter) return;
    let bossId: number | null = null;
    let best = -1;
    for (const [id, dmg] of fight.targets) {
      if (dmg > best) {
        bossId = id;
        best = dmg;
      }
    }
    const maxHp = bossId !== null ? (this.hp.get(bossId)?.max ?? this.hpPeak.get(bossId) ?? null) : null;
    if (this.opts.bossOnly?.() === true) {
      // bosses only: by the catalog when it knows the NPC, otherwise the top target has a large HP pool
      // (when the HP frame was never seen, a big fight stands in)
      const code = bossId !== null ? this.npcCodes.get(bossId) : undefined;
      const known = code !== undefined ? (this.opts.npcBoss?.(code) ?? null) : null;
      const isBoss = known ?? (maxHp !== null ? maxHp >= BOSS_MIN_HP : total >= BOSS_MIN_HP);
      if (!isBoss) return;
    }
    this.encounterSeq++;
    this.opts.onEncounter({
      id: `${fight.start}-${this.encounterSeq}`,
      startedAt: fight.start,
      durationMs,
      total,
      npcCode: bossId !== null ? (this.npcCodes.get(bossId) ?? null) : null,
      npcMaxHp: maxHp,
      mapId: this.mapId,
      dungeonId: this.fightDungeon(bossId !== null ? this.npcCodes.get(bossId) : undefined),
      rows: this.encounterRows(fight),
    });
  }

  /**
   * The dungeon a fight belongs to. The roster's dungeon id goes stale once the party is outside an
   * instance (world bosses were filed under the last dungeon), so: an open-world NPC (code 21xxxxx)
   * or a map the catalog knows is not a dungeon means "none"; a dungeon map is the dungeon itself.
   */
  private fightDungeon(npcCode: number | undefined): number | null {
    if (npcCode !== undefined && isWorldNpc(npcCode)) return null;
    if (this.mapId !== null) {
      const known = this.opts.knownDungeon?.(this.mapId) ?? null;
      if (known === true) return this.mapId;
      if (known === false) return null;
    }
    return this.dungeonId;
  }

  private encounterRows(fight: Fight, side?: 'mine' | 'theirs'): EncounterRow[] {
    return [...fight.rows.entries()]
      .sort((a, b) => b[1].damage - a[1].damage)
      .map(([name, t]) => {
        const card = this.card(name);
        return {
          name,
          ...(side ? { side } : {}),
          className: card.className,
          level: card.level,
          gearScore: card.gearScore,
          combatPower: card.combatPower,
          isSelf: this.isSelfName(name),
          joinedMs: fight.joinedMs(t),
          lastMs: fight.leftMs(t),
          ...(t.heal > 0 ? { heal: t.heal, healJoinedMs: fight.healJoinedMs(t), healLastMs: fight.healLeftMs(t) } : {}),
          damage: t.damage,
          hits: t.hits,
          crits: t.crits,
          casts: t.casts,
          back: t.back,
          front: t.front,
          parry: t.parry,
          perfect: t.perfect,
          double: t.double,
          deaths: this.runDeaths.get(name) ?? 0,
          skills: [...t.skills.entries()].map(([skill, sk]) => ({ skill, ...sk })),
        };
      });
  }

  /** Live per-skill detail of one player in the current fight. */
  livePvpDetail(name: string, now: number): PlayerDetail | null {
    const mine = this.pvpMine;
    const theirs = this.pvpTheirs;
    if (!mine || !theirs) return null;
    const last = Math.max(mine.last, theirs.last);
    const active = now - last <= this.pvpIdleMs();
    const durationMs = Math.max(1000, (active ? now : last) - mine.start);
    const row = [...this.encounterRows(mine, 'mine'), ...this.encounterRows(theirs, 'theirs')].find((r) => r.name === name);
    return row ? buildDetail(row, durationMs, 'PvP', !active, this.dpsMode()) : null;
  }

  liveDetail(name: string, now: number): PlayerDetail | null {
    const fight = this.meter;
    if (!fight || !fight.rows.has(name)) return null;
    const active = now - fight.last <= this.idleLimit(fight);
    const durationMs = Math.max(1000, (active ? now : fight.last) - fight.start);
    const row = this.encounterRows(fight).find((r) => r.name === name);
    return row ? buildDetail(row, durationMs, 'Obecna walka', !active, this.dpsMode()) : null;
  }

  private pruneHp(now: number): void {
    const held = this.meter ? this.heldBoss(this.meter) : null; // a boss in a long mechanic sends no HP frames
    for (const [id, v] of this.hp) if (now - v.at > 5 * 60_000 && this.focus?.id !== id && held !== id) this.hp.delete(id);
    for (const [id, v] of this.stagger) if (now - v.at > 5 * 60_000) this.stagger.delete(id);
  }

  /** One HP reading of a monster in the fight. Healing or a reset starts the trail over (only the falling stretch counts). */
  private noteHp(id: number, cur: number, now: number): void {
    let trail = this.hpTrail.get(id);
    const last = trail?.at(-1);
    if (!trail || (last && cur > last.cur)) {
      this.hpTrail.delete(id);
      this.hpTrail.set(id, (trail = []));
      if (this.hpTrail.size > 40) this.hpTrail.delete(this.hpTrail.keys().next().value as number);
    }
    trail.push({ at: now, cur });
    while (trail.length > 2 && (trail[0]?.at ?? now) < now - HP_RATE_WINDOW_MS) trail.shift();
  }

  /** HP the monster lost per second over the last moments, from everyone's hits; null until 5 s of readings. */
  private hpLossRate(id: number, now: number): number | null {
    const trail = this.hpTrail.get(id);
    const first = trail?.[0];
    const last = trail?.at(-1);
    if (!first || !last || now - last.at > HP_RATE_WINDOW_MS || last.at - first.at < 5000) return null;
    return (first.cur - last.cur) / ((last.at - first.at) / 1000);
  }

  private focusSnapshot(now: number, groupDps: number, partyDps = 0): FocusSnapshot | null {
    // The NPC you hit last; while a boss fight runs, the boss itself even through a long mechanic.
    const fresh = this.focus && now - this.focus.at <= FOCUS_MS ? this.focus.id : null;
    const held = this.meter && now - this.meter.last <= this.idleLimit(this.meter) ? this.heldBoss(this.meter) : null;
    const id = held ?? fresh;
    if (id === null) return null;
    const hp = this.hp.get(id);
    const cur = hp?.cur ?? null;
    // most HP frames carry only the current value: the highest seen stands in for the max
    const peak = this.hpPeak.get(id) ?? null;
    const max = hp?.max ?? (peak !== null && peak > 0 ? peak : null);
    const st = this.stagger.get(id);
    const code = this.npcCodes.get(id) ?? null;
    return {
      id,
      code,
      name: code !== null ? (this.opts.npcName?.(code) ?? null) : null,
      partyDps,
      hpCur: cur,
      hpMax: max,
      hpPct: cur !== null && max !== null && max > 0 ? Math.min(1, cur / max) : null,
      // the faster of your party's DPS and the HP really lost: on a world boss many players outside your party hit it too
      ttkSec: ttk(cur, Math.max(groupDps, this.hpLossRate(id, now) ?? 0)),
      stagger: st ? staggerView(st, code, now) : null,
    };
  }

  meterSnapshot(now: number): MeterSnapshot {
    const fight = this.meter;
    if (!fight) return { active: false, durationMs: 0, total: 0, rows: [], focus: this.focusSnapshot(now, 0), deaths: this.deathsTotal() };
    const active = now - fight.last <= this.idleLimit(fight);
    const durationMs = Math.max(1000, (active ? now : fight.last) - fight.start);
    const total = fight.total();
    const rows = [...fight.rows.entries()]
      .sort((a, b) => b[1].damage - a[1].damage)
      .map(([name, tally]) => ({
        card: this.card(name),
        isSelf: this.isSelfName(name),
        damage: tally.damage,
        // his own window: from his first hit (a late joiner is not divided by time he was not hitting), up to now while the fight is on
        // and up to his last hit once it is over (somebody who died early is not divided by the time after)
        dps: tally.damage / dpsSeconds(durationMs, fight.joinedMs(tally), fight.leftMs(tally), { ended: !active, mode: this.dpsMode() }),
        share: total > 0 ? tally.damage / total : 0,
        critRate: tally.hits > 0 ? tally.crits / tally.hits : 0,
        deaths: this.runDeaths.get(name) ?? 0,
        // healing over his own heal window, on the same rule as his DPS
        heal: tally.heal,
        hps: tally.heal > 0 ? tally.heal / dpsSeconds(durationMs, fight.healJoinedMs(tally), fight.healLeftMs(tally), { ended: !active, mode: this.dpsMode() }) : 0,
      }));
    // what the party deals is what its players deal: the sum of their own DPS (not the total over the whole fight, which a late joiner dilutes)
    const partyDps = rows.reduce((sum, r) => sum + r.dps, 0);
    const groupDps = active ? partyDps : 0;
    return { active, durationMs, total, rows, focus: this.focusSnapshot(now, groupDps, partyDps), deaths: this.deathsTotal() };
  }

  /** Highest HP seen for an entity: its max, when the game sent one. */
  private maxHpOf(id: number): number | null {
    const max = this.hp.get(id)?.max ?? this.hpPeak.get(id) ?? null;
    return max !== null && max > 0 ? max : null;
  }

  private duel(name: string, id: number, now: number): DuelEntry {
    let d = this.duels.get(name);
    // a foe who died and is hit again later is on a new life: his tally starts over (hits right after the kill still belong to the old one)
    if (d && d.id < 0 && id >= 0) d.id = id; // a placeholder made by a kill record before any damage: adopt the real id
    else if (!d || d.id !== id || (d.dead && now - d.deadAt > DUEL_DEATH_GRACE_MS)) this.duels.set(name, (d = { id, dealt: 0, taken: 0, dead: false, deadAt: 0, kills: 0, deaths: 0, assists: 0, lastAt: now, selfHp: null, foeHp: null }));
    return d;
  }

  /** A hit in this duel: remember when, and the HP both sides have right now. */
  private touchDuel(d: DuelEntry, now: number): DuelEntry {
    d.lastAt = now;
    const mine = this.selfId !== null ? (this.hp.get(this.selfId)?.cur ?? null) : null;
    const theirs = d.id >= 0 ? (this.hp.get(d.id)?.cur ?? null) : null;
    if (mine !== null) d.selfHp = mine;
    if (theirs !== null) d.foeHp = theirs;
    return d;
  }

  /** HP exchange with one opponent: what is left of them, what you took of their HP, what they took of yours. */
  private duelOf(name: string): PvpDuel | null {
    const d = this.duels.get(name);
    if (!d) return null;
    const foeMax = this.maxHpOf(d.id);
    const selfSeen = Math.max(this.selfMaxHp, this.selfId !== null ? (this.maxHpOf(this.selfId) ?? 0) : 0);
    const selfMax = selfSeen > 0 ? selfSeen : null;
    // what both sides have LEFT at the end of the exchange (a dead side has nothing), not a running sum of damage
    const left = (hp: number | null, max: number | null): number | null => (hp !== null && max !== null ? Math.min(1, Math.max(0, hp / max)) : null);
    const remainingPct = d.dead ? 0 : left(d.foeHp, foeMax);
    const selfRemainingPct = d.selfHp === 0 ? 0 : left(d.selfHp, selfMax);
    // shares of max HP that the damage summed up to, capped at 100% (heals and shields make the raw sums meaningless)
    const dealtPct = foeMax !== null ? Math.min(1, d.dealt / foeMax) : null;
    const takenPct = selfMax !== null ? Math.min(1, d.taken / selfMax) : null;
    return { remainingPct, selfRemainingPct, dealtPct, takenPct, dead: d.dead, dealtDmg: d.dealt, takenDmg: d.taken, kills: d.kills, deaths: d.deaths, assists: d.assists };
  }

  pvpSnapshot(now: number): PvpSnapshot {
    // K/D/A of today, saved with the daily statistics: survives restarts and starts over on a new day
    const today = this.opts.store.daily[dayKey(now)] ?? emptyDaily();
    const todayKey = dayKey(now);
    const feed = (this.opts.store.killLog ?? []).filter((k) => dayKey(k.at) === todayKey).slice(-PVP_FEED_SHOWN).reverse();
    const base = { session: this.session.view(this.selfCharId, now), kills: today.kills, deaths: today.deaths, assists: today.assists, feed };
    const mine = this.pvpMine;
    const theirs = this.pvpTheirs;
    if (!mine || !theirs) {
      return { ...base, active: false, durationMs: 0, mine: [], theirs: [], mineTotal: 0, theirsTotal: 0 };
    }
    const last = Math.max(mine.last, theirs.last);
    const active = now - last <= this.pvpIdleMs();
    const durationMs = Math.max(1000, (active ? now : last) - mine.start);
    return {
      ...base,
      active,
      durationMs,
      mine: this.rows(mine, durationMs, false, !active),
      theirs: this.rows(theirs, durationMs, true, !active),
      mineTotal: mine.total(),
      theirsTotal: theirs.total(),
    };
  }

  /** Equal to the party list's values for all 145 records of the captures that could be compared. */
  private applyPower(profile: Profile, power: PlayerPower): void {
    profile.level = power.level;
    if (power.gearScore > 0) profile.gearScore = power.gearScore;
    if (power.combatPower > 0) profile.combatPower = power.combatPower;
    profile.fromGame = true;
  }

  private applyState(id: number, state: PlayerState | undefined, now: number): void {
    if (!state) return;
    this.effects.replace(id, state.effects, now, this.clockOffset);
    this.hp.set(id, { cur: state.hp, max: state.maxHp, at: now });
  }

  /** A player already standing there when the app started has no record, but their skills give them (and their class) away. */
  private unseenPlayer(id: number): string | null {
    const skill = this.npcCodes.has(id) ? null : this.foeSkills.anySkill(id);
    if (skill === null) return null;
    const name = hiddenName(id);
    const profile = this.profile(name);
    profile.className = classFromSkill(skill);
    profile.lookup = 'off';
    return name;
  }

  private ownClass(): PlayerCard['className'] {
    return this.selfName !== null ? this.card(this.selfName).className : null;
  }

  private trained(run: TrainingRun | null): void {
    if (run) this.lastTraining = { id: run.id, dps: Math.round(run.damage / run.seconds), seconds: run.seconds };
  }

  trainingSnapshot(now: number): { live: TrainingLive | null; last: { id: string; dps: number; seconds: number } | null } {
    this.trained(this.training.poll(this.ownClass(), now));
    return { live: this.training.view(now), last: this.lastTraining };
  }

  flightSnapshot(now: number): FlightView | null {
    return this.flight.view(now);
  }

  fieldBossSnapshot(): { id: number; alive: boolean; at: number | null; readAt: number }[] {
    const name = this.selfName ?? this.opts.store.lastSelf;
    const stores = this.opts.store.fieldBosses ?? {};
    const server = name ? this.profiles.get(name)?.server : null;
    // before the game names your character: the server read last
    const key = server != null ? String(server) : Object.keys(stores).at(-1);
    return key === undefined ? [] : Object.entries(stores[key] ?? {}).map(([id, b]) => ({ id: Number(id), ...b }));
  }

  /** The player to watch: the one selected in the game, else the one you last traded damage with. Never your own party. */
  private opponent(now: number): { id: number; name: string; source: EnemySnapshot['source'] } | null {
    if (this.selected !== null && this.selected !== this.selfId) {
      const name = this.entities.get(this.selected) ?? this.unseenPlayer(this.selected);
      if (name !== null && !this.isMySide(name, this.selected)) return { id: this.selected, name, source: 'selected' };
    }
    if (this.target && now - this.target.at <= OPPONENT_HOLD_MS && !this.isMySide(this.target.name, this.target.id)) {
      return { id: this.target.id, name: this.target.name, source: 'fight' };
    }
    return null;
  }

  private enemyView(now: number, view: (target: number) => BuffView[]): EnemySnapshot | null {
    const foe = this.opponent(now);
    if (!foe) return null;
    const hp = this.hp.get(foe.id);
    const dead = hp?.cur === 0;
    // effects the game data does not know: put there by my side = a debuff
    const ours = new Set<number>();
    for (const b of this.effects.on(foe.id, now)) {
      const caster = this.playerName(b.caster);
      if (caster !== null && this.isMySide(caster, b.caster)) ours.add(b.id);
    }
    return {
      card: this.card(foe.name),
      source: foe.source,
      foe: this.foes.has(foe.name),
      hpCur: hp?.cur ?? null,
      hpMax: hp?.max ?? null,
      effects: dead ? [] : view(foe.id).map((b) => ({ ...b, ours: ours.has(b.id), group: 'buff' as const, mark: null })),
      cooldowns: this.foeSkills.cooldowns(foe.id, now).map((c) => ({ ...c, name: null, icon: null })),
      uses: this.foeSkills.uses(foe.id, now, 30_000).map((u) => ({ id: u.id, skill: u.skill, name: null, icon: null, agoMs: now - u.at })),
    };
  }

  /** Buffs on you, your party and the boss you hit, plus your cooldowns. Names are filled in by the caller (the name dictionary lives there). */
  effectsSnapshot(now: number): EffectsSnapshot {
    const view = (target: number): BuffView[] => {
      const out = new Map<number, BuffView>();
      for (const b of this.effects.on(target, now)) {
        const seen = out.get(b.id);
        if (seen) {
          seen.stacks++;
          if (b.left !== undefined) seen.amount = (seen.amount ?? 0) + b.left;
          continue;
        }
        const left = b.durationMs === null ? null : Math.max(0, b.durationMs - (now - b.start));
        out.set(b.id, { id: b.id, skill: buffSkill(b.id), key: b.id, name: null, icon: null, kind: null, leftMs: left, durationMs: b.durationMs, mine: b.caster === this.selfId, stacks: 1, ...(b.left !== undefined ? { amount: b.left } : {}) });
      }
      return [...out.values()];
    };
    const party: EffectsSnapshot['party'] = [];
    for (const [id, name] of this.entities) {
      if (id === this.selfId || !this.party.has(name)) continue;
      party.push({ name, className: this.profiles.get(name)?.className ?? null, buffs: view(id) });
    }
    const idOf = new Map<string, number>();
    for (const [id, name] of this.entities) idOf.set(name, id);
    const partyHp: EffectsSnapshot['partyHp'] = (this.lastParty?.members ?? [])
      .filter((m) => !this.isSelfName(m.name))
      .sort((a, b) => a.slot - b.slot)
      .slice(0, 5)
      .map((m) => {
        const id = idOf.get(m.name);
        const h = id !== undefined ? this.hp.get(id) : undefined;
        const max = h?.max ?? (id !== undefined ? (this.hpPeak.get(id) ?? null) : null);
        return { name: m.name, className: this.profiles.get(m.name)?.className ?? classFromCode(m.classCode) ?? null, cur: h?.cur ?? null, max };
      });
    return {
      self: this.selfId !== null ? view(this.selfId) : [],
      party,
      partyHp,
      casts: this.casts.filter((c) => now - c.at < 300_000).map((c) => ({ id: c.id, skill: c.skill, name: null, icon: null, agoMs: now - c.at })),
      target: this.focus ? view(this.focus.id) : [],
      enemy: this.enemyView(now, view),
      cooldowns: this.effects.cooldowns(now).map((c) => ({ ...c, name: null, icon: null })),
      known: this.effects.known().map((k) => ({ ...k, name: null, icon: null })),
    };
  }

  lobbySnapshot(): LobbySnapshot | null {
    if (!this.lobby || this.lobby.dismissed || this.lobby.members.length === 0) return null;
    const { title, leaderId, members } = this.lobby;
    const rows = members.map((m) => ({
      card: this.card(m.name),
      isSelf: this.isSelfName(m.name),
      leader: leaderId !== null ? m.characterId === leaderId : m.slot === 1,
      ready: m.ready,
      slot: m.slot,
    }));
    rows.sort((a, b) => a.slot - b.slot);
    return { title, members: rows, readyCount: rows.filter((r) => r.ready || r.leader).length };
  }

  /** The card of a player the engine knows (null when it has never seen the name). */
  cardFor(name: string): PlayerCard | null {
    return this.profiles.has(name) ? this.card(name) : null;
  }

  selfSnapshot(): PlayerCard | null {
    return this.selfName ? this.card(this.selfName) : null;
  }

  dailySnapshot(now: number): DailySnapshot {
    const date = dayKey(now);
    const day = this.opts.store.daily[date] ?? emptyDaily();
    const self = this.selfName ? this.profile(this.selfName) : null;
    return {
      date,
      apGained: day.apStart !== null && day.apLast !== null ? day.apBanked + day.apLast - day.apStart : null,
      apWeek: day.apLast !== null && day.apLimit !== null ? { points: day.apLast, limit: day.apLimit } : null,
      rankPointsGained: day.rpStart !== null && day.rpLast !== null ? day.rpLast - day.rpStart : null,
      rankPoints: day.rpLast,
      abyssRank: self?.abyssRank ?? null,
      kills: day.kills,
      deaths: day.deaths,
      assists: day.assists,
    };
  }
}
