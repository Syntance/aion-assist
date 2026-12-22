import { describe, expect, it } from 'vitest';
import { boardChanges, cellScore, classifyOwned, type CellSample } from '../src/shared/daevanion/scan';
import { boardsFor } from '../src/shared/daevanion/boards';
import { emptyProfile, emptyScope, rebuildInput, scopeOf, withScannedOwned } from '../src/shared/daevanion/planner';

/** A 15×15 grid of samples: lit cells score high, the rest low (with a little noise). */
function grid(lit: Set<string>): CellSample[] {
  const out: CellSample[] = [];
  let id = 1;
  for (let row = 1; row <= 15; row++)
    for (let col = 1; col <= 15; col++) {
      if (row === 8 && col === 8) continue; // the start glyph is not a cell of the guide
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
