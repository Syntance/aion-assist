import { describe, expect, it } from 'vitest';
import { CLASS_NAMES } from '@shared/types';
import { boardsFor, type DaevanionBoard } from '@shared/daevanion/boards';
import { isSourceLink } from '@shared/daevanion/links';
import { pickRates, pickSource, READY_GUIDES, READY_KINDS, readyOrder, readySteps, statOrder, topSkills, typicalPoints, type ReadyKind } from '@shared/daevanion/readyBuilds';
import { solve } from '@shared/daevanion/solver';
import type { ClassName } from '@shared/types';

const boardAt = (cls: ClassName, i: number): DaevanionBoard => {
  const b = boardsFor('global', cls)[i];
  if (!b) throw new Error('no board');
  return b;
};
/** Points spent on the board when the n-th glyph with the stat is reached. */
const costAt = (cls: ClassName, board: DaevanionBoard, kind: ReadyKind, stat: string, count: number): number => {
  const byId = new Map(board.nodes.map((n) => [n.id, n]));
  let cost = 0;
  let seen = 0;
  for (const id of readyOrder(cls, [board], kind).flatMap((l) => l.ids)) {
    const n = byId.get(id);
    cost += n?.cost ?? 0;
    if (n?.effects.some((e) => e.name === stat) && ++seen === count) return cost;
  }
  return -1;
};

describe('ready-made Daevanion builds', () => {
  it('has pick rates for every glyph of every class', () => {
    for (const cls of CLASS_NAMES) {
      const glyphs = boardsFor('global', cls).flatMap((b) => b.nodes.filter((n) => !n.start));
      expect(pickRates(cls).size).toBe(glyphs.length);
      expect(pickSource(cls).source).toContain('https://metabot.gg/en/aion-2/classes/');
      expect(isSourceLink(pickSource(cls).source)).toBe(true);
    }
    for (const u of READY_GUIDES) expect(isSourceLink(u)).toBe(true);
    expect(isSourceLink('https://metabot.gg.example.com/')).toBe(false);
    expect(isSourceLink('http://metabot.gg/')).toBe(false);
  });

  it('orders every glyph once and never steps away from the unlocked ones', () => {
    for (const cls of CLASS_NAMES)
      for (const kind of READY_KINDS) {
        const boards = boardsFor('global', cls);
        for (const group of [boards.slice(0, 4), boards.slice(4, 5), boards.slice(5, 6), boards.slice(6, 7)]) {
          const byId = new Map(group.flatMap((b) => b.nodes.map((n) => [n.id, n] as const)));
          const have = new Set(group.flatMap((b) => b.nodes.filter((n) => n.start).map((n) => n.id)));
          const starts = have.size;
          for (const id of readyOrder(cls, group, kind).flatMap((l) => l.ids)) {
            expect(have.has(id)).toBe(false);
            expect(byId.get(id)?.neighbors.some((x) => have.has(x))).toBe(true);
            have.add(id);
          }
          expect(have.size - starts).toBe(byId.size - starts);
        }
      }
  });

  it('takes the corner glyphs for no more points than the published routes', () => {
    // Ariel: two PvE Damage Boost corners 26 P, all four 52 P; Azphel: 29 / 44 / 58 P; Marchutan: 34 / 68 P
    for (const cls of CLASS_NAMES) {
      expect(costAt(cls, boardAt(cls, 4), 'pve', 'PVE 피해 증폭', 2)).toBeLessThanOrEqual(26);
      expect(costAt(cls, boardAt(cls, 4), 'pve', 'PVE 피해 증폭', 4)).toBeLessThanOrEqual(52);
      expect(costAt(cls, boardAt(cls, 6), 'pve', '무기 피해 증폭', 2)).toBeLessThanOrEqual(34);
      expect(costAt(cls, boardAt(cls, 6), 'pve', '무기 피해 증폭', 4)).toBeLessThanOrEqual(68);
    }
    const cls = 'assassin';
    expect([2, 3, 4].map((n) => costAt(cls, boardAt(cls, 5), 'pvp', 'PVP 피해 증폭', n))).toEqual([29, 44, 58]);
  });

  it('gives a player with typical points nearly the set most top players have', () => {
    for (const cls of CLASS_NAMES) {
      const pool = boardsFor('global', cls).slice(0, 4);
      const rates = pickRates(cls);
      const points = typicalPoints(cls, pool);
      const { ids, cost } = readySteps(pool, readyOrder(cls, pool, 'top'), points);
      expect(cost).toBeLessThanOrEqual(points);
      const costs = new Map(pool.flatMap((b) => b.nodes.map((n) => [n.id, n.cost] as const)));
      const mean = ids.reduce((s, id) => s + (rates.get(id) ?? 0) * (costs.get(id) ?? 0), 0) / cost;
      expect(mean, cls).toBeGreaterThan(75);
    }
  });

  it('is close to the exactly computed best set for the same pick rates', () => {
    const cls = 'gladiator';
    const board = boardAt(cls, 0);
    const rates = pickRates(cls);
    const costs = new Map(board.nodes.map((n) => [n.id, n.cost]));
    const worth = (id: number): number => ((rates.get(id) ?? 0) / 100) ** 2 * (costs.get(id) ?? 0) * ((costs.get(id) ?? 0) >= 3 || board.nodes.find((n) => n.id === id)?.effects.some((e) => e.skill > 0) ? 3 : 1);
    const sum = (ids: readonly number[]): number => ids.reduce((s, id) => s + worth(id), 0);
    for (const budget of [30, 60, 100]) {
      const best = solve({ boards: [board], budget, weights: new Map(board.nodes.map((n) => [n.id, worth(n.id)])) });
      expect(sum(readySteps([board], readyOrder(cls, [board], 'top'), budget).ids)).toBeGreaterThan(0.85 * sum(best.steps));
    }
  });

  it('cuts the order at the points and only adds glyphs when points grow', () => {
    const boards = boardsFor('global', 'cleric').slice(0, 4);
    const order = readyOrder('cleric', boards, 'pve');
    const small = readySteps(boards, order, 50);
    const big = readySteps(boards, order, 90);
    expect(small.cost).toBeLessThanOrEqual(50);
    expect(big.ids.slice(0, small.ids.length)).toEqual(small.ids);
    expect(readySteps(boards, order, 0).ids).toEqual([]);
  });

  it('lists the skills top players take first', () => {
    const skills = topSkills('assassin');
    expect(skills[0]?.rate).toBeGreaterThan(98);
    expect(skills.map((s) => s.rate)).toEqual(skills.map((s) => s.rate).sort((a, b) => b - a));
  });

  it('starts the own optimization from what top players take', () => {
    const offence = ['전투 속도', '재시전 시간 감소', '피해 증폭', '치명타 피해 증폭'];
    for (const cls of CLASS_NAMES) {
      const pve = statOrder(cls, 'pve').filter((k) => !/^(PVE|보스)/.test(k));
      const pvp = statOrder(cls, 'pvp');
      for (const k of offence) expect(pve.indexOf(k), `${cls} ${k}`).toBeLessThan(16);
      expect(pvp.indexOf('PVP 피해 증폭')).toBeLessThan(3);
      const after = (list: string[]): number => list.filter((k) => !/^(PVE|보스|PVP|상태이상)/.test(k)).indexOf('치명타 피해 내성');
      expect(after(pvp)).toBeLessThan(after(pve));
    }
  });
});
