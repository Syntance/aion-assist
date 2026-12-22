import { BOARD_SIZE, CELL, type DaevanionGuide } from '@shared/daevanion/guide';

/** Guide colours: gold path, sky for the top stats, chalk for the rest; a dark outline keeps them readable on any glyph. */
const GOLD = 'oklch(0.9 0.13 88)';
const SKY = 'oklch(0.83 0.11 230)';
const CHALK = 'oklch(0.95 0.012 95)';
const SHADOW = 'oklch(0.16 0.02 250 / 0.92)';
const VEIL = 'oklch(0.12 0.02 250 / 0.78)';
const TINT = 'oklch(0.9 0.13 88 / 0.14)';
const RED = 'oklch(0.66 0.21 25)';
const RED_TINT = 'oklch(0.66 0.21 25 / 0.18)';

const HALF = 34; // half of a glyph's frame inside its 84 px cell

function Corners({ x, y, color, len, width }: { x: number; y: number; color: string; len: number; width: number }) {
  const d = [-1, 1]
    .flatMap((sx) => [-1, 1].map((sy) => [sx, sy] as const))
    .map(([sx, sy]) => {
      const cx = x + sx * HALF;
      const cy = y + sy * HALF;
      return `M${cx - sx * len},${cy}L${cx},${cy}L${cx},${cy - sy * len}`;
    })
    .join('');
  return (
    <>
      <path d={d} fill="none" stroke={SHADOW} strokeWidth={width + 4} strokeLinecap="square" />
      <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="square" />
    </>
  );
}

/** A glyph to take off: a red cross over it. */
function Cross({ x, y }: { x: number; y: number }) {
  const d = `M${x - 20},${y - 20}L${x + 20},${y + 20}M${x + 20},${y - 20}L${x - 20},${y + 20}`;
  return (
    <>
      <rect x={x - HALF} y={y - HALF} width={HALF * 2} height={HALF * 2} rx={6} fill="none" stroke={SHADOW} strokeWidth={7} />
      <rect x={x - HALF} y={y - HALF} width={HALF * 2} height={HALF * 2} rx={6} fill={RED_TINT} stroke={RED} strokeWidth={3.5} />
      <path d={d} fill="none" stroke={SHADOW} strokeWidth={10} strokeLinecap="round" />
      <path d={d} fill="none" stroke={RED} strokeWidth={5} strokeLinecap="round" />
    </>
  );
}

function Check({ x, y }: { x: number; y: number }) {
  const d = `M${x + 13},${y + 22}L${x + 19},${y + 28}L${x + 31},${y + 14}`;
  return (
    <>
      <path d={d} fill="none" stroke={SHADOW} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} fill="none" stroke={CHALK} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
}

/**
 * The guide over the game's board, in board units (1260 × 1260 for the 15 × 15 grid; the parent scales it).
 * Styles: A corners on the path, B numbered steps, C everything off the path dimmed, D one step at a time,
 * E targets (required gold, top stats sky, the rest chalk).
 */
export function GuideMarks({ guide }: { guide: DaevanionGuide }) {
  const order = new Map(guide.steps.map((id, i) => [id, i]));
  const required = new Set(guide.required);
  const owned = new Set(guide.owned);
  const goals = new Set(guide.goals);
  const remove = new Set(guide.remove);
  const { style, cursor } = guide;
  const steps = style === 'steps';
  // nothing to show yet: faint corners on every glyph, to line the guide up before reading the board
  const aligning = guide.steps.length === 0 && guide.remove.length === 0;
  return (
    <svg viewBox={`0 0 ${BOARD_SIZE} ${BOARD_SIZE}`} className="block h-full w-full overflow-visible" aria-hidden="true">
      {guide.cells.map(([id, row, col]) => {
        const x = (col - 0.5) * CELL;
        const y = (row - 0.5) * CELL;
        const index = order.get(id) ?? -1;
        if (remove.has(id)) return <Cross key={id} x={x} y={y} />;
        if (owned.has(id) || (steps && index >= 0 && index < cursor)) return <Check key={id} x={x} y={y} />;
        if (index < 0 && aligning) return <g key={id} opacity={0.75}><Corners x={x} y={y} color={CHALK} len={11} width={2.4} /></g>;
        if (index < 0) return style === 'contrast' ? <rect key={id} x={x - HALF} y={y - HALF} width={HALF * 2} height={HALF * 2} rx={5} fill={VEIL} /> : null;
        const current = steps && index === cursor;
        const ahead = steps && !current;
        const isRequired = required.has(id);
        const color = style !== 'targets' || isRequired ? GOLD : goals.has(id) ? SKY : CHALK;
        const numbered = style === 'numbers' || (steps && index - cursor < 4);
        return (
          <g key={id} opacity={ahead ? (index - cursor > 3 ? 0.34 : 0.82) : 1}>
            {style === 'corners' || ahead || (style === 'targets' && !isRequired) ? (
              <Corners x={x} y={y} color={color} len={ahead ? 12 : 19} width={ahead ? 2.5 : 3.8} />
            ) : (
              <>
                <rect x={x - HALF} y={y - HALF} width={HALF * 2} height={HALF * 2} rx={6} fill={current || isRequired ? TINT : 'none'} stroke={SHADOW} strokeWidth={7} />
                <rect x={x - HALF} y={y - HALF} width={HALF * 2} height={HALF * 2} rx={6} fill="none" stroke={color} strokeWidth={current ? 5 : 3} />
              </>
            )}
            {numbered ? (
              <g>
                <rect x={x - 39} y={y - 39} width={index + 1 >= 10 ? 34 : 25} height={24} rx={5} fill={current ? GOLD : SHADOW} stroke={current ? SHADOW : GOLD} strokeWidth={1.7} />
                <text x={x - 39 + (index + 1 >= 10 ? 17 : 12.5)} y={y - 21} textAnchor="middle" fontSize={18} fontWeight={700} fill={current ? SHADOW : CHALK}>
                  {index + 1}
                </text>
              </g>
            ) : isRequired ? (
              <rect x={x - 5} y={y - HALF - 5} width={10} height={10} fill={GOLD} stroke={SHADOW} strokeWidth={2} transform={`rotate(45 ${x} ${y - HALF})`} />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

export const GUIDE_STYLE_INFO = [
  { style: 'corners', letter: 'A', name: 'Narożniki', hint: 'Złote narożniki na glifach ścieżki.' },
  { style: 'numbers', letter: 'B', name: 'Numery', hint: 'Ramki z numerem kolejnego kroku.' },
  { style: 'contrast', letter: 'C', name: 'Kontrast', hint: 'Glify spoza ścieżki przyciemnione.' },
  { style: 'steps', letter: 'D', name: 'Krok po kroku', hint: 'Podświetla bieżący krok i trzy następne; zrobione dostają ptaszka.' },
  { style: 'targets', letter: 'E', name: 'Cele', hint: 'Wymagane na złoto, dwie główne statystyki na niebiesko, reszta na biało.' },
] as const;
