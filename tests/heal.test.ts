import { describe, expect, it } from 'vitest';
import { buildDetail, Engine, type EngineStore } from '@core/engine/engine';
import type { GameEvent } from '@core/protocol/events';
import { healBadges, type HealPrefs } from '@shared/heal';
import type { EncounterRecord } from '@shared/types';

const SELF = 1001;
const ALLY = 1002;
const MOB = 50_001;
const T0 = new Date(2026, 10, 12, 20, 0, 0).getTime();

const hit = (actor: number, target: number, amount: number, dot = false): GameEvent => ({ t: 'damage', actor, target, skill: 1, amount, crit: false, back: false, dot });

function setup(saved: EncounterRecord[] = []) {
  const store: EngineStore = { rivals: {}, daily: {} };
  const engine = new Engine({ store, fightIdleMs: () => 8000, onEncounter: (rec) => saved.push(rec) });
  const intro: GameEvent[] = [
    { t: 'self', id: SELF, name: 'SilentDeath', server: 1301, classCode: 17, level: 45 },
    { t: 'player', id: ALLY, name: 'Ken', classCode: 25, server: 1301, legion: null },
    { t: 'party', title: null, leaderId: null, members: [{ name: 'Ken', server: 1301, characterId: 1, classCode: 25, level: 45, gearScore: 3118, combatPower: 214_500, ready: false, slot: 1 }] },
  ];
  for (const ev of intro) engine.apply(ev, T0);
  return engine;
}

const row = (engine: Engine, name: string, at: number) => engine.meterSnapshot(at).rows.find((r) => r.card.name === name);

describe('healing in the meter', () => {
  it('counts the records between your side as healing, never as damage', () => {
    const engine = setup();
    engine.apply(hit(SELF, MOB, 5000), T0);
    engine.apply(hit(ALLY, SELF, 3000), T0 + 1000); // Ken heals you
    engine.apply(hit(SELF, SELF, 800), T0 + 2000); // you heal yourself (the record's actor and target are the same)
    engine.apply(hit(ALLY, ALLY, 200), T0 + 3000); // Ken heals himself
    const snap = engine.meterSnapshot(T0 + 4000);
    expect(snap.total).toBe(5000); // the damage did not change
    expect(row(engine, 'SilentDeath', T0 + 4000)).toMatchObject({ damage: 5000, heal: 800 });
    expect(row(engine, 'Ken', T0 + 4000)).toMatchObject({ damage: 0, heal: 3200 });
  });

  it('leaves out over-time ticks between allies, as Abyss Logs does', () => {
    const engine = setup();
    engine.apply(hit(SELF, MOB, 5000), T0);
    engine.apply(hit(ALLY, SELF, 3000, true), T0 + 1000);
    engine.apply(hit(ALLY, SELF, 400), T0 + 2000);
    expect(row(engine, 'Ken', T0 + 3000)?.heal).toBe(400);
  });

  it('never starts a fight and never extends one', () => {
    const engine = setup();
    engine.apply(hit(ALLY, SELF, 3000), T0); // before the first hit
    expect(engine.meterSnapshot(T0 + 100).rows).toEqual([]);
    engine.apply(hit(SELF, MOB, 5000), T0 + 1000);
    engine.apply(hit(ALLY, SELF, 3000), T0 + 5000);
    expect(row(engine, 'Ken', T0 + 5000)?.heal).toBe(3000);
    // 20 s after the last damage the fight is over: a late heal is no part of it and the fight did not get any longer
    engine.apply(hit(ALLY, SELF, 9000), T0 + 21_000);
    const over = engine.meterSnapshot(T0 + 30_000);
    expect(over.active).toBe(false);
    expect(over.durationMs).toBe(1000); // one hit at 1 s: the fight is as short as it gets (floored at 1 s); the heals did not lengthen it
    expect(row(engine, 'Ken', T0 + 30_000)?.heal).toBe(3000);
  });

  it('counts healing per second over the healer\'s own window, like his DPS', () => {
    const engine = setup();
    for (let s = 0; s <= 30; s += 5) engine.apply(hit(SELF, MOB, 1000), T0 + s * 1000);
    // Ken heals from 10 s to 30 s: 3 x 2000 at 10, 20, 30 s
    for (const s of [10, 20, 30]) engine.apply(hit(ALLY, SELF, 2000), T0 + s * 1000);
    const ken = row(engine, 'Ken', T0 + 30_000);
    expect(ken?.heal).toBe(6000);
    expect(ken?.hps).toBeCloseTo(6000 / 20, 5); // not 6000 / 30
  });

  it('is saved with the fight, so the history and the detail show it', () => {
    const saved: EncounterRecord[] = [];
    const engine = setup(saved);
    for (let s = 0; s <= 30; s += 5) engine.apply(hit(SELF, MOB, 1000), T0 + s * 1000);
    for (const s of [10, 20, 30]) engine.apply(hit(ALLY, SELF, 2000), T0 + s * 1000);
    engine.pollHistory(T0 + 60_000);
    const rec = saved[0] as EncounterRecord;
    const ken = rec.rows.find((r) => r.name === 'Ken');
    const me = rec.rows.find((r) => r.name === 'SilentDeath');
    expect(ken).toMatchObject({ heal: 6000, healJoinedMs: 10_000, healLastMs: 30_000 });
    expect(me?.heal).toBeUndefined(); // no healing, nothing saved
    const detail = buildDetail(ken as NonNullable<typeof ken>, rec.durationMs, 'test');
    expect(detail.heal).toBe(6000);
    expect(detail.hps).toBeCloseTo(300, 5);
    expect(buildDetail(me as NonNullable<typeof me>, rec.durationMs, 'test')).toMatchObject({ heal: 0, hps: 0 });
  });
});

describe('heal badges by the options', () => {
  const rows = [
    { isSelf: true, heal: 20_000, hps: 1000 },
    { isSelf: false, heal: 1_000_000, hps: 40_000 },
    { isSelf: false, heal: 30_000, hps: 900 }, // 2.8% of the party's healing: token
    { isSelf: false, heal: 0, hps: 0 },
  ];
  const prefs: HealPrefs = { showHeal: true, healSelf: true, healOthers: true, healValue: 'total', healHideSmall: false };
  const shown = (p: Partial<HealPrefs>) => healBadges(rows, { ...prefs, ...p }).map((b) => b !== null);

  it('shows nothing while the option is off, and nothing for somebody who did not heal', () => {
    expect(shown({ showHeal: false })).toEqual([false, false, false, false]);
    expect(shown({})).toEqual([true, true, true, false]);
  });

  it('switches your own healing and the healing of the others separately', () => {
    expect(shown({ healSelf: false })).toEqual([false, true, true, false]);
    expect(shown({ healOthers: false })).toEqual([true, false, false, false]);
    expect(shown({ healSelf: false, healOthers: false })).toEqual([false, false, false, false]);
  });

  it('leaves out token healing when asked (below 5% of what the party healed)', () => {
    expect(shown({ healHideSmall: true })).toEqual([false, true, false, false]); // 20k of 1.05M is 1.9%, 30k is 2.8%
    // a lone healer is always 100% of the party's healing
    expect(healBadges([{ isSelf: true, heal: 500, hps: 5 }], { ...prefs, healHideSmall: true })[0]).toEqual({ heal: 500, hps: 5 });
  });
});
