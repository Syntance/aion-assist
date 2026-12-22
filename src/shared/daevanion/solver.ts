import type { DaevanionBoard, GlyphNode } from './boards';

/**
 * Daevanion path optimizer: picks the glyphs to unlock so that the unlocked set stays connected to the board's
 * start glyph, fits the point budget, holds every required / owned glyph, skips the avoided ones, has at least
 * N glyphs of chosen stats, and scores the most by stat priorities.
 *
 * This is a maximum-weight connected subgraph problem with a budget (NP-hard in general). The boards are small grids
 * with holes, so it is solved exactly with a frontier dynamic program: glyphs are taken one by one in grid order and
 * the state remembers, for the glyphs still touching unprocessed ones, which are taken and which of them are already
 * joined. Each state keeps a Pareto list (cost -> best score). Boards that share a point pool are then combined with a
 * knapsack over their Pareto lists.
 */

export type PlanStatus = 'ok' | 'conflict' | 'unreachable' | 'budget' | 'limit';

export interface Plan {
  status: PlanStatus;
  /** Glyphs to unlock, board by board, each board in an order that keeps every step connected (owned glyphs left out). */
  steps: number[];
  cost: number;
  score: number;
}

export interface SolveInput {
  boards: readonly DaevanionBoard[];
  budget: number;
  /** Score of each glyph (glyphs missing from the map score 0). */
  weights: ReadonlyMap<number, number>;
  required?: Iterable<number>;
  avoid?: Iterable<number>;
  /** Already unlocked in game: free, always part of the path. */
  owned?: Iterable<number>;
  /** At least this many glyphs carrying a stat (stat key -> count). */
  requiredCounts?: ReadonlyMap<string, number>;
  /** Stops a search that grows past this many list operations (status "limit"). */
  maxWork?: number;
  /** Checked now and then; return true to stop (throws AbortError). */
  cancelled?: () => boolean;
}

interface Link {
  readonly id: number;
  readonly prev: Link | null;
}

interface Entry {
  cost: number;
  score: number;
  sel: Link | null;
}

interface Allocation {
  cost: number;
  score: number;
  /** The entries picked for each board so far (one per board). */
  parts: (Link | null)[];
}

const failed = (status: PlanStatus): Plan => ({ status, steps: [], cost: 0, score: 0 });

class SearchLimit extends Error {}

/**
 * Stat weights from a priority list (first = most important): each glyph scores, for every effect of a listed stat,
 * 1000 × rank × |value| / (the largest |value| of that stat in scope), at least 1. Rank of the first of n stats is n.
 */
export function priorityWeights(boards: readonly DaevanionBoard[], priority: readonly string[]): Map<number, number> {
  const names = [...new Set(priority)];
  const rank = new Map(names.map((name, i) => [name, names.length - i]));
  const nodes = boards.flatMap((b) => b.nodes.filter((n) => !n.start));
  const largest = new Map<string, number>();
  for (const n of nodes)
    for (const e of n.effects) if (rank.has(e.name) && e.value !== 0) largest.set(e.name, Math.max(largest.get(e.name) ?? 0, Math.abs(e.value)));
  const weights = new Map<number, number>();
  for (const n of nodes) {
    let w = 0;
    for (const e of n.effects) {
      const max = largest.get(e.name);
      const r = rank.get(e.name);
      if (e.value === 0 || max === undefined || r === undefined) continue;
      w += Math.max(1, Math.round((1000 * r * Math.abs(e.value)) / max));
    }
    if (w > 0) weights.set(n.id, w);
  }
  return weights;
}

/** Glyphs reachable from the start without stepping on a blocked glyph. */
function reachable(board: DaevanionBoard, allow: (id: number) => boolean): Set<number> {
  const map = new Map(board.nodes.map((n) => [n.id, n]));
  const start = board.nodes.find((n) => n.start);
  const seen = new Set<number>();
  if (!start) return seen;
  seen.add(start.id);
  const queue: GlyphNode[] = [start];
  for (let node = queue.pop(); node; node = queue.pop()) {
    for (const id of node.neighbors) {
      const next = map.get(id);
      if (next && allow(id) && !seen.has(id)) {
        seen.add(id);
        queue.push(next);
      }
    }
  }
  return seen;
}

/** Keeps a Pareto list: sorted by cost, strictly rising score. Both inputs must already be Pareto lists. */
function mergeFronts(a: Entry[], b: Entry[]): Entry[] {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  const out: Entry[] = [];
  let i = 0;
  let j = 0;
  let best = -Infinity;
  while (i < a.length || j < b.length) {
    let e: Entry;
    const x = a[i];
    const y = b[j];
    if (x && (!y || x.cost < y.cost || (x.cost === y.cost && x.score >= y.score))) {
      e = x;
      i++;
    } else if (y) {
      e = y;
      j++;
    } else break;
    if (e.score > best) {
      out.push(e);
      best = e.score;
    }
  }
  return out;
}

