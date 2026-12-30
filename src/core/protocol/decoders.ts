import type { GameEvent, PlayerPower, PlayerState, RosterMember } from './events';
import { PET_ROWS } from '../pets/petData';
import type { OpcodeTable } from './opcodes';
import { DecodeError, Reader, decodeName, peekU16, peekU32 } from './reader';
import { readVarInt } from './varint';

/**
 * Packet decoders. Each takes a payload (opcode at bytes 0..1) and returns an event or
 * null. Layouts were written from the wire formats documented by the open-source GPL-3.0
 * meters (A2Tools, Aion2DPSMeter, aion2dps) — every decoder validates aggressively and
 * drops anything that does not look right, because a patch can shift a layout at any time.
 */

const MIN_ENTITY_ID = 100;
const MAX_DAMAGE = 99_999_999;
const isServerId = (v: number): boolean => v >= 1000 && v <= 2999;
/**
 * Global server ids are <faction 1|2><region 1..5><slot 01..60> (e.g. 1318 = Elyos, EU, 18).
 * Used where the id is found by scanning, to reject look-alikes such as 1024 or 2048.
 */
const isGlobalServerId = (v: number): boolean => {
  const region = Math.floor(v / 100) % 10;
  const slot = v % 100;
  return isServerId(v) && region >= 1 && region <= 5 && slot >= 1 && slot <= 60;
};

/** Bytes of the fixed block that follows the damage type, by hit kind (low nibble). */
const DAMAGE_BLOCK: Record<number, number> = { 4: 8, 5: 12, 6: 10, 7: 14 };

function decodeDamage(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const target = r.varint();
  const sw = r.varint();
  const kind = sw & 0x0f;
  const blockLen = DAMAGE_BLOCK[kind];
  if (blockLen === undefined) return null; // miss / resist / non-damage record
  r.varint();
  const actor = r.varint();
  const skill = r.u32();
  r.skip(1);
  const damageType = r.varint();
  const block = r.bytes(blockLen);
  // kinds 5..7 carry a modifier byte first and the hit angle in the third byte (open-source docs)
  const mods = kind >= 5 ? block[0] : 0;
  const angle = kind >= 5 ? block[2] : 0;

  let first = r.varint();
  let second = r.varint();
  if (first === 0) {
    // post-2026-06 layout carries a leading zero before the two values
    first = second;
    second = r.varint();
  }
  // Normally <actor power scalar> <damage>; one crit layout sends the damage first.
  const firstIsDamage =
    kind === 6 && damageType === 3 && first >= 1000 && first <= 5_000_000 && second <= 25;
  const amount = firstIsDamage ? first : second;

  // actor === target is a heal on yourself (seen live 2026-11-19: Radiant Recovery 2787 on the cleric himself, as the reference meter saved it);
  // the engine tells heals from damage by the sides, so this record is passed on and never counted as damage
  if (actor < MIN_ENTITY_ID || target < MIN_ENTITY_ID) return null;
  if (amount < 1 || amount > MAX_DAMAGE) return null;
  return {
    t: 'damage',
    actor,
    target,
    skill,
    amount,
    crit: damageType === 3,
    back: (angle & 0x01) !== 0,
    front: (angle & 0x02) !== 0,
    parry: (mods & 0x02) !== 0,
    perfect: (mods & 0x04) !== 0,
    double: (mods & 0x08) !== 0,
    dot: false,
  };
}

/**
 * `<actor V> <flags u8> <skill u32> <seq u8> [<u8> if flags & 1] <kind u8> <target V> [<u32> if kind & 1] <u32> [<12 bytes> if kind & 2]
 * <V> <u8> [<V> if flags & 2] <cooldown ms V> [<charges left u8> if flags & 4] [<ms to the next charge V> if flags & 8]
 * [<u8> if flags & 0x10] [<count V>, then <V> <12 bytes> each, if flags & 0x20]`. The cooldown is the game's own for that press,
 * reduction included (checked to the millisecond against the charge packets, debug captures 2026-12-21); a skill with
 * charges (flags & 8) gives the time to its next charge instead. Field order checked (2026-12-22).
 */
function decodeCast(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const actor = r.varint();
  const flags = r.u8();
  const skill = r.u32();
  if (actor < MIN_ENTITY_ID || skill < 1_000_000 || skill > 99_999_999 || (flags & 0xc0) !== 0) return null;
  let kind = 2;
  let timer: { cdMs?: number; charges?: number; nextMs?: number } = {};
  try {
    r.u8();
    if ((flags & 0x01) !== 0) r.u8();
    kind = r.u8();
    if ((kind & 0xfc) !== 0) return { t: 'cast', actor, skill, kind };
    r.varint();
    if ((kind & 0x01) !== 0) r.u32();
    r.u32();
    if ((kind & 0x02) !== 0) r.skip(12);
    r.varint();
    r.u8();
    if ((flags & 0x02) !== 0) r.varint();
    const cdMs = r.varint();
    const charges = (flags & 0x04) !== 0 ? r.u8() : 0;
    const nextMs = (flags & 0x08) !== 0 ? r.varint() : null;
    if ((flags & 0x10) !== 0) r.u8();
    if ((flags & 0x20) !== 0) {
      const n = r.varint();
      for (let i = 0; i < n && i < 13; i++) {
        r.varint();
        r.skip(12);
      }
    }
    if (r.remaining === 0) {
      if (nextMs !== null) {
        if (charges <= 20 && nextMs <= 30 * 60_000) timer = { charges, nextMs };
      } else if (cdMs <= 30 * 60_000) timer = { cdMs };
    }
  } catch {
    // a shorter record: no timer
  }
  return { t: 'cast', actor, skill, kind, ...timer };
}

/** Charges of your skill changed (one came back): `<flags u8> <skill u32> [<charges u8> if flags & 1] [<ms to the next V> if flags & 2]`. */
function decodeSkillCharges(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const flags = r.u8();
  if ((flags & 0xfc) !== 0) return null;
  const skill = r.u32();
  const charges = (flags & 0x01) !== 0 ? r.u8() : null;
  const nextMs = (flags & 0x02) !== 0 ? r.varint() : null;
  if (skill < 10_000_000 || skill > 99_999_999 || (charges ?? 0) > 20 || (nextMs !== null && nextMs > 30 * 60_000)) return null;
  return { t: 'skillCharges', skill, charges, nextMs };
}

/**
 * `<id V> <head> <gate u8> [<len u8> <name>] <code u32>`. The head was 2 bytes until a game update in December 2026 made
 * it 4 (`5f 00 00 00`, seen in a debug capture 2026-12-21): both are tried, the one giving a gate of 0/1 and a sane code wins.
 * Gate 1: a name follows (some skill-made entities carry their owner's name: `01 08 "Orzelkas"`, seen live 2026-11-19).
 */
function decodeNpcSpawn(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const id = r.varint();
  if (id < MIN_ENTITY_ID) return null;
  const start = r.pos;
  for (const head of [4, 2]) {
    let at = start + head;
    const gate = p[at++];
    if (gate === 1) at += 1 + (p[at] ?? 0);
    else if (gate !== 0) continue;
    if (at + 4 > p.length) continue;
    const code = (p[at] | (p[at + 1] << 8) | (p[at + 2] << 16) | (p[at + 3] << 24)) >>> 0;
    if (code >= 1000 && code <= 0xffffff) return { t: 'npc', id, code, owner: summonOwner(p) };
  }
  return null;
}

