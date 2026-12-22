import { describe, expect, it } from 'vitest';
import { baseSkill, buffSkill, cooldownFromGaps, EffectTracker } from '../src/core/engine/effects';
import { PacketDecoder } from '../src/core/protocol/decoders';
import { DEFAULT_OPCODES } from '../src/core/protocol/opcodes';

const hex = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text.replace(/\s+/g, ''), 'hex'));
const decoder = (): PacketDecoder => new PacketDecoder(DEFAULT_OPCODES);

describe('buff and cooldown packets (debug capture 2026-11-19)', () => {
  it('decodes an effect put on an entity: target, slot, id, duration and caster', () => {
    // 2A38, target 8784, slot 430, effect 143800101, 15000 ms, start time, caster 8784
    const ev = decoder().decode(hex('2A38 D044 01 13 AE03 25379208 983A0000 00000000 8B30C0F5A1010000 D044 05'));
    expect(ev).toMatchObject({ t: 'buffAdd', target: 8784, slot: 430, id: 143800101, caster: 8784 });
  });

  it('reads -1 as an effect without an end', () => {
    const ev = decoder().decode(hex('2A38 BC46 01 11 01 EB2E0000 FFFFFFFF 8075D52ABB030000 BC46 01'));
    expect(ev).toMatchObject({ t: 'buffAdd', target: 9020, slot: 1, id: 12011, durationMs: null });
  });

  it('decodes effects taken off by slot, one or many', () => {
    expect(decoder().decode(hex('2C38 F6E501 01 00 8420 01'))).toEqual({ t: 'buffEnd', target: 29430, slots: [4100] });
    expect(decoder().decode(hex('2C38 BC46 02 00 08 05 00 10 05'))).toEqual({ t: 'buffEnd', target: 9020, slots: [8, 16] });
  });

  it('decodes a cut cooldown: skill and time left', () => {
    expect(decoder().decode(hex('4738 01 1059C800 A01F'))).toEqual({ t: 'cooldownChange', skill: 13_130_000, leftMs: 4000 });
    expect(decoder().decode(hex('4738 01 1059C800 00'))).toEqual({ t: 'cooldownChange', skill: 13_130_000, leftMs: 0 });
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
    // 3 charges, 30 s each: three quick presses, then one every 30 s
    const presses = at(0, 2, 4, 30, 60, 90);
    // gaps of 2 s (under the 3 s floor) and 26 s, 30 s, 30 s: as one charge the guess would be far too short
    expect(cooldownFromPresses(presses, 1)).toBe(30_000);
    expect(cooldownFromPresses(at(0, 2, 4, 10), 1)).toBe(6000);
    // 4 presses span at least one cooldown: 0..30 = 30 s, 2..60 = 58 s, 4..90 = 86 s -> second shortest of 3 = 58 s
    expect(cooldownFromPresses(presses, 3)).toBe(58_000);
  });

  it('counts charges down and back up for a skill with charges', async () => {
    const { EffectTracker } = await import('../src/core/engine/effects');
    const t = new EffectTracker({}, (skill) => ({ charges: skill === 13_060_000 ? 3 : 1, cdMs: skill === 13_060_000 ? 20_000 : null }));
    t.cast(13_060_000, 0);
    let cd = t.cooldowns(1000).find((c) => c.skill === 13_060_000);
    expect(cd).toMatchObject({ charges: 2, maxCharges: 3, leftMs: 19_000 });
    t.cast(13_060_000, 2000);
    t.cast(13_060_000, 4000);
    cd = t.cooldowns(5000).find((c) => c.skill === 13_060_000);
    expect(cd).toMatchObject({ charges: 0, leftMs: 15_000 }); // the first one comes back at 20 s
    cd = t.cooldowns(21_000).find((c) => c.skill === 13_060_000);
    expect(cd).toMatchObject({ charges: 1, leftMs: 19_000 }); // the next at 40 s
    expect(t.cooldowns(61_000).find((c) => c.skill === 13_060_000)).toBeUndefined(); // full again
  });
});
