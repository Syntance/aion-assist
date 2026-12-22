import { z } from 'zod';
import type { ClassName } from '../types';
import raw from './data.json';

/** Daevanion boards: one 15×15 grid per Empyrean Lord and class, glyphs joined to their up/down/left/right neighbours. */

export const GRID = 15;

const effectSchema = z.object({ name: z.string(), value: z.number(), percent: z.boolean(), skill: z.number().int() });
const boardDefSchema = z.object({ id: z.number().int(), name: z.string(), level: z.number().int(), currency: z.number().int(), layout: z.number().int() });
const dataSchema = z.object({
  boards: z.object({ kr: z.array(boardDefSchema), global: z.array(boardDefSchema) }),
  cells: z.array(z.object({ grade: z.string(), cost: z.number().int(), effects: z.array(effectSchema) })),
  layouts: z.array(z.array(z.number().int()).length(GRID * GRID)),
  names: z.object({
    boards: z.record(z.string(), z.string()),
    stats: z.record(z.string(), z.string()),
    statsGlobal: z.record(z.string(), z.string()),
    skills: z.record(z.string(), z.string()),
  }),
});

const DATA = dataSchema.parse(raw);

export type DaevanionRegion = 'global' | 'kr';
export type GlyphEffect = z.infer<typeof effectSchema>;

export interface GlyphNode {
  /** board id × 10000 + 1 + cell index (row-major on the 15×15 grid). */
  id: number;
  /** 1-based grid row and column. */
  row: number;
  col: number;
  grade: string;
  start: boolean;
  cost: number;
  effects: GlyphEffect[];
  neighbors: number[];
}

export interface DaevanionBoard {
  /** class number × 10 + board number (11 = Gladiator Nezekan). */
  id: number;
  /** Korean name, the key of every name table. */
  name: string;
  level: number;
  /** Which crystal pays for the board: boards with the same crystal share one point pool. */
  currency: number;
  nodes: GlyphNode[];
  /** Sum of all glyph costs (what unlocking the whole board takes). */
  total: number;
}

/** Class order of the board ids (1x = Gladiator … 9x = Brawler). */
export const DAEVANION_CLASSES: readonly ClassName[] = ['gladiator', 'templar', 'ranger', 'assassin', 'spiritmaster', 'sorcerer', 'cleric', 'chanter', 'brawler'];

const cache = new Map<string, DaevanionBoard[]>();

export function boardsFor(region: DaevanionRegion, cls: ClassName): DaevanionBoard[] {
  const key = `${region}:${cls}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const job = DAEVANION_CLASSES.indexOf(cls) + 1;
  const list = DATA.boards[region].filter((b) => Math.floor(b.id / 10) === job).map(buildBoard);
  cache.set(key, list);
  return list;
}

function buildBoard(def: z.infer<typeof boardDefSchema>): DaevanionBoard {
  const layout = DATA.layouts[def.layout];
  if (!layout) throw new Error(`Daevanion layout ${def.layout} missing`);
  const base = def.id * 10000 + 1;
  const has = (i: number): boolean => (layout[i] ?? -1) >= 0;
  const nodes: GlyphNode[] = [];
  for (let i = 0; i < layout.length; i++) {
    const cellIndex = layout[i] ?? -1;
    if (cellIndex < 0) continue;
    const cell = DATA.cells[cellIndex];
    if (!cell) throw new Error(`Daevanion cell ${cellIndex} missing`);
    const row = Math.floor(i / GRID) + 1;
    const col = (i % GRID) + 1;
    const neighbors: number[] = [];
    if (row > 1 && has(i - GRID)) neighbors.push(base + i - GRID);
    if (col > 1 && has(i - 1)) neighbors.push(base + i - 1);
    if (col < GRID && has(i + 1)) neighbors.push(base + i + 1);
    if (row < GRID && has(i + GRID)) neighbors.push(base + i + GRID);
    nodes.push({ id: base + i, row, col, grade: cell.grade, start: cell.grade === 'Start', cost: cell.cost, effects: cell.effects, neighbors });
  }
  return { id: def.id, name: def.name, level: def.level, currency: def.currency, nodes, total: nodes.reduce((s, n) => s + n.cost, 0) };
}

/** English board name (as the game shows it). */
export const boardName = (board: DaevanionBoard): string => DATA.names.boards[board.name] ?? board.name;

/** Display name of a glyph effect: the skill name for skill glyphs, else the stat name (the Global client renames a few stats). */
export function effectName(effect: GlyphEffect, region: DaevanionRegion): string {
  if (effect.skill > 0) return DATA.names.skills[String(effect.skill)] ?? effect.name;
  return (region === 'global' ? DATA.names.statsGlobal[effect.name] : DATA.names.stats[effect.name]) ?? effect.name;
}

/** Display name of a stat key (the Korean effect name). */
export function statName(key: string, region: DaevanionRegion, skill = 0): string {
  return effectName({ name: key, value: 0, percent: false, skill }, region);
}

export const formatEffectValue = (effect: GlyphEffect): string => {
  const v = Math.round(effect.value * 1000) / 1000;
  return `${v >= 0 ? '+' : ''}${v.toLocaleString('pl-PL')}${effect.percent ? '%' : ''}`;
};