const OWNER_MARK = [0x07, 0x02, 0x06];

/**
 * An entity created by a player's skill (seen from sorcerers and a cleric; damage it deals is theirs) names its owner: `07 02 06 <owner entity u32>`
 * after its position block (seen live 2026-11-19; other meters credit this damage to the owner). Null for an ordinary NPC.
 */
function summonOwner(p: Uint8Array): number | null {
  for (let i = 8; i + 7 <= p.length; i++) {
    if (p[i] !== OWNER_MARK[0] || p[i + 1] !== OWNER_MARK[1] || p[i + 2] !== OWNER_MARK[2]) continue;
    const owner = (p[i + 3] | (p[i + 4] << 8) | (p[i + 5] << 16) | (p[i + 6] << 24)) >>> 0;
    return owner >= MIN_ENTITY_ID && owner <= 0xffffff ? owner : null;
  }
  return null;
}

function decodeDotTick(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const target = r.varint();
  const flags = r.u8();
  // 0x09 and 0x0b: what is left of a shield (or of healing over time) after a hit, `<caster V> <slot V> <effect u32> <left V>`
  if (flags === 0x09 || flags === 0x0b) {
    r.varint();
    const slot = r.varint();
    r.u32();
    const left = r.varint();
    return target > 0 && left <= MAX_DAMAGE ? { t: 'effectLeft', target, list: [{ slot, left }] } : null;
  }
  // Only 0x0a is a damage tick (every tick on a monster in the captures of 2026-11-18, 11-19 and 12-21); the rest carry no amount
  if (flags !== 0x0a) return null;
  const actor = r.varint();
  r.varint();
  const skill = Math.floor(r.u32() / 100);
  const amount = r.varint();
  if (actor < MIN_ENTITY_ID || target < MIN_ENTITY_ID || actor === target) return null;
  if (amount < 1 || amount > MAX_DAMAGE) return null;
  return { t: 'damage', actor, target, skill, amount, crit: false, back: false, dot: true };
}

/** `<id varint> <mask1 u32> <mask2 u8>` then, when mask2 bit 0 is set, a u8-length name. */
function readIdentityHead(r: Reader): { id: number; name: string | null } {
  const id = r.varint();
  r.skip(4);
  const mask2 = r.u8();
  if ((mask2 & 0x01) === 0) return { id, name: null };
  const len = r.u8();
  if (len < 1 || len > 48) throw new DecodeError('bad name length');
  return { id, name: decodeName(r.bytes(len)) };
}

function decodeSelfInfo(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const { id, name } = readIdentityHead(r);
  if (id < MIN_ENTITY_ID) return null;
  // Before a character has a real name (tutorial placeholder) only the id is trustworthy.
  if (name === null) return { t: 'self', id, name: null, server: null, classCode: null, level: null };
  const server = r.u16();
  const classCode = r.u32();
  r.skip(1);
  const level = r.u32();
  const valid = isServerId(server) && classCode >= 1 && classCode <= 63 && level >= 1 && level <= 99;
  const gs = r.remaining >= 4 ? r.u32() : 0;
  const record = readSelfRecord(p);
  return {
    t: 'self',
    id,
    name,
    server: valid ? server : null,
    classCode: valid ? classCode : null,
    level: valid ? level : null,
    ...(valid && plausible(gs, 100, 100_000) ? { gearScore: gs } : {}),
    ...(record ? { flight: record.flight } : {}),
    ...(record && record.charId !== null ? { charId: record.charId } : {}),
  };
}

/** Finds `<server u16> <legion id u32> 00 00 <server u16> <len u8> <legion name>`. */
function findLegionRun(p: Uint8Array, from: number): { server: number; legion: string | null } | null {
  // live records put the run ~100 bytes after the class field
  const end = Math.min(p.length - 10, from + 180);
  for (let i = from; i <= end; i++) {
    const server = peekU16(p, i);
    if (!isServerId(server)) continue;
    if (p[i + 6] !== 0 || p[i + 7] !== 0 || peekU16(p, i + 8) !== server) continue;
    const len = p[i + 10];
    let legion: string | null = null;
    if (len >= 1 && len <= 48 && i + 11 + len <= p.length) {
      legion = decodeName(p.subarray(i + 11, i + 11 + len), 24);
    }
    return { server, legion };
  }
  return null;
}

function decodePlayerInfo(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const { id, name } = readIdentityHead(r);
  if (id < MIN_ENTITY_ID) return null;
  const record = readPlayerRecord(p);
  if (name === null) {
    // the game hides names in PvP areas: only a record whose whole layout reads right counts
    if (!record || record.named || record.classCode < 1 || record.classCode > 63) return null;
    return {
      t: 'stranger',
      id,
      classCode: record.classCode,
      state: record.state,
      ...(record.charId !== null ? { charId: record.charId } : {}),
      ...(record.power ? { power: record.power } : {}),
    };
  }
  let classCode: number | null = null;
  if (r.remaining >= 4) {
    const code = r.u32();
    if (code >= 1 && code <= 63) classCode = code;
  }
  const classEnd = r.pos;
  // Layout measured on 96 live records (debug captures, 2026-11-12):
  // gear score = first pair of identical u32 values after the class field (offset varies
  // with the mask); the home server id comes after the fixed "a0 86 01 00 a0 86 01 00"
  // marker and the u32 pair behind it, right after a u32 in 5M..100M.
  let gsAt = -1;
  for (let k = classEnd; k + 8 <= p.length && k < classEnd + 220; k++) {
    const g = peekU32(p, k);
    // 100000 is excluded: "a0 86 01 00 a0 86 01 00" is a fixed marker, and in records without
    // a gear-score pair it was read as GS 100000 (seen live: Faora, Aeryn)
    // ...and the real pair is always followed by 8 zero bytes (all 96 live records); without
    // that check other equal pairs were taken (live: "575 GS" for a 198K CP player)
    if (plausible(g, 100, 99_999) && g === peekU32(p, k + 4) && peekU32(p, k + 8) === 0 && peekU32(p, k + 12) === 0) {
      gsAt = k;
      break;
    }
  }
  const gearScore = gsAt >= 0 ? peekU32(p, gsAt) : null;
  let server: number | null = null;
  if (gsAt >= 0) {
    // Scanning inside the u32 pair right after the 100000 x2 marker gave false ids live
    // (e.g. "01 b5 08 00" read as 2229 for a 1318 player), so start after it.
    let from = gsAt + 8;
    for (let k = gsAt + 8; k + 8 <= p.length && k < gsAt + 120; k++) {
      if (peekU32(p, k) === 100_000 && peekU32(p, k + 4) === 100_000) {
        from = k + 16;
        break;
      }
    }
    for (let k = from; k + 2 <= p.length && k < gsAt + 160; k++) {
      const v = peekU16(p, k);
      if (!isGlobalServerId(v) || p[k - 1] > 3) continue;
      const before = peekU32(p, k - 4);
      if (before >= 5_000_000 && before <= 100_000_000) {
        server = v;
        break;
      }
    }
  }
  const run = findLegionRun(p, classEnd);
  return {
    t: 'player',
    id,
    name,
    classCode,
    server: server ?? run?.server ?? null,
    legion: run?.legion ?? null,
    ...(gearScore !== null ? { gearScore } : {}),
    ...(record ? { state: record.state } : {}),
    ...(record && record.charId !== null ? { charId: record.charId } : {}),
    ...(record?.power ? { power: record.power } : {}),
  };
}