/** Counting targets ("at least N glyphs of a stat"): one capped counter per target, packed in the state key. */
interface Targets {
  goals: number[];
  /** glyph id -> indexes of the targets it counts for */
  members: Map<number, number[]>;
}

const countsKey = (counts: readonly number[]): string => String.fromCharCode(...counts);
const goalKey = (t: Targets): string => countsKey(t.goals);

function joinCounts(t: Targets, a: string, b: string): string {
  if (t.goals.length === 0) return '';
  const out: number[] = [];
  for (let i = 0; i < t.goals.length; i++) out.push(Math.min(t.goals[i] ?? 0, a.charCodeAt(i) + b.charCodeAt(i)));
  return countsKey(out);
}

interface BoardInput {
  nodes: GlyphNode[];
  budget: number;
  weights: ReadonlyMap<number, number>;
  must: Set<number>;
  free: Set<number>;
  targets: Targets;
  work: { left: number };
  cancelled?: () => boolean;
}

/**
 * Frontier DP over one board. Returns, per counter state, the Pareto list of connected glyph sets that contain the start.
 */
function solveBoard(input: BoardInput): Map<string, Entry[]> {
  const { nodes, budget, weights, must, free, targets, work, cancelled } = input;
  const order = pickOrder(nodes);
  const pos = new Map(order.map((n, i) => [n.id, i]));
  // a glyph leaves the frontier once its last neighbour (in processing order) has been decided
  const leaveAt = order.map((n, i) => n.neighbors.reduce((m, id) => Math.max(m, pos.get(id) ?? -1), i));
  const zeroCounts = countsKey(targets.goals.map(() => 0));

  let active: number[] = []; // processing positions of the frontier glyphs, ascending
  // state key = labels of the frontier glyphs (0 = not taken, k = component k) + '|' + done flag + counters
  let states = new Map<string, Entry[]>([['|0' + zeroCounts, [{ cost: 0, score: 0, sel: null }]]]);

  for (let p = 0; p < order.length; p++) {
    if (cancelled?.()) throw new DOMException('cancelled', 'AbortError');
    const node = order[p];
    if (!node) continue;
    const isFree = free.has(node.id);
    const cost = isFree ? 0 : node.cost;
    const score = isFree ? 0 : (weights.get(node.id) ?? 0);
    const forcedIn = must.has(node.id);
    const memberOf = targets.members.get(node.id) ?? [];
    const ext = [...active, p];
    const neighborSlots = node.neighbors.map((id) => ext.indexOf(pos.get(id) ?? -1)).filter((s) => s >= 0 && s < active.length);
    const staying: number[] = [];
    const leaving: number[] = [];
    ext.forEach((q, slot) => ((leaveAt[q] ?? q) <= p ? leaving : staying).push(slot));
    const next = new Map<string, Entry[]>();
    const put = (key: string, list: Entry[]): void => {
      if (list.length === 0) return;
      work.left -= list.length;
      if (work.left < 0) throw new SearchLimit();
      const cur = next.get(key);
      next.set(key, cur ? mergeFronts(cur, list) : list);
    };

    for (const [key, list] of states) {
      const bar = key.indexOf('|');
      const labels: number[] = [];
      for (let i = 0; i < bar; i++) labels.push(key.charCodeAt(i));
      const done = key.charCodeAt(bar + 1) === 49; // '1'
      const counts = key.slice(bar + 2);

      // option 1: leave the glyph out
      if (!forcedIn) {
        const k = transition([...labels, 0], staying, leaving, done);
        if (k !== null) put(k + counts, list);
      }
      // option 2: take it (never after the path was closed)
      if (!done && list.length > 0 && (list[0]?.cost ?? 0) + cost <= budget) {
        const fresh = 1 + labels.reduce((m, l) => Math.max(m, l), 0);
        const lab = [...labels, fresh];
        for (const s of neighborSlots) {
          const old = lab[s] ?? 0;
          if (old > 0 && old !== fresh) for (let i = 0; i < lab.length; i++) if (lab[i] === old) lab[i] = fresh;
        }
        const k = transition(lab, staying, leaving, false);
        if (k !== null) {
          let c = counts;
          if (memberOf.length > 0) {
            const arr = [...counts].map((ch) => ch.charCodeAt(0));
            for (const t of memberOf) arr[t] = Math.min(targets.goals[t] ?? 0, (arr[t] ?? 0) + 1);
            c = countsKey(arr);
          }
          const taken: Entry[] = [];
          for (const e of list) {
            const nc = e.cost + cost;
            if (nc > budget) break;
            taken.push({ cost: nc, score: e.score + score, sel: { id: node.id, prev: e.sel } });
          }
          put(k + c, taken);
        }
      }
    }
    active = staying.map((s) => ext[s] ?? 0);
    states = next;
    if (states.size === 0) break;
  }

  const result = new Map<string, Entry[]>();
  for (const [key, list] of states) {
    // all glyphs decided: the frontier is empty and the path must have been closed
    if (!key.startsWith('|1')) continue;
    result.set(key.slice(2), list);
  }
  return result;
}

