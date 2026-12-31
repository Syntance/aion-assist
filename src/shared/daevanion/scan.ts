/**
 * Reading the Daevanion board from a screenshot of the game: findBoard finds the glyph grid near its usual place, so
 * every glyph's square is known. Unlocked glyphs are lit and coloured, locked ones grey and dark; each square gets a
 * brightness × colour score and the scores split in two groups. Only glyphs that hang together from the start
 * glyph count (a lone bright square is noise, the board is always unlocked outward from the start).
 */

export interface CellSample {
  id: number;
  row: number;
  col: number;
  /** Brightness (0..1) times colour, see cellScore. */
  score: number;
}

export interface ScanOutcome {
  owned: number[];
  /** The two groups were clearly apart; false: nothing looks unlocked, or the picture is not the board. */
  sure: boolean;
}

/**
 * Score of one glyph square in a BGRA bitmap (as Electron gives it on Windows): mean brightness times
 * (0.35 + mean saturation), over the middle of the square so the frame and its neighbours stay out.
 */
export function cellScore(bitmap: Uint8Array, width: number, height: number, cx: number, cy: number, half: number, stride = 1): number {
  const x0 = Math.max(0, Math.round(cx - half));
  const x1 = Math.min(width - 1, Math.round(cx + half));
  const y0 = Math.max(0, Math.round(cy - half));
  const y1 = Math.min(height - 1, Math.round(cy + half));
  let v = 0;
  let s = 0;
  let n = 0;
  for (let y = y0; y <= y1; y += stride) {
    for (let x = x0; x <= x1; x += stride) {
      const i = (y * width + x) * 4;
      const b = bitmap[i] ?? 0;
      const g = bitmap[i + 1] ?? 0;
      const r = bitmap[i + 2] ?? 0;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      v += max / 255;
      s += max === 0 ? 0 : (max - min) / max;
      n++;
    }
  }
  if (n === 0) return 0;
  return (v / n) * (0.35 + s / n);
}

/** Otsu's split of the scores: the threshold that keeps the two groups the most apart. */
function split(scores: number[]): { threshold: number; low: number; high: number } | null {
  const sorted = [...scores].sort((a, b) => a - b);
  if (sorted.length < 4) return null;
  let best = -1;
  let at = 0;
  const total = sorted.reduce((a, b) => a + b, 0);
  let left = 0;
  for (let i = 1; i < sorted.length; i++) {
    left += sorted[i - 1] ?? 0;
    const wl = i / sorted.length;
    const wr = 1 - wl;
    const ml = left / i;
    const mr = (total - left) / (sorted.length - i);
    const between = wl * wr * (ml - mr) ** 2;
    if (between > best) {
      best = between;
      at = i;
    }
  }
  const lowPart = sorted.slice(0, at);
  const highPart = sorted.slice(at);
  const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  return { threshold: ((sorted[at - 1] ?? 0) + (sorted[at] ?? 0)) / 2, low: mean(lowPart), high: mean(highPart) };
}

/** Where the 15×15 grid lies in the picture: left / top edge of the board and the size of one square, in pixels. */
export interface GridFit {
  x: number;
  y: number;
  cell: number;
}

/**
 * How well the squares sit on glyphs: their mean brightness. Every glyph, lit or locked, is brighter than the dark
 * background between them, so a grid that slips off the glyphs (or a whole square over, onto the gaps) scores lower.
 */
function onGlyphs(bitmap: Uint8Array, width: number, height: number, cells: readonly (readonly [number, number, number])[], g: GridFit, stride: number): number {
  const half = g.cell * 0.3;
  let sum = 0;
  let n = 0;
  for (const [, row, col] of cells) {
    const cx = g.x + (col - 0.5) * g.cell;
    const cy = g.y + (row - 0.5) * g.cell;
    for (let y = Math.round(cy - half); y <= cy + half; y += stride) {
      if (y < 0 || y >= height) continue;
      for (let x = Math.round(cx - half); x <= cx + half; x += stride) {
        if (x < 0 || x >= width) continue;
        const i = (y * width + x) * 4;
        sum += Math.max(bitmap[i] ?? 0, bitmap[i + 1] ?? 0, bitmap[i + 2] ?? 0);
        n++;
      }
    }
  }
  return n === 0 ? 0 : sum / n;
}

/**
 * Snaps the grid onto the glyphs once it is roughly in place (a few percent off in size moves the far squares half
 * a glyph). Tries shifts up to half a square and sizes ±10 % around the given grid,
 * coarse first, then finer, and keeps the one where the squares sit best on the glyphs.
 */
export function fitGrid(bitmap: Uint8Array, width: number, height: number, cells: readonly (readonly [number, number, number])[], start: GridFit): GridFit {
  if (cells.length < 4 || start.cell <= 2) return start;
  const centre = { x: start.x + start.cell * 7.5, y: start.y + start.cell * 7.5 };
  const at = (cell: number, dx: number, dy: number): GridFit => ({ x: centre.x + dx - cell * 7.5, y: centre.y + dy - cell * 7.5, cell });
  let best = start;
  let bestScore = onGlyphs(bitmap, width, height, cells, start, Math.max(1, Math.round(start.cell / 14)));
  const pass = (cellRange: number, cellStep: number, shiftRange: number, shiftStep: number, around: GridFit): void => {
    const stride = Math.max(1, Math.round(around.cell / 14));
    const c0 = { x: around.x + around.cell * 7.5 - centre.x, y: around.y + around.cell * 7.5 - centre.y };
    for (let s = -cellRange; s <= cellRange + 1e-9; s += cellStep) {
      const cell = around.cell * (1 + s);
      for (let dx = -shiftRange; dx <= shiftRange + 1e-9; dx += shiftStep)
        for (let dy = -shiftRange; dy <= shiftRange + 1e-9; dy += shiftStep) {
          const g = at(cell, c0.x + dx * around.cell, c0.y + dy * around.cell);
          const score = onGlyphs(bitmap, width, height, cells, g, stride);
          if (score > bestScore) {
            bestScore = score;
            best = g;
          }
        }
    }
  };
  pass(0.1, 0.02, 0.5, 0.1, start);
  pass(0.02, 0.005, 0.1, 0.025, best);
  return best;
}