/** Skips the fields whose bit is set. */
function skipOptional(r: Reader, mask: number, sizes: readonly [bit: number, bytes: number][]): void {
  for (const [bit, bytes] of sizes) if ((mask & bit) !== 0) r.skip(bytes);
}

/** The block both player records share: position, target, HP and the gauges, with the fields its mask names. */
function readStateBlock(r: Reader): { hp: number; maxHp: number; fp: number; maxFp: number } {
  const mask = r.u16();
  r.skip(18); // position and facing
  skipOptional(r, mask, [[0x01, 12], [0x02, 4], [0x04, 2], [0x08, 12], [0x10, 12], [0x20, 4]]);
  r.u8();
  const hp = r.varint();
  const maxHp = r.varint();
  r.skip(44); // the other gauges
  const fp = r.u32();
  const maxFp = r.u32();
  skipOptional(r, mask, [[0x40, 1], [0x80, 4], [0x100, 1], [0x200, 1]]);
  if ((mask & 0x400) !== 0) r.varint();
  skipOptional(r, mask, [[0x800, 4], [0x1000, 4], [0x2000, 1], [0x4000, 4], [0x8000, 4]]);
  if (hp < 0 || maxHp <= 0 || hp > maxHp * 2) throw new DecodeError('bad HP');
  return { hp, maxHp, fp, maxFp };
}

/**
 * The character id behind the worn items. An item carries four yes/no values about its look since the December client and
 * three before it; a wrong guess never lands on a valid home server, so both are tried.
 */
function characterBehindItems(r: Reader, rest: (r: Reader) => void): { charId: number; after: Reader } | null {
  for (const looks of [4, 3]) {
    const at = r.fork();
    try {
      skipEquipment(at, looks);
      rest(at);
      const key = readCharacterKey(at);
      if (key !== null) return { charId: key, after: at };
    } catch (err) {
      if (!(err instanceof DecodeError)) throw err;
    }
  }
  return null;
}

function skipGuild(r: Reader): void {
  r.skip(8);
  r.skip(r.varint());
  r.skip(17);
  r.skip(r.varint());
}

function readEffects(r: Reader): PlayerState['effects'] {
  const count = r.varint();
  if (count < 0 || count > 200) throw new DecodeError('bad effect count');
  const effects: PlayerState['effects'] = [];
  for (let i = 0; i < count; i++) {
    const e = readEffect(r);
    if (e.id <= 0 || e.durationMs < -1) throw new DecodeError('bad effect');
    if (e.removing || e.durationMs > MAX_EFFECT_MS) continue;
    effects.push({ slot: e.slot, id: e.id, durationMs: e.durationMs < 0 ? null : e.durationMs, caster: e.caster, expiresAt: e.expiresAt || null });
  }
  return effects;
}

/** Worn items: nothing in them is used, but what follows can only be found by walking over them. */
function skipEquipment(r: Reader, looks: number): void {
  const count = r.varint();
  if (count > 60) throw new DecodeError('bad item count');
  for (let i = 0; i < count; i++) {
    r.skip(14);
    r.bool();
    r.skip(4);
    const dyes = r.varint();
    if (dyes > 20) throw new DecodeError('bad dye count');
    for (let k = 0; k < dyes; k++) {
      r.skip(4);
      r.bool();
      r.skip(11);
      r.bool();
      r.skip(9);
      r.bool();
      r.skip(4);
    }
    const stones = r.varint();
    if (stones > 20) throw new DecodeError('bad stone count');
    r.skip(stones * 4);
    for (let k = 0; k < looks; k++) r.bool();
    r.varint();
  }
}

/** One number for a character: the id is only unique together with its home server. */
export const characterKey = (server: number, id: number): number => server * 0x100_0000_0000 + id;

/** `<id u48> <home server u16>`: the character's permanent id; null when it is not one. */
function readCharacterKey(r: Reader): number | null {
  const low = r.u32();
  const high = r.u16();
  const server = r.u16();
  return isServerId(server) && high < 0x100 && low > 0 ? characterKey(server, high * 0x1_0000_0000 + low) : null;
}

/** What follows the character id: changed statistics, level, gear score, then looks, and the combat power near the end. */
function readPower(r: Reader, flags: number): PlayerPower | null {
  try {
    r.skip(r.varint() * 6);
    const level = r.u32();
    r.skip(4);
    const gearScore = r.u32();
    skipOptional(r, flags, [[0x8000, 4], [0x1_0000, 4], [0x2_0000, 4]]);
    r.skip(r.varint());
    skipOptional(r, flags, [[0x4_0000, 1], [0x8_0000, 4]]);
    if ((flags & 0x10_0000) !== 0) {
      const has = r.u8();
      r.skip(7);
      r.bool();
      r.skip(4);
      skipOptional(r, has, [[0x01, 8], [0x02, 4], [0x04, 8], [0x08, 4]]);
    }
    skipOptional(r, flags, [[0x20_0000, 4], [0x40_0000, 4], [0x80_0000, 4], [0x100_0000, 4]]);
    if ((flags & 0x200_0000) !== 0) r.bool();
    skipOptional(r, flags, [[0x400_0000, 4]]);
    const combatPower = r.u64();
    // two short fields end the record: anything else means the layout moved
    if (r.remaining > 2 || level < 1 || level > 99 || gearScore > 20_000 || combatPower > 100_000_000) return null;
    return { level, gearScore, combatPower };
  } catch (err) {
    if (err instanceof DecodeError) return null;
    throw err;
  }
}

/**
 * HP, the running effects and the character id inside a player record, by its layout: head, a state block whose optional
 * fields are named by its mask, server, legion, then `<count V>` effects, worn items, movement. All 127 records of the
 * debug captures read to a plausible end (every timed effect ended within its own duration). Anything unexpected gives
 * null: the rest of the record still counts.
 */
