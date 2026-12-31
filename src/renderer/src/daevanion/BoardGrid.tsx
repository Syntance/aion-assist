import { useEffect, useRef, useState } from 'react';
import { iconUrl } from '@shared/types';
import { effectName, formatEffectValue, type DaevanionBoard, type DaevanionRegion, type GlyphNode } from '@shared/daevanion/boards';
import type { GlyphMark } from '@shared/daevanion/planner';
import { abbreviation, GRADE_COLOR, MARK_INFO } from './ui';

/** How one glyph is drawn on top of its board: everything the two views (ready builds, own optimization) differ in. */
export interface GlyphLook {
  mark?: GlyphMark | undefined;
  /** Place in the unlocking order (0-based). */
  step?: number | undefined;
  /** Unlocked now, but the build leaves it out. */
  remove?: boolean;
  /** Pushed back: left out of the build or of the search. */
  dim?: boolean;
  /** Small caption instead of the step number (for example "97%"). */
  caption?: string;
  /** Said after the name and the cost. */
  note?: string;
}

export const glyphName = (n: GlyphNode, region: DaevanionRegion): string =>
  n.start ? 'Start' : n.effects.map((e) => `${effectName(e, region)} ${e.skill > 0 ? `+${e.value}` : formatEffectValue(e)}`).join(', ');

/** The board as in the game, scaled to the room it gets, with the path drawn between the lit glyphs. */
export function BoardGrid({
  board,
  region,
  icons,
  look,
  onPick,
  onHover,
}: {
  board: DaevanionBoard;
  region: DaevanionRegion;
  icons: Map<number, string | null>;
  look: (n: GlyphNode) => GlyphLook;
  onPick: (id: number) => void;
  onHover: (text: string | null) => void;
}) {
  const rows = board.nodes.map((n) => n.row);
  const cols = board.nodes.map((n) => n.col);
  const top = Math.min(...rows);
  const left = Math.min(...cols);
  const height = Math.max(...rows) - top + 1;
  const width = Math.max(...cols) - left + 1;

  const room = useRef<HTMLDivElement>(null);
  const [pitch, setPitch] = useState(40);
  useEffect(() => {
    const el = room.current;
    if (!el) return;
    const fit = (): void => setPitch(Math.max(28, Math.min(58, Math.floor(Math.min(el.clientWidth / width, el.clientHeight / height)))));
    fit();
    const seen = new ResizeObserver(fit);
    seen.observe(el);
    return () => seen.disconnect();
  }, [width, height]);
  const cell = pitch - Math.max(5, Math.round(pitch * 0.14));
  const gap = (pitch - cell) / 2;

  const looks = new Map(board.nodes.map((n) => [n.id, n.start ? {} : look(n)] as const));
  const lit = (n: GlyphNode): boolean => {
    const l = looks.get(n.id);
    return n.start || (l !== undefined && !l.remove && (l.mark === 'owned' || l.step !== undefined));
  };
  const byId = new Map(board.nodes.map((n) => [n.id, n]));
  const centre = (n: GlyphNode): { x: number; y: number } => ({ x: (n.col - left + 0.5) * pitch, y: (n.row - top + 0.5) * pitch });
  const links = board.nodes.flatMap((n) => (lit(n) ? n.neighbors.filter((id) => id > n.id).flatMap((id) => (byId.get(id) && lit(byId.get(id) as GlyphNode) ? [[n, byId.get(id) as GlyphNode] as const] : [])) : []));

  return (
    <div ref={room} className="grid size-full min-h-0 place-items-center overflow-auto">
      <div className="relative" style={{ width: width * pitch, height: height * pitch }} onMouseLeave={() => onHover(null)}>
        <svg className="pointer-events-none absolute inset-0" width={width * pitch} height={height * pitch} aria-hidden="true">
          {links.map(([a, b]) => {
            const p = centre(a);
            const q = centre(b);
            return <line key={`${a.id}-${b.id}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="var(--color-warm)" strokeWidth={3} opacity={0.75} />;
          })}
        </svg>
        {board.nodes.map((n) => {
          const l = looks.get(n.id) ?? {};
          const first = n.effects[0];
          const icon = first && first.skill > 0 ? icons.get(first.skill) : undefined;
          const on = lit(n);
          const describe = `${glyphName(n, region)}.${n.start ? '' : ` Koszt ${n.cost} P.`}${l.step !== undefined ? ` Krok ${l.step + 1}.` : ''}${l.mark ? ` ${MARK_INFO[l.mark].label}.` : ''}${l.remove ? ' Do zdjęcia.' : ''}${l.note ? ` ${l.note}` : ''}`;
          const color = GRADE_COLOR[n.grade] ?? GRADE_COLOR.Common;
          return (
            <button
              key={n.id}
              type="button"
              disabled={n.start}
              aria-label={describe}
              onClick={() => onPick(n.id)}
              onMouseEnter={() => onHover(describe)}
              onFocus={() => onHover(describe)}
              onBlur={() => onHover(null)}
              className="absolute grid place-items-center rounded-[7px] font-bold transition-transform duration-100 hover:z-10 hover:scale-110 focus-visible:z-10 focus-visible:scale-110 disabled:hover:scale-100"
              style={{
                left: (n.col - left) * pitch + gap,
                top: (n.row - top) * pitch + gap,
                width: cell,
                height: cell,
                fontSize: Math.max(9, Math.round(cell * 0.27)),
                background: on ? 'oklch(0.34 0.05 245)' : 'oklch(0.22 0.025 245)',
                boxShadow: `inset 0 0 0 2px ${l.remove ? 'var(--color-bad)' : color}`,
                opacity: l.dim ? 0.32 : 1,
                color,
              }}
            >
              {n.start ? (
                <span aria-hidden="true">◆</span>
              ) : icon ? (
                <img src={iconUrl(icon) ?? undefined} alt="" width={cell - 8} height={cell - 8} draggable={false} className="rounded-[4px]" onError={(e) => (e.currentTarget.style.display = 'none')} />
              ) : (
                <span aria-hidden="true" className="leading-none">
                  {abbreviation(first ? effectName(first, region) : '?')}
                </span>
              )}
              {(l.mark || l.remove) && (
                <span aria-hidden="true" className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-panel-head text-[10px] ring-1 ring-line" style={{ color: l.remove ? 'var(--color-bad)' : l.mark ? MARK_INFO[l.mark].color : undefined }}>
                  {l.remove ? '✕' : l.mark ? MARK_INFO[l.mark].badge : ''}
                </span>
              )}
              {(l.caption ?? l.step) !== undefined && (
                <span aria-hidden="true" className={`num absolute -bottom-1 -left-1 rounded-[4px] px-1 text-[9px] leading-[14px] ${l.step !== undefined ? 'bg-warm text-panel-head' : 'bg-panel-head text-ink-dim ring-1 ring-line'}`}>
                  {l.caption ?? (l.step ?? 0) + 1}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
