import { describe, expect, it } from 'vitest';
import { Engine, type EngineStore } from '../src/core/engine/engine';
import { FlightGauge } from '../src/core/engine/flight';
import { PvpSession } from '../src/core/engine/pvpSession';
import { TrainingRuns } from '../src/core/engine/training';
import { characterKey, PacketDecoder } from '../src/core/protocol/decoders';
import { DEFAULT_OPCODES } from '../src/core/protocol/opcodes';
import { salvageSettings } from '../src/main/store';
import { bossStatus, FIELD_BOSSES } from '../src/shared/fieldBosses';
import { dueNotices, eventTime } from '../src/shared/schedule';
import { DEFAULT_SETTINGS, DEFAULT_TIMERS, type TrainingRun } from '../src/shared/types';
import { change } from '../src/renderer/src/components/training';
import { countdown, timerRows } from '../src/renderer/src/components/timers';
import { W } from './helpers';

const T0 = Date.UTC(2026, 11, 30, 12, 0, 0);
const decode = (p: Uint8Array) => new PacketDecoder(DEFAULT_OPCODES).decodeAll(p);

/** A player record with nothing worn: `name` null = the game hides it (then five bytes stand in for it). */
function playerRecord(id: number, name: string | null): Uint8Array {
  const w = new W().hex('45 36').varint(id).u32(0).u8(name ? 0x01 : 0x08);
  if (name) w.name(name);
  w.u32(9);
  if (!name) w.zeros(5);
  w.u16(0).zeros(18).u8(0).varint(20_000).varint(25_000).zeros(44).u32(700_000).u32(773_160);
  w.varint(0).varint(0); // effects, items
  w.u32(12_345).u16(0).u16(2318);
  w.varint(0).u32(45).u32(0).u32(2806).varint(0).u64(174_395);
  return w.u8(0).u8(0).done();
}

describe('player records', () => {
  it('reads level, gear score and combat power the game sends with a player', () => {
    expect(decode(playerRecord(5000, 'Testowy'))[0]).toMatchObject({ t: 'player', id: 5000, name: 'Testowy', charId: characterKey(2318, 12_345), power: { level: 45, gearScore: 2806, combatPower: 174_395 } });
  });

  it('reads a player whose name the game hides', () => {
    expect(decode(playerRecord(5000, null))[0]).toMatchObject({ t: 'stranger', id: 5000, state: { hp: 20_000, maxHp: 25_000 }, power: { gearScore: 2806, combatPower: 174_395 } });
  });

  it('gives no power when the end of the record is not where it should be', () => {
    const [ev] = decode(new W().bytes(playerRecord(5000, 'Testowy')).zeros(6).done());
    expect(ev).toMatchObject({ t: 'player', id: 5000 });
    expect(ev).not.toHaveProperty('power');
  });
});

describe('hidden opponents', () => {
  it('shows them as the target with GS, CP and buffs, and keeps no lifetime record of them', () => {
    const store: EngineStore = { rivals: {}, daily: {} };
    const lookups: string[] = [];
    const e = new Engine({ store, fightIdleMs: () => 8000, requestLookup: (n) => (lookups.push(n), true) });
    e.apply({ t: 'self', id: 9020, name: 'Me', server: 1318, classCode: 17, level: 45 }, T0);
    for (const ev of decode(playerRecord(5000, null))) e.apply(ev, T0);
    e.apply({ t: 'targetSelect', id: 5000 }, T0);
    expect(e.effectsSnapshot(T0).enemy).toMatchObject({ source: 'selected', hpCur: 20_000, card: { name: 'Anonim 5000', gearScore: 2806, combatPower: 174_395 } });
    e.apply({ t: 'damage', target: 5000, actor: 9020, skill: 13_060_000, amount: 1500, crit: false, dot: false, back: false, front: false, parry: false, perfect: false, double: false }, T0 + 100);
    expect(e.pvpSnapshot(T0 + 200)).toMatchObject({ mineTotal: 1500, session: { dealt: 1500 } });
    expect(e.meterSnapshot(T0 + 200).rows).toEqual([]);
    expect(Object.keys(store.rivals)).toEqual([]);
    expect(lookups).not.toContain('Anonim 5000');
  });

  it('keeps the game GS and CP over the older ones of the official page', () => {
    const e = new Engine({ store: { rivals: {}, daily: {} }, fightIdleMs: () => 8000 });
    e.apply({ t: 'self', id: 9020, name: 'Me', server: 1318, classCode: 17, level: 45 }, T0);
    for (const ev of decode(playerRecord(5000, 'Testowy'))) e.apply(ev, T0);
    e.applyLookup('Testowy', { combatPower: 1, itemLevel: 2, abyssRank: 7, abyssPoints: null, className: null, level: null, legion: null }, T0);
    expect(e.cardFor('Testowy')).toMatchObject({ gearScore: 2806, combatPower: 174_395, abyssRank: 7 });
  });
});

