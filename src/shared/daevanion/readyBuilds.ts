import { z } from 'zod';
import type { ClassName } from '../types';
import { boardsFor, type DaevanionBoard, type GlyphNode } from './boards';
import rawPicks from './topPicks.json';

/**
 * Ready-made builds: for every board an order of unlocking, from the glyph worth taking first to the last one.
 * "First N points of the order" is the build for a player who has N points, so a bigger budget only adds glyphs.
 *
 * The order comes from how often top players take each glyph (topPicks.json, made by tools/gen-daevanion-picks.mjs).
 * No source splits those numbers by PvE and PvP, so these two builds use the same numbers and only move the stats
 * of their mode forward, along the routes from public guides (READY_GUIDES).
 */

const picksSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  classes: z.record(
    z.string(),
    z.object({
      sample: z.number().int().positive(),
      source: z.string().url(),
      /** Board id → share of players (0–100) per glyph, in board order without the start glyph. */
      boards: z.record(z.string(), z.array(z.number().min(0).max(100))),
    }),
  ),
});
const PICKS = picksSchema.parse(rawPicks);

export const READY_KINDS = ['top', 'pve', 'pvp'] as const;
export type ReadyKind = (typeof READY_KINDS)[number];

/** When the pick rates were read. */
export const PICKS_DATE = PICKS.date;
/** Guides with the board routes the PvE and PvP orders follow. */
export const READY_GUIDES = ['https://timesaver.gg/blog/aion-2-daevanion-guide', 'https://expcarry.com/aion-2-marchutan-board-fragments'] as const;

/** Whose picks the class's builds rest on. */
export function pickSource(cls: ClassName): { sample: number; source: string } {
  const c = PICKS.classes[cls];
  if (!c) throw new Error(`no picks for ${cls}`);
  return { sample: c.sample, source: c.source };
}

const rateCache = new Map<ClassName, Map<number, number>>();
/** Share of top players (0–100) that take each glyph of the class's Global boards. */
export function pickRates(cls: ClassName): Map<number, number> {
  const hit = rateCache.get(cls);
  if (hit) return hit;
  const out = new Map<number, number>();
  for (const board of boardsFor('global', cls)) {
    const rates = PICKS.classes[cls]?.boards[String(board.id)];
    const glyphs = board.nodes.filter((n) => !n.start);
    if (!rates || rates.length !== glyphs.length) throw new Error(`picks do not match board ${board.id}`);
    glyphs.forEach((n, i) => out.set(n.id, rates[i] ?? 0));
  }
  rateCache.set(cls, out);
  return out;
}

/** Points a top player has on these boards, on average. */
export function typicalPoints(cls: ClassName, boards: readonly DaevanionBoard[]): number {
  const rates = pickRates(cls);
  return Math.round(boards.reduce((sum, b) => sum + b.nodes.reduce((s, n) => s + (n.cost * (rates.get(n.id) ?? 0)) / 100, 0), 0));
}

/** Tanks and healers keep the defensive corners in PvE; damage classes take them later. */
const DEFENSIVE: readonly ClassName[] = ['templar', 'cleric', 'chanter'];

/** How much a mode moves a stat forward (above 1) or back (below 1). Korean effect names, as in data.json. */
const MODE_WEIGHT: Record<Exclude<ReadyKind, 'top'>, Record<string, number>> = {
  pve: { 'PVE 피해 증폭': 8, '보스 피해 증폭': 4, 'PVE 피해 내성': 2, '무기 피해 증폭': 8 },
  pvp: { 'PVP 피해 증폭': 10, 'PVP 피해 내성': 6, '피해 내성': 1.4, '치명타 피해 내성': 2.2, '다단 히트 저항': 2.2, '무기 피해 증폭': 8 },
};
const PVE_LATER: Record<string, number> = { '피해 내성': 0.3, '치명타 피해 내성': 0.3, '다단 히트 저항': 0.3, '무기 피해 내성': 0.3 };

