import { z } from 'zod';
import { placementSchema } from './planner';

/** Finding the game's Daevanion board on a screenshot: what the optimizer asks for and where the board usually is. */

const line = z.number().int().min(1).max(15);

export const scanRequestSchema = z.object({
  /** Glyph cells of the board: [id, row, col] (1-based grid of 15×15), without the start glyph. */
  cells: z.array(z.tuple([z.number().int().min(0).max(1_000_000), line, line])).min(4).max(225),
  /** Row and column of the start glyph (the reading walks out from it). */
  start: z.tuple([line, line]).nullable(),
  /** Where the board was found last time. */
  placement: placementSchema,
});
export type ScanRequest = z.infer<typeof scanRequestSchema>;

/** Game window area in screen coordinates (DIP). */
export interface ScreenArea {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What reading the board from the screen found. */
export interface ScanResult {
  owned: number[];
  sure: boolean;
  /** Where the board was found (null: nothing to remember). */
  placement: z.infer<typeof placementSchema> | null;
  /** Why nothing could be read. */
  error: string | null;
}

/** Grid geometry of the game's Daevanion window, on a 2560×1440 reference screen: 84 px per glyph cell. */
export const CELL = 84;
export const BOARD_SIZE = CELL * 15;
const OFFSET_X = -271;
const OFFSET_Y = 69;

/** Where the board sits in the game area. The placement shifts and scales it from the usual place. */
export function boardBox(area: ScreenArea, placement: z.infer<typeof placementSchema>): ScreenArea {
  const unit = Math.min(area.w / 2560, area.h / 1440);
  const size = BOARD_SIZE * unit * placement.zoom;
  return {
    x: area.x + area.w / 2 + (placement.x + OFFSET_X) * unit - size / 2,
    y: area.y + area.h / 2 + (placement.y + OFFSET_Y) * unit - size / 2,
    w: size,
    h: size,
  };
}

/** The placement that puts the board at this box (the inverse of boardBox), kept in range. */
export function placementFor(area: ScreenArea, box: { x: number; y: number; w: number }): z.infer<typeof placementSchema> {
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
