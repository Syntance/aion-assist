import { describe, expect, it } from 'vitest';
import { Engine, type EngineStore } from '../src/core/engine/engine';
import { FlightGauge } from '../src/core/engine/flight';
import { Battlefield } from '../src/core/engine/battlefield';
import { addKill, addTrade, newSession, sessionView } from '../src/core/engine/pvpSession';
import { TrainingRuns } from '../src/core/engine/training';
import { characterKey, PacketDecoder } from '../src/core/protocol/decoders';
import { DEFAULT_OPCODES } from '../src/core/protocol/opcodes';
import { HistoryStore } from '../src/main/history';
import { dayKey } from '../src/shared/day';
import { salvageSettings } from '../src/main/store';
import { bossStatus, FIELD_BOSSES, type FieldBossState } from '../src/shared/fieldBosses';
import { customNext, customProblem, customText } from '../src/shared/customTimers';
import { moveKey, savedOrder, timerKeys, timerName } from '../src/shared/timerOrder';
import { dueNotices, eventTime, siegeDelay } from '../src/shared/schedule';
import { DEFAULT_SETTINGS, DEFAULT_TIMERS, type CustomTimer, type TrainingRun } from '../src/shared/types';
import { clock } from '../src/renderer/src/format';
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
    e.applyLookup('Testowy', { combatPower: 1, itemLevel: 2, abyssRank: 7, abyssPoints: null, className: null, level: null, legion: null });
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
  it('counts both ways and the time spent fighting', () => {
    const s = newSession(T0);
    addTrade(s, 1000, 0, T0);
    addTrade(s, 3000, 500, T0 + 4000);
    addKill(s, 'kill', 'Me');
    addKill(s, 'kill', 'Me');
    addKill(s, 'assist', 'Ken');
    expect(sessionView(s)).toMatchObject({ startedAt: T0, dealt: 4000, taken: 500, dps: 1000, kills: 2, assists: 1, streak: 2, durationMs: 4000 });
    addKill(s, 'death', 'Foe');
    // two hours later: the pause is not fighting time
    addTrade(s, 6000, 0, T0 + 7_200_000);
    expect(sessionView(s)).toMatchObject({ dealt: 10_000, deaths: 1, streak: 0, lastKiller: 'Foe', durationMs: 14_000 });
  });

  it('only ends with its own reset button', () => {
    const store: EngineStore = { rivals: {}, daily: {} };
    const start = (): Engine => new Engine({ store, fightIdleMs: () => 8000 });
    const self = (e: Engine, name: string, id: number, now: number): void => e.apply({ t: 'self', id, name, server: 1318, classCode: 17, level: 45 }, now);
    const hit = (e: Engine, actor: number, now: number): void => {
      for (const ev of decode(playerRecord(5000, 'Testowy'))) e.apply(ev, now);
      e.apply({ t: 'damage', actor, target: 5000, skill: 13_350_000, amount: 1000, crit: false, back: false, dot: false }, now);
    };
    const dealt = (e: Engine, now: number) => e.pvpSnapshot(now).session?.dealt;
    const e = start();
    self(e, 'Me', 9020, T0);
    e.apply({ t: 'mapLoad', mapId: 22 }, T0);
    expect(e.pvpSnapshot(T0).session).toBeNull();
    hit(e, 9020, T0 + 1000);
    // another map, another character, the bar's reset
    e.apply({ t: 'mapLoad', mapId: 20 }, T0 + 20_000);
    self(e, 'Me', 9021, T0 + 20_000);
    hit(e, 9021, T0 + 30_000);
    expect(dealt(e, T0 + 30_000)).toBe(2000);
    self(e, 'Other', 9022, T0 + 60_000);
    hit(e, 9022, T0 + 61_000);
    e.resetPvp();
    expect(dealt(e, T0 + 62_000)).toBe(3000);
    // a restart on what was saved, and the next day
    const again = start();
    const tomorrow = T0 + 86_400_000;
    self(again, 'Me', 9023, tomorrow);
    hit(again, 9023, tomorrow);
    expect(dealt(again, tomorrow)).toBe(4000);
    // its own button: zeros stay on screen
    again.resetPvpSession(tomorrow + 1000);
    expect(again.pvpSnapshot(tomorrow + 1000)).toMatchObject({ theirs: [], session: { startedAt: tomorrow + 1000, dealt: 0, durationMs: 0, lastKiller: null } });
    hit(again, 9023, tomorrow + 60_000);
    expect(dealt(again, tomorrow + 60_000)).toBe(1000);
  });

  it('adds up the Abyss Points of one character', () => {
    const store: EngineStore = { rivals: {}, daily: {} };
    const e = new Engine({ store, fightIdleMs: () => 8000 });
    const ap = (points: number): void => e.apply({ t: 'abyssPoints', points, limit: 1_000_000 }, T0);
    e.apply({ t: 'self', id: 9020, name: 'Me', server: 1318, classCode: 17, level: 45 }, T0);
    ap(100);
    ap(350);
    ap(0); // the weekly reset
    ap(50);
    e.apply({ t: 'self', id: 9021, name: 'Other', server: 1318, classCode: 17, level: 45 }, T0);
    ap(9000);
    expect(e.pvpSnapshot(T0).session?.apGained).toBe(300);
  });

  it('writes long sessions with hours', () => {
    expect([clock(13_000), clock(3_599_000), clock(3_600_000), clock(7_503_000)]).toEqual(['0:13', '59:59', '1:00:00', '2:05:03']);
  });

  it('sorts the scores and marks your own', () => {
    const s = new Battlefield();
    s.character(5, 'Kaamq', 'sorcerer');
    s.map(9);
    const zero = { kills: 0, deaths: 0, assists: 0 };
    expect(s.score([{ charId: 5, ...zero }], T0)).toBe(true);
    expect(s.battleRecord(5)).toBeNull(); // nobody scored yet
    const scores = [{ charId: 5, kills: 1, deaths: 0, assists: 0 }, { charId: 6, kills: 4, deaths: 1, assists: 2 }];
    expect(s.score(scores, T0 + 1000)).toBe(true);
    expect(s.score(scores, T0 + 2000)).toBe(false);
    const battle = s.battleRecord(5);
    expect(battle).toMatchObject({ startedAt: T0, endedAt: T0 + 1000, mapId: 9 });
    expect(battle?.scores.map((x) => [x.name, x.isSelf, x.kills])).toEqual([[null, false, 4], ['Kaamq', true, 1]]);
    s.map(10);
    expect(s.battleRecord(5)).toBeNull();
  });

  it('keeps one history entry per battlefield and deletes it alone or with its day', () => {
    const h = new HistoryStore('unused', false);
    const battle = { id: 'a', startedAt: T0, endedAt: T0, mapId: 9, scores: [] };
    h.setBattle(battle);
    h.setBattle({ ...battle, endedAt: T0 + 5000 });
    h.setBattle({ ...battle, id: 'b' });
    const names = { skills: {}, npcs: {}, maps: {}, dungeons: {} };
    expect(h.data(names).battles.map((b) => [b.id, b.endedAt])).toEqual([['b', T0], ['a', T0 + 5000]]);
    h.deleteBattle('b');
    expect(h.data(names).battles).toHaveLength(1);
    h.deletePvpDay(dayKey(T0));
    expect(h.data(names).battles).toHaveLength(0);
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

  it('starts the Abyss sieges when the world map says your server does', () => {
    // as the map gave them on 2026-12-30: Nahma on Friday 21:10, the others on Thursday 21:40 (Berlin)
    const read = [{ id: 2201, alive: false, at: Date.UTC(2027, 0, 1, 20, 10), readAt: T0 }, { id: 2203, alive: false, at: Date.UTC(2026, 11, 31, 20, 40), readAt: T0 }];
    const next = (id: 'nahma' | 'middleSiegeBosses' | 'artifactSiege' | 'shugo', bosses = read): number => eventTime(id, 'eu', T0, siegeDelay(id, 'eu', bosses)).next;
    expect(next('nahma')).toBe(read[0].at);
    expect(next('middleSiegeBosses')).toBe(read[1].at);
    expect(next('artifactSiege')).toBe(Date.UTC(2026, 11, 31, 20, 10));
    expect(next('artifactSiege', [])).toBe(Date.UTC(2026, 11, 31, 20, 0));
    expect(next('shugo')).toBe(T0 + 3_600_000);
  });

  it('shows a boss that stands there instead of its next hour', () => {
    // 2026-12-31 16:09:56 in Berlin: the map says Kaira (16:00) is up, Argo comes at 22:30
    const read = Date.UTC(2026, 11, 31, 15, 9, 56);
    const map = [{ id: 2002, alive: true, at: null, readAt: read }, { id: 2001, alive: false, at: read + 22_804_000, readAt: read }];
    const settings = { ...DEFAULT_SETTINGS, timers: { ...DEFAULT_TIMERS, region: 'eu' as const, shown: ['kaira' as const, 'argo' as const], bossAlerts: [] } };
    const texts = (now: number, fieldBosses: FieldBossState[]) => Object.fromEntries(timerRows({ settings, fieldBosses }, now).map((r) => [r.name, r.text]));
    const min = 60_000;
    expect(texts(read + 4_000, map)).toEqual({ 'Watcher Kaira': 'żyje', 'Argo, the Spirit King': '6 h 20 min' });
    // killed since: the next hour again, at once
    expect(texts(read + 5 * min, [{ id: 2002, alive: false, at: null, readAt: read + 4 * min, killed: true }])['Watcher Kaira']).toBe('2 h 45 min');
    // nobody looked for half an hour: no longer sure
    expect(texts(read + 31 * min, map)['Watcher Kaira']).toBe('2 h 19 min');
    // the next one is due although the map was read before it
    expect(texts(Date.UTC(2026, 11, 31, 18, 5), map)['Watcher Kaira']).toBe('powinien już być');
    expect(texts(Date.UTC(2026, 11, 31, 18, 5), [])['Watcher Kaira']).toBe('powinien już być');
    expect(texts(Date.UTC(2026, 11, 31, 18, 31), [])['Watcher Kaira']).toBe('2 h 29 min');
  });

  it('notes a field boss that dies next to you, until the map says more', () => {
    const e = new Engine({ store: { rivals: {}, daily: {} }, fightIdleMs: () => 8000 });
    e.apply({ t: 'self', id: 9020, name: 'Me', server: 1318, classCode: 17, level: 45 }, T0);
    e.apply({ t: 'fieldBosses', mapId: 20, bosses: [{ id: 2002, alive: true, at: null }] }, T0);
    e.apply({ t: 'npc', id: 700, code: 2600089 }, T0);
    e.apply({ t: 'death', id: 700, flag: 1 }, T0 + 1000);
    expect(e.fieldBossSnapshot()).toMatchObject([{ id: 2002, alive: true }]);
    e.apply({ t: 'death', id: 700, flag: 3 }, T0 + 2000);
    expect(e.fieldBossSnapshot()).toEqual([{ id: 2002, alive: false, at: null, readAt: T0 + 2000, killed: true }]);
    expect(bossStatus(e.fieldBossSnapshot()[0], T0 + 3000)).toEqual({ kind: 'dead', killed: true });
    e.apply({ t: 'fieldBosses', mapId: 20, bosses: [{ id: 2002, alive: false, at: T0 + 60_000 }] }, T0 + 4000);
    expect(e.fieldBossSnapshot()).toEqual([{ id: 2002, alive: false, at: T0 + 60_000, readAt: T0 + 4000 }]);
  });

  it('says which map to open for a tracked boss without a time', () => {
    const ids = FIELD_BOSSES.filter((b) => b.region === 'verteron').map((b) => b.id);
    const rows = (bossAlerts: number[]) => timerRows({ settings: { ...DEFAULT_SETTINGS, timers: { ...DEFAULT_TIMERS, bossAlerts, rows: 3 } }, fieldBosses: [] }, T0).map((r) => [r.name, r.text]);
    expect(rows([101021])).toHaveLength(3);
    expect(rows([101021])[2]).toEqual(['Eternal Gartua', 'otwórz mapę: Verteron']);
    const kaira = { settings: { ...DEFAULT_SETTINGS, timers: { ...DEFAULT_TIMERS, shown: [], bossAlerts: [2002] } }, fieldBosses: [{ id: 2002, alive: false, at: null, readAt: T0 }] };
    expect(timerRows(kaira, T0)).toMatchObject([{ name: 'Watcher Kaira', text: 'zabity, gra nie podaje czasu', on: false }]);
    expect(rows(ids.slice(0, 4))[2]).toEqual(['Bossowie (4)', 'otwórz mapę: Verteron']);
  });

  it('knows an event that is on', () => {
    expect(eventTime('shugo', 'eu', T0 + 60_000)).toEqual({ next: T0 + 3_600_000, openUntil: T0 + 180_000, last: T0 });
  });

  it('calls the battlefield hours its matchmaking, not a battle under way', () => {
    const snap = { settings: { ...DEFAULT_SETTINGS, timers: { ...DEFAULT_TIMERS, region: 'eu' as const, shown: ['battlefield' as const], bossAlerts: [] } }, fieldBosses: [] };
    // 11:38 and 14:00 in Berlin
    expect(timerRows(snap, Date.UTC(2026, 11, 30, 10, 38))[0]).toMatchObject({ on: true, text: 'zapisy otwarte, 2 h 22 min' });
    expect(timerRows(snap, Date.UTC(2026, 11, 30, 13, 0))[0]).toMatchObject({ on: false, text: '5 h 00 min' });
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

describe('order and highlight of the timers', () => {
  const rows = (more: Partial<typeof DEFAULT_TIMERS>, now = T0 + 5 * 60_000) =>
    timerRows({ settings: { ...DEFAULT_SETTINGS, timers: { ...DEFAULT_TIMERS, shown: ['shugo', 'invasion', 'rift'], bossAlerts: [101021], ...more } }, fieldBosses: [] }, now);

  it('keeps your order whatever is on or sooner', () => {
    const order = ['rift', 'boss101021', 'shugo'];
    // T0 + 1 min: Shugo Festival is on
    expect(rows({ sort: 'manual', order }, T0 + 60_000).map((r) => r.key)).toEqual(['rift', 'boss101021', 'shugo', 'invasion']);
    expect(rows({ sort: 'manual', order, rows: 2 }).map((r) => r.key)).toEqual(['rift', 'boss101021']);
    expect(rows({ sort: 'time', order }).map((r) => r.key)).toEqual(['invasion', 'shugo', 'rift', 'boss101021']);
  });

  it('moves a timer and keeps the places of hidden ones', () => {
    const keys = timerKeys({ shown: ['shugo', 'invasion', 'rift'], custom: [], bossAlerts: [], order: ['rift', 'kaira', 'shugo'] });
    expect(keys).toEqual(['rift', 'shugo', 'invasion']);
    expect(moveKey(keys, 'invasion', 0)).toEqual(['invasion', 'rift', 'shugo']);
    expect(moveKey(keys, 'rift', 1)).toEqual(['shugo', 'rift', 'invasion']);
    expect(savedOrder(moveKey(keys, 'invasion', 0), ['rift', 'kaira', 'shugo'])).toEqual(['invasion', 'rift', 'shugo', 'kaira']);
    expect(timerName('boss101021', [])).toBe('Eternal Gartua');
  });

  it('highlights the chosen timers, and any just before its start', () => {
    const marks = { rift: '#112233', invasion: '#445566' };
    // Dimensional Invasion starts at T0 + 30 min
    const colors = (now: number) => Object.fromEntries(rows({ marks, soonMin: 5, soonColor: '#ff0000' }, now).map((r) => [r.key, r.mark]));
    expect(colors(T0 + 24 * 60_000)).toMatchObject({ rift: '#112233', invasion: '#445566' });
    expect(colors(T0 + 24 * 60_000).shugo).toBeUndefined();
    expect(colors(T0 + 26 * 60_000)).toMatchObject({ rift: '#112233', invasion: '#ff0000' });
    expect(colors(T0 + 31 * 60_000)).toMatchObject({ invasion: '#445566' });
    expect(rows({}, T0 + 29 * 60_000).every((r) => r.mark === undefined)).toBe(true);
  });
});

describe('own timers', () => {
  const timer = (more: Partial<CustomTimer>): CustomTimer => ({ id: 'a', name: 'Rajd', repeat: 'once', date: '2026-12-30', time: '18:00', days: [], every: 45, unit: 'min', shown: true, alert: { on: true, leadMin: 5, atStart: true }, ...more });
  // the computer's own clock, whatever its zone
  const local = (day: number, hour: number, minute = 0, month = 11): number => new Date(2026, month, day, hour, minute).getTime();

  it('goes off once, on the chosen day', () => {
    expect(customNext(timer({}), local(30, 12))).toBe(local(30, 18));
    expect(customNext(timer({}), local(30, 18))).toBeNull();
    expect(customProblem(timer({}), local(30, 19))).toBe('Ten termin już minął.');
  });

  it('goes off on the chosen days of the week', () => {
    // 2026-12-30 is a Wednesday
    const t = timer({ repeat: 'weekly', days: [3, 5] });
    expect(customNext(t, local(30, 12))).toBe(local(30, 18));
    expect(customNext(t, local(30, 18))).toBe(local(32, 18));
    expect(customNext(timer({ repeat: 'weekly', days: [3] }), local(30, 18))).toBe(local(37, 18));
    expect(customText(t)).toBe('śr., pt. o 18:00');
    expect(customProblem(timer({ repeat: 'weekly' }), local(30, 12))).toBe('Wybierz przynajmniej jeden dzień.');
  });

  it('repeats every so many minutes, hours and days', () => {
    expect(customNext(timer({ repeat: 'every' }), local(30, 12))).toBe(local(30, 18));
    expect(customNext(timer({ repeat: 'every' }), local(30, 18))).toBe(local(30, 18, 45));
    expect(customNext(timer({ repeat: 'every', every: 5, unit: 'hour' }), local(31, 5))).toBe(local(31, 9));
    expect(customNext(timer({ repeat: 'every', every: 2, unit: 'day' }), local(30, 18))).toBe(local(32, 18));
    // the same hour through both changes of the clock
    const daily = timer({ repeat: 'every', every: 1, unit: 'day', date: '2026-01-01' });
    for (const [month, day] of [[2, 28], [2, 29], [9, 24], [9, 25]]) expect(customNext(daily, local(day, 18, 0, month))).toBe(local(day + 1, 18, 0, month));
  });

  it('shows in the window and gives its notices', () => {
    const custom = [timer({}), timer({ id: 'b', name: 'Ukryty', shown: false })];
    const settings = { ...DEFAULT_SETTINGS, timers: { ...DEFAULT_TIMERS, shown: [], custom } };
    expect(timerRows({ settings, fieldBosses: [] }, local(30, 17)).map((r) => [r.name, r.text])).toEqual([['Rajd', '1 h 00 min']]);
    expect(timerRows({ settings, fieldBosses: [] }, local(30, 19))).toEqual([]);
    const cfg = { ...DEFAULT_TIMERS, custom: [timer({})] };
    const texts = (at: number) => dueNotices(cfg, [], at - 500, at + 500).map((n) => n.text);
    expect(texts(local(30, 17, 55))).toEqual(['Rajd za 5 minut']);
    expect(texts(local(30, 18))).toEqual(['Rajd już teraz']);
    expect(salvageSettings({ timers: { ...DEFAULT_TIMERS, custom } }).timers.custom).toEqual(custom);
  });
});

describe('Abyss Outland', () => {
  const at = (hour: number, minute = 0): number => Date.UTC(2026, 11, 30, hour - 1, minute); // Berlin

  it('starts every half hour in its two windows, on the region clock', () => {
    const next = (now: number): number => eventTime('outland', 'eu', now).next;
    expect(next(at(9))).toBe(at(11, 10));
    expect(next(at(12, 9))).toBe(at(12, 10));
    expect(next(at(12, 10))).toBe(at(12, 40));
    expect(next(at(13, 40))).toBe(at(20, 10));
    expect(next(at(23, 10))).toBe(at(23, 40));
    expect(next(at(23, 40))).toBe(at(35, 10));
    // 11:10 in New York
    expect(eventTime('outland', 'nae', Date.UTC(2026, 11, 30, 12)).next).toBe(Date.UTC(2026, 11, 30, 16, 10));
  });

  it('names the break between its two windows', () => {
    const text = (now: number) => timerRows({ settings: { ...DEFAULT_SETTINGS, timers: { ...DEFAULT_TIMERS, shown: ['outland'] } }, fieldBosses: [] }, now)[0].text;
    const local = new Date(at(20, 10));
    expect(text(at(13, 41))).toBe(`przerwa do ${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}`);
    expect(text(at(13, 10))).toBe('30 min 00 s');
    expect(text(at(19, 50))).toBe('20 min 00 s');
  });

  it('is told ahead even by as long as the gap between two of them', () => {
    const cfg = { ...DEFAULT_TIMERS, events: { outland: { on: true, leadMin: 30, atStart: true } } };
    expect(dueNotices(cfg, [], at(12, 10) - 500, at(12, 10) + 500).map((n) => n.text)).toEqual(['Abyss Outland za 30 minut', 'Abyss Outland właśnie się zaczyna']);
  });

  it('keeps the folded sections of the PvP session window, all open in older settings', () => {
    const old = { showDamage: false };
    expect(salvageSettings({ pvpSession: old }).pvpSession.folded).toEqual([]);
    expect(salvageSettings({ pvpSession: { ...old, folded: ['theirs'] } }).pvpSession.folded).toEqual(['theirs']);
  });

  it('drops the shortcut of the removed "Dzisiaj" window and keeps the others', () => {
    expect(salvageSettings({ panelHotkeys: { daily: 'Control+Alt+4', timers: 'Control+Alt+5' } }).panelHotkeys).toEqual({ timers: 'Control+Alt+5' });
  });

  it('joins a list saved before it once', () => {
    const old = { ...DEFAULT_TIMERS, shown: ['shugo' as const], hasOutland: undefined };
    Reflect.deleteProperty(old, 'hasOutland');
    expect(salvageSettings({ timers: old }).timers.shown).toEqual(['shugo', 'outland']);
    expect(salvageSettings({ timers: { ...old, outland: 'half' } }).timers.shown).toEqual(['shugo']);
    expect(salvageSettings({ timers: { ...old, hasOutland: true } }).timers.shown).toEqual(['shugo']);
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
