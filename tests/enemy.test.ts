import { describe, expect, it } from 'vitest';
import { Engine } from '../src/core/engine/engine';
import { FoeSkills } from '../src/core/engine/foeSkills';
import { PacketDecoder } from '../src/core/protocol/decoders';
import { DEFAULT_OPCODES } from '../src/core/protocol/opcodes';
import { effectGroup, effectInfo, effectMark, skillMark } from '../src/main/gameData';
import { enemyEffects, enemyWanted } from '../src/renderer/src/components/enemy';
import { tileMark } from '../src/renderer/src/components/marks';
import { DEFAULT_ENEMY, type EnemyEffect, type EnemySnapshot } from '../src/shared/types';

const hex = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text.replace(/\s+/g, ''), 'hex'));
const decoder = (): PacketDecoder => new PacketDecoder(DEFAULT_OPCODES);

// the start of a real player record (debug capture 2026-11-12, name replaced): three effects without an end, the
// "removing" bits of all three in one byte
const PLAYER =
  '4536af3715302000070a6162636465666768696a2200000001020012b37cebc77c4cd7c7c104c24612e6b142413f01f114f114f1050000f1050000000000000000000018f60000a086010000000000a086010001000000a0860100a086010090d0030090d003000118d3cc0126050311450172280bffffffffffffffff8075d52abb030000af370170f0173bc641882bc7008c8c46116661eb260bffffffffffffffff8075d52abb030000af3704e40206c5afa92bc7003a95461178a1f8290bffffffffffffffff8075d52abb030000af37018bf8b0c55ed15dc600d69e460fe1969b06000100000000000000000000000000030000000000000000000000000edad6890c0002';

const T0 = 1_800_000_000_000;
const FOE = 26_962;
const FRIEND = 5_416;
const start = (): Engine => {
  const e = new Engine({ store: { rivals: {}, daily: {} }, fightIdleMs: () => 8000 });
  e.apply({ t: 'self', id: 9020, name: 'Me', server: 1318, classCode: 17, level: 45 }, T0);
  e.apply({ t: 'player', id: FOE, name: 'Foe', classCode: 9, server: 2318, legion: null }, T0);
  e.apply({ t: 'player', id: FRIEND, name: 'Friend', classCode: 7, server: 1318, legion: null }, T0);
  e.apply({ t: 'party', title: null, leaderId: null, members: [{ name: 'Friend', server: 1318, characterId: 2, classCode: 7, level: 45, gearScore: null, combatPower: null, ready: false, slot: 2 }] }, T0);
  return e;
};
const enemy = (e: Engine, at: number): EnemySnapshot | null => e.effectsSnapshot(at).enemy;

describe('opponent packets', () => {
  it('reads the selected target, a cleared one, and one the game dropped', () => {
    expect(decoder().decode(hex('3438 00 0000 D2D201'))).toEqual({ t: 'targetSelect', id: FOE });
    expect(decoder().decode(hex('3438 00 0000 00'))).toEqual({ t: 'targetSelect', id: null });
    expect(decoder().decode(hex('3638 00 E3E902'))).toEqual({ t: 'targetReset', id: 46_307 });
    // refused by the game (result not 0) or not this layout: the selection stays
    expect(decoder().decode(hex('3438 00 173A D2D201'))).toBeNull();
    expect(decoder().decode(hex('3438 00 0000 D2D201 07'))).toBeNull();
  });

  it('reads what is left of a shield, after a hit and in the list of a player who came into view', () => {
    // debug capture 2026-11-14: one shield; and a list of none
    expect(decoder().decode(hex('4636 C57F 01 9922 8004'))).toEqual({ t: 'effectLeft', target: 16_325, list: [{ slot: 4377, left: 512 }] });
    expect(decoder().decode(hex('4636 980C 00'))).toBeNull();
    // the layout of 2026-12-21: caster, slot, effect, left, (damage taken,) then 4 bytes
    expect(decoder().decode(hex('0538 FB5F 0B FB5F EB0A BE265C5A F129 B801 00000000'))).toEqual({ t: 'effectLeft', target: 12_283, list: [{ slot: 1387, left: 5361 }] });
  });

  it('reads HP and the effects a player already has from their record', () => {
    const ev = decoder().decode(hex(PLAYER));
    expect(ev).toMatchObject({ t: 'player', id: 7087, name: 'abcdefghij', state: { hp: 2673, maxHp: 2673 } });
    const effects = ev?.t === 'player' ? (ev.state?.effects ?? []) : [];
    expect(effects).toHaveLength(3);
    expect(effects.every((x) => x.durationMs === null && x.caster === 7087)).toBe(true);
  });

  it('keeps the player when the state part has another layout', () => {
    const cut = decoder().decode(hex(PLAYER).subarray(0, 60));
    expect(cut).toMatchObject({ t: 'player', id: 7087 });
    expect(cut).not.toHaveProperty('state');
  });
});

