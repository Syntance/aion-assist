import { describe, expect, it } from 'vitest';
import { DEFAULT_CLASS_OVERLAY, type BuffView, type CooldownView } from '../src/shared/types';
import { classDefaults, classOverlayCfg, cleanseTargets, isEnhanced, mainBuff, mainKeyOf, skillStates } from '../src/renderer/src/components/classOverlay';
import { DEFAULT_SETTINGS } from '../src/shared/types';

const buff = (id: number, key: number, stacks: number): BuffView => ({
  id,
  key,
  skill: 13_000_000,
  name: 'Bloodlust',
  icon: null,
  kind: 'buff',
  leftMs: 7000,
  durationMs: 12_000,
  mine: true,
  stacks,
});

describe('class overlay', () => {
  it('lists who has a debuff the Cleric can cleanse, you first', () => {
    const poison = { ...buff(100000031, 100000031, 1), name: 'Poison', kind: 'debuff' as const };
    const other = { ...buff(55, 55, 1), kind: 'debuff' as const };
    const effects = {
      self: [poison],
      party: [
        { name: 'Ann', className: null, buffs: [other] },
        { name: 'Bo', className: null, buffs: [poison, other] },
      ],
      partyHp: [],
      enemy: null,
      casts: [],
      target: [],
      cooldowns: [],
      known: [],
    };
    const out = cleanseTargets({ effects, self: null }, null);
    expect(out.map((t) => [t.name, t.debuffs.map((d) => d.name)])).toEqual([
      ['Ty', ['Poison']],
      ['Bo', ['Poison']],
    ]);
    expect(classDefaults('cleric').party.cleanse).toBe(true);
    expect(classDefaults('chanter').party.cleanse).toBe(false);
  });

  it('counts the Templar preparation copies, with or without Power of Judgment', () => {
    const cfg = classDefaults('templar');
    const prep = { ...buff(122400501, 122400501, 1), skill: 12240000 };
    expect(mainBuff([prep], cfg, 'templar')).toMatchObject({ stacks: 1, leftMs: null });
    expect(mainBuff([prep, prep], cfg, 'templar')?.stacks).toBe(2);
    expect(mainBuff([prep, { ...buff(122400502, 122400502, 1), skill: 12240000 }], cfg, 'templar')).toMatchObject({ stacks: 1, leftMs: 7000 });
    expect(mainBuff([], cfg, 'templar')).toBeNull();
  });

  it('switches the main display and spots the enhanced Spirit\'s Descent', () => {
    const cfg = classDefaults('sorcerer');
    expect(mainKeyOf('sorcerer', { ...cfg, mainDisplay: 'alt' })).toBe(15060000);
    // Hellfire is found by the skill its buff comes from
    expect(mainBuff([{ ...buff(150600002, 150600002, 1), skill: 15060000 }], { ...cfg, mainDisplay: 'alt' }, 'sorcerer')).not.toBeNull();
    expect(mainKeyOf('spiritmaster', { ...classDefaults('spiritmaster'), mainDisplay: 'summons' })).toBeNull();
    const enhanced = mainBuff([buff(167300012, 167300012, 1)], classDefaults('spiritmaster'), 'spiritmaster');
    expect(isEnhanced(enhanced, 'spiritmaster')).toBe(true);
  });

  it('gives an older save the current class buff but keeps its other choices', () => {
    const old = { ...DEFAULT_CLASS_OVERLAY, enabled: true, mainKey: 42, secondKey: 7, size: 80, skills: [11100000] };
    const snap = { settings: { ...DEFAULT_SETTINGS, classOverlays: { gladiator: old } } };
    expect(classOverlayCfg(snap, 'gladiator')).toMatchObject({ enabled: true, mainKey: 111000071, secondKey: null, size: 80, skills: [11100000] });
    const fresh = { settings: { ...DEFAULT_SETTINGS, classOverlays: { gladiator: { ...classDefaults('gladiator'), mainKey: 42 } } } };
    expect(classOverlayCfg(fresh, 'gladiator').mainKey).toBe(42);
  });

  it('finds the main buff by its game-data key', () => {
    const cfg = { ...DEFAULT_CLASS_OVERLAY, mainKey: 1_330_000 };
    expect(mainBuff([buff(5, 99, 1), buff(6, 1_330_000, 2)], cfg)?.stacks).toBe(2);
    expect(mainBuff([buff(5, 99, 1)], cfg)).toBeNull();
    expect(mainBuff([buff(6, 1_330_000, 2)], DEFAULT_CLASS_OVERLAY)).toBeNull();
  });

  it('keeps the skill order and marks the ones not cooling down as ready', () => {
    const cds: CooldownView[] = [{ skill: 13_310_003, name: 'Ambush', icon: null, leftMs: 4000, totalMs: 12_000 }];
    const out = skillStates(cds, { ...DEFAULT_CLASS_OVERLAY, skills: [13_390_000, 13_310_000] });
    expect(out.map((s) => [s.skill, s.cd?.leftMs ?? null])).toEqual([
      [13_390_000, null],
      [13_310_000, 4000],
    ]);
  });
});
