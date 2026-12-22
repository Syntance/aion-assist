import { describe, expect, it } from 'vitest';
import { boardsFor, boardName, effectName, type DaevanionBoard, type GlyphNode } from '@shared/daevanion/boards';
import { priorityWeights, solve, type Plan } from '@shared/daevanion/solver';
import { applyMark, emptyProfile, emptyScope, guideMarks, maximumBudget, priorityOf, scopeOf, solveInput, statCounts } from '@shared/daevanion/planner';
import { decodeBuild, encodeBuild } from '@shared/daevanion/codec';
import { adjustGuide, guideBounds, type DaevanionGuide } from '@shared/daevanion/guide';

/** A small board from a picture: S = start, digits = glyph cost, '.' = hole. Glyph i scores weights[i] (reading order). */
function board(rows: string[], id = 11): DaevanionBoard {
  const nodes: GlyphNode[] = [];
  const base = id * 10000 + 1;
  const at = (r: number, c: number): string => rows[r]?.[c] ?? '.';
  rows.forEach((line, r) =>
    [...line].forEach((ch, c) => {
      if (ch === '.') return;
      const i = r * 15 + c;
      const neighbors: number[] = [];
      for (const [dr, dc] of [[-1, 0], [0, -1], [0, 1], [1, 0]] as const) if (at(r + dr, c + dc) !== '.') neighbors.push(base + (r + dr) * 15 + c + dc);
      const start = ch === 'S';
      nodes.push({ id: base + i, row: r + 1, col: c + 1, grade: start ? 'Start' : 'Common', start, cost: start ? 0 : Number(ch), effects: [{ name: `stat${i % 3}`, value: 10, percent: false, skill: 0 }], neighbors });
    }),
  );
  return { id, name: 'test', level: 1, currency: 4, nodes, total: nodes.reduce((s, n) => s + n.cost, 0) };
}

/** Exhaustive optimum: every connected glyph set holding the start (small boards only). */
function brute(b: DaevanionBoard, budget: number, weights: Map<number, number>, required: number[] = [], avoid: number[] = [], owned: number[] = []): number | null {
  const nodes = b.nodes;
  const start = nodes.findIndex((n) => n.start);
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  let best: number | null = null;
  for (let mask = 0; mask < 1 << nodes.length; mask++) {
    if (!(mask & (1 << start))) continue;
    const has = (id: number): boolean => ((mask >> (index.get(id) ?? 0)) & 1) === 1;
    if (required.some((id) => !has(id)) || owned.some((id) => !has(id)) || avoid.some((id) => has(id))) continue;
    let cost = 0;
    let score = 0;
    nodes.forEach((n, i) => {
      if (!(mask & (1 << i)) || owned.includes(n.id) || n.start) return;
      cost += n.cost;
      score += weights.get(n.id) ?? 0;
    });
    if (cost > budget) continue;
    // connected?
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) {
      const i = stack.pop() ?? 0;
      for (const id of nodes[i]?.neighbors ?? []) {
        const j = index.get(id);
        if (j !== undefined && mask & (1 << j) && !seen.has(j)) {
          seen.add(j);
          stack.push(j);
        }
      }
    }
    let size = 0;
    for (let m = mask; m; m &= m - 1) size++;
    if (seen.size !== size) continue;
    if (best === null || score > best) best = score;
  }
  return best;
}

