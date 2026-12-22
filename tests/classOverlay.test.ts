import { describe, expect, it } from 'vitest';
import { DEFAULT_CLASS_OVERLAY, type BuffView, type CooldownView } from '../src/shared/types';
import { mainBuff, skillStates } from '../src/renderer/src/components/classOverlay';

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
