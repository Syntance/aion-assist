import { describe, expect, it } from 'vitest';
import { DEFAULT_POPUPS } from '../src/shared/types';
import { cdStep, emptyCdState, type CdInput, type CdState } from '../src/renderer/src/components/cdPopups';

const AMBUSH = 13_060_000;
const input = (cooling: [number, number][]): CdInput => ({
  cooling: new Map(cooling),
  info: () => ({ name: 'Ambush', icon: null }),
  wanted: () => true,
});
const cfg = { ...DEFAULT_POPUPS, cooldownReady: true };

describe('cooldown pop-ups', () => {
  it('shows ready when the cooldown ends, turns into a tick when used and leaves after the set time', () => {
    let st: CdState = cdStep(emptyCdState(), input([[AMBUSH, 5000]]), cfg, 0).next;
    const ready = cdStep(st, input([]), cfg, 5000);
    expect(ready.becameReady.map((p) => p.phase)).toEqual(['ready']);
    st = ready.next;
    // still ready a while later (until used)
    st = cdStep(st, input([]), cfg, 8000).next;
    expect(st.popups.map((p) => p.phase)).toEqual(['ready']);
    // used: the cooldown runs again
    st = cdStep(st, input([[AMBUSH, 12_000]]), cfg, 9000).next;
    expect(st.popups.map((p) => p.phase)).toEqual(['used']);
    expect(cdStep(st, input([[AMBUSH, 11_700]]), cfg, 9300).next.popups).toHaveLength(1);
    expect(cdStep(st, input([[AMBUSH, 11_400]]), cfg, 9600).next.popups).toHaveLength(0);
  });

  it('with a lead time shows up early, counts down and then says ready', () => {
    const lead = { ...cfg, skillLead: { [String(AMBUSH)]: 3 } };
    let st = cdStep(emptyCdState(), input([[AMBUSH, 8000]]), lead, 0).next;
    expect(st.popups).toHaveLength(0);
    st = cdStep(st, input([[AMBUSH, 2500]]), lead, 5500).next;
    expect(st.popups[0]).toMatchObject({ phase: 'countdown', readyAt: 8000 });
    const done = cdStep(st, input([]), lead, 8000);
    expect(done.becameReady).toHaveLength(1);
    expect(done.next.popups[0]?.phase).toBe('ready');
  });

  it('leaves an unused ready pop-up after the set time, or never when that is 0', () => {
    let st = cdStep(emptyCdState(), input([[AMBUSH, 1000]]), cfg, 0).next;
    st = cdStep(st, input([]), cfg, 1000).next;
    expect(cdStep(st, input([]), { ...cfg, readyMaxSec: 5 }, 6000).next.popups).toHaveLength(0);
    expect(cdStep(st, input([]), { ...cfg, readyMaxSec: 0 }, 600_000).next.popups).toHaveLength(1);
  });
});