/** Glyph squares must be this much brighter than the empty squares between them for the picture to be the board. */
const MIN_BOARD_CONTRAST = 1.25;

/**
 * Finds the board around its usual place: shifts up to two squares and sizes from 75 to 130 %. The board has empty
 * squares in a pattern of its own, so the right spot is where glyph squares are bright and the empty ones dark (a
 * grid one square over puts empty squares on glyphs). Null when nothing there looks like this board.
 */
export function findBoard(bitmap: Uint8Array, width: number, height: number, cells: readonly (readonly [number, number, number])[], startCell: readonly [number, number] | null, usual: GridFit): GridFit | null {
  if (cells.length < 4 || usual.cell <= 2) return null;
  const filled = new Set(cells.map(([, r, c]) => `${r},${c}`));
  if (startCell) filled.add(`${startCell[0]},${startCell[1]}`);
  const rows = cells.map(([, r]) => r);
  const cols = cells.map(([, , c]) => c);
  const empty: [number, number][] = [];
  for (let r = Math.min(...rows); r <= Math.max(...rows); r++) for (let c = Math.min(...cols); c <= Math.max(...cols); c++) if (!filled.has(`${r},${c}`)) empty.push([r, c]);
  const full = cells.map(([, r, c]): [number, number] => [r, c]);
  const mean = (squares: readonly [number, number][], g: GridFit): number => {
    let sum = 0;
    let n = 0;
    for (const [row, col] of squares) {
      for (const oy of [-0.2, 0, 0.2]) {
        const y = Math.round(g.y + (row - 0.5 + oy) * g.cell);
        if (y < 0 || y >= height) continue;
        for (const ox of [-0.2, 0, 0.2]) {
          const x = Math.round(g.x + (col - 0.5 + ox) * g.cell);
          if (x < 0 || x >= width) continue;
          const i = (y * width + x) * 4;
          sum += Math.max(bitmap[i] ?? 0, bitmap[i + 1] ?? 0, bitmap[i + 2] ?? 0);
          n++;
        }
      }
    }
    return n === 0 ? 0 : sum / n;
  };
  const mid = { x: usual.x + usual.cell * 7.5, y: usual.y + usual.cell * 7.5 };
  let best: GridFit | null = null;
  let bestScore = -Infinity;
  for (let k = 0.75; k <= 1.3001; k += 0.05) {
    const cell = usual.cell * k;
    for (let dx = -2; dx <= 2; dx += 0.25)
      for (let dy = -2; dy <= 2; dy += 0.25) {
        const g = { x: mid.x + dx * usual.cell - cell * 7.5, y: mid.y + dy * usual.cell - cell * 7.5, cell };
        const score = mean(full, g) - mean(empty, g);
        if (score > bestScore) {
          bestScore = score;
          best = g;
        }
      }
  }
  if (!best) return null;
  const grid = fitGrid(bitmap, width, height, cells, best);
  return mean(full, grid) >= MIN_BOARD_CONTRAST * Math.max(1, mean(empty, grid)) ? grid : null;
}

/** Lit groups must stand this much brighter than the dark ones to count as a real difference. */
const MIN_CONTRAST = 1.35;

/** Which glyphs are unlocked: the bright group, kept only where it joins the start glyph (row / column on the 15×15 grid). */
export function classifyOwned(samples: readonly CellSample[], start: readonly [number, number] | null): ScanOutcome {
  const s = split(samples.map((c) => c.score));
  if (!s || s.low <= 0 || s.high / s.low < MIN_CONTRAST) return { owned: [], sure: false };
  const lit = new Map(samples.filter((c) => c.score > s.threshold).map((c) => [`${c.row},${c.col}`, c]));
  // walk out from the start through lit squares (up / down / left / right)
  const seeds: (readonly [number, number])[] = start ? [start] : [];
  const seen = new Set<string>(start ? [`${start[0]},${start[1]}`] : []);
  const owned: number[] = [];
  while (seeds.length > 0) {
    const cur = seeds.pop();
    if (!cur) break;
    const [r, c] = cur;
    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      const key = `${r + dr},${c + dc}`;
      if (seen.has(key)) continue;
      const cell = lit.get(key);
      if (!cell) continue;
      seen.add(key);
      owned.push(cell.id);
      seeds.push([cell.row, cell.col]);
    }
  }
  return { owned: owned.sort((a, b) => a - b), sure: true };
}

/** What to change in game: drop the unlocked glyphs the better build leaves out, unlock the ones it adds. */
export function boardChanges(owned: Iterable<number>, ideal: Iterable<number>): { remove: number[]; add: number[]; keep: number[] } {
  const have = new Set(owned);
  const want = new Set(ideal);
  return {
    remove: [...have].filter((id) => !want.has(id)).sort((a, b) => a - b),
    add: [...want].filter((id) => !have.has(id)),
    keep: [...have].filter((id) => want.has(id)).sort((a, b) => a - b),
  };
}
