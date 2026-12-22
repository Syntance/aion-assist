import { describe, expect, it } from 'vitest';
import { DEFAULT_CAST_LOG, DEFAULT_SETTINGS, panelPatchSchema, settingsSchema } from '../src/shared/types';
import { visibleCasts, type CastEntry } from '../src/renderer/src/components/castLog';

const cast = (id: number, skill: number, agoMs: number): CastEntry => ({ id, skill, name: null, icon: null, agoMs });

describe('used skills floater', () => {
  const casts = [cast(1, 13_060_001, 6000), cast(2, 13_350_000, 3000), cast(3, 13_100_002, 1000), cast(4, 10_000_000, 500)];

  it('keeps the ones still in time, newest first, at most maxShown', () => {
    expect(visibleCasts(casts, DEFAULT_CAST_LOG, () => true).map((c) => c.id)).toEqual([4, 3, 2]);
    expect(visibleCasts(casts, { ...DEFAULT_CAST_LOG, maxShown: 2, newestFirst: false }, () => true).map((c) => c.id)).toEqual([3, 4]);
  });

  it('shows only the picked skills (by base id) and can skip skills without a cooldown', () => {
    expect(visibleCasts(casts, { ...DEFAULT_CAST_LOG, skillIds: [13_100_000], showSec: 10 }, () => true).map((c) => c.id)).toEqual([3]);
    expect(visibleCasts(casts, { ...DEFAULT_CAST_LOG, onlyWithCooldown: true }, (s) => s === 13_350_000).map((c) => c.id)).toEqual([2]);
  });
});

describe('only in combat, per window', () => {
  it('is off by default and can be sent as a panel patch', () => {
    // a window saved before the option: it reads as off
    const { onlyInCombat: _drop, ...old } = DEFAULT_SETTINGS.panels.stagger;
    void _drop;
    const s = settingsSchema.parse({ ...DEFAULT_SETTINGS, panels: { ...DEFAULT_SETTINGS.panels, stagger: old } });
    expect(s.panels.stagger.onlyInCombat).toBe(false);
    expect(panelPatchSchema.safeParse({ id: 'stagger', layout: { onlyInCombat: true } }).success).toBe(true);
  });
});
