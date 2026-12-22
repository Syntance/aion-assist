import { describe, expect, it } from 'vitest';
import { baseSkill, buffSkill, cooldownFromGaps, EffectTracker } from '../src/core/engine/effects';
import { PacketDecoder } from '../src/core/protocol/decoders';
import { DEFAULT_OPCODES } from '../src/core/protocol/opcodes';

const hex = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text.replace(/\s+/g, ''), 'hex'));
const decoder = (): PacketDecoder => new PacketDecoder(DEFAULT_OPCODES);

describe('buff and cooldown packets (debug capture 2026-11-19)', () => {
  it('decodes an effect put on an entity: target, slot, id, duration, server end and caster', () => {
    // debug capture 2026-12-21: Savage Fang on you (11155), slot 2574, 10 s, caster you, level 1, source skill, not removing, 12 more bytes
    const ev = decoder().decode(hex('2A38 9357 01 13 8E14 E7223508 1027000000000000 925EAA9AA2010000 9357 01 286FC700 00 BBFD3C4747391F4700D29046'));
    expect(ev).toEqual({ t: 'buffAdd', target: 11_155, slot: 2574, id: 137_700_071, durationMs: 10_000, caster: 11_155, expiresAt: 0x01a29aaa5e92 });
  });

  it('reads every effect of a packet, and one marked removing as ended', () => {
    const one = '13 8E14 E7223508 1027000000000000 925EAA9AA2010000 9357 01 286FC700 00 BBFD3C4747391F4700D29046';
    const gone = '13 9014 E7223508 1027000000000000 925EAA9AA2010000 9357 01 286FC700 01 BBFD3C4747391F4700D29046';
    const evs = decoder().decodeAll(hex(`2A38 9357 02 ${one} ${gone}`));
    expect(evs.map((e) => e.t)).toEqual(['buffAdd', 'buffEnd']);
    expect(evs[1]).toEqual({ t: 'buffEnd', target: 11_155, slots: [2576] });
  });

  it('reads -1 as an effect without an end', () => {
    const ev = decoder().decode(hex('2A38 BC46 01 11 01 EB2E0000 FFFFFFFFFFFFFFFF 0000000000000000 BC46 01 00 000000000000000000000000'));
    expect(ev).toMatchObject({ t: 'buffAdd', target: 9020, slot: 1, id: 12011, durationMs: null });
  });

  it('decodes effects taken off by slot, one or many', () => {
    expect(decoder().decode(hex('2C38 F6E501 01 00 8420 01'))).toEqual({ t: 'buffEnd', target: 29430, slots: [4100] });
    expect(decoder().decode(hex('2C38 BC46 02 00 08 05 00 10 05'))).toEqual({ t: 'buffEnd', target: 9020, slots: [8, 16] });
    // with the optional fields (debug capture 2026-12-21): both slots, not just the first
    expect(decoder().decode(hex('2C38 9357 02 07 9C14 0B 9357 3E62C800 22D6424E 07 9414 0B 9357 3E62C800 22D6424E'))).toEqual({ t: 'buffEnd', target: 11_155, slots: [2588, 2580] });
  });

  it('decodes a cut cooldown: skill and time left', () => {
    expect(decoder().decode(hex('4738 01 1059C800 A01F'))).toEqual({ t: 'cooldownChange', skill: 13_130_000, leftMs: 4000 });
    expect(decoder().decode(hex('4738 01 1059C800 00'))).toEqual({ t: 'cooldownChange', skill: 13_130_000, leftMs: 0 });
    // several in one packet
    expect(decoder().decodeAll(hex('4738 02 1059C800 A01F 1059C800 00'))).toHaveLength(2);
  });
});