/** Skill glyphs and the costly corner glyphs are what a route is walked for; the rest are mostly the way there. */
const KEY_BOOST = 3;
export const isKeyGlyph = (n: GlyphNode): boolean => n.cost >= 3 || n.effects.some((e) => e.skill > 0);

function worth(n: GlyphNode, rate: number, cls: ClassName, kind: ReadyKind): number {
  const share = rate / 100;
  let w = n.cost * share * share * (isKeyGlyph(n) ? KEY_BOOST : 1);
  if (kind === 'top') return w;
  for (const e of n.effects) {
    w *= MODE_WEIGHT[kind][e.name] ?? 1;
    if (kind === 'pve' && !DEFENSIVE.includes(cls)) w *= PVE_LATER[e.name] ?? 1;
  }
  return w;
}

/** One stretch of the order: the glyph it is for and the glyphs on the way to it (the target is last). */
export interface ReadyLeg {
  board: number;
  target: number;
  ids: number[];
  cost: number;
}

const orderCache = new Map<string, ReadyLeg[]>();

/**
 * The whole unlocking order for boards that share points: again and again the stretch with the most worth per point,
 * starting from what is already taken. Covers every glyph (the last ones are what hardly anyone takes).
 */
export function readyOrder(cls: ClassName, boards: readonly DaevanionBoard[], kind: ReadyKind): ReadyLeg[] {
  const key = `${cls}|${kind}|${boards.map((b) => b.id).join()}`;
  const hit = orderCache.get(key);
  if (hit) return hit;
  const rates = pickRates(cls);
  const states = boards.map((b) => {
    const nodes = new Map(b.nodes.map((n) => [n.id, n]));
    const value = new Map(b.nodes.map((n) => [n.id, n.start ? 0 : worth(n, rates.get(n.id) ?? 0, cls, kind)]));
    return { id: b.id, nodes, value, taken: new Set(b.nodes.filter((n) => n.start).map((n) => n.id)) };
  });
  type State = (typeof states)[number];
  const candidates = states.map((s) => bestLeg(s));
  function bestLeg(s: State): { leg: ReadyLeg; ratio: number } | null {
    // cheapest way from the taken glyphs to every other glyph; between equal costs the one with more worth on it
    const cost = new Map<number, number>();
    const gain = new Map<number, number>();
    const from = new Map<number, number>();
    const open = new Set<number>();
    for (const id of s.taken) {
      cost.set(id, 0);
      gain.set(id, 0);
      open.add(id);
    }
    while (open.size > 0) {
      let cur = -1;
      for (const id of open) if (cur < 0 || (cost.get(id) ?? 0) < (cost.get(cur) ?? 0)) cur = id;
      open.delete(cur);
      for (const next of s.nodes.get(cur)?.neighbors ?? []) {
        if (s.taken.has(next)) continue;
        const c = (cost.get(cur) ?? 0) + (s.nodes.get(next)?.cost ?? 0);
        const g = (gain.get(cur) ?? 0) + (s.value.get(next) ?? 0);
        const old = cost.get(next);
        if (old === undefined || c < old || (c === old && g > (gain.get(next) ?? 0) + 1e-9)) {
          cost.set(next, c);
          gain.set(next, g);
          from.set(next, cur);
          open.add(next);
        }
      }
    }
    let best: { id: number; ratio: number } | null = null;
    for (const [id, c] of cost) {
      if (c === 0) continue;
      const ratio = (gain.get(id) ?? 0) / c;
      if (!best || ratio > best.ratio + 1e-9) best = { id, ratio };
    }
    if (!best) return null;
    const ids: number[] = [];
    for (let id: number | undefined = best.id; id !== undefined && !s.taken.has(id); id = from.get(id)) ids.unshift(id);
    return { leg: { board: s.id, target: best.id, ids, cost: cost.get(best.id) ?? 0 }, ratio: best.ratio };
  }
  const order: ReadyLeg[] = [];
  for (;;) {
    let at = -1;
    candidates.forEach((c, i) => {
      if (c && (at < 0 || c.ratio > (candidates[at]?.ratio ?? 0))) at = i;
    });
    const state = states[at];
    const pick = candidates[at];
    if (!state || !pick) break;
    for (const id of pick.leg.ids) state.taken.add(id);
    order.push(pick.leg);
    candidates[at] = bestLeg(state);
  }
  orderCache.set(key, order);
  return order;
}

