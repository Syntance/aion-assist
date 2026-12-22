import { z } from 'zod';
import { CLASS_NAMES, type ClassName } from '../types';
import type { DaevanionBoard, DaevanionRegion, GlyphEffect, GlyphNode } from './boards';
import { priorityWeights, type Plan, type SolveInput } from './solver';

/** Optimizer settings and the pure logic behind the optimizer window (kept out of React so it can be tested). */

export const GLYPH_MARKS = ['require', 'avoid', 'owned'] as const;
export type GlyphMark = (typeof GLYPH_MARKS)[number];

export const GUIDE_STYLES = ['corners', 'numbers', 'contrast', 'steps', 'targets'] as const;
export type GuideStyle = (typeof GUIDE_STYLES)[number];

export const planSchema = z.object({
  status: z.enum(['ok', 'conflict', 'unreachable', 'budget', 'limit']),
  steps: z.array(z.number().int()).max(2000),
  cost: z.number(),
  score: z.number(),
});

export const scopeSettingsSchema = z.object({
  budget: z.number().int().min(0).max(5000).default(0),
  /** Disabled stats may still be used as stepping stones (they only stop scoring). */
  allowConnections: z.boolean().default(false),
  /** Stat keys (Korean effect names) from most to least important. */
  priority: z.array(z.string().max(80)).max(300).default([]),
  disabled: z.array(z.string().max(80)).max(300).default([]),
  /** "At least N glyphs of this stat". */
  counts: z.record(z.string().max(80), z.number().int().min(1).max(500)).default({}),
  plan: planSchema.nullable().default(null),
});
export type ScopeSettings = z.infer<typeof scopeSettingsSchema>;

export const profileSchema = z.object({
  /** Selected board id. */
  board: z.number().int().default(0),
  /** Crystals (point pools) set to "this board only". */
  single: z.array(z.number().int()).max(20).default([]),
  marks: z.record(z.string().regex(/^\d{1,9}$/), z.enum(GLYPH_MARKS)).default({}),
  scopes: z.record(z.string().max(20), scopeSettingsSchema).default({}),
});
export type DaevanionProfile = z.infer<typeof profileSchema>;

export const placementSchema = z.object({
  x: z.number().min(-2200).max(2200).default(0),
  y: z.number().min(-1300).max(1300).default(0),
  zoom: z.number().min(0.35).max(2.5).default(1),
});
export type GuidePlacement = z.infer<typeof placementSchema>;

export const presetSchema = z.object({ name: z.string().min(1).max(40), code: z.string().max(20000), savedAt: z.number() });
export type DaevanionPreset = z.infer<typeof presetSchema>;

export const optimizerStateSchema = z.object({
  region: z.enum(['global', 'kr']).default('global'),
  cls: z.enum(CLASS_NAMES).default('gladiator'),
  profiles: z.record(z.string().max(40), profileSchema).default({}),
  guideStyle: z.enum(GUIDE_STYLES).default('corners'),
  placement: placementSchema.default({ x: 0, y: 0, zoom: 1 }),
  presets: z.array(presetSchema).max(50).default([]),
});
export type OptimizerState = z.infer<typeof optimizerStateSchema>;

export const emptyProfile = (): DaevanionProfile => ({ board: 0, single: [], marks: {}, scopes: {} });
export const emptyScope = (): ScopeSettings => ({ budget: 0, allowConnections: false, priority: [], disabled: [], counts: {}, plan: null });
export const profileKey = (region: DaevanionRegion, cls: ClassName): string => `${region}:${cls}`;

/** Damage stats first: the order a fresh scope starts with (Korean keys); the rest follow in board order. */
const DEFAULT_ORDER = ['추가 공격력', '최대 공격력', '치명타', '공격력 증가', '피해 증폭', '전투 속도', '추가 명중'];

export function selectedBoard(boards: readonly DaevanionBoard[], profile: DaevanionProfile): DaevanionBoard | undefined {
  return boards.find((b) => b.id === profile.board) ?? boards[0];
}

/** The board shares its crystal with another board and the pool is not switched to "this board only". */
export function poolBoards(boards: readonly DaevanionBoard[], board: DaevanionBoard): DaevanionBoard[] {
  return boards.filter((b) => b.currency === board.currency);
}
export const sharesPool = (boards: readonly DaevanionBoard[], board: DaevanionBoard): boolean => poolBoards(boards, board).length > 1;
export const usesPool = (boards: readonly DaevanionBoard[], board: DaevanionBoard, profile: DaevanionProfile): boolean =>
  sharesPool(boards, board) && !profile.single.includes(board.currency);

