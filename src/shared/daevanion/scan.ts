/**
 * Reading the Daevanion board from a screenshot of the game: the guide is already lined up on the glyphs, so every
 * glyph's square is known. Unlocked glyphs are lit and coloured, locked ones grey and dark; each square gets a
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
export function cellScore(bitmap: Uint8Array, width: number, height: number, cx: number, cy: number, half: number): number {
  const x0 = Math.max(0, Math.round(cx - half));
  const x1 = Math.min(width - 1, Math.round(cx + half));
  const y0 = Math.max(0, Math.round(cy - half));
  const y1 = Math.min(height - 1, Math.round(cy + half));
  let v = 0;
  let s = 0;
  let n = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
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
