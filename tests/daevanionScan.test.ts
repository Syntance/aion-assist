import { describe, expect, it } from 'vitest';
import { boardChanges, cellScore, classifyOwned, findBoard, fitGrid, type CellSample } from '../src/shared/daevanion/scan';
import { boardsFor } from '../src/shared/daevanion/boards';
import { emptyProfile, emptyScope, rebuildInput, scopeOf, withScannedOwned } from '../src/shared/daevanion/planner';

/** A 15×15 grid of samples: lit cells score high, the rest low (with a little noise). */
function grid(lit: Set<string>): CellSample[] {
  const out: CellSample[] = [];
  let id = 1;
  for (let row = 1; row <= 15; row++)
    for (let col = 1; col <= 15; col++) {
      if (row === 8 && col === 8) continue; // the start glyph is not one of the cells
      const on = lit.has(`${row},${col}`);
      out.push({ id: id++, row, col, score: (on ? 0.62 : 0.18) + ((row * 7 + col * 3) % 5) * 0.01 });
    }
  return out;
}

describe('reading the Daevanion board from the screen', () => {
  it('takes the lit glyphs that join the start, and leaves a lone lit one out', () => {
    const samples = grid(new Set(['8,9', '8,10', '7,10', '2,2']));
    const out = classifyOwned(samples, [8, 8]);
    expect(out.sure).toBe(true);
    const at = (r: number, c: number) => samples.find((s) => s.row === r && s.col === c)?.id;
    expect(out.owned).toEqual([at(7, 10), at(8, 9), at(8, 10)].sort((a, b) => (a ?? 0) - (b ?? 0)));
  });

  it('is not sure when nothing stands out (nothing unlocked, or not the board)', () => {
    const flat = grid(new Set()).map((s) => ({ ...s, score: 0.3 + (s.id % 3) * 0.01 }));
    expect(classifyOwned(flat, [8, 8])).toEqual({ owned: [], sure: false });
  });

  it('scores a coloured bright square above a grey dark one', () => {
    const w = 20;
    const h = 10;
    const bmp = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const lit = x >= 10;
        bmp.set(lit ? [40, 160, 240, 255] : [60, 60, 60, 255], i); // BGRA
      }
    expect(cellScore(bmp, w, h, 15, 5, 3)).toBeGreaterThan(cellScore(bmp, w, h, 4, 5, 3) * 2);
  });

  it('says what to take off and what to unlock', () => {
    expect(boardChanges([1, 2, 3], [2, 3, 4, 5])).toEqual({ remove: [1], add: [4, 5], keep: [2, 3] });
  });

  it('marks the read glyphs as owned and rebuilds with the spent points back in the budget', () => {
    const boards = boardsFor('global', 'gladiator');
    const board = boards[0];
    if (!board) throw new Error('no board');
    const start = board.nodes.find((n) => n.start);
    const next = start?.neighbors[0];
    if (next === undefined) throw new Error('no start neighbour');
    const profile = withScannedOwned({ ...emptyProfile(), marks: { '1': 'avoid' } }, board, [next]);
    expect(profile.marks[String(next)]).toBe('owned');
    expect(profile.marks['1']).toBe('avoid');
    const scope = scopeOf(boards, board, profile);
    const cost = board.nodes.find((n) => n.id === next)?.cost ?? 0;
    const input = rebuildInput(scope, { ...emptyScope(), budget: 10 }, profile);
    expect(input.budget).toBe(10 + cost);
    expect([...(input.owned ?? [])]).toEqual([]);
  });
});

describe('snapping the grid onto the glyphs', () => {
  it('finds the real grid when the hand-placed one is 5 % too big and shifted', () => {
    // a picture of a 15×15 board: 40 px squares from (100, 60), glyphs 28 px wide, every other one lit
    const real = { x: 100, y: 60, cell: 40 };
    const w = 800;
    const h = 720;
    const bmp = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) bmp.set([30, 22, 18, 255], i * 4); // dark background
    const cells: [number, number, number][] = [];
    let id = 1;
    for (let row = 1; row <= 15; row++)
      for (let col = 1; col <= 15; col++) {
        if ((row * 31 + col * 17) % 10 < 3) continue; // gaps between glyphs, as on the real boards
        cells.push([id++, row, col]);
        const lit = ((row * 7919 + col * 104729) % 13) < 5; // an uneven pattern, like a real board
        const cx = real.x + (col - 0.5) * real.cell;
        const cy = real.y + (row - 0.5) * real.cell;
        for (let y = Math.round(cy - 14); y < cy + 14; y++)
          for (let x = Math.round(cx - 14); x < cx + 14; x++) bmp.set(lit ? [40, 170, 240, 255] : [70, 70, 70, 255], (y * w + x) * 4);
      }
    const hand = { x: real.x - 25, y: real.y + 9, cell: real.cell * 1.05 };
    const fit = fitGrid(bmp, w, h, cells, hand);
    expect(Math.abs(fit.cell - real.cell)).toBeLessThan(0.8);
    expect(Math.abs(fit.x - real.x)).toBeLessThan(6);
    expect(Math.abs(fit.y - real.y)).toBeLessThan(6);
  });
});

describe('finding the board without any help', () => {
  const nodes = boardsFor('global', 'assassin')[4]?.nodes ?? [];
  const cells = nodes.filter((n) => !n.start).map((n): [number, number, number] => [n.id, n.row, n.col]);
  const start = nodes.find((n) => n.start);
  const startCell: [number, number] = [start?.row ?? 8, start?.col ?? 8];
  const w = 1280;
  const h = 720;
  /** A picture of the board: dark background, locked glyphs grey, glyphs near the start lit. */
  const picture = (real: { x: number; y: number; cell: number } | null): Uint8Array => {
    const bmp = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) bmp.set([30, 22, 18, 255], i * 4);
    if (!real) return bmp;
    for (const n of nodes) {
      const lit = Math.abs(n.row - startCell[0]) + Math.abs(n.col - startCell[1]) <= 3;
      const cx = real.x + (n.col - 0.5) * real.cell;
      const cy = real.y + (n.row - 0.5) * real.cell;
      const half = real.cell * 0.35;
      for (let y = Math.round(cy - half); y < cy + half; y++) for (let x = Math.round(cx - half); x < cx + half; x++) bmp.set(lit ? [40, 170, 240, 255] : [70, 70, 70, 255], (y * w + x) * 4);
    }
    return bmp;
  };

  it('locks onto a board moved over a square and 15 % smaller than usual', () => {
    const real = { x: 210, y: 70, cell: 36 };
    const usual = { x: real.x - 72, y: real.y + 12, cell: 42 };
    const grid = findBoard(picture(real), w, h, cells, startCell, usual);
    expect(grid).not.toBeNull();
    expect(Math.abs((grid?.cell ?? 0) - real.cell)).toBeLessThan(0.8);
    expect(Math.abs((grid?.x ?? 0) - real.x)).toBeLessThan(7);
    expect(Math.abs((grid?.y ?? 0) - real.y)).toBeLessThan(7);
  });

  it('says there is no board on an empty screen', () => {
    expect(findBoard(picture(null), w, h, cells, startCell, { x: 200, y: 60, cell: 38 })).toBeNull();
  });
});