function readPlayerRecord(
  p: Uint8Array,
): { named: boolean; classCode: number; state: PlayerState; charId: number | null; power: PlayerPower | null } | null {
  try {
    const r = new Reader(p, 2);
    r.varint();
    const flags = r.u32();
    const head = r.u8();
    if ((flags & 0xf8000000) !== 0 || (head & 0xe0) !== 0) return null;
    if ((head & 0x01) !== 0) r.skip(r.u8());
    const classCode = r.u32();
    // race, gender, the stand-in for a hidden name, race override
    skipOptional(r, head, [[0x02, 1], [0x04, 1], [0x08, 5], [0x10, 1]]);
    const { hp, maxHp } = readStateBlock(r);
    if ((flags & 0x01) !== 0) r.u16(); // server
    if ((flags & 0x02) !== 0) skipGuild(r);
    const state: PlayerState = { hp, maxHp, effects: readEffects(r) };
    const found = characterBehindItems(r, (at) => {
      skipOptional(at, flags, [[0x04, 1], [0x08, 1]]);
      if ((flags & 0x10) !== 0) at.bool();
      if ((flags & 0x20) !== 0) at.bool();
      skipOptional(at, flags, [[0x40, 1], [0x80, 12], [0x100, 8], [0x200, 2], [0x400, 2], [0x800, 8]]);
      if ((flags & 0x1000) !== 0) at.bool();
      skipOptional(at, flags, [[0x2000, 1]]);
      if ((flags & 0x4000) !== 0) at.bool();
    });
    return { named: (head & 0x01) !== 0, classCode, state, charId: found?.charId ?? null, power: found ? readPower(found.after, flags) : null };
  } catch (err) {
    if (err instanceof DecodeError) return null;
    throw err;
  }
}

const STAT_MAX_FP = 298;
const STAT_FLY_COST = 247;

/** `<count V> N x (type u16, value i32)`: only what the flight gauge needs. */
function readFlightStats(r: Reader): { maxFp: number | null; cost: number | null } {
  const count = r.varint();
  if (count < 0 || count > 400) throw new DecodeError('bad stat count');
  let maxFp: number | null = null;
  let cost: number | null = null;
  for (let i = 0; i < count; i++) {
    const type = r.u16();
    const value = r.u32() | 0;
    if (type === STAT_MAX_FP && value > 0) maxFp = value;
    else if (type === STAT_FLY_COST) cost = Math.min(0.9, Math.max(0, value / 10_000));
  }
  return { maxFp, cost };
}

/** The wings' gauge and the character id inside your own record; null when its layout is not the known one. */
function readSelfRecord(p: Uint8Array): { flight: { fp: number; maxFp: number; costCut: number }; charId: number | null } | null {
  try {
    const r = new Reader(p, 2);
    r.varint();
    const flags = r.u32();
    const head = r.u8();
    if ((head & 0xc0) !== 0) return null;
    if ((head & 0x01) !== 0) r.skip(r.u8());
    r.skip(6); // server, class
    skipOptional(r, head, [[0x02, 1]]);
    r.skip(36); // levels, gear score, experience
    skipOptional(r, head, [[0x04, 1]]);
    r.skip(r.varint() * 14); // gathering
    r.skip(r.varint() * 13); // crafting
    r.skip(17);
    skipOptional(r, head, [[0x08, 1]]);
    if ((head & 0x10) !== 0) r.skip(r.varint() * 3);
    if ((head & 0x20) !== 0) r.skip(r.varint() * 3);
    const { fp, maxFp } = readStateBlock(r);
    if ((flags & 0x01) !== 0) skipGuild(r);
    const stats = readFlightStats(r);
    const flight = { fp, maxFp: stats.maxFp ?? maxFp, costCut: stats.cost ?? 0 };
    let charId: number | null = null;
    try {
      readEffects(r);
      const found = characterBehindItems(r, (at) => {
        skipOptional(at, flags, [[0x02, 1]]);
        at.skip(12);
        skipOptional(at, flags, [[0x04, 4], [0x08, 4], [0x10, 12], [0x20, 2]]);
      });
      charId = found?.charId ?? null;
    } catch (err) {
      if (!(err instanceof DecodeError)) throw err;
    }
    return { flight, charId };
  } catch (err) {
    if (err instanceof DecodeError) return null;
    throw err;
  }
}

function decodeStatsUpdate(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const id = r.varint();
  const { maxFp, cost } = readFlightStats(r);
  if (id < MIN_ENTITY_ID || r.remaining !== 8 || (maxFp === null && cost === null)) return null;
  return { t: 'flight', id, fp: null, maxFp, ...(cost !== null ? { costCut: cost } : {}) };
}

/** Epoch ms between 2020 and 2100, or null. */
const epochMs = (v: number): number | null => (v > 1_577_836_800_000 && v < 4_102_444_800_000 ? v : null);

/** `<result u16> <map u32> <count V>` field bosses: `<flags u8> <boss V> [<position> if flags & 1] <spawned> <respawn u64>`. */
function decodeWorldMap(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  if (r.u16() !== 0) return null;
  const mapId = r.u32();
  const count = r.varint();
  if (mapId <= 0 || count < 1 || count > 300) return null;
  const bosses: { id: number; alive: boolean; at: number | null }[] = [];
  for (let i = 0; i < count; i++) {
    const flags = r.u8();
    if ((flags & 0xfe) !== 0) return null;
    const id = r.varint();
    if ((flags & 0x01) !== 0) r.skip(12);
    const alive = r.bool();
    bosses.push({ id, alive, at: epochMs(r.u64()) });
  }
  return { t: 'fieldBosses', mapId, bosses };
}

function decodeArenaScore(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const count = r.varint();
  if (count < 1 || count > 200) return null;
  const scores: { charId: number; kills: number; deaths: number; assists: number }[] = [];
  for (let i = 0; i < count; i++) {
    const charId = readCharacterKey(r);
    r.bool();
    r.bool();
    const score = { kills: r.u8(), deaths: r.u8(), assists: r.u8() };
    r.u8();
    if (charId === null) return null;
    scores.push({ charId, ...score });
  }
  return r.remaining === 0 ? { t: 'arenaScore', scores } : null;
}

/** `<flags u8> <result u16> <target V> [<part u32> if flags & 1]`. A refused selection (result not 0) changes nothing. */
function decodeTargetSelect(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const flags = r.u8();
  const result = r.u16();
  const id = r.varint();
  if ((flags & 0x01) !== 0) r.u32();
  if ((flags & 0xfe) !== 0 || r.remaining !== 0 || result !== 0) return null;
  return { t: 'targetSelect', id: id > 0 ? id : null };
}

/** `<flags u8> <target V> [<part u32> if flags & 1]`: the target that was dropped. */
function decodeTargetReset(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const flags = r.u8();
  const id = r.varint();
  if ((flags & 0x01) !== 0) r.u32();
  if ((flags & 0xfe) !== 0 || r.remaining !== 0) return null;
  return { t: 'targetReset', id: id > 0 ? id : null };
}

// --- pet collection (layouts verified by the PetTracker project on live captures) ---------------

const PET_IDS: ReadonlySet<number> = new Set(PET_ROWS.map((r) => r[0]));
const PET_MAX_SOULS_PER_REWARD = 75;
const PET_STAGE_GOAL: Readonly<Record<number, number>> = { 1: 25, 2: 75 };

const i32 = (b: Uint8Array, at: number): number => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) | 0;

/** Pet decoders use a 3-byte varint (counts), rejecting padded encodings. */
function petCount(b: Uint8Array, at: number): { value: number; size: number } | null {
  let value = 0;
  for (let n = 0; n < 3; n++) {
    if (at + n >= b.length) return null;
    const x = b[at + n];
    value |= (x & 127) << (n * 7);
    if (x < 128) {
      if (n > 0 && value < 1 << (7 * n)) return null;
      return { value, size: n + 1 };
    }
  }
  return null;
}

