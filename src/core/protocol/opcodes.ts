/**
 * Opcode table (first two payload bytes, wire order). Values reflect the community's
 * knowledge of the Global client as of 2026-11 (see README, "Źródła protokołu").
 * Game patches shift these from time to time, so every entry can be overridden at
 * runtime from `opcodes.json` in the app's user-data folder — no rebuild needed.
 */

export const OPCODE_NAMES = [
  'heartbeat',
  'damage',
  'dotTick',
  'selfInfo',
  'playerInfo',
  'death',
  'teleport',
  'partyRoster',
  'partyList',
  'partyLeftWorld',
  'partyLeftInstance',
  'abyssPoints',
  'abyssPointsLegacy',
  'kill',
  'hp',
  'cast',
  'npcSpawn',
  'stagger',
  'mapLoad',
  'entityPlaced',
  'petSnapshot',
  'petSouls',
  'petSpent',
  'petRank',
  'ticketSnapshot',
  'ticketUpdate',
  'buffAdd',
  'buffEnd',
  'buffRefresh',
  'cooldownChange',
  'skillCharges',
  'targetSelect',
  'targetReset',
  'statsUpdate',
  'worldMap',
  'arenaScore',
  'shieldList',
] as const;

export type OpcodeName = (typeof OPCODE_NAMES)[number];
export type OpcodeTable = Record<OpcodeName, number>;

export const DEFAULT_OPCODES: OpcodeTable = {
  heartbeat: 0x0036,
  damage: 0x0438,
  dotTick: 0x0538,
  selfInfo: 0x3336,
  playerInfo: 0x4536,
  death: 0x4236,
  teleport: 0x2336,
  partyRoster: 0x0297,
  /** An effect put on an entity: target, slot, effect id, duration, caster (debug capture 2026-11-19: 1610 adds matched their removal after the duration). */
  buffAdd: 0x2a38,
  /** Effects taken off an entity, by slot. */
  buffEnd: 0x2c38,
  /** A running effect got longer (a stack at the cap renews the others): `<target V> <u8> <slot V> <id u32> <duration ms i32>` (debug capture 2026-12-21). */
  buffRefresh: 0x2b38,
  /** Shields a player already has when they come into view: `<entity V> <count V> N x (slot V, left V)`. */
  shieldList: 0x4636,
  /** A cooldown cut or reset: skill and the time left. */
  cooldownChange: 0x4738,
  /** A charge of your skill came back: `<flags u8> <skill u32> <charges u8> [<ms V>]` (debug capture 2026-12-21). */
  skillCharges: 0x2238,
  /** Your selected target: `<flags u8> <result u16> <target V> [<part u32> if flags & 1]`; result 0 = selected, target 0 = nothing (debug captures: 3190 of 3215 casts at a target went to it). */
  targetSelect: 0x3438,
  /** Your target was dropped by the game: `<flags u8> <target V>`, the one dropped (0 = any). */
  targetReset: 0x3638,
  /** Changed statistics of an entity: `<entity V> <count V> N x (type u16, value i32) <max HP u64>`; 298 = the wings' gauge, 247 = flight cost cut. */
  statsUpdate: 0x4a36,
  /** Sent when you open the world map: `<result u16> <map u32> <count V>` field bosses with their respawn times, then what else is on it (debug capture 2026-11-12: 24 bosses). */
  worldMap: 0x0191,
  /** Battlefield score: `<count V> N x (character u64, 2 bools, kills u8, deaths u8, assists u8, u8)`; not seen in a capture of ours yet. */
  arenaScore: 0x26e3,
  /** The party finder list: every listed party, each laid out like a roster (yours included, before the roster itself comes). */
  partyList: 0x0197,
  partyLeftWorld: 0x1392,
  partyLeftInstance: 0x1d97,
  abyssPoints: 0xabff,
  abyssPointsLegacy: 0xa9ff,
  /** `<target V> <skill u32> <killer V> <server u16> <name> <legion>`: who killed whom (live 2026-11-12). */
  kill: 0x048d,
  /** `<entity V> <fmt u8> ...`: fmt 02 = N x (kind u8, u64 LE), fmt 01 = N x (kind u8, u32 LE); kind 0 = HP, 7 = max HP. */
  hp: 0x008d,
  /** Skill cast: `<actor V> <flag V> <skill u32> <seq u8> <kind u8> <target V>`. */
  cast: 0x0238,
  /** NPC spawn: `<entity V> <kind u8> <flags u8> <gate u8> <npc code u32 LE> ...`. */
  npcSpawn: 0x4136,
  /** Stagger gauge: `<entity V> 03 01 <max u32> <rest u32> <status u8>` or break `<entity V> 00 03 02` (documented by open-source meters, NOT yet seen live). */
  stagger: 0x05e0,
  /** `<u32 load count> <u32 map id> …` — sent on every map load, including teleports. */
  mapLoad: 0x2136,
  /** `<entity varint> 02 00` — arrives together with mapLoad for the local character (seen live 2026-11-12). */
  entityPlaced: 0x4736,
  /** Pet collection at login: equipped pet, (id, id, rank) triples, then (id, souls) pairs (family 0x90; layout from PetTracker). */
  petSnapshot: 0x0090,
  /** Soul points received: `<count V> N x (pet u32, amount u32)`. */
  petSouls: 0x0d90,
  /** Soul points spent on a rank-up, same layout as petSouls. */
  petSpent: 0x0e90,
  /** Rank reached: `u16 0, pet u32, rank u32, ...` (23 bytes). */
  petRank: 0x1490,
  /** Ticket / energy balances at login: N x (type u8, id u32, value varint, ...). Odyle energy is id 60000001 (type 08 = charged, 04 = basic). */
  ticketSnapshot: 0x0b61,
  /** One balance changed: `00 <type u8> <id u32> <value varint> <u8>`. */
  ticketUpdate: 0x0c61,
};

/** Parses "04 38" / "0438" into 0x0438. Returns null for anything else. */
export function parseOpcode(text: string): number | null {
  const hex = text.replace(/\s+/g, '');
  if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
  return parseInt(hex, 16);
}

export function mergeOpcodes(overrides: Partial<Record<string, string>> | null | undefined): OpcodeTable {
  const table: OpcodeTable = { ...DEFAULT_OPCODES };
  if (!overrides) return table;
  for (const name of OPCODE_NAMES) {
    const raw = overrides[name];
    if (typeof raw !== 'string') continue;
    const code = parseOpcode(raw);
    if (code !== null) table[name] = code;
  }
  return table;
}
