import { z } from 'zod';
import { GUIDE_STYLES, placementSchema } from './planner';

/** The in-game guide: what the optimizer window sends to the overlay (through the main process). */

const id = z.number().int().min(0).max(1_000_000);

export const guideSchema = z.object({
  title: z.string().max(80),
  /** Glyph cells of the board: [id, row, col] (1-based grid of 15×15). */
  cells: z.array(z.tuple([id, z.number().int().min(1).max(15), z.number().int().min(1).max(15)])).max(225),
  steps: z.array(id).max(225),
  required: z.array(id).max(225),
  owned: z.array(id).max(225),
  goals: z.array(id).max(225),
  /** Unlocked glyphs the better build leaves out (drawn as "take off"). */
  remove: z.array(id).max(225).default([]),
  /** Row and column of the start glyph (the screen reading walks out from it). */
  start: z.tuple([z.number().int().min(1).max(15), z.number().int().min(1).max(15)]).nullable().default(null),
  style: z.enum(GUIDE_STYLES),
  cursor: z.number().int().min(0).max(225),
  placement: placementSchema,
});
export type DaevanionGuide = z.infer<typeof guideSchema>;

/** Game window area in overlay coordinates (CSS px), or null while unknown. */
export interface GuideArea {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GuideView {
  guide: DaevanionGuide | null;
  area: GuideArea | null;
  /** The board is being read from the screen: the guide hides for that moment. */
  scanning?: boolean;
}

/** What reading the board from the screen found (sent to the optimizer window). */
export interface ScanResult {
  /** Board title of the guide that was lined up. */
  title: string;
  owned: number[];
  sure: boolean;
  /** Where the guide was snapped onto the glyphs (null: left as it was). */
  placement: z.infer<typeof placementSchema> | null;
  /** Why nothing could be read (no guide shown, no picture). */
  error: string | null;
}

export const guideAdjustSchema = z.object({
  dx: z.number().min(-500).max(500).default(0),
  dy: z.number().min(-500).max(500).default(0),
  zoom: z.number().min(-1).max(1).default(0),
  step: z.number().int().min(-225).max(225).default(0),
  reset: z.boolean().default(false),
});
export type GuideAdjust = z.input<typeof guideAdjustSchema>;

/** Grid geometry of the game's Daevanion window, on a 2560×1440 reference screen: 84 px per glyph cell. */
export const CELL = 84;
export const BOARD_SIZE = CELL * 15;
const OFFSET_X = -271;
const OFFSET_Y = 69;

/** Where the board sits in the game area (CSS px). The placement shifts and scales it to match the game. */
export function guideBounds(area: GuideArea, placement: z.infer<typeof placementSchema>): GuideArea {
  const unit = Math.min(area.w / 2560, area.h / 1440);
  const size = BOARD_SIZE * unit * placement.zoom;
  return {
    x: area.x + area.w / 2 + (placement.x + OFFSET_X) * unit - size / 2,
    y: area.y + area.h / 2 + (placement.y + OFFSET_Y) * unit - size / 2,
    w: size,
    h: size,
  };
}

/** The placement that puts the board at this box (the inverse of guideBounds), kept in range. */
export function placementFor(area: GuideArea, box: { x: number; y: number; w: number }): z.infer<typeof placementSchema> {
  const unit = Math.min(area.w / 2560, area.h / 1440);
  const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
  const zoom = clamp(Math.round((box.w / (BOARD_SIZE * unit)) * 1000) / 1000, 0.35, 2.5);
  const size = BOARD_SIZE * unit * zoom;
  return {
    x: clamp(Math.round((box.x + size / 2 - area.x - area.w / 2) / unit - OFFSET_X), -2200, 2200),
    y: clamp(Math.round((box.y + size / 2 - area.y - area.h / 2) / unit - OFFSET_Y), -1300, 1300),
    zoom,
  };
}

/** Applies a nudge from the guide's controls; placement stays in range. */
export function adjustGuide(guide: DaevanionGuide, raw: GuideAdjust): DaevanionGuide {
  const a = guideAdjustSchema.parse(raw);
  const p = a.reset ? { x: 0, y: 0, zoom: 1 } : guide.placement;
  const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
  return {
    ...guide,
    cursor: clamp(guide.cursor + a.step, 0, guide.steps.length),
    placement: {
      x: clamp(p.x + a.dx, -2200, 2200),
      y: clamp(p.y + a.dy, -1300, 1300),
      zoom: clamp(Math.round((p.zoom + a.zoom) * 1000) / 1000, 0.35, 2.5),
    },
  };
}