function decodePetSnapshot(p: Uint8Array): GameEvent | null {
  const b = p.subarray(2);
  if (b.length < 6) return null;
  const equipped = i32(b, 0);
  if (equipped !== 0 && !PET_IDS.has(equipped)) return null;
  let at = 4;
  const c1 = petCount(b, at);
  if (!c1 || c1.value > PET_IDS.size || c1.value > Math.floor((b.length - at - c1.size) / 12)) return null;
  at += c1.size;
  const ranks: Record<number, number> = {};
  for (let n = 0; n < c1.value; n++, at += 12) {
    const id = i32(b, at);
    const rank = i32(b, at + 8);
    if (!PET_IDS.has(id) || i32(b, at + 4) !== id || rank < 1 || rank > 3 || ranks[id] !== undefined) return null;
    ranks[id] = rank;
  }
  if (equipped !== 0 && ranks[equipped] === undefined) return null;
  const c2 = petCount(b, at);
  if (!c2 || c2.value > PET_IDS.size || c2.value > Math.floor((b.length - at - c2.size) / 8)) return null;
  at += c2.size;
  const souls: Record<number, number> = {};
  for (let n = 0; n < c2.value; n++, at += 8) {
    const id = i32(b, at);
    const value = i32(b, at + 4);
    const cap = PET_STAGE_GOAL[ranks[id] ?? 0] ?? 0x7fffffff;
    if (!PET_IDS.has(id) || value < 0 || value > cap || souls[id] !== undefined) return null;
    souls[id] = value;
  }
  return { t: 'petSnapshot', equipped, ranks, souls };
}

function decodePetBatch(p: Uint8Array, kind: 'petSouls' | 'petSpent'): GameEvent | null {
  const b = p.subarray(2);
  const c = petCount(b, 0);
  if (!c || c.value <= 0 || c.value > PET_IDS.size || b.length - c.size !== c.value * 8) return null;
  const entries: { pet: number; amount: number }[] = [];
  const seen = new Set<number>();
  for (let n = 0, at = c.size; n < c.value; n++, at += 8) {
    const pet = i32(b, at);
    const amount = i32(b, at + 4);
    if (!PET_IDS.has(pet) || seen.has(pet) || amount <= 0 || amount > PET_MAX_SOULS_PER_REWARD) return null;
    seen.add(pet);
    entries.push({ pet, amount });
  }
  return { t: kind, entries };
}

// --- Odyle energy (ticket id 60000001) ----------------------------------------------------------

const ODYLE_ID = [0x01, 0x87, 0x93, 0x03]; // 60000001 as u32 LE
const POOL_BASIC = 0x04;
const POOL_CHARGED = 0x08;

/**
 * Finds the Odyle entry `<pools u8> 01 87 93 03 <value varint>...` in a ticket packet. The id is a specific four-byte
 * value, so a plain search is safe. The byte before it is a bit mask of the balances that follow, in this order:
 * 0x04 = basic, 0x08 = charged (bonus), so 0x0c carries both (basic first). Seen live 2026-11-18: `0c 01 87 93 03 0f a9 03` = 15 + 425.
 */
function decodeOdyle(p: Uint8Array, snapshot: boolean): GameEvent | null {
  let basic: number | null = null;
  let charged: number | null = null;
  for (let i = 1; i + 4 < p.length; i++) {
    if (p[i] !== ODYLE_ID[0] || p[i + 1] !== ODYLE_ID[1] || p[i + 2] !== ODYLE_ID[2] || p[i + 3] !== ODYLE_ID[3]) continue;
    const pools = p[i - 1];
    if ((pools & (POOL_BASIC | POOL_CHARGED)) === 0 || (pools & ~(POOL_BASIC | POOL_CHARGED)) !== 0) continue;
    let at = i + 4;
    let b: number | null = null;
    let c: number | null = null;
    let ok = true;
    for (const pool of [POOL_BASIC, POOL_CHARGED]) {
      if ((pools & pool) === 0) continue;
      const v = readVarInt(p, at);
      if (v.size < 0 || v.value > 100_000) {
        ok = false;
        break;
      }
      at += v.size;
      if (pool === POOL_BASIC) b = v.value;
      else c = v.value;
    }
    if (!ok) continue;
    // the login list carries the whole balance: a pool missing from its mask is empty (an update only names what changed)
    basic = b ?? (snapshot ? 0 : basic);
    charged = c ?? (snapshot ? 0 : charged);
  }
  if (basic === null && charged === null) return snapshot ? { t: 'odyle', snapshot, basic: null, charged: null } : null;
  return { t: 'odyle', snapshot, basic, charged };
}

function decodePetRank(p: Uint8Array): GameEvent | null {
  const b = p.subarray(2);
  if (b.length !== 23 || b[0] !== 0 || b[1] !== 0) return null;
  const pet = i32(b, 2);
  const rank = i32(b, 6);
  return PET_IDS.has(pet) && rank >= 1 && rank <= 3 ? { t: 'petRank', pet, rank } : null;
}

function decodeDeath(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const id = r.varint();
  r.varint();
  const flag = r.varint();
  if (id < MIN_ENTITY_ID) return null;
  return { t: 'death', id, flag };
}

/**
 * Kill record. Despawn variants (killer 0, all zeros) are ignored; the same opcode also
 * carries summon-ownership records, which fail the server-id / name checks below.
 */
function decodeKill(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const target = r.varint();
  const skill = r.u32();
  const killerId = r.varint();
  if (target < MIN_ENTITY_ID || killerId < MIN_ENTITY_ID) return null;
  const killerServer = r.u16();
  // Server 0 and a real entity id: a monster killed this entity (live 2026-11-14: a party member killed
  // by a boss, `04 8d <target> <skill u32> <npc entity> 00 00 ...`; the same record other meters log as "chardie").
  if (killerServer === 0) return { t: 'mobKill', target, killerId, skill };
  if (!isServerId(killerServer)) return null;
  const len = r.u8();
  if (len < 1 || len > 48) return null;
  const bytes = r.bytes(len);
  // a few names are not valid UTF-8 in the capture; the ids stay authoritative
  const killerName = decodeName(bytes, 24) ?? new TextDecoder().decode(bytes);
  return { t: 'kill', target, killerId, killerName, killerServer, skill };
}

/** Entity HP record (live 2026-11-12): kind 0 = current HP, kind 7 = max HP. */
function decodeHp(p: Uint8Array): GameEvent[] | null {
  const r = new Reader(p, 2);
  const id = r.varint();
  if (id < MIN_ENTITY_ID) return null;
  // bit 0: a list of u32 values, bit 1: a list of u64 values (both at once when HP moves together with another gauge)
  const lists = r.u8();
  if (lists < 0x01 || lists > 0x03) return null;
  let cur: number | null = null;
  let max: number | null = null;
  let fp: number | null = null;
  let maxFp: number | null = null;
  for (const wide of [false, true]) {
    if ((lists & (wide ? 0x02 : 0x01)) === 0) continue;
    const count = r.u8();
    if (count < 1 || count > 16) return null;
    for (let i = 0; i < count; i++) {
      const kind = r.u8();
      const value = wide ? r.u64() : r.u32();
      if (kind === 0) cur = value;
      else if (kind === 7) max = value;
      else if (kind === 6) fp = value;
      else if (kind === 13) maxFp = value;
    }
  }
  const out: GameEvent[] = [];
  if (cur !== null || max !== null) out.push({ t: 'hp', id, cur, max });
  if (fp !== null || maxFp !== null) out.push({ t: 'flight', id, fp, maxFp });
  return out.length > 0 ? out : null;
}