export interface Scope {
  key: string;
  boards: DaevanionBoard[];
}

export function scopeOf(boards: readonly DaevanionBoard[], board: DaevanionBoard, profile: DaevanionProfile): Scope {
  return usesPool(boards, board, profile) ? { key: `pool${board.currency}`, boards: poolBoards(boards, board) } : { key: `board${board.id}`, boards: [board] };
}

export const scopeNodes = (scope: Scope): GlyphNode[] => scope.boards.flatMap((b) => b.nodes.filter((n) => !n.start));

/** Every stat key in the scope, in default priority order. */
export function statKeys(scope: Scope): string[] {
  const seen: string[] = [];
  for (const n of scopeNodes(scope)) for (const e of n.effects) if (!seen.includes(e.name)) seen.push(e.name);
  return [...DEFAULT_ORDER.filter((k) => seen.includes(k)), ...seen.filter((k) => !DEFAULT_ORDER.includes(k))];
}

/** The scope's priority list: the saved order (unknown keys dropped), new keys appended. */
export function priorityOf(scope: Scope, settings: ScopeSettings): string[] {
  const keys = statKeys(scope);
  const saved = settings.priority.filter((k) => keys.includes(k));
  return [...saved, ...keys.filter((k) => !saved.includes(k))];
}

/** How many glyphs of the scope carry a stat. */
export function statCounts(scope: Scope): Map<string, number> {
  const out = new Map<string, number>();
  for (const n of scopeNodes(scope)) for (const e of n.effects) out.set(e.name, (out.get(e.name) ?? 0) + 1);
  return out;
}

/** The skill id behind a stat key (skill glyphs), else 0. */
export function skillOf(scope: Scope, key: string): number {
  for (const n of scopeNodes(scope)) for (const e of n.effects) if (e.name === key && e.skill > 0) return e.skill;
  return 0;
}

export const markOf = (profile: DaevanionProfile, id: number): GlyphMark | undefined => profile.marks[String(id)];
const idsWith = (profile: DaevanionProfile, mark: GlyphMark): Set<number> =>
  new Set(Object.entries(profile.marks).filter(([, m]) => m === mark).map(([id]) => Number(id)));

/** Points still to spend in the scope: every glyph that is not owned yet. */
export function maximumBudget(scope: Scope, profile: DaevanionProfile): number {
  const owned = idsWith(profile, 'owned');
  return scopeNodes(scope).filter((n) => !owned.has(n.id)).reduce((s, n) => s + n.cost, 0);
}

/** Disabled stats with "allow connections" off: such glyphs are not walked on at all (unless owned). */
export function excludedByStat(node: GlyphNode, settings: ScopeSettings, profile: DaevanionProfile): boolean {
  if (settings.allowConnections || settings.disabled.length === 0 || markOf(profile, node.id) === 'owned') return false;
  return node.effects.some((e) => settings.disabled.includes(e.name));
}

/** Toggles a mark on glyphs: marking glyphs that all have the mark already clears it. */
export function applyMark(profile: DaevanionProfile, ids: readonly number[], mark: GlyphMark): DaevanionProfile {
  const marks = { ...profile.marks };
  const all = ids.every((id) => marks[String(id)] === mark);
  for (const id of ids) {
    if (all) delete marks[String(id)];
    else marks[String(id)] = mark;
  }
  // a mark changes what is possible: drop the plans that cover the glyph
  const scopes = Object.fromEntries(Object.entries(profile.scopes).map(([k, s]) => [k, { ...s, plan: null }]));
  return { ...profile, marks, scopes };
}

/** What the solver gets for a scope (the same rules as the optimizer window shows). */
export function solveInput(scope: Scope, settings: ScopeSettings, profile: DaevanionProfile): SolveInput {
  const nodes = scopeNodes(scope);
  const inScope = new Set(nodes.map((n) => n.id));
  const enabled = priorityOf(scope, settings).filter((k) => !settings.disabled.includes(k));
  const weights = priorityWeights(scope.boards, enabled);
  if (settings.allowConnections && settings.disabled.length > 0) {
    // disabled stats are stepping stones only: they never score
    for (const n of nodes) if (n.effects.some((e) => settings.disabled.includes(e.name))) weights.delete(n.id);
  }
  const keys = statKeys(scope);
  return {
    boards: scope.boards,
    budget: Math.min(settings.budget, maximumBudget(scope, profile)),
    weights,
    required: [...idsWith(profile, 'require')].filter((id) => inScope.has(id)),
    avoid: nodes.filter((n) => markOf(profile, n.id) === 'avoid' || excludedByStat(n, settings, profile)).map((n) => n.id),
    owned: [...idsWith(profile, 'owned')].filter((id) => inScope.has(id)),
    requiredCounts: new Map(Object.entries(settings.counts).filter(([k]) => keys.includes(k))),
  };
}