/** The order cut at a number of points: a stretch that does not fit whole is taken as far as the points go. */
export function readySteps(boards: readonly DaevanionBoard[], order: readonly ReadyLeg[], points: number): { ids: number[]; cost: number } {
  const costs = new Map(boards.flatMap((b) => b.nodes.map((n) => [n.id, n.cost] as const)));
  const ids: number[] = [];
  let cost = 0;
  for (const leg of order) {
    for (const id of leg.ids) {
      const c = costs.get(id) ?? 0;
      if (cost + c > points) return { ids, cost };
      cost += c;
      ids.push(id);
    }
  }
  return { ids, cost };
}

/**
 * How many points a build is cut at on boards that share them: what the player typed, else what top players have on
 * average; never below what the player has already spent there, never above what the boards take.
 */
export function buildPoints(cls: ClassName, group: readonly DaevanionBoard[], typed: number | undefined, owned: ReadonlySet<number>): { points: number; spent: number; typical: number; max: number } {
  const spent = group.reduce((s, b) => s + b.nodes.filter((n) => owned.has(n.id)).reduce((c, n) => c + n.cost, 0), 0);
  const max = group.reduce((s, b) => s + b.total, 0);
  const typical = typicalPoints(cls, group);
  return { points: Math.min(max, Math.max(spent, typed ?? typical)), spent, typical, max };
}

/** Skill glyphs of the class by how many top players take them (mean over the skill's glyphs), most picked first. */
export function topSkills(cls: ClassName, boards: readonly DaevanionBoard[] = boardsFor('global', cls)): { name: string; skill: number; rate: number; glyphs: number }[] {
  const rates = pickRates(cls);
  const sums = new Map<string, { skill: number; sum: number; n: number }>();
  for (const b of boards)
    for (const n of b.nodes)
      for (const e of n.effects) {
        if (e.skill <= 0) continue;
        const cur = sums.get(e.name) ?? { skill: e.skill, sum: 0, n: 0 };
        sums.set(e.name, { skill: e.skill, sum: cur.sum + (rates.get(n.id) ?? 0), n: cur.n + 1 });
      }
  return [...sums.entries()].map(([name, s]) => ({ name, skill: s.skill, rate: s.sum / s.n, glyphs: s.n })).sort((a, b) => b.rate - a.rate);
}

/**
 * Every stat and skill of the class's boards, most wanted first: by the mean share of top players that take its
 * glyphs. The mode puts the stats of its own board first and brings tolerances forward (PvP) or back (PvE).
 */
export function statOrder(cls: ClassName, kind: Exclude<ReadyKind, 'top'>): string[] {
  const rates = pickRates(cls);
  const sums = new Map<string, { sum: number; n: number }>();
  for (const b of boardsFor('global', cls))
    for (const n of b.nodes)
      for (const e of n.effects) {
        const cur = sums.get(e.name) ?? { sum: 0, n: 0 };
        sums.set(e.name, { sum: cur.sum + (rates.get(n.id) ?? 0), n: cur.n + 1 });
      }
  const ownBoard = kind === 'pve' ? /^(PVE|보스)/ : /^(PVP|상태이상)/;
  const score = (name: string, mean: number): number => {
    const later = kind === 'pve' && !DEFENSIVE.includes(cls) ? (PVE_LATER[name] ?? 1) : 1;
    const moved = mean * (MODE_WEIGHT[kind][name] ?? 1) * later;
    // moved forward at most to just behind what everybody takes
    return (ownBoard.test(name) ? 1000 + moved : Math.max(mean * later, Math.min(moved, 96)));
  };
  return [...sums.entries()].map(([name, s]) => ({ name, at: score(name, s.sum / s.n) })).sort((a, b) => b.at - a.at).map((x) => x.name);
}