/** Stagger gauge per the open-source meters' documentation; not verified on a live boss yet. */
function decodeStagger(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const id = r.varint();
  if (id < MIN_ENTITY_ID) return null;
  if (r.remaining === 3 && r.u8() === 0x00 && r.u8() === 0x03 && r.u8() === 0x02) {
    return { t: 'stagger', id, max: 0, rest: 0, broken: true };
  }
  r.pos = 2;
  r.varint();
  if (r.remaining < 10 || r.u8() !== 0x03 || r.u8() !== 0x01) return null;
  const max = r.u32();
  const rest = r.u32();
  if (max <= 0 || max > 100_000_000 || rest > max) return null;
  return { t: 'stagger', id, max, rest, broken: false };
}

function decodeTeleport(p: Uint8Array): GameEvent | null {
  // entity id 0 = the local player entering a zone
  return p.length >= 3 && p[2] === 0x00 ? { t: 'zone' } : null;
}

function decodeAbyssPoints(p: Uint8Array): GameEvent | null {
  if (p.length !== 18) return null;
  const r = new Reader(p, 2);
  const points = r.u64();
  const limit = r.u64();
  if (limit < 1 || limit > 1_000_000_000 || points > limit) return null;
  return { t: 'abyssPoints', points, limit };
}

const peekU8 = (b: Uint8Array, off: number): number => (off >= 0 && off < b.length ? b[off] : -1);
const plausible = (v: number, min: number, max: number): boolean => v >= min && v <= max;

/**
 * Party roster. The fixed header is not needed: members are located by scanning for
 * `<presence u8> <slot u8> <dbid u64> <name> <class u32> <level u32>`, where the dbid's
 * top 16 bits are the server id and its low 32 bits the character id. Gear score and
 * combat power follow at slightly variable offsets, so both are best-effort.
 */
function decodePartyRoster(p: Uint8Array): GameEvent | null {
  const members: RosterMember[] = [];
  let lastSlot = -1;
  let i = 2;
  while (i + 20 <= p.length && members.length < 24) {
    const member = readRosterMember(p, i, lastSlot);
    if (!member) {
      i++;
      continue;
    }
    members.push(member.info);
    lastSlot = member.slot;
    i = member.end;
  }
  if (members.length === 0) return null;
  // `<party key u32> <title len u8> <title> <size u8> <dungeon u32> <2 bytes> <leader dbid u64> ...`
  let title: string | null = null;
  let leaderId: number | null = null;
  const titleLen = peekU8(p, 6);
  if (titleLen >= 0 && titleLen <= 40 && 7 + titleLen + 7 + 4 <= p.length) {
    try {
      title = new TextDecoder('utf-8', { fatal: true }).decode(p.subarray(7, 7 + titleLen)) || null;
    } catch {
      title = null;
    }
    const lead = peekU32(p, 7 + titleLen + 7);
    if (members.some((m) => m.characterId === lead)) leaderId = lead;
  }
  let dungeonId: number | null = null;
  if (titleLen >= 0 && titleLen <= 40) {
    const d = peekU32(p, 7 + titleLen + 1);
    dungeonId = d > 0 ? d : null;
  }
  return { t: 'party', members, title, leaderId, dungeonId };
}

/**
 * Party finder list (0x0197): one entry per listed party, each the body of a roster:
 * `<party key u32> <title len u8> <title> <size u8> <dungeon u32> <2 bytes> <leader dbid u64> <varint> <2 bytes> <members>`.
 * Members are found as in the roster; the slot number starting again marks the next party. The varint in front of the
 * members makes the header's length vary, so it is found from the leader, whose id is one of the members'.
 * other meters fill their lobby from this list, before the roster of your own party arrives.
 */
function decodePartyList(p: Uint8Array): GameEvent | null {
  type Entry = Extract<GameEvent, { t: 'partyList' }>['parties'][number];
  const found: { first: number; members: RosterMember[] }[] = [];
  let current: { first: number; members: RosterMember[] } | null = null;
  let lastSlot = -1;
  let i = 2;
  while (i + 20 <= p.length && found.length < 400) {
    const member = readRosterMember(p, i, lastSlot) ?? readRosterMember(p, i, -1);
    if (!member) {
      i++;
      continue;
    }
    if (!current || member.slot <= lastSlot) {
      current = { first: i, members: [] };
      found.push(current);
    }
    current.members.push(member.info);
    lastSlot = member.slot;
    i = member.end;
  }
  const parties: Entry[] = found.map(({ first, members }) => ({ members, ...partyListHeader(p, first, members) }));
  return parties.length > 0 ? { t: 'partyList', parties } : null;
}

/** Title, leader and dungeon of a party finder entry, read backwards from its leader's dbid in front of the first member. */
function partyListHeader(
  p: Uint8Array,
  first: number,
  members: RosterMember[],
): { title: string | null; leaderId: number | null; dungeonId: number | null } {
  const none = { title: null, leaderId: null, dungeonId: null };
  let at = -1;
  for (let k = first - 11; k >= first - 14 && k >= 9; k--) {
    const id = peekU32(p, k);
    if (peekU16(p, k + 4) === 0 && members.some((m) => m.characterId === id)) {
      at = k;
      break;
    }
  }
  if (at < 0) return none;
  const dungeon = peekU32(p, at - 6);
  const titleEnd = at - 7;
  let title: string | null = null;
  for (let len = 0; len <= 40 && titleEnd - len - 1 >= 2; len++) {
    if (p[titleEnd - len - 1] !== len) continue;
    try {
      title = new TextDecoder('utf-8', { fatal: true }).decode(p.subarray(titleEnd - len, titleEnd)) || null;
    } catch {
      continue;
    }
    break;
  }
  return { title, leaderId: peekU32(p, at), dungeonId: dungeon > 0 && dungeon < 10_000_000 ? dungeon : null };
}

/** A signed 64-bit field as a number (durations: -1 = no end; server times in epoch ms). */
function i64(r: Reader): number {
  const lo = r.u32();
  const hi = r.u32();
  return hi === 0xffffffff ? lo - 0x1_0000_0000 : hi * 0x1_0000_0000 + lo;
}

interface EffectRecord {
  slot: number;
  id: number;
  /** Full length, or -1 for no end. */
  durationMs: number;
  /** Server clock (epoch ms) when it ends; 0 when it has none. */
  expiresAt: number;
  caster: number;
  removing: boolean;
}

