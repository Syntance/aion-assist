/** Decoded game events — the only thing that leaves the capture process. */

export interface RosterMember {
  name: string;
  server: number;
  characterId: number;
  classCode: number;
  level: number;
  gearScore: number | null;
  combatPower: number | null;
  /** Bit 0x02 of the member header byte (0x0c -> 0x0e when the player clicks ready; live 2026-11-12). */
  ready: boolean;
  slot: number;
}

/** HP and running effects of a player at the moment they came into view. */
export interface PlayerState {
  hp: number;
  maxHp: number;
  effects: { slot: number; id: number; durationMs: number | null; caster: number; expiresAt: number | null }[];
}

/** Level, gear score and combat power as the game itself sends them with a player. */
export interface PlayerPower {
  level: number;
  gearScore: number;
  combatPower: number;
}

export type GameEvent =
  | { t: 'heartbeat'; clock: number }
  /** ms: the real delay (net + late); net: TCP round trip to the server; late: how late the server's stream runs (smoothed); peak: worst single heartbeat of the last 10 s. Null: unknown. */
  | { t: 'ping'; ms: number; net: number | null; late: number | null; peak: number | null }
  | {
      t: 'damage';
      actor: number;
      target: number;
      skill: number;
      amount: number;
      crit: boolean;
      back: boolean;
      dot: boolean;
      front?: boolean;
      parry?: boolean;
      perfect?: boolean;
      double?: boolean;
    }
  | {
      t: 'self';
      id: number;
      name: string | null;
      server: number | null;
      classCode: number | null;
      level: number | null;
      gearScore?: number;
      charId?: number;
      flight?: { fp: number; maxFp: number; costCut: number };
    }
  | {
      t: 'player';
      id: number;
      name: string;
      classCode: number | null;
      server: number | null;
      legion: string | null;
      /** Present only when the record carried two identical, plausible gear-score fields. */
      gearScore?: number;
      /** HP and the effects the player already had when they came into view, when the record's layout is the known one. */
      state?: PlayerState;
      /** The character's permanent id joined with its home server (`characterKey`); battlefield scores name players by it. */
      charId?: number;
      power?: PlayerPower;
    }
  /** A player whose name the game hides (anonymous in PvP areas). */
  | { t: 'stranger'; id: number; classCode: number; state?: PlayerState; charId?: number; power?: PlayerPower }
  /** Wings' gauge in the game's raw units; null = not in this packet. costCut: the share of the flight cost taken off (0..1). */
  | { t: 'flight'; id: number; fp: number | null; maxFp: number | null; costCut?: number }
  /** The field bosses of one map, read when you open the world map. at: respawn on the server clock (epoch ms), null = not given. */
  | { t: 'fieldBosses'; mapId: number; bosses: { id: number; alive: boolean; at: number | null }[] }
  | { t: 'arenaScore'; scores: { charId: number; kills: number; deaths: number; assists: number }[] }
  | { t: 'death'; id: number; flag: number }
  | { t: 'zone' }
  | { t: 'party'; members: RosterMember[]; title: string | null; leaderId: number | null; dungeonId?: number | null }
  /** The party finder list: every listed party (the engine takes the one you are in). */
  | { t: 'partyList'; parties: { members: RosterMember[]; title: string | null; leaderId: number | null; dungeonId: number | null }[] }
  /**
   * kind 2 = aimed at a place or target, 0 = not. cdMs = the game's cooldown of this press (0 = none); for a skill with
   * charges instead: charges left and ms to the next one. Missing when the record does not carry them.
   */
  | { t: 'cast'; actor: number; skill: number; kind: number; cdMs?: number; charges?: number; nextMs?: number }
  /** A charge of your skill came back: charges now and ms to the next one (null = full). */
  /** charges null: the packet gave only the time to the next one. */
  | { t: 'skillCharges'; skill: number; charges: number | null; nextMs: number | null }
  /** `owner`: the player entity that summoned it (spirits, summons), null for an ordinary NPC. */
  | { t: 'npc'; id: number; code: number; owner?: number | null }
  | { t: 'petSnapshot'; equipped: number; ranks: Record<number, number>; souls: Record<number, number> }
  | { t: 'petSouls'; entries: { pet: number; amount: number }[] }
  | { t: 'petSpent'; entries: { pet: number; amount: number }[] }
  | { t: 'petRank'; pet: number; rank: number }
  /** Odyle energy: basic and charged (bonus) balance; `snapshot` = the full list at login, so a missing pool means 0. */
  | { t: 'odyle'; snapshot: boolean; basic: number | null; charged: number | null }
  /** expiresAt: when it ends on the server clock (epoch ms), null if it carries none. */
  | { t: 'buffAdd'; target: number; slot: number; id: number; durationMs: number | null; caster: number; expiresAt: number | null }
  | { t: 'buffEnd'; target: number; slots: number[] }
  /** An effect already running was renewed: it now ends at expiresAt on the server clock; durationMs counts from its first start. */
  | { t: 'buffRefresh'; target: number; slot: number; id: number; durationMs: number; expiresAt: number | null }
  /** What is left of effects with an amount (a shield's HP), by slot. */
  | { t: 'effectLeft'; target: number; list: { slot: number; left: number }[] }
  /** The target you selected in the game; null = nothing selected. */
  | { t: 'targetSelect'; id: number | null }
  /** The game dropped your target; id = the one dropped, null = whichever it was. */
  | { t: 'targetReset'; id: number | null }
  | { t: 'cooldownChange'; skill: number; leftMs: number }
  | { t: 'partyLeft' }
  | { t: 'abyssPoints'; points: number; limit: number }
  | { t: 'mapLoad'; mapId: number }
  | { t: 'entityPlaced'; id: number }
  | { t: 'hp'; id: number; cur: number | null; max: number | null }
  | { t: 'stagger'; id: number; max: number; rest: number; broken: boolean }
  | { t: 'kill'; target: number; killerId: number; killerName: string; killerServer: number; skill: number }
  /** An entity was killed by a monster (target is usually a player: a death in a dungeon or the world). */
  | { t: 'mobKill'; target: number; killerId: number; skill: number };