/** The plan's steps on one board. */
export const stepsOn = (plan: Plan | null, board: DaevanionBoard): number[] => {
  if (!plan) return [];
  const ids = new Set(board.nodes.map((n) => n.id));
  return plan.steps.filter((id) => ids.has(id));
};

export interface BonusLine {
  key: string;
  effect: GlyphEffect;
}

/** Sum of the effects the plan unlocks, grouped by stat (and by flat / percent), in priority order. */
export function planBonuses(scope: Scope, plan: Plan | null, priority: readonly string[]): BonusLine[] {
  if (!plan) return [];
  const chosen = new Set(plan.steps);
  const sums = new Map<string, GlyphEffect>();
  for (const n of scopeNodes(scope)) {
    if (!chosen.has(n.id)) continue;
    for (const e of n.effects) {
      const key = `${e.skill > 0 ? e.skill : e.name}|${e.percent ? 1 : 0}`;
      const cur = sums.get(key);
      sums.set(key, cur ? { ...cur, value: cur.value + e.value } : { ...e });
    }
  }
  const rank = (name: string): number => {
    const i = priority.indexOf(name);
    return i < 0 ? priority.length : i;
  };
  return [...sums.entries()].map(([key, effect]) => ({ key, effect })).sort((a, b) => rank(a.effect.name) - rank(b.effect.name));
}

/** Guide marks for one board: required (also the glyphs picked to meet "at least N" targets) and the glyphs of the top two stats. */
export function guideMarks(board: DaevanionBoard, scope: Scope, settings: ScopeSettings, profile: DaevanionProfile, plan: Plan | null): { required: number[]; owned: number[]; goals: number[] } {
  const required = idsWith(profile, 'require');
  const owned = idsWith(profile, 'owned');
  if (plan) {
    const byId = new Map(scopeNodes(scope).map((n) => [n.id, n]));
    for (const [name, count] of Object.entries(settings.counts)) {
      const has = (id: number): boolean => byId.get(id)?.effects.some((e) => e.name === name) ?? false;
      let need = count - [...owned].filter(has).length - [...required].filter(has).length;
      for (const id of plan.steps) {
        if (need <= 0) break;
        if (!required.has(id) && has(id)) {
          required.add(id);
          need--;
        }
      }
    }
  }
  const top = priorityOf(scope, settings).filter((k) => !settings.disabled.includes(k)).slice(0, 2);
  const onBoard = new Set(board.nodes.map((n) => n.id));
  return {
    required: [...required].filter((id) => onBoard.has(id)),
    owned: [...owned].filter((id) => onBoard.has(id)),
    goals: board.nodes.filter((n) => n.effects.some((e) => top.includes(e.name))).map((n) => n.id),
  };
}

/** The profile with the board's "owned" marks replaced by what was read from the game screen (other marks stay). */
export function withScannedOwned(profile: DaevanionProfile, board: DaevanionBoard, owned: readonly number[]): DaevanionProfile {
  const onBoard = new Set(board.nodes.map((n) => String(n.id)));
  const marks = Object.fromEntries(Object.entries(profile.marks).filter(([id, mark]) => !(mark === 'owned' && onBoard.has(id))));
  for (const id of owned) if (onBoard.has(String(id))) marks[String(id)] = 'owned';
  return { ...profile, marks };
}

/**
 * The best build for the points already spent plus the free ones, as if nothing were unlocked yet: what the
 * unlocked glyphs are compared with to say what to take off and what to unlock instead.
 */
export function rebuildInput(scope: Scope, settings: ScopeSettings, profile: DaevanionProfile): SolveInput {
  const nodes = scopeNodes(scope);
  const spent = nodes.filter((n) => markOf(profile, n.id) === 'owned').reduce((s, n) => s + n.cost, 0);
  const fresh: DaevanionProfile = { ...profile, marks: Object.fromEntries(Object.entries(profile.marks).filter(([, mark]) => mark !== 'owned')) };
  return solveInput(scope, { ...settings, budget: settings.budget + spent }, fresh);
}
