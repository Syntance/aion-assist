import { describe, expect, it } from 'vitest';
import { dpsSeconds } from '../src/shared/dps';

describe('ways of timing DPS', () => {
  // a 60 s fight; he joined at 10 s and last hit at 40 s
  it('own: from his first hit, to now while live and to his last hit once over', () => {
    expect(dpsSeconds(60_000, 10_000, 40_000, { ended: false, mode: 'own' })).toBe(50);
    expect(dpsSeconds(60_000, 10_000, 40_000, { ended: true, mode: 'own' })).toBe(30);
  });

  it('firstLast: from his first to his last hit, also while the fight is on', () => {
    expect(dpsSeconds(60_000, 10_000, 40_000, { ended: false, mode: 'firstLast' })).toBe(30);
    expect(dpsSeconds(60_000, 10_000, 40_000, { ended: true, mode: 'firstLast' })).toBe(30);
  });

  it('fight: the whole fight for everyone', () => {
    expect(dpsSeconds(60_000, 10_000, 40_000, { ended: true, mode: 'fight' })).toBe(60);
  });

  it('keeps the 3 s floor, and older saves without hit times use the whole fight', () => {
    expect(dpsSeconds(60_000, 30_000, 30_500, { mode: 'firstLast' })).toBe(3);
    expect(dpsSeconds(60_000, undefined, undefined, { mode: 'firstLast' })).toBe(60);
    // the default is the old behaviour of a finished fight
    expect(dpsSeconds(60_000, 10_000, 40_000)).toBe(30);
  });
});