describe('gauges, map and score packets', () => {
  it('reads HP and flight from one record', () => {
    const p = new W().hex('00 8d').varint(633).u8(3).u8(1).u8(6).u32(740_000).u8(1).u8(0).u64(12_000);
    expect(decode(p.done())).toEqual([{ t: 'hp', id: 633, cur: 12_000, max: null }, { t: 'flight', id: 633, fp: 740_000, maxFp: null }]);
  });

  it('reads field bosses of a world map', () => {
    const p = new W().hex('01 91').u16(0).u32(1010).varint(2).u8(0).varint(7).u8(0b1).u64(0).u8(0).varint(8).u64(T0 + 60_000);
    expect(decode(p.done())).toEqual([{ t: 'fieldBosses', mapId: 1010, bosses: [{ id: 7, alive: true, at: null }, { id: 8, alive: false, at: T0 + 60_000 }] }]);
  });

  it('reads the battlefield score list', () => {
    const p = new W().hex('26 e3').varint(1).u32(77).u16(0).u16(1318).u8(0).u8(5).u8(2).u8(9).u8(0);
    expect(decode(p.done())).toEqual([{ t: 'arenaScore', scores: [{ charId: characterKey(1318, 77), kills: 5, deaths: 2, assists: 9 }] }]);
  });
});

describe('PvP session', () => {
  it('counts both ways and starts over with the first trade on another map', () => {
    const s = new PvpSession();
    expect(s.view(null, T0)).toBeNull();
    s.map(1);
    s.abyssPoints(100);
    s.trade(1000, 0, T0);
    s.trade(3000, 500, T0 + 4000);
    s.kill(T0 + 4000);
    s.kill(T0 + 4100);
    s.abyssPoints(350);
    expect(s.view(null, T0 + 5000)).toMatchObject({ dealt: 4000, taken: 500, dps: 1000, kills: 2, streak: 2, apGained: 250 });
    s.death('Foe', T0 + 6000);
    expect(s.view(null, T0 + 6000)).toMatchObject({ deaths: 1, streak: 0, lastKiller: 'Foe' });
    s.map(2);
    expect(s.view(null, T0 + 7000)).toMatchObject({ dealt: 4000, apGained: 0 });
    s.trade(10, 0, T0 + 8000);
    expect(s.view(null, T0 + 8000)).toMatchObject({ dealt: 10, kills: 0, deaths: 0 });
  });

  it('sorts the scores and marks your own', () => {
    const s = new PvpSession();
    s.character(5, 'Kaamq', 'sorcerer');
    s.score([{ charId: 5, kills: 1, deaths: 0, assists: 0 }, { charId: 6, kills: 4, deaths: 1, assists: 2 }]);
    expect(s.view(5, T0)?.scores.map((x) => [x.name, x.isSelf, x.kills])).toEqual([[null, false, 4], ['Kaamq', true, 1]]);
  });
});

describe('flight gauge', () => {
  it('tells the time left by the way you move', () => {
    const g = new FlightGauge();
    g.update(350_000, 350_000, 0, T0);
    expect(g.view(T0)).toMatchObject({ flying: false, mode: null, pct: 1, leftMs: { forward: 35_000 } });
    g.update(349_000, null, undefined, T0 + 100);
    expect(g.view(T0 + 100)).toMatchObject({ flying: true, mode: 'forward', leftMs: { forward: 34_900 } });
    g.update(346_500, null, undefined, T0 + 200); // the one-off cost of a sprint keeps the last mode
    g.update(345_000, null, undefined, T0 + 300);
    expect(g.view(T0 + 300)).toMatchObject({ mode: 'sprint', leftMs: { sprint: 23_000 } });
    expect(g.view(T0 + 5000)).toMatchObject({ flying: false });
  });

  it('counts a lower flight cost', () => {
    const g = new FlightGauge();
    g.update(100_000, 100_000, 0.2, T0);
    g.update(99_200, null, undefined, T0 + 100);
    expect(g.view(T0 + 100)).toMatchObject({ mode: 'forward', leftMs: { forward: 12_400 } });
  });
});