/**
 * Drops the glyphs that left the frontier. A taken glyph whose component has no glyph left on the frontier closes
 * that component: allowed only when nothing else is taken (then it is the final path and the "done" flag is set).
 * Returns the new key prefix (labels + '|' + done) or null for a dead state.
 */
function transition(labels: number[], staying: number[], leaving: number[], done: boolean): string | null {
  const alive = new Set<number>();
  for (const s of staying) if ((labels[s] ?? 0) > 0) alive.add(labels[s] ?? 0);
  let closing = 0;
  for (const s of leaving) {
    const l = labels[s] ?? 0;
    if (l === 0 || alive.has(l)) continue;
    if (closing !== 0 && closing !== l) return null; // two separate pieces end here
    closing = l;
  }
  let closed = done;
  if (closing !== 0) {
    // a finished piece must be the whole path
    if (done || alive.size > 0) return null;
    closed = true;
  }
  // canonical relabel of the staying glyphs (first appearance = 1, 2, …)
  const map = new Map<number, number>();
  let out = '';
  for (const s of staying) {
    const l = labels[s] ?? 0;
    if (l === 0) {
      out += '\u0000';
      continue;
    }
    let m = map.get(l);
    if (m === undefined) {
      m = map.size + 1;
      map.set(l, m);
    }
    out += String.fromCharCode(m);
  }
  return `${out}|${closed ? '1' : '0'}`;
}

/** Row-major or column-major order, whichever keeps the frontier smaller. */
function pickOrder(nodes: GlyphNode[]): GlyphNode[] {
  const byRow = [...nodes].sort((a, b) => a.row - b.row || a.col - b.col);
  const byCol = [...nodes].sort((a, b) => a.col - b.col || a.row - b.row);
  return frontierWidth(byCol) < frontierWidth(byRow) ? byCol : byRow;
}

function frontierWidth(order: GlyphNode[]): number {
  const pos = new Map(order.map((n, i) => [n.id, i]));
  const ids = new Set(order.map((n) => n.id));
  let widest = 0;
  for (let p = 0; p < order.length; p++) {
    let width = 0;
    for (let q = 0; q <= p; q++) {
      const n = order[q];
      if (n && n.neighbors.some((id) => ids.has(id) && (pos.get(id) ?? -1) > p)) width++;
    }
    widest = Math.max(widest, width);
  }
  return widest;
}

/** Orders one board's chosen glyphs so each step touches an earlier one (depth-first from the start). */
function walk(board: GlyphNode[], chosen: Set<number>, free: Set<number>): number[] | null {
  const map = new Map(board.map((n) => [n.id, n]));
  const start = board.find((n) => n.start);
  if (!start) return null;
  const left = new Set(chosen);
  left.add(start.id);
  const out: number[] = [];
  const visit = (id: number): void => {
    if (!left.delete(id)) return;
    if (!free.has(id)) out.push(id);
    for (const n of map.get(id)?.neighbors ?? []) visit(n);
  };
  visit(start.id);
  return left.size === 0 ? out : null;
}