/**
 * One effect: `<flags u8> <slot V> <id u32> <duration ms i64> <ends at, server epoch ms i64> [<caster V> if flags & 1] <level u8>
 * [<source skill u32> if & 2] <removing bit> [<V> if & 4] [<u32> if & 8] [<12 bytes> if & 0x10]`. Higher flag bits are unknown.
 * The removing bits of effects that follow each other share one byte (eight per byte), so only the first effect has it.
 * Checked against our captures (single effects and the lists inside player records).
 */
const MAX_EFFECT_MS = 24 * 3_600_000;

function readEffect(r: Reader): EffectRecord {
  const flags = r.u8();
  if ((flags & 0xe0) !== 0) throw new DecodeError('effect flags');
  const slot = r.varint();
  const id = r.u32();
  const durationMs = i64(r);
  const expiresAt = i64(r);
  const caster = (flags & 0x01) !== 0 ? r.varint() : 0;
  r.u8();
  if ((flags & 0x02) !== 0) r.u32();
  const removing = r.bool();
  if ((flags & 0x04) !== 0) r.varint();
  if ((flags & 0x08) !== 0) r.u32();
  if ((flags & 0x10) !== 0) r.skip(12);
  return { slot, id, durationMs, expiresAt: expiresAt > 0 && expiresAt < 253_402_300_800_000 ? expiresAt : 0, caster, removing };
}

/** `<target V> <count V>`, then that many effects (one packet can carry several). An effect marked removing ends. */
function decodeBuffAdd(p: Uint8Array): GameEvent[] | null {
  const r = new Reader(p, 2);
  const target = r.varint();
  const count = r.varint();
  if (target <= 0 || count < 1 || count > 23) return null;
  const out: GameEvent[] = [];
  const ended: number[] = [];
  for (let i = 0; i < count; i++) {
    const e = readEffect(r);
    if (e.id <= 0 || e.durationMs < -1 || e.durationMs > MAX_EFFECT_MS) continue;
    if (e.removing) ended.push(e.slot);
    else out.push({ t: 'buffAdd', target, slot: e.slot, id: e.id, durationMs: e.durationMs < 0 ? null : e.durationMs, caster: e.caster, expiresAt: e.expiresAt || null });
  }
  if (ended.length > 0) out.push({ t: 'buffEnd', target, slots: ended });
  return out.length > 0 ? out : null;
}

/**
 * `<target V> <effect> <u8>`: a running effect was renewed. Its end on the server clock moves (Bloodlust at full stacks
 * extends every stack, Savage Fang starts over); the duration field counts from its first start.
 */
function decodeBuffRefresh(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const target = r.varint();
  const e = readEffect(r);
  if (target <= 0 || e.id <= 0 || e.durationMs <= 0 || e.durationMs > MAX_EFFECT_MS) return null;
  return { t: 'buffRefresh', target, slot: e.slot, id: e.id, durationMs: e.durationMs, expiresAt: e.expiresAt || null };
}

/** `<target V> <count V>`, then per effect `<flags u8> <slot V> <reason u8> [<V> if flags & 1] [<skill u32> if & 2] [<effect u32> if & 4]`. */
function decodeBuffEnd(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const target = r.varint();
  const count = r.varint();
  if (target <= 0 || count < 1 || count > 64) return null;
  const slots: number[] = [];
  for (let i = 0; i < count; i++) {
    const flags = r.u8();
    if ((flags & 0xf8) !== 0) throw new DecodeError('end flags');
    slots.push(r.varint());
    r.u8();
    if ((flags & 0x01) !== 0) r.varint();
    if ((flags & 0x02) !== 0) r.u32();
    if ((flags & 0x04) !== 0) r.u32();
  }
  return slots.length > 0 ? { t: 'buffEnd', target, slots } : null;
}

/** `<target V> <count V>`, then per shield `<slot V> <left V>`. */
function decodeShieldList(p: Uint8Array): GameEvent | null {
  const r = new Reader(p, 2);
  const target = r.varint();
  const count = r.varint();
  if (target <= 0 || count < 1 || count > 64) return null;
  const list: { slot: number; left: number }[] = [];
  for (let i = 0; i < count; i++) list.push({ slot: r.varint(), left: r.varint() });
  return r.remaining === 0 ? { t: 'effectLeft', target, list } : null;
}

/** `<count V>`, then per skill `<skill u32> <time left ms V>`: cooldowns cut or reset (one packet can carry several). */
function decodeCooldownChange(p: Uint8Array): GameEvent[] | null {
  const r = new Reader(p, 2);
  const count = r.varint();
  if (count < 1 || count > 32) return null;
  const out: GameEvent[] = [];
  for (let i = 0; i < count; i++) {
    const skill = r.u32();
    const leftMs = r.varint();
    if (skill >= 10_000_000 && skill <= 99_999_999 && leftMs <= 30 * 60_000) out.push({ t: 'cooldownChange', skill, leftMs });
  }
  return out.length > 0 ? out : null;
}

function readRosterMember(
  p: Uint8Array,
  i: number,
  lastSlot: number,
): { info: RosterMember; slot: number; end: number } | null {
  const presence = p[i];
  const slot = p[i + 1];
  if (presence === 0 || slot > 24 || slot <= lastSlot) return null;
  const characterId = peekU32(p, i + 2);
  const server = peekU16(p, i + 8);
  if (characterId <= 0 || peekU16(p, i + 6) !== 0 || !isServerId(server)) return null;
  const nameLen = p[i + 10];
  const nameEnd = i + 11 + nameLen;
  if (nameLen < 1 || nameLen > 48 || nameEnd + 8 > p.length) return null;
  const name = decodeName(p.subarray(i + 11, nameEnd));
  if (name === null) return null;
  const classCode = peekU32(p, nameEnd);
  const level = peekU32(p, nameEnd + 4);
  if (!plausible(classCode, 1, 63) || !plausible(level, 1, 99)) return null;

  let o = nameEnd + 8;
  // Some builds put a 4-byte "conqueror level" in front of the gear score.
  const a = peekU32(p, o);
  const b = peekU32(p, o + 4);
  let gearScore: number | null = null;
  if ((presence & 0x01) !== 0 && a >= 0 && a < 100 && plausible(b, 100, 100_000)) {
    gearScore = b;
    o += 8;
  } else if (plausible(a, 100, 100_000)) {
    gearScore = a;
    o += 4;
  }

  let combatPower: number | null = null;
  if (gearScore !== null) {
    for (let k = o; k < o + 12 && k + 13 <= p.length; k++) {
      if (peekU16(p, k) !== server) continue;
      const cp = new Reader(p, k + 5).u64();
      if (plausible(cp, 1000, 1_000_000_000)) {
        combatPower = cp;
        o = k + 13;
      }
      break;
    }
  }
  const ready = (presence & 0x02) !== 0;
  return { info: { name, server, characterId, classCode, level, gearScore, combatPower, ready, slot }, slot, end: o };
}

type Decoder = (payload: Uint8Array) => GameEvent | GameEvent[] | null;

/** Smallest plausible player record: opcode + id + mask + flag + 1-char name + class. */
const MIN_EMBEDDED_RECORD = 2 + 1 + 4 + 1 + 2 + 4;