describe('opponent in the engine', () => {
  it('shows the selected player with buffs and skills on cooldown, as the game timed them', () => {
    const e = start();
    expect(enemy(e, T0)).toBeNull();
    e.apply({ t: 'targetSelect', id: FOE }, T0);
    e.apply({ t: 'cast', actor: FOE, skill: 13_390_040, kind: 0, cdMs: 50_600 }, T0 + 1000);
    e.apply({ t: 'cast', actor: FOE, skill: 13_390_047, kind: 0, cdMs: 0 }, T0 + 1100); // a follow-up hit, not a press
    e.apply({ t: 'buffAdd', target: FOE, slot: 3, id: 133_900_011, durationMs: 5000, caster: FOE, expiresAt: null }, T0 + 1000);
    const now = T0 + 2000;
    expect(enemy(e, now)).toMatchObject({ source: 'selected', foe: false, card: { name: 'Foe' }, effects: [{ id: 133_900_011, leftMs: 4000, ours: false }] });
    expect(enemy(e, now)?.cooldowns).toEqual([{ skill: 13_390_000, leftMs: 49_600, totalMs: 50_600, name: null, icon: null }]);
    expect(enemy(e, T0 + 60_000)?.cooldowns).toEqual([]);
    // your own cooldown list does not get them
    expect(e.effectsSnapshot(now).cooldowns).toEqual([]);
    e.apply({ t: 'targetReset', id: FOE }, now);
    expect(enemy(e, now)).toBeNull();
  });

  it('follows the player you fight while nobody, a monster or a friend is selected', () => {
    const e = start();
    e.apply({ t: 'damage', actor: FOE, target: 9020, amount: 500, crit: false, back: false, dot: false, skill: 13_060_000 }, T0);
    e.apply({ t: 'targetSelect', id: FRIEND }, T0);
    expect(enemy(e, T0 + 1000)).toMatchObject({ source: 'fight', foe: true, card: { name: 'Foe' } });
    expect(enemy(e, T0 + 20_000)).toBeNull();
  });

  it('times effects from a player record by the server clock and marks what your side put there', () => {
    const e = start();
    e.apply({ t: 'heartbeat', clock: T0 + 5000 }, T0); // the server runs 5 s ahead
    const state = {
      hp: 14_000,
      maxHp: 23_000,
      effects: [
        { slot: 1, id: 174_400_101, durationMs: 300_000, caster: FOE, expiresAt: T0 + 5000 + 60_000 },
        { slot: 2, id: 999, durationMs: 10_000, caster: FRIEND, expiresAt: T0 + 5000 + 4000 },
        { slot: 3, id: 998, durationMs: 10_000, caster: FOE, expiresAt: T0 + 4000 }, // already over
        { slot: 4, id: 997, durationMs: null, caster: FOE, expiresAt: null },
      ],
    };
    e.apply({ t: 'player', id: FOE, name: 'Foe', classCode: 9, server: 2318, legion: null, state }, T0);
    e.apply({ t: 'targetSelect', id: FOE }, T0);
    const foe = enemy(e, T0);
    expect(foe).toMatchObject({ hpCur: 14_000, hpMax: 23_000 });
    const byId = new Map(foe?.effects.map((b) => [b.id, b]));
    expect([...byId.keys()].sort()).toEqual([174_400_101, 997, 999].sort());
    expect(byId.get(174_400_101)).toMatchObject({ leftMs: 60_000, durationMs: 300_000, ours: false });
    expect(byId.get(999)).toMatchObject({ leftMs: 4000, ours: true });
    expect(byId.get(997)?.leftMs).toBeNull();
  });

  it('follows what is left of a shield', () => {
    const e = start();
    const shield = (slot: number) => ({ t: 'buffAdd', target: FOE, slot, id: 151_600_401, durationMs: 8000, caster: FOE, expiresAt: null }) as const;
    e.apply({ t: 'targetSelect', id: FOE }, T0);
    e.apply(shield(7), T0);
    expect(enemy(e, T0)?.effects[0].amount).toBeUndefined();
    e.apply({ t: 'effectLeft', target: FOE, list: [{ slot: 7, left: 8703 }, { slot: 99, left: 1 }] }, T0 + 100);
    expect(enemy(e, T0 + 200)?.effects).toMatchObject([{ id: 151_600_401, amount: 8703 }]);
    e.apply({ t: 'effectLeft', target: FOE, list: [{ slot: 7, left: 5545 }] }, T0 + 300);
    e.apply(shield(8), T0 + 400);
    e.apply({ t: 'effectLeft', target: FOE, list: [{ slot: 8, left: 1000 }] }, T0 + 400);
    expect(enemy(e, T0 + 500)?.effects).toMatchObject([{ stacks: 2, amount: 6545 }]);
  });

  it('forgets everything on a zone change', () => {
    const e = start();
    e.apply({ t: 'targetSelect', id: FOE }, T0);
    e.apply({ t: 'cast', actor: FOE, skill: 13_390_040, kind: 0, cdMs: 50_600 }, T0);
    e.apply({ t: 'zone' }, T0 + 100);
    e.apply({ t: 'player', id: FOE, name: 'Other', classCode: 9, server: 2318, legion: null }, T0 + 200);
    e.apply({ t: 'targetSelect', id: FOE }, T0 + 300);
    expect(enemy(e, T0 + 400)?.cooldowns).toEqual([]);
  });
});