export function solve(input: SolveInput): Plan {
  const { boards, budget, weights } = input;
  const must = new Set(input.required ?? []);
  const avoid = new Set(input.avoid ?? []);
  const free = new Set(input.owned ?? []);
  const ids = new Set<number>();
  for (const b of boards) {
    const starts = b.nodes.filter((n) => n.start);
    const start = starts[0];
    if (starts.length !== 1 || !start) return failed('conflict');
    for (const n of b.nodes) {
      if (ids.has(n.id) || (!n.start && n.cost <= 0)) return failed('conflict');
      ids.add(n.id);
    }
    free.add(start.id);
  }
  for (const id of free) must.add(id);
  if (boards.length === 0 || budget < 0) return failed('conflict');
  for (const id of must) if (avoid.has(id) || !ids.has(id)) return failed('conflict');
  for (const id of avoid) if (!ids.has(id)) return failed('conflict');
  for (const w of weights.values()) if (w < 0) return failed('conflict');

  const graphs: GlyphNode[][] = [];
  for (const b of boards) {
    const open = reachable(b, (id) => !avoid.has(id));
    if (b.nodes.some((n) => must.has(n.id) && !open.has(n.id))) return failed('unreachable');
    // owned glyphs must hang together from the start
    const existing = reachable(b, (id) => free.has(id));
    if (b.nodes.some((n) => free.has(n.id) && !existing.has(n.id))) return failed('conflict');
    graphs.push(b.nodes.filter((n) => open.has(n.id)));
  }

  // "at least N glyphs of a stat" targets
  const targets: Targets = { goals: [], members: new Map() };
  const counts = input.requiredCounts ?? new Map<string, number>();
  if (counts.size > 0) {
    const pool = graphs.flat().filter((n) => !n.start);
    for (const [name, count] of counts) {
      const holders = pool.filter((n) => n.effects.some((e) => e.name === name)).map((n) => n.id);
      if (count < 1) return failed('conflict');
      if (count > holders.length) return failed('unreachable');
      if (count === holders.length) {
        for (const id of holders) must.add(id);
        continue;
      }
      const need = count - holders.filter((id) => must.has(id)).length;
      if (need <= 0) continue;
      const t = targets.goals.length;
      if (t >= 16 || need > 60000) return failed('limit');
      targets.goals.push(need);
      for (const id of holders) if (!must.has(id)) targets.members.set(id, [...(targets.members.get(id) ?? []), t]);
    }
    if (targets.goals.length > 0) {
      // cheap first try: the best plan without the counters often meets them already
      const plain = solve({ ...input, required: must, requiredCounts: new Map(), owned: input.owned });
      if (plain.status !== 'ok') return plain;
      const got = targets.goals.map(() => 0);
      for (const id of plain.steps) for (const t of targets.members.get(id) ?? []) got[t] = (got[t] ?? 0) + 1;
      if (got.every((g, t) => g >= (targets.goals[t] ?? 0))) return plain;
    }
  }

  const work = { left: input.maxWork ?? 60_000_000 };
  const goal = goalKey(targets);
  try {
    // knapsack over boards: counters key -> Pareto list of allocations
    let acc = new Map<string, Allocation[]>([[countsKey(targets.goals.map(() => 0)), [{ cost: 0, score: 0, parts: [] }]]]);
    for (let bi = 0; bi < graphs.length; bi++) {
      const graph = graphs[bi] ?? [];
      const boardBudget = Math.min(budget, graph.filter((n) => !free.has(n.id)).reduce((s, n) => s + n.cost, 0));
      const fronts = solveBoard({ nodes: graph, budget: boardBudget, weights, must, free, targets, work, cancelled: input.cancelled });
      const next = new Map<string, Allocation[]>();
      for (const [ka, la] of acc) {
        for (const [kb, lb] of fronts) {
          const key = joinCounts(targets, ka, kb);
          next.set(key, combine(la, lb, budget, next.get(key)));
        }
      }
      if (next.size === 0) return failed('budget');
      acc = next;
    }
    const final = acc.get(goal);
    const best = final?.[final.length - 1];
    if (!best) return failed('budget');
    const steps: number[] = [];
    for (let bi = 0; bi < graphs.length; bi++) {
      const chosen = new Set<number>();
      for (let l = best.parts[bi] ?? null; l; l = l.prev) chosen.add(l.id);
      const order = walk(graphs[bi] ?? [], chosen, free);
      if (!order) return failed('unreachable');
      steps.push(...order);
    }
    return { status: 'ok', steps, cost: best.cost, score: best.score };
  } catch (err) {
    if (err instanceof SearchLimit) return failed('limit');
    throw err;
  }
}

function combine(prev: Allocation[], next: Entry[], budget: number, current: Allocation[] | undefined): Allocation[] {
  const byCost = new Map<number, Allocation>();
  for (const a of current ?? []) byCost.set(a.cost, a);
  for (const a of prev) {
    for (const e of next) {
      const cost = a.cost + e.cost;
      if (cost > budget) break;
      const score = a.score + e.score;
      const cur = byCost.get(cost);
      if (!cur || cur.score < score) byCost.set(cost, { cost, score, parts: [...a.parts, e.sel] });
    }
  }
  const out: Allocation[] = [];
  for (const a of [...byCost.values()].sort((x, y) => x.cost - y.cost)) {
    const last = out[out.length - 1];
    if (!last || a.score > last.score) out.push(a);
  }
  return out;
}