export class PacketDecoder {
  private readonly table = new Map<number, Decoder>();
  private readonly playerHi: number;
  private readonly playerLo: number;
  private readonly npcHi: number;
  private readonly npcLo: number;
  /** Opcode -> packets seen; lets the diagnostics view show what a new patch changed. */
  readonly seen = new Map<number, number>();
  /** Opcode -> packets that decoded into an event (seen minus rejected). */
  readonly accepted = new Map<number, number>();

  constructor(opcodes: OpcodeTable) {
    this.playerHi = opcodes.playerInfo >> 8;
    this.playerLo = opcodes.playerInfo & 0xff;
    this.npcHi = opcodes.npcSpawn >> 8;
    this.npcLo = opcodes.npcSpawn & 0xff;
    this.table.set(opcodes.heartbeat, (p) =>
      p.length >= 10 ? { t: 'heartbeat', clock: new Reader(p, 2).u64() } : null,
    );
    this.table.set(opcodes.damage, decodeDamage);
    this.table.set(opcodes.dotTick, decodeDotTick);
    this.table.set(opcodes.selfInfo, decodeSelfInfo);
    this.table.set(opcodes.playerInfo, decodePlayerInfo);
    this.table.set(opcodes.death, decodeDeath);
    this.table.set(opcodes.petSnapshot, decodePetSnapshot);
    this.table.set(opcodes.petSouls, (p) => decodePetBatch(p, 'petSouls'));
    this.table.set(opcodes.petSpent, (p) => decodePetBatch(p, 'petSpent'));
    this.table.set(opcodes.petRank, decodePetRank);
    this.table.set(opcodes.ticketSnapshot, (p) => decodeOdyle(p, true));
    this.table.set(opcodes.ticketUpdate, (p) => decodeOdyle(p, false));
    this.table.set(opcodes.teleport, decodeTeleport);
    this.table.set(opcodes.partyRoster, decodePartyRoster);
    this.table.set(opcodes.partyList, decodePartyList);
    this.table.set(opcodes.buffAdd, decodeBuffAdd);
    this.table.set(opcodes.buffEnd, decodeBuffEnd);
    this.table.set(opcodes.buffRefresh, decodeBuffRefresh);
    this.table.set(opcodes.shieldList, decodeShieldList);
    this.table.set(opcodes.cooldownChange, decodeCooldownChange);
    this.table.set(opcodes.skillCharges, decodeSkillCharges);
    this.table.set(opcodes.targetSelect, decodeTargetSelect);
    this.table.set(opcodes.targetReset, decodeTargetReset);
    this.table.set(opcodes.statsUpdate, decodeStatsUpdate);
    this.table.set(opcodes.worldMap, decodeWorldMap);
    this.table.set(opcodes.arenaScore, decodeArenaScore);
    this.table.set(opcodes.partyLeftWorld, () => ({ t: 'partyLeft' }));
    this.table.set(opcodes.partyLeftInstance, () => ({ t: 'partyLeft' }));
    this.table.set(opcodes.abyssPoints, decodeAbyssPoints);
    this.table.set(opcodes.abyssPointsLegacy, decodeAbyssPoints);
    this.table.set(opcodes.kill, decodeKill);
    this.table.set(opcodes.hp, decodeHp);
    this.table.set(opcodes.cast, decodeCast);
    this.table.set(opcodes.npcSpawn, decodeNpcSpawn);
    this.table.set(opcodes.stagger, decodeStagger);
    this.table.set(opcodes.mapLoad, (p) => {
      if (p.length < 10) return null;
      const r = new Reader(p, 2);
      r.u32(); // load counter
      const mapId = r.u32();
      return mapId > 0 && mapId < 10_000_000 ? { t: 'mapLoad', mapId } : null;
    });
    this.table.set(opcodes.entityPlaced, (p) => {
      const r = new Reader(p, 2);
      const id = r.varint();
      // exact shape: id followed by 02 00 and nothing else
      if (id < MIN_ENTITY_ID || r.remaining !== 2 || r.u8() !== 0x02 || r.u8() !== 0x00) return null;
      return { t: 'entityPlaced', id };
    });
  }

  /**
   * NPC appearances also arrive inside larger packets (the NPCs already standing in an area when you enter it), not only as
   * standalone frames. Scans for the NPC opcode and keeps only records with a plausible entity, a valid NPC code and the
   * fixed marker byte, the same checks PetTracker uses.
   */
  embeddedNpcs(payload: Uint8Array): GameEvent[] {
    const out: GameEvent[] = [];
    const hi = this.npcHi;
    const lo = this.npcLo;
    for (let i = 2; i + 14 <= payload.length; i++) {
      if (payload[i] !== hi || payload[i + 1] !== lo) continue;
      const rec = payload.subarray(i + 2);
      const ent = readVarInt(rec, 0);
      if (ent.size < 0 || ent.value < MIN_ENTITY_ID || ent.size + 3 > rec.length) continue;
      let p = ent.size;
      if ((rec[p] & 0x1f) === 0x1f) continue; // a summon
      p += 3;
      for (const at of [p + 2, p]) {
        if (at + 6 > rec.length) continue;
        const code = (rec[at] | (rec[at + 1] << 8) | (rec[at + 2] << 16) | (rec[at + 3] << 24)) >>> 0;
        if (code >= 2_000_000 && code < 3_000_000 && rec[at + 5] === 2) {
          out.push({ t: 'npc', id: ent.value, code });
          break;
        }
      }
    }
    return out;
  }

  /**
   * Player records also travel embedded inside larger packets (seen live: only a fraction
   * of nearby players arrive as standalone frames). Scans for the player opcode and keeps
   * only records that pass the strict name check and carry a valid class code.
   */
  embeddedPlayers(payload: Uint8Array): GameEvent[] {
    const out: GameEvent[] = [];
    if (payload.length < MIN_EMBEDDED_RECORD + 2) return out;
    // starts at 2: a standalone record (offset 0) is already handled by decode()
    for (let i = 2; i + MIN_EMBEDDED_RECORD <= payload.length; i++) {
      if (payload[i] !== this.playerHi || payload[i + 1] !== this.playerLo) continue;
      let ev: GameEvent | null = null;
      try {
        ev = decodePlayerInfo(payload.subarray(i));
      } catch (err) {
        if (!(err instanceof DecodeError)) throw err;
      }
      if (ev && ev.t === 'player' && ev.classCode !== null) out.push(ev);
    }
    return out;
  }

  /** The first event of a packet (most carry one). */
  decode(payload: Uint8Array): GameEvent | null {
    return this.decodeAll(payload)[0] ?? null;
  }

  /** Every event a packet carries: some list several effects or cooldowns. */
  decodeAll(payload: Uint8Array): GameEvent[] {
    if (payload.length < 2) return [];
    const opcode = (payload[0] << 8) | payload[1];
    this.seen.set(opcode, (this.seen.get(opcode) ?? 0) + 1);
    const decoder = this.table.get(opcode);
    if (!decoder) return [];
    try {
      const event = decoder(payload);
      if (event) this.accepted.set(opcode, (this.accepted.get(opcode) ?? 0) + 1);
      return event === null ? [] : Array.isArray(event) ? event : [event];
    } catch (err) {
      if (err instanceof DecodeError) return [];
      throw err;
    }
  }
}