/** A plan must be one connected piece from the start, in an order where every step touches an earlier one. */
function checkPlan(boards: DaevanionBoard[], plan: Plan, owned: number[] = []): void {
  const byId = new Map(boards.flatMap((b) => b.nodes).map((n) => [n.id, n]));
  const open = new Set([...boards.flatMap((b) => b.nodes.filter((n) => n.start).map((n) => n.id)), ...owned]);
  let cost = 0;
  for (const id of plan.steps) {
    const n = byId.get(id);
    expect(n, `glyph ${id}`).toBeDefined();
    expect(n?.neighbors.some((x) => open.has(x)), `glyph ${id} touches the path`).toBe(true);
    open.add(id);
    cost += n?.cost ?? 0;
  }
  expect(cost).toBe(plan.cost);
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const SMALL = ['3.2.1', '1213.', 'S.112', '2.1.3'];

describe('Daevanion solver', () => {
  it('matches an exhaustive search on small boards', () => {
    const b = board(SMALL);
    const rand = rng(7);
    for (let round = 0; round < 40; round++) {
      const weights = new Map(b.nodes.filter((n) => !n.start).map((n) => [n.id, Math.floor(rand() * 50)]));
      const glyphs = b.nodes.filter((n) => !n.start).map((n) => n.id);
      const pick = (): number => glyphs[Math.floor(rand() * glyphs.length)] ?? 0;
      const required = round % 3 === 0 ? [pick()] : [];
      const avoid = round % 4 === 1 ? [pick()].filter((id) => !required.includes(id)) : [];
      const budget = Math.floor(rand() * 18);
      const plan = solve({ boards: [b], budget, weights, required, avoid });
      const expected = brute(b, budget, weights, required, avoid);
      if (expected === null) {
        expect(plan.status).not.toBe('ok');
        continue;
      }
      expect(plan.status, `round ${round}`).toBe('ok');
      expect(plan.score, `round ${round}`).toBe(expected);
      expect(plan.cost).toBeLessThanOrEqual(budget);
      checkPlan([b], plan);
      for (const id of required) expect(plan.steps).toContain(id);
      for (const id of avoid) expect(plan.steps).not.toContain(id);
    }
  });

  it('treats owned glyphs as free and leaves them out of the steps', () => {
    const b = board(SMALL);
    const owned = [b.nodes.find((n) => n.row === 2 && n.col === 1)?.id ?? 0];
    const weights = new Map(b.nodes.map((n) => [n.id, n.cost * 10]));
    const plan = solve({ boards: [b], budget: 5, weights, owned });
    expect(plan.status).toBe('ok');
    expect(plan.steps).not.toContain(owned[0]);
    expect(plan.score).toBe(brute(b, 5, weights, [], [], owned));
    checkPlan([b], plan, owned);
  });

  it('reports why a plan is impossible', () => {
    const b = board(SMALL);
    const far = b.nodes.find((n) => n.row === 1 && n.col === 1)?.id ?? 0;
    const gate = b.nodes.find((n) => n.row === 2 && n.col === 1)?.id ?? 0;
    const w = new Map<number, number>();
    expect(solve({ boards: [b], budget: 10, weights: w, required: [far], avoid: [far] }).status).toBe('conflict');
    expect(solve({ boards: [b], budget: 10, weights: w, required: [far], avoid: [gate] }).status).toBe('unreachable');
    expect(solve({ boards: [b], budget: 2, weights: w, required: [far] }).status).toBe('budget');
    // owned glyphs must hang together from the start
    expect(solve({ boards: [b], budget: 10, weights: w, owned: [far] }).status).toBe('conflict');
  });

  it('meets "at least N glyphs of a stat"', () => {
    const b = board(SMALL);
    const weights = new Map(b.nodes.filter((n) => n.effects[0]?.name === 'stat0').map((n) => [n.id, 100]));
    const holders = b.nodes.filter((n) => !n.start && n.effects[0]?.name === 'stat1').length;
    const plan = solve({ boards: [b], budget: 14, weights, requiredCounts: new Map([['stat1', Math.min(3, holders)]]) });
    expect(plan.status).toBe('ok');
    const got = plan.steps.filter((id) => b.nodes.find((n) => n.id === id)?.effects[0]?.name === 'stat1').length;
    expect(got).toBeGreaterThanOrEqual(Math.min(3, holders));
    checkPlan([b], plan);
  });

  it('splits one budget across boards that share a crystal', () => {
    const a = board(['S11', '1..'], 11);
    const c = board(['S1', '11'], 12);
    const weights = new Map([...a.nodes, ...c.nodes].filter((n) => !n.start).map((n) => [n.id, n.id % 2 ? 5 : 3]));
    const plan = solve({ boards: [a, c], budget: 4, weights });
    expect(plan.status).toBe('ok');
    expect(plan.cost).toBe(4);
    // best 4 of the glyphs over both boards, each board connected
    const best = Math.max(
      ...[0, 1, 2, 3].map((k) => (brute(a, k, weights) ?? 0) + (brute(c, 4 - k, weights) ?? 0)),
    );
    expect(plan.score).toBe(best);
    checkPlan([a, c], plan);
  });

  it('solves real boards within budget', () => {
    const boards = boardsFor('global', 'gladiator');
    const first = boards[0];
    if (!first) throw new Error('no boards');
    expect(boardName(first)).toBe('Nezekan');
    expect(first.total).toBe(134);
    expect(first.nodes.filter((n) => !n.start)).toHaveLength(88);
    const priority = ['추가 공격력', '치명타'];
    const plan = solve({ boards: [first], budget: 36, weights: priorityWeights([first], priority) });
    expect(plan.status).toBe('ok');
    expect(plan.cost).toBeLessThanOrEqual(36);
    checkPlan([first], plan);
  }, 30_000);
});

describe('Daevanion data and planner', () => {
  it('has seven Global boards per class with the right pools', () => {
    const boards = boardsFor('global', 'gladiator');
    expect(boards.map(boardName)).toEqual(['Nezekan', 'Zikel', 'Vaizel', 'Triniel', 'Ariel', 'Azphel', 'Marchutan']);
    expect(boards.map((b) => b.total)).toEqual([134, 134, 134, 168, 232, 232, 232]);
    expect(boards.filter((b) => b.currency === 4).reduce((s, b) => s + b.total, 0)).toBe(570);
    for (const cls of ['templar', 'brawler'] as const) expect(boardsFor('global', cls)).toHaveLength(7);
  });

  it('names stats in English, with the Global renames', () => {
    const e = { name: '추가 공격력', value: 50, percent: false, skill: 0 };
    expect(effectName(e, 'global')).toBe('Attack Bonus');
    expect(effectName({ ...e, name: '철벽' }, 'global')).toBe('Endurance');
    expect(effectName({ ...e, name: '보호의 갑옷', skill: 11720000 }, 'global')).toBe('Protection Armor');
  });

  it('builds the solver input from marks and stat choices', () => {
    const boards = boardsFor('global', 'gladiator');
    const nez = boards[0];
    if (!nez) throw new Error('no boards');
    let profile = { ...emptyProfile(), board: nez.id };
    const scope = scopeOf(boards, nez, profile);
    expect(scope.key).toBe('pool4');
    expect(scope.boards).toHaveLength(4);
    expect(maximumBudget(scope, profile)).toBe(570);
    const glyph = nez.nodes.find((n) => !n.start);
    if (!glyph) throw new Error('no glyph');
    profile = applyMark(profile, [glyph.id], 'owned');
    expect(maximumBudget(scope, profile)).toBe(570 - glyph.cost);
    profile = applyMark(profile, [glyph.id], 'owned');
    expect(profile.marks).toEqual({});
    profile = { ...profile, single: [4] };
    const one = scopeOf(boards, nez, profile);
    expect(one.boards).toHaveLength(1);
    const settings = { ...emptyScope(), budget: 999, disabled: ['치명타 저항'] };
    const input = solveInput(one, settings, profile);
    expect(input.budget).toBe(134);
    const resist = nez.nodes.filter((n) => n.effects.some((e) => e.name === '치명타 저항')).map((n) => n.id);
    expect(resist.length).toBeGreaterThan(0);
    expect([...(input.avoid ?? [])].sort()).toEqual(resist.sort());
    // with connections allowed they are walkable but score nothing
    const linked = solveInput(one, { ...settings, allowConnections: true }, profile);
    expect([...(linked.avoid ?? [])]).toEqual([]);
    for (const id of resist) expect(linked.weights.has(id)).toBe(false);
    expect(priorityOf(one, settings)[0]).toBe('추가 공격력');
    expect(statCounts(one).get('치명타')).toBeGreaterThan(0);
  });

  it('marks the glyphs picked for stat counts as required in the guide', () => {
    const boards = boardsFor('global', 'gladiator');
    const nez = boards[0];
    if (!nez) throw new Error('no boards');
    const profile = { ...emptyProfile(), single: [4] };
    const scope = scopeOf(boards, nez, profile);
    const settings = { ...emptyScope(), budget: 60, counts: { 치명타: 3 } };
    const plan = solve(solveInput(scope, settings, profile));
    expect(plan.status).toBe('ok');
    const marks = guideMarks(nez, scope, settings, profile, plan);
    expect(marks.required).toHaveLength(3);
    expect(marks.goals.length).toBeGreaterThan(0);
  }, 30_000);

  it('round-trips share codes and rejects bad ones', async () => {
    const boards = boardsFor('global', 'ranger');
    const b = boards[1];
    const glyph = b?.nodes.find((n) => !n.start);
    if (!b || !glyph) throw new Error('no boards');
    const profile = { ...applyMark({ ...emptyProfile(), board: b.id }, [glyph.id], 'require'), scopes: { pool4: { ...emptyScope(), budget: 120, counts: { 치명타: 2 } } } };
    const code = await encodeBuild({ region: 'global', cls: 'ranger', profile });
    expect(code.startsWith('DAEV1.')).toBe(true);
    const back = await decodeBuild(code);
    expect(back?.cls).toBe('ranger');
    expect(back?.profile.marks).toEqual({ [String(glyph.id)]: 'require' });
    expect(back?.profile.scopes.pool4?.budget).toBe(120);
    expect(await decodeBuild('DAEV1.@@@')).toBeNull();
    expect(await decodeBuild('nonsense')).toBeNull();
    expect(await decodeBuild(code.slice(0, -4))).toBeNull();
  });
});

describe('Daevanion guide', () => {
  const guide: DaevanionGuide = { title: 'x', cells: [], steps: [1, 2, 3], required: [], owned: [], goals: [], remove: [], start: null, style: 'steps', cursor: 0, placement: { x: 0, y: 0, zoom: 1 } };
  it('places the board on the game area and keeps nudges in range', () => {
    const r = guideBounds({ x: 0, y: 0, w: 2560, h: 1440 }, guide.placement);
    expect(r.w).toBe(1260);
    expect(r.x).toBe(1280 - 271 - 630);
    expect(r.y).toBe(720 + 69 - 630);
    expect(adjustGuide(guide, { step: 5 }).cursor).toBe(3);
    expect(adjustGuide(guide, { step: -1 }).cursor).toBe(0);
    expect(adjustGuide(adjustGuide(guide, { zoom: 1 }), { zoom: 1 }).placement.zoom).toBe(2.5);
    expect(() => adjustGuide(guide, { zoom: 5 })).toThrow();
  });
});
