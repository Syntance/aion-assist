import type { ReactNode } from 'react';
import type { GlyphMark } from '@shared/daevanion/planner';

/** Shared pieces of the Daevanion window. */

export const GRADE_COLOR: Record<string, string> = {
  Start: 'oklch(0.8 0.12 188)',
  Common: 'oklch(0.62 0.02 240)',
  Rare: 'oklch(0.68 0.13 245)',
  Legend: 'oklch(0.78 0.14 70)',
  Unique: 'oklch(0.66 0.17 310)',
  Epic: 'oklch(0.66 0.17 310)',
};

export const MARK_INFO: Record<GlyphMark, { label: string; hint: string; badge: string; color: string }> = {
  require: { label: 'Wymagaj', hint: 'Glif musi być na ścieżce.', badge: '!', color: 'var(--color-warm)' },
  avoid: { label: 'Unikaj', hint: 'Ścieżka omija ten glif.', badge: '×', color: 'var(--color-bad)' },
  owned: { label: 'Posiadane', hint: 'Glif już odblokowany w grze: nic nie kosztuje.', badge: '✓', color: 'var(--color-good)' },
};

export const abbreviation = (name: string): string => {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean);
  if (words.length === 1) return (words[0] ?? '?').slice(0, 3);
  return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
};

export const btn = 'rounded-[6px] bg-row px-2.5 py-1.5 text-[12px] font-semibold text-ink ring-1 ring-line hover:bg-line disabled:opacity-50';
export const seg = (on: boolean): string => `rounded-[6px] px-2.5 py-1.5 text-[12px] font-semibold ring-1 ${on ? 'bg-accent/20 text-accent ring-accent/60' : 'bg-row text-ink-dim ring-line hover:text-ink'}`;

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-b border-line px-3 py-3 last:border-b-0">
      <div className="flex items-center gap-2">
        <h2 className="m-0 text-[13px] font-bold">{title}</h2>
        <div className="ml-auto">{aside}</div>
      </div>
      {children}
    </section>
  );
}

export function BudgetInput({ value, max, label, onChange }: { value: number; max: number; label: string; onChange: (v: number) => void }) {
  const set = (v: number) => onChange(Math.max(0, Math.min(max, Math.round(v))));
  return (
    <div className="flex items-stretch gap-1.5">
      <button type="button" className={`${btn} w-9 text-[16px]`} aria-label="Mniej punktów" onClick={() => set(value - 1)}>
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        value={value}
        aria-label={label}
        onChange={(e) => set(Number(e.target.value) || 0)}
        className="num min-w-0 flex-1 rounded-[6px] border border-line bg-row px-2 text-center text-[15px] font-bold text-ink"
      />
      <button type="button" className={`${btn} w-9 text-[16px]`} aria-label="Więcej punktów" onClick={() => set(value + 1)}>
        +
      </button>
    </div>
  );
}