describe('timetable', () => {
  it('follows the server clock through summer time', () => {
    // 21:30 in Berlin on a Thursday: 20:30 UTC in winter, 19:30 UTC in summer
    expect(eventTime('siegeBosses', 'eu', Date.UTC(2026, 11, 31, 12)).next).toBe(Date.UTC(2026, 11, 31, 20, 30));
    expect(eventTime('siegeBosses', 'eu', Date.UTC(2026, 6, 2, 12)).next).toBe(Date.UTC(2026, 6, 2, 19, 30));
  });

  it('knows an event that is on', () => {
    expect(eventTime('shugo', 'eu', T0 + 60_000)).toEqual({ next: T0 + 3_600_000, openUntil: T0 + 180_000 });
  });

  it('gives each notice once, and nothing after a long gap', () => {
    const cfg = { region: 'eu' as const, events: { shugo: { on: true, leadMin: 10, atStart: true } }, bossAlerts: [FIELD_BOSSES[0].id], bossLeadMin: 5 };
    const start = T0 + 3_600_000;
    const texts = (from: number, to: number) => dueNotices(cfg, [{ id: FIELD_BOSSES[0].id, alive: false, at: start, readAt: T0 }], from, to).map((n) => n.text);
    expect(texts(start - 600_500, start - 599_500)).toEqual(['Shugo Festival za 10 minut']);
    expect(texts(start - 599_500, start - 598_500)).toEqual([]);
    expect(texts(start - 500, start + 500)).toEqual(['Shugo Festival właśnie się zaczyna', `${FIELD_BOSSES[0].name} właśnie się odradza`]);
    expect(texts(start - 120_000, start + 500)).toEqual([]);
  });

  it('lists what is on first, then the soonest', () => {
    const settings = { ...DEFAULT_SETTINGS, timers: { ...DEFAULT_TIMERS, shown: ['rift' as const, 'invasion' as const, 'shugo' as const], bossAlerts: [FIELD_BOSSES[0].id] } };
    const rows = timerRows({ settings, fieldBosses: [{ id: FIELD_BOSSES[0].id, alive: false, at: T0 + 120_000, readAt: T0 }] }, T0 + 60_000);
    expect(rows.map((r) => r.name)).toEqual(['Shugo Festival', FIELD_BOSSES[0].name, 'Dimensional Invasion', 'Spacetime Rift']);
    expect(rows[1].text).toBe('1 min 00 s');
    expect(countdown(9_700_000)).toBe('2 h 41 min');
    expect(bossStatus({ id: 1, alive: false, at: T0, readAt: T0 }, T0 + 1)).toEqual({ kind: 'due' });
  });
});

describe('training dummy', () => {
  const setup = () => {
    const box: { saved: TrainingRun[] } = { saved: [] };
    return { box, runs: new TrainingRuns(() => box.saved, (r) => (box.saved = r)) };
  };
  it('measures the set time from the first hit and saves the run', () => {
    const { box, runs } = setup();
    for (let s = 0; s < 10; s++) runs.hit(1, 100, s % 2 === 0, 10, null, T0 + s * 1000);
    expect(runs.view(T0 + 9000)).toMatchObject({ leftMs: 1000, damage: 1000 });
    // the hit after the time is up closes the run and is not part of it
    expect(runs.hit(1, 999, false, 10, null, T0 + 10_500)).toMatchObject({ damage: 1000, hits: 10, crits: 5, seconds: 10 });
    expect(runs.view(T0 + 10_600)).toBeNull();
    expect(box.saved).toHaveLength(1);
  });

  it('drops a run you walked away from', () => {
    const { box, runs } = setup();
    runs.hit(1, 100, false, 60, null, T0);
    expect(runs.poll(null, T0 + 9000)).toBeNull();
    expect(runs.view(T0 + 9000)).toBeNull();
    expect(box.saved).toEqual([]);
  });

  it('compares two results', () => {
    expect(change(100, 112)).toBe('+12.0%');
    expect(change(200, 150)).toBe('−25.0%');
  });
});

describe('settings from an older version', () => {
  it('the opponent window becomes the target window', () => {
    const panels: Record<string, unknown> = { ...DEFAULT_SETTINGS.panels };
    for (const id of ['pvpSession', 'timers', 'flight']) delete panels[id];
    const { target } = DEFAULT_SETTINGS.panels;
    const s = salvageSettings({ ...DEFAULT_SETTINGS, petsRows: 7, panels: { ...panels, target: { ...target, visible: false }, enemy: { ...target, x: 333, w: 410 } }, panelHotkeys: { enemy: 'Control+Shift+9' } });
    expect(s.panels.target).toMatchObject({ x: 333, w: 410, visible: true });
    expect(s.panelHotkeys).toEqual({ target: 'Control+Shift+9' });
    expect(s.panels.timers).toEqual(DEFAULT_SETTINGS.panels.timers);
    expect(s.petsRows).toBe(7);
  });
});