describe('effect tracker', () => {
  it('names effects by the skill they come from', () => {
    expect(buffSkill(140_500_002)).toBe(14_050_000);
    expect(buffSkill(19_102_702)).toBe(19_100_000);
    expect(buffSkill(51_201)).toBeNull();
    expect(baseSkill(13_131_234)).toBe(13_130_000);
  });

  it('keeps buffs until removed or past their time', () => {
    const t = new EffectTracker();
    t.add(1, 10, 500, 5000, 1, 0);
    t.add(1, 11, 600, null, 1, 0);
    expect(t.on(1, 1000).map((b) => b.id).sort()).toEqual([500, 600]);
    t.remove(1, [11]);
    expect(t.on(1, 1000).map((b) => b.id)).toEqual([500]);
    // the end packet was lost: gone shortly after its time
    expect(t.on(1, 7000)).toEqual([]);
  });

  it('learns a cooldown from the shortest gap between casts and times the next one', () => {
    const t = new EffectTracker();
    t.cast(13_130_000, 0);
    expect(t.cooldowns(100)).toEqual([]); // nothing learned yet
    t.cast(13_130_000, 12_000);
    t.cast(13_130_000, 20_000); // shorter gap wins
    expect(t.learned['13130000']).toBe(8000);
    expect(t.cooldowns(21_000)).toEqual([{ skill: 13_130_000, leftMs: 7000, totalMs: 8000 }]);
    // the game cut it short
    t.cooldownLeft(13_130_000, 1000, 22_000);
    expect(t.cooldowns(22_500)[0].leftMs).toBe(500);
    t.cooldownLeft(13_130_000, 0, 22_600);
    expect(t.cooldowns(22_700)).toEqual([]);
  });

  it('does not let one reset or a cut cooldown make it too short', () => {
    const t = new EffectTracker();
    const s = 13_060_000;
    t.cast(s, 0);
    t.cast(s, 20_000);
    t.cast(s, 24_000); // a proc reset it: 4 s gap
    expect(t.learned['13060000']).toBe(4000);
    t.cast(s, 46_000); // the next real gap: the 4 s one no longer counts
    expect(t.learned['13060000']).toBe(20_000);
    // the game cut it: the gap through the cut is not learned
    t.cooldownLeft(s, 500, 47_000);
    t.cast(s, 50_000);
    expect(t.learned['13060000']).toBe(20_000);
  });

  it('fixes a too short cooldown saved before once there are three gaps', () => {
    const t = new EffectTracker({ '13060000': 4000 });
    t.cast(13_060_000, 0);
    t.cast(13_060_000, 21_000);
    t.cast(13_060_000, 42_500);
    expect(t.learned['13060000']).toBe(4000);
    t.cast(13_060_000, 63_000);
    expect(t.learned['13060000']).toBe(21_000); // second shortest of 21 s, 21.5 s, 20.5 s
  });

  it('picks the second shortest of the recent gaps', () => {
    expect(cooldownFromGaps([])).toBeNull();
    expect(cooldownFromGaps([9000, 8000])).toBe(8000);
    expect(cooldownFromGaps([20_000, 4000, 21_000])).toBe(20_000);
  });

  it('ignores fillers: gaps under 3 s are no cooldown', () => {
    const t = new EffectTracker();
    t.cast(11_010_000, 0);
    t.cast(11_010_000, 1200);
    expect(t.known()).toEqual([]);
  });
});

describe('NPC and summon spawn record (0x4136)', () => {
  it('reads the 4-byte head the game uses since December 2026, with the summon owner', () => {
    // Sorcerer's Bittercold Wind (debug capture 2026-12-21): `<id> 5f 00 00 00 <gate 0> <code>` ... `07 02 06 <owner>`
    const p = hex(
      '4136AE8C0B5F00000000D6902C00400288BC3C47A3671F4700D29046B0BB9E411C0E01A4C201A4C201281400002814000000000000000000000000000064BC020064000000F04902000100000000000000A086010000000000F00D0C00010101110181969800FFFFFFFFFFFFFFFF8075D52ABB030000AE8C0B010288BC3C47A3671F4700D29046070206FB2F0000A20100000000260508556E69766572736501000200000000000000',
    );
    expect(decoder().decode(p)).toEqual({ t: 'npc', id: 181806, code: 2920662, owner: 12283 });
  });

  it('still reads the old 2-byte head', () => {
    expect(decoder().decode(hex('4136 869701 0D20 00 29BA2C00 0000020000'))).toMatchObject({ t: 'npc', id: 19334, code: 2931241 });
  });
});