describe('skills of other players', () => {
  it('counts a press sent twice once and keeps charges as the game gave them', () => {
    const f = new FoeSkills();
    f.press(1, 14_220_040, 0, { charges: 1, nextMs: 20_000 });
    f.press(1, 14_220_040, 40, { charges: 1, nextMs: 20_000 });
    f.press(1, 2_100_010, 50, { cdMs: 9000 }); // not a class skill
    expect(f.uses(1, 100, 5000)).toHaveLength(1);
    expect(f.cooldowns(1, 1040)).toEqual([{ skill: 14_220_000, leftMs: 19_000, totalMs: 20_000, charges: 1 }]);
    expect(f.cooldowns(1, 21_000)).toEqual([]);
  });
});

describe('opponent window', () => {
  const fx = (id: number, group: EnemyEffect['group'], leftMs: number | null, more: Partial<EnemyEffect> = {}): EnemyEffect => ({
    id, key: id, skill: null, name: null, icon: null, kind: group === 'debuff' || group === 'control' ? 'debuff' : 'buff', leftMs, durationMs: leftMs, mine: false, ours: false, stacks: 1, group, mark: null, ...more,
  });

  it('puts immunity and control first and leaves out food and endless effects unless asked', () => {
    const list = [fx(1, 'buff', 9000), fx(2, 'immune', 9500), fx(3, 'item', 60_000), fx(4, 'buff', null), fx(5, 'debuff', 1000), fx(6, 'control', 2000), fx(7, 'aura', 1200)];
    const shown = enemyEffects(list, DEFAULT_ENEMY);
    expect(shown.own.map((b) => b.id)).toEqual([2, 1]);
    expect(shown.against.map((b) => b.id)).toEqual([6, 5]);
    const all = enemyEffects(list, { ...DEFAULT_ENEMY, showItems: true, showPermanent: true, hiddenBuffs: [1] });
    expect(all.own.map((b) => b.id)).toEqual([2, 4, 3, 7]);
  });

  it('limits whom it shows as set', () => {
    const foe: EnemySnapshot = {
      card: { name: 'Foe', server: null, faction: 'elyos', className: null, level: null, legion: null, gearScore: null, combatPower: null, itemLevel: null, abyssRank: null, abyssPoints: null, lookup: 'idle' },
      source: 'selected', foe: false, hpCur: null, hpMax: null, effects: [], cooldowns: [], uses: [],
    };
    expect(enemyWanted(foe, DEFAULT_ENEMY, 'elyos')).toBe(true);
    expect(enemyWanted(foe, { ...DEFAULT_ENEMY, onlyFoes: true }, 'elyos')).toBe(false);
    expect(enemyWanted(foe, { ...DEFAULT_ENEMY, onlyFoes: true }, 'asmodian')).toBe(true);
    expect(enemyWanted({ ...foe, foe: true }, { ...DEFAULT_ENEMY, onlyFoes: true }, 'elyos')).toBe(true);
    expect(enemyWanted({ ...foe, source: 'fight' }, { ...DEFAULT_ENEMY, who: 'selected' }, 'elyos')).toBe(false);
  });

  it('puts shields and invulnerability first and never leaves them out', () => {
    const list = [
      fx(1, 'buff', 9000, { mark: 'attack' }),
      fx(2, 'item', 60_000, { mark: 'shield' }),
      fx(3, 'buff', null, { mark: 'evade' }),
      fx(4, 'immune', 9500, { mark: 'invincible' }),
      fx(5, 'buff', null, { mark: 'evade', kind: 'passive' }),
      fx(6, 'buff', 100, {}),
    ];
    const ids = (cfg: Partial<typeof DEFAULT_ENEMY>): number[] => enemyEffects(list, { ...DEFAULT_ENEMY, ...cfg }).own.map((b) => b.id);
    expect(ids({})).toEqual([4, 2, 3, 6, 1]);
    expect(ids({ onlyMarked: true })).toEqual([4, 2, 3, 1]);
    expect(ids({ onlyMarked: true, marksOff: ['attack', 'shield'] })).toEqual([4, 3]);
    // without marks the list is what it was before them
    expect(ids({ markStyle: 'off' })).toEqual([4, 6, 1]);
  });

  it('draws a mark as set', () => {
    expect(tileMark(DEFAULT_ENEMY, 'shield')).toMatchObject({ frame: true, badge: true, replace: false });
    expect(tileMark({ ...DEFAULT_ENEMY, markStyle: 'color', markColors: { shield: '#123456' } }, 'shield')).toMatchObject({ color: '#123456', frame: true, badge: false });
    expect(tileMark({ ...DEFAULT_ENEMY, markStyle: 'replace' }, 'shield')).toMatchObject({ replace: true });
    expect(tileMark({ ...DEFAULT_ENEMY, marksOff: ['shield'] }, 'shield')).toBeNull();
    expect(tileMark(DEFAULT_ENEMY, null)).toBeNull();
  });

  it('knows what an effect does', () => {
    expect(effectMark(151_600_401, 'buff')).toBe('shield'); // Steel Barrier
    expect(effectMark(114_100_001, 'buff')).toBeNull(); // Wave Armor without the part that absorbs damage...
    expect(effectMark(114_100_101, 'buff')).toBe('shield'); // ...and with it
    expect(effectMark(172_700_001, 'immune')).toBe('invincible'); // Salvation
    expect(effectMark(184_400_001, 'buff')).toBe('invincible'); // Barrier Spell: HP stops falling
    expect(effectMark(133_700_001, 'buff')).toBe('ccImmune'); // Evasion Contract
    expect(effectMark(133_900_001, 'buff')).toBe('attack'); // Swift Contract
    expect(effectMark(12_000_001, 'control')).toBe('control');
    expect(effectMark(151_600_401, 'debuff')).toBeNull();
    expect(effectMark(1, 'buff')).toBeNull();
    expect(skillMark(15_160_040)).toBe('shield');
    expect(skillMark(13_130_000)).toBeNull();
  });

  it('groups effects, and does not name a short id after a stranger', () => {
    expect(effectGroup(12_000_001, 'debuff', false)).toBe('control');
    expect(effectGroup(173_900_431, 'buff', false)).toBe('immune');
    expect(effectGroup(174_100_411, 'buff', false)).toBe('aura');
    expect(effectGroup(20_111_011, 'buff', false)).toBe('item');
    expect(effectGroup(5, null, true)).toBe('debuff');
    expect(effectGroup(5, null, false)).toBe('buff');
    expect(effectInfo(10_002, null).name).toBeNull(); // was "Stun", the name of effect 100
  });
});
