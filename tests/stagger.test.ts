import { describe, expect, it } from 'vitest';
import { nextStagger, staggerView, staggerWindowMs, type StaggerState } from '../src/core/engine/engine';

const feed = (frames: [number, { max: number; rest: number; broken: boolean }][]): StaggerState => {
  let st: StaggerState | undefined;
  for (const [t, ev] of frames) st = nextStagger(st, ev, t);
  if (!st) throw new Error('no frames');
  return st;
};

describe('stagger gauge', () => {
  it('shows what is missing, the total and the time to break at the current pace', () => {
    // 100 points a second off a 1800 gauge
    const st = feed([
      [0, { max: 1800, rest: 1000, broken: false }],
      [2000, { max: 1800, rest: 800, broken: false }],
    ]);
    const v = staggerView(st, null, 2000);
    expect(v).toMatchObject({ broken: false, max: 1800, rest: 800, windowLeftMs: null });
    expect(v.etaSec).toBeCloseTo(8, 5);
  });

  it('gives no estimate while nobody hits it, and a longer one when the damage pauses', () => {
    const one = feed([[0, { max: 1800, rest: 1000, broken: false }]]);
    expect(staggerView(one, null, 0).etaSec).toBeNull();
    const st = feed([
      [0, { max: 1800, rest: 1000, broken: false }],
      [2000, { max: 1800, rest: 800, broken: false }],
    ]);
    expect(staggerView(st, null, 4000).etaSec).toBeCloseTo(16, 5);
  });

  it('counts the stagger window down after the break and keeps the total', () => {
    const st = feed([
      [0, { max: 1800, rest: 8, broken: false }],
      [500, { max: 0, rest: 0, broken: true }],
    ]);
    const v = staggerView(st, null, 2500);
    expect(v).toMatchObject({ broken: true, max: 1800, rest: 0, windowMs: 5000, windowLeftMs: 3000 });
    // a full gauge after the break starts over
    const again = nextStagger(st, { max: 1800, rest: 1800, broken: false }, 6000);
    expect(staggerView(again, null, 6000)).toMatchObject({ broken: false, rest: 1800, etaSec: null });
  });

  it('knows the bosses that stay staggered longer', () => {
    expect(staggerWindowMs(2_090_719)).toBe(10_000);
    expect(staggerWindowMs(2_320_171)).toBe(8000);
    expect(staggerWindowMs(123)).toBe(5000);
    expect(staggerWindowMs(null)).toBe(5000);
  });
});