describe('skill presses and charges', () => {
  it('tells a press from follow-up hits, clone attacks and passive procs', async () => {
    const { isSkillPress } = await import('../src/core/engine/effects');
    expect(isSkillPress(13_310_040)).toBe(true); // Illusive Clone pressed
    expect(isSkillPress(13_310_047)).toBe(false); // the clone hitting
    expect(isSkillPress(13_352_450)).toBe(true); // Heart Gore
    expect(isSkillPress(13_350_008)).toBe(false);
    expect(isSkillPress(13_000_101)).toBe(false); // second hit of the basic combo
    expect(isSkillPress(13_720_010)).toBe(false); // passive proc
  });

  it('learns the cooldown of one charge from runs of presses', async () => {
    const { cooldownFromPresses } = await import('../src/core/engine/effects');
    const at = (...t: number[]) => t.map((x) => ({ at: x * 1000, cut: false }));
    // 1 charge: the gaps (the 2 s ones are under the floor)
    expect(cooldownFromPresses(at(0, 2, 4, 30, 60, 90), 1)).toBe(30_000);
    // Ambush, 3 charges of 15 s: three quick, then one as each comes back -> 6 presses from 0 to 30 s need 3 back
    expect(cooldownFromPresses(at(0, 1, 2, 15, 30), 3)).toBe(15_000);
    expect(cooldownFromPresses(at(0, 1, 2, 15, 30, 45, 60), 3)).toBe(15_000);
    // never used up: nothing proves a cooldown
    expect(cooldownFromPresses(at(0, 30, 60), 3)).toBeNull();
  });

  it('counts charges down and back up for a skill with charges', async () => {
    const { EffectTracker } = await import('../src/core/engine/effects');
    const t = new EffectTracker({}, (skill) => ({ charges: skill === 13_060_000 ? 3 : 1, cdMs: skill === 13_060_000 ? 15_000 : null }));
    const amb = (now: number) => t.cooldowns(now).find((c) => c.skill === 13_060_000);
    t.cast(13_060_000, 0);
    expect(amb(1000)).toMatchObject({ charges: 2, maxCharges: 3, leftMs: 14_000 });
    t.cast(13_060_000, 2000);
    t.cast(13_060_000, 4000);
    expect(amb(5000)).toMatchObject({ charges: 0, leftMs: 10_000 }); // the first one comes back at 15 s
    expect(amb(16_000)).toMatchObject({ charges: 1, leftMs: 14_000 }); // the next at 30 s
    t.cast(13_060_000, 17_000); // used the one that came back
    expect(amb(18_000)).toMatchObject({ charges: 0, leftMs: 12_000 }); // the refill keeps running
    expect(amb(46_000)).toMatchObject({ charges: 2, leftMs: 14_000 });
    expect(amb(61_000)).toBeUndefined(); // full again
    // a long fight: charges never drift, however many presses
    for (let i = 0; i < 40; i++) t.cast(13_060_000, 100_000 + i * 15_000);
    expect(amb(100_000 + 39 * 15_000 + 1)).toMatchObject({ charges: 2 });
  });

});

describe('cooldowns and charges from the game', () => {
  it('uses the cooldown the game sends with a press', async () => {
    const { EffectTracker } = await import('../src/core/engine/effects');
    const t = new EffectTracker({});
    t.cast(13_310_000, 0, { cdMs: 51_700 }); // Illusive Clone
    expect(t.cooldowns(1000)).toEqual([{ skill: 13_310_000, leftMs: 50_700, totalMs: 51_700 }]);
    t.cast(13_010_000, 0, { cdMs: 0 }); // a filler: nothing to show
    expect(t.cooldowns(1000).map((c) => c.skill)).toEqual([13_310_000]);
  });

  it('follows the charges the game sends (Ambush, 3 of 12.9 s)', async () => {
    const { EffectTracker } = await import('../src/core/engine/effects');
    const t = new EffectTracker({});
    const amb = (now: number) => t.cooldowns(now).find((c) => c.skill === 13_060_000);
    t.cast(13_060_000, 7450, { charges: 2, nextMs: 12_900 });
    expect(amb(8000)).toMatchObject({ charges: 2, maxCharges: 3, leftMs: 12_350 });
    t.chargesChanged(13_060_000, 3, null, 20_350); // full again
    expect(amb(20_400)).toBeUndefined();
    expect(t.known()).toContainEqual({ skill: 13_060_000, cooldownMs: 12_900 }); // still known while full (name, settings)
    t.cast(13_060_000, 26_950, { charges: 2, nextMs: 12_900 });
    t.cast(13_060_000, 32_350, { charges: 1, nextMs: 7500 });
    expect(amb(33_000)).toMatchObject({ charges: 1, leftMs: 6850 });
    t.chargesChanged(13_060_000, 2, 12_900, 39_850);
    expect(amb(40_000)).toMatchObject({ charges: 2, leftMs: 12_750 });
    // the last one used: none left until the next comes back
    t.cast(13_060_000, 41_000, { charges: 1, nextMs: 11_750 });
    t.cast(13_060_000, 42_000, { charges: 0, nextMs: 10_750 });
    expect(amb(43_000)).toMatchObject({ charges: 0, leftMs: 9750 });
  });
});

