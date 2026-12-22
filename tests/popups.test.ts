import { describe, expect, it } from 'vitest';
import { DEFAULT_POPUPS, DEFAULT_SETTINGS, type BuffView, type OverlaySnapshot } from '../src/shared/types';
import { emptyPopupState, popupEvents } from '../src/renderer/src/components/popups';

const buff = (id: number, durationMs: number | null, key = id): BuffView => ({
  id,
  key,
  skill: 10_000_000,
  name: `B${id}`,
  icon: null,
  kind: 'buff',
  leftMs: durationMs,
  durationMs,
  mine: true,
  stacks: 1,
});

const snap = (self: BuffView[], cooldowns: number[] = []): OverlaySnapshot =>
  ({
    settings: DEFAULT_SETTINGS,
    effects: {
      self,
      party: [],
      target: [],
      cooldowns: cooldowns.map((skill) => ({ skill, name: `S${skill}`, icon: null, leftMs: 1000, totalMs: 10_000 })),
      known: cooldowns.map((skill) => ({ skill, name: `S${skill}`, icon: null, cooldownMs: 10_000 })),
    },
  }) as unknown as OverlaySnapshot;

describe('buff pop-ups', () => {
  it('raises nothing for what is already running, then one per new buff long enough', () => {
    let st = popupEvents(emptyPopupState(), snap([buff(1, 9000)]), DEFAULT_POPUPS);
    expect(st.fresh).toEqual([]);
    st = popupEvents(st.next, snap([buff(1, 9000), buff(2, 7000), buff(3, 2000), buff(4, null)]), DEFAULT_POPUPS);
    expect(st.fresh.map((p) => p.name)).toEqual(['B2']);
    expect(st.fresh[0]).toMatchObject({ kind: 'buff', durationMs: 7000 });
  });

  it('keeps to the picked buffs and tells when a skill is ready', () => {
    const cfg = { ...DEFAULT_POPUPS, buffIds: [30], cooldownReady: true };
    let st = popupEvents(emptyPopupState(), snap([], [15_280_000]), cfg);
    st = popupEvents(st.next, snap([buff(2, 7000), buff(3, 2000, 30)]), cfg);
    // the Bittercold Wind cooldown ended, so it is ready again
    expect(st.fresh.map((p) => `${p.kind}:${p.name}`)).toEqual(['buff:B3', 'ready:#15280000']);
  });
});
