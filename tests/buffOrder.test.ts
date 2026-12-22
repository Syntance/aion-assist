import { describe, expect, it } from 'vitest';
import { DEFAULT_EFFECTS_UI, type BuffView } from '../src/shared/types';
import { arrangeBuffs } from '../src/renderer/src/components/effects';

const buff = (id: number, leftMs: number | null, key = id, skill: number | null = 10_000_000): BuffView => ({
  id,
  key,
  skill,
  name: `B${id}`,
  icon: null,
  kind: 'buff',
  leftMs,
  durationMs: leftMs,
  mine: true,
  stacks: 1,
});

describe('buff order', () => {
  const list = [buff(1, 3000), buff(2, 9000, 20), buff(3, 5000), buff(4, 1000)];

  it('puts the picked buffs first, in the order the user set', () => {
    const out = arrangeBuffs(list, { ...DEFAULT_EFFECTS_UI, pinned: [3, 20] }, false);
    expect(out.map((b) => b.id)).toEqual([3, 2, 4, 1]);
    const swapped = arrangeBuffs(list, { ...DEFAULT_EFFECTS_UI, pinned: [20, 3] }, false);
    expect(swapped.map((b) => b.id)).toEqual([2, 3, 4, 1]);
  });

  it('can leave out scroll and food buffs and keep only the tracked ones', () => {
    const food = buff(5, 60_000, 5, null);
    expect(arrangeBuffs([...list, food], { ...DEFAULT_EFFECTS_UI, showScrolls: false }, false).some((b) => b.id === 5)).toBe(false);
    expect(arrangeBuffs(list, DEFAULT_EFFECTS_UI, false, [1, 20]).map((b) => b.id)).toEqual([1, 2]);
  });
});