describe('buff renewals', () => {
  // the server clock runs ahead of ours by E; only differences between its times are used
  const E = 1_766_400_000_000;

  it('a renewal moves the end by as much as the server end moved (Bloodlust at the cap)', async () => {
    const { EffectTracker } = await import('../src/core/engine/effects');
    const t = new EffectTracker({});
    t.add(1, 2580, 130_000_011, 6000, 1, 0, E + 6000);
    t.add(1, 2588, 130_000_011, 6000, 1, 1000, E + 7000);
    t.add(1, 2589, 130_000_011, 6000, 1, 2000, E + 8000);
    // at the cap a new hit renews all three to end 6 s from now (4 s in); the duration field counts from each one's start
    t.refresh(1, 2580, 130_000_011, 10_000, E + 10_000);
    t.refresh(1, 2588, 130_000_011, 9000, E + 10_000);
    t.refresh(1, 2589, 130_000_011, 8000, E + 10_000);
    const on = t.on(1, 4000);
    expect(on).toHaveLength(3);
    expect(on.map((b) => (b.durationMs ?? 0) - (4000 - b.start))).toEqual([6000, 6000, 6000]);
    // a renewal for another effect in that slot changes nothing
    t.refresh(1, 2580, 999, 50_000, E + 60_000);
    expect(t.on(1, 4000).find((b) => b.start === 0)?.durationMs).toBe(10_000);
  });

  it('a renewal that starts it over counts the full time again from now (Savage Fang)', async () => {
    const { EffectTracker } = await import('../src/core/engine/effects');
    const t = new EffectTracker({});
    t.add(1, 2574, 137_700_071, 10_000, 1, 0, E + 10_000);
    t.refresh(1, 2574, 137_700_071, 10_000, E + 16_500);
    const b = t.on(1, 9000)[0];
    expect((b?.durationMs ?? 0) - (9000 - (b?.start ?? 0))).toBe(7500);
  });

  it('without server times the duration counts from the first start', async () => {
    const { EffectTracker } = await import('../src/core/engine/effects');
    const t = new EffectTracker({});
    t.add(1, 5, 130_000_011, 15_000, 1, 0);
    t.refresh(1, 5, 130_000_011, 16_651, null);
    expect(t.on(1, 0)[0]?.durationMs).toBe(16_651);
  });
});

describe('press records', () => {
  it('takes a skill variant as a press when the game gives it a cooldown', async () => {
    const { isPressRecord } = await import('../src/core/engine/effects');
    expect(isPressRecord(13_060_000, {})).toBe(true);
    expect(isPressRecord(13_220_131, { cdMs: 12_900 })).toBe(true);
    expect(isPressRecord(17_150_001, { cdMs: 54_900 })).toBe(true);
    // a follow-up hit: no cooldown, or only a step under 1 s
    expect(isPressRecord(13_310_047, { cdMs: 0 })).toBe(false);
    expect(isPressRecord(17_150_342, { cdMs: 600 })).toBe(false);
    // passives and items never
    expect(isPressRecord(13_720_011, { cdMs: 5000 })).toBe(false);
    expect(isPressRecord(1_802_170, { cdMs: 30_000 })).toBe(false);
  });
});
