import { useEffect, useState } from 'react';
import { guideBounds, type GuideAdjust, type GuideView } from '@shared/daevanion/guide';
import { GuideMarks } from './GuideMarks';

const btn = 'grid size-7 place-items-center rounded-[5px] bg-row text-[13px] font-bold text-ink ring-1 ring-line hover:bg-line focus-visible:outline-2';

/**
 * The Daevanion guide drawn over the game's board (click-through), with a small control strip next to it:
 * steps, nudging the guide onto the glyphs, and closing it. Shown while the game is in front.
 */
export function DaevanionGuideOverlay() {
  const [view, setView] = useState<GuideView>({ guide: null, area: null });
  useEffect(() => window.daevanion.onGuide(setView), []);
  const { guide, area } = view;
  // hidden while the board is read from the screen (the screenshot must not see the guide)
  if (!guide || !area || view.scanning || guide.cells.length === 0) return null;
  const box = guideBounds(area, guide.placement);
  const adjust = (change: GuideAdjust) => () => window.daevanion.adjust(change);
  const step = 8;
  // the strip sits right of the board, or left when the board reaches the screen edge
  const right = box.x + box.w + 12 + 132 < area.x + area.w;
  return (
    <>
      <div className="pointer-events-none absolute" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
        <GuideMarks guide={guide} />
      </div>
      <div
        data-hit="daevanion"
        role="group"
        aria-label="Przewodnik Daevanion"
        className="pointer-events-auto absolute flex w-[124px] flex-col gap-1.5 rounded-[8px] bg-panel p-2 text-[11px] text-ink shadow-lg ring-1 ring-line"
        style={{ left: right ? box.x + box.w + 12 : Math.max(area.x + 8, box.x - 136), top: box.y + box.h / 2 - 110 }}
      >
        <b className="truncate text-[12px]" title={guide.title}>
          {guide.title}
        </b>
        {guide.remove.length > 0 && (
          <span className="text-ink-dim">
            Zdejmij <b className="text-bad">{guide.remove.length}</b>, odblokuj <b className="text-warm">{guide.steps.length}</b>
          </span>
        )}
        <span className="text-ink-dim">
          {guide.steps.length === 0 && guide.remove.length === 0 ? 'Dopasuj narożniki do glifów, potem odczytaj planszę.' : guide.style === 'steps' ? `Krok ${Math.min(guide.cursor + 1, guide.steps.length)} / ${guide.steps.length}` : `Glifów: ${guide.steps.length}`}
        </span>
        {guide.style === 'steps' && (
          <div className="flex gap-1">
            <button type="button" className={`${btn} flex-1`} title="Poprzedni krok" aria-label="Poprzedni krok" onClick={adjust({ step: -1 })}>
              ‹
            </button>
            <button type="button" className={`${btn} flex-1`} title="Następny krok" aria-label="Następny krok" onClick={adjust({ step: 1 })}>
              ›
            </button>
          </div>
        )}
        <span className="mt-1 text-ink-dim">Dopasuj do glifów</span>
        <div className="grid grid-cols-3 gap-1">
          <span />
          <button type="button" className={btn} aria-label="W górę" onClick={adjust({ dy: -step })}>
            ↑
          </button>
          <span />
          <button type="button" className={btn} aria-label="W lewo" onClick={adjust({ dx: -step })}>
            ←
          </button>
          <button type="button" className={btn} aria-label="Przywróć położenie" title="Przywróć położenie" onClick={adjust({ reset: true })}>
            ⟲
          </button>
          <button type="button" className={btn} aria-label="W prawo" onClick={adjust({ dx: step })}>
            →
          </button>
          <button type="button" className={btn} aria-label="Pomniejsz" onClick={adjust({ zoom: -0.01 })}>
            −
          </button>
          <button type="button" className={btn} aria-label="W dół" onClick={adjust({ dy: step })}>
            ↓
          </button>
          <button type="button" className={btn} aria-label="Powiększ" onClick={adjust({ zoom: 0.01 })}>
            +
          </button>
        </div>
        <button
          type="button"
          className="mt-1 rounded-[5px] bg-row px-2 py-1 font-semibold text-ink ring-1 ring-line hover:bg-line"
          title="Zrzut ekranu pod przewodnikiem: rozpoznaje odblokowane glify i pokazuje, co zmienić."
          onClick={() => window.daevanion.scan()}
        >
          Odczytaj planszę
        </button>
        <button type="button" className="rounded-[5px] bg-row px-2 py-1 font-semibold text-bad ring-1 ring-line hover:bg-line" onClick={() => window.daevanion.setGuide(null)}>
          Ukryj przewodnik
        </button>
      </div>
    </>
  );
}
