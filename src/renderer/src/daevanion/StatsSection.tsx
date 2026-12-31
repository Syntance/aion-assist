import { useState } from 'react';
import { statName } from '@shared/daevanion/boards';
import { skillOf, type scopeOf, type ScopeSettings } from '@shared/daevanion/planner';
import { Section, seg } from './ui';

/** Which stats count, in what order, and how many glyphs of each the path must hold. */
export function StatsSection({
  scope,
  settings,
  priority,
  counts,
  region,
  setSettings,
}: {
  scope: ReturnType<typeof scopeOf>;
  settings: ScopeSettings;
  priority: string[];
  counts: Map<string, number>;
  region: 'global' | 'kr';
  setSettings: (fn: (s: ScopeSettings) => ScopeSettings) => void;
}) {
  const [tab, setTab] = useState<'all' | 'priority' | 'required'>('all');
  const name = (k: string) => statName(k, region, skillOf(scope, k));
  const enabled = priority.filter((k) => !settings.disabled.includes(k));
  const move = (k: string, dir: -1 | 1) =>
    setSettings((s) => {
      const list = [...priority];
      const i = list.indexOf(k);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return s;
      [list[i], list[j]] = [list[j] ?? k, list[i] ?? k];
      return { ...s, priority: list };
    });
  return (
    <Section
      title="Statystyki"
      aside={
        <button
          type="button"
          className="text-[11px] font-semibold text-accent hover:underline"
          onClick={() => setSettings((s) => ({ ...s, disabled: s.disabled.length === 0 ? [...priority] : [] }))}
        >
          {settings.disabled.length === 0 ? 'Odznacz wszystkie' : 'Zaznacz wszystkie'}
        </button>
      }
    >
      <div role="tablist" aria-label="Widok statystyk" className="grid grid-cols-3 gap-1">
        {(
          [
            ['all', 'Wszystkie'],
            ['priority', 'Priorytety'],
            ['required', 'Wymagane'],
          ] as const
        ).map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={seg(tab === t)} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'all' && (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {priority.map((k) => (
            <li key={k}>
              <label className="flex cursor-pointer items-center gap-2 rounded-[5px] px-1.5 py-1 text-[12px] hover:bg-row">
                <input
                  type="checkbox"
                  checked={!settings.disabled.includes(k)}
                  onChange={() => setSettings((s) => ({ ...s, disabled: s.disabled.includes(k) ? s.disabled.filter((x) => x !== k) : [...s.disabled, k] }))}
                  className="accent-[var(--color-warm)]"
                />
                <span className="min-w-0 flex-1 truncate">{name(k)}</span>
                <span className="num text-ink-mute">×{counts.get(k) ?? 0}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {tab === 'priority' && (
        <>
          <p className="m-0 text-[11px] text-ink-dim">Wyżej = ważniejsze. Liczą się tylko zaznaczone statystyki.</p>
          <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
            {enabled.map((k, i) => (
              <li key={k} className="flex items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 text-[12px] hover:bg-row">
                <span className="num w-5 text-right text-ink-mute">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate">{name(k)}</span>
                <button type="button" className="grid size-6 place-items-center rounded-[4px] text-ink-dim hover:bg-line hover:text-ink disabled:opacity-30" disabled={i === 0} aria-label={`${name(k)} wyżej`} onClick={() => move(k, -1)}>
                  ↑
                </button>
                <button type="button" className="grid size-6 place-items-center rounded-[4px] text-ink-dim hover:bg-line hover:text-ink disabled:opacity-30" disabled={i === enabled.length - 1} aria-label={`${name(k)} niżej`} onClick={() => move(k, 1)}>
                  ↓
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      {tab === 'required' && (
        <>
          <p className="m-0 text-[11px] text-ink-dim">Ile glifów danej statystyki ścieżka musi zawierać (0 = bez wymogu).</p>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {priority.map((k) => {
              const max = counts.get(k) ?? 0;
              const value = settings.counts[k] ?? 0;
              return (
                <li key={k} className="flex items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 text-[12px] hover:bg-row">
                  <span className="min-w-0 flex-1 truncate">{name(k)}</span>
                  <input
                    type="number"
                    min={0}
                    max={max}
                    value={value}
                    aria-label={`Wymagane glify: ${name(k)}`}
                    onChange={(e) => {
                      const v = Math.max(0, Math.min(max, Math.round(Number(e.target.value) || 0)));
                      setSettings((s) => {
                        const next = { ...s.counts };
                        if (v === 0) delete next[k];
                        else next[k] = v;
                        return { ...s, counts: next };
                      });
                    }}
                    className="num w-14 rounded-[5px] border border-line bg-row px-1.5 py-0.5 text-right text-ink"
                  />
                  <span className="num w-8 text-ink-mute">/{max}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <label className="mt-1 flex cursor-pointer items-start gap-2 rounded-[6px] bg-row px-2 py-1.5 text-[12px] ring-1 ring-line">
        <input type="checkbox" checked={settings.allowConnections} onChange={() => setSettings((s) => ({ ...s, allowConnections: !s.allowConnections }))} className="mt-0.5 accent-[var(--color-warm)]" />
        <span>Pozwól przechodzić przez glify odznaczonych statystyk, gdy łączą ścieżkę</span>
      </label>
    </Section>
  );
}
