import type { ReactNode } from 'react';
import { DEFAULT_MARK_COLORS, type EffectMark, type EnemySettings } from '@shared/types';

/** What the marks on an opponent's effects are called and what they mean for you. */
export const MARK_TEXT: Record<EffectMark, { name: string; hint: string }> = {
  invincible: { name: 'Nieśmiertelność', hint: 'Nie dostaje obrażeń albo nie może zginąć.' },
  shield: { name: 'Tarcza', hint: 'Pochłania obrażenia, zanim ruszysz HP.' },
  ccImmune: { name: 'Odporność na kontrolę', hint: 'Ogłuszenia, spowolnienia i unieruchomienia nie zadziałają.' },
  reflect: { name: 'Odbijanie obrażeń', hint: 'Część twoich obrażeń wraca do ciebie.' },
  evade: { name: 'Pewny unik lub blok', hint: 'Twoje ciosy zostaną uniknięte, sparowane albo zablokowane.' },
  stealth: { name: 'Ukrycie', hint: 'Gracz jest niewidzialny.' },
  control: { name: 'Pod kontrolą', hint: 'Ogłuszony, powalony, spowolniony albo unieruchomiony.' },
  attack: { name: 'Wzmocniony atak', hint: 'Buf do obrażeń, krytyków, celności lub szybkości ataku.' },
  defence: { name: 'Wzmocniona obrona', hint: 'Dostaje mniej obrażeń, ma więcej HP lub bloku.' },
  heal: { name: 'Leczenie', hint: 'Odzyskuje HP.' },
  speed: { name: 'Szybkość ruchu', hint: 'Biega szybciej.' },
};

/** Own glyphs on a 16 px grid, heavy enough to read at 12 px. */
const GLYPH: Record<EffectMark, ReactNode> = {
  // a halo over a figure that stands
  invincible: (
    <>
      <ellipse cx="8" cy="2.8" rx="4.6" ry="1.7" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="8" cy="7.6" r="2.1" />
      <path d="M3.4 15c.3-3 2.1-4.6 4.6-4.6s4.3 1.6 4.6 4.6z" />
    </>
  ),
  shield: <path d="M8 1 14 3.2v4.4c0 3.6-2.4 6.2-6 7.6-3.6-1.4-6-4-6-7.6V3.2z" />,
  // a chain link broken in two
  ccImmune: (
    <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M6.2 4.8 7.6 3.4a3.1 3.1 0 0 1 4.6 4.4l-1.2 1.3" />
      <path d="M9.8 11.2 8.4 12.6a3.1 3.1 0 0 1-4.6-4.4L5 6.9" />
      <path d="M2 2.4 3.6 4M14 13.6 12.4 12" strokeWidth="1.8" />
    </g>
  ),
  // a hit that turns back
  reflect: (
    <>
      <path d="M12.8 1.4h2v13.2h-2z" />
      <path d="M1.4 3.4h5.2c2.6 0 4.2 1.6 4.2 4.1s-1.6 4.1-4.2 4.1H5.4" fill="none" stroke="currentColor" strokeWidth="2.1" />
      <path d="M6.2 8v7.2L1.2 11.6z" />
    </>
  ),
  // a blade that slides past
  evade: (
    <>
      <path d="M2 14 11.6 1.6l2.6 2L4.6 16z" transform="translate(-1.6 -1)" />
      <path d="M9.6 14.4c3-.6 4.8-2.6 5-5.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  stealth: (
    <>
      <path d="M8 3.4c3.4 0 5.8 2.2 7.2 4.6-1.4 2.4-3.8 4.6-7.2 4.6S2.2 10.4.8 8C2.2 5.6 4.6 3.4 8 3.4z" opacity=".55" />
      <path d="M2.6 13.6 13.4 2.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
  // a closed padlock
  control: (
    <>
      <path d="M2.8 7h10.4v7.8H2.8z" />
      <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="2" />
    </>
  ),
  // a sword pointing up
  attack: <path d="M8 .4 10 3v6.4h3v2H9.2v1.4l.8 2.4H6l.8-2.4v-1.4H3v-2h3V3z" />,
  // stacked plates
  defence: <path d="M2 2h12v3.4H2zM2 6.4h5.2v3.4H2zM8.8 6.4H14v3.4H8.8zM2 10.8h12v3.4H2z" />,
  heal: <path d="M5.8 1.4h4.4v4.4h4.4v4.4h-4.4v4.4H5.8v-4.4H1.4V5.8h4.4z" />,
  speed: <path d="M1.4 2.4h3.4L9 8l-4.2 5.6H1.4L5.6 8zM7.4 2.4h3.4L15 8l-4.2 5.6H7.4L11.6 8z" />,
};

export function MarkGlyph({ mark, size }: { mark: EffectMark; size: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="currentColor" aria-hidden="true">
      {GLYPH[mark]}
    </svg>
  );
}

/** How to draw an effect's kind on its icon. */
export interface TileMark {
  mark: EffectMark;
  color: string;
  frame: boolean;
  badge: boolean;
  /** The kind's icon in place of the skill's. */
  replace: boolean;
}

export const markColor = (cfg: EnemySettings, mark: EffectMark): string => cfg.markColors[mark] ?? DEFAULT_MARK_COLORS[mark];

/** The mark as the settings want it, null = none. */
export function tileMark(cfg: EnemySettings, mark: EffectMark | null | undefined): TileMark | null {
  if (!mark || cfg.markStyle === 'off' || cfg.marksOff.includes(mark)) return null;
  const style = cfg.markStyle;
  return { mark, color: markColor(cfg, mark), frame: style !== 'badge', badge: style === 'both' || style === 'badge', replace: style === 'replace' };
}
