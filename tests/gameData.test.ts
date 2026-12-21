import { describe, expect, it } from 'vitest';
import { effectInfo, skillInfo } from '../src/main/gameData';
import { buffSkill } from '../src/core/engine/effects';
import { iconUrl } from '../src/shared/types';

describe('game data: names and icons of skills and effects', () => {
  it('names a skill by any variant id, with its icon', () => {
    expect(skillInfo(15_280_453)).toMatchObject({ name: 'Bittercold Wind', icon: 'SO_SKILL_025' });
    expect(iconUrl('SO_SKILL_025')).toBe('https://assets.playnccdn.com/static-aion2-gamedata/resources/ICON_SO_SKILL_025.png');
  });

  it('names effects by their own id, a shorter id of the family, or the skill they come from', () => {
    expect(effectInfo(120_900_001, buffSkill(120_900_001)).name).toBe('Executor');
    expect(effectInfo(122_400_301, buffSkill(122_400_301)).name).toBe('Judgment');
    expect(effectInfo(152_800_011, buffSkill(152_800_011))).toMatchObject({ name: 'Bittercold Wind', icon: 'SO_SKILL_025' });
  });

  it('knows debuffs from buffs', () => {
    expect(effectInfo(10_000_002, null)).toMatchObject({ kind: 'debuff', icon: 'Cond_Groggy' });
  });

  it('gives nothing for unknown ids', () => {
    expect(effectInfo(7, null)).toEqual({ name: null, icon: null, kind: null });
    expect(skillInfo(99_990_000).name).toBeNull();
  });
});
