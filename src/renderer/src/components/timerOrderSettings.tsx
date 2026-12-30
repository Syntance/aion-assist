import { useState } from 'react';
import { moveKey, savedOrder, timerKeys, timerName } from '@shared/timerOrder';
import type { OverlaySnapshot, TimersSettings } from '@shared/types';
import { ColorInput, control, Row, Section, Switch } from './Settings';
import { DEFAULT_TIMER_MARK, timerRows } from './timers';

const step = 'grid size-7 place-items-center rounded-[6px] text-ink-dim ring-1 ring-line hover:bg-row hover:text-ink disabled:opacity-35';

function Arrow({ label, d, disabled, onClick }: { label: string; d: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className={step} aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={d} />
      </svg>
    </button>
  );
}

/** In what order the window lists the timers, and which of them stand out. */
export function TimerOrderSection({ snap, now, set }: { snap: OverlaySnapshot; now: number; set: (patch: Partial<TimersSettings>) => void }) {
  const cfg = snap.settings.timers;
  const [dragged, setDragged] = useState<string | null>(null);
  const manual = cfg.sort === 'manual';
  const keys = timerKeys(cfg);
  const place = (key: string, to: number): void => set({ order: savedOrder(moveKey(keys, key, to), cfg.order) });
  const mark = (key: string, color: string | null): void => {
    const rest = Object.fromEntries(Object.entries(cfg.marks).filter(([k]) => k !== key));
    set({ marks: color === null ? rest : { ...rest, [key]: color } });
  };
  const sortBy = (sort: TimersSettings['sort']): void => {
    if (sort === 'time' || cfg.order.length > 0) return set({ sort });
    // the first time, your own order starts from what the window shows now
    const shownNow = timerRows({ ...snap, settings: { ...snap.settings, timers: { ...cfg, rows: 30 } } }, now).map((r) => r.key);
    set({ sort, order: savedOrder([...shownNow.filter((k) => keys.includes(k)), ...keys.filter((k) => !shownNow.includes(k))], []) });
  };
  return (
    <Section title="Kolejność i podświetlenie">
      <Row title="Kolejność w oknie" hint={manual ? 'Przeciągnij timer na liście niżej albo użyj strzałek.' : 'To, co trwa, jest na górze, dalej od najbliższego.'}>
        <select className={`${control} w-48`} aria-label="Kolejność timerów w oknie" value={cfg.sort} onChange={(e) => sortBy(e.target.value === 'manual' ? 'manual' : 'time')}>
          <option value="time">Najbliższe na górze</option>
          <option value="manual">Własna kolejność</option>
        </select>
      </Row>
      <Row title="Podświetl tuż przed startem" hint="Wiersz zmienia kolor, gdy do startu zostało mniej niż wybrany czas.">
        <span className="flex items-center gap-2.5">
          {cfg.soonMin > 0 && <ColorInput label="Kolor podświetlenia przed startem" value={cfg.soonColor} onChange={(soonColor) => set({ soonColor })} />}
          <select className={`${control} w-28`} aria-label="Ile minut przed startem podświetlić" value={cfg.soonMin} onChange={(e) => set({ soonMin: Number(e.target.value) })}>
            {[0, 1, 2, 3, 5, 10, 15, 30].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'wyłączone' : `${n} min`}
              </option>
            ))}
          </select>
        </span>
      </Row>
      {keys.length === 0 ? (
        <p className="m-0 py-3 text-[12px] text-ink-mute">Włącz „W oknie” przy wydarzeniu albo śledź bossa, a pojawi się tutaj.</p>
      ) : (
        <ol className="m-0 list-none p-0 pb-2" aria-label="Timery w oknie">
          {keys.map((key, i) => {
            const name = timerName(key, cfg.custom);
            const color = cfg.marks[key];
            return (
              <li
                key={key}
                draggable={manual}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  setDragged(key);
                }}
                onDragEnd={() => setDragged(null)}
                onDragOver={(e) => dragged !== null && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragged !== null && dragged !== key) place(dragged, i);
                  setDragged(null);
                }}
                className={`flex items-center gap-3 border-t border-line/60 py-1.5 text-[12.5px] ${manual ? 'cursor-grab' : ''} ${dragged === key ? 'opacity-40' : ''}`}
              >
                {manual && <span className="num w-5 text-right text-[11px] text-ink-mute">{i + 1}</span>}
                <span className="min-w-0 flex-1 truncate font-semibold text-ink">{name}</span>
                {color !== undefined && <ColorInput label={`${name}: kolor podświetlenia`} value={color} onChange={(hex) => mark(key, hex)} />}
                <span className="flex items-center gap-2 text-[11px] text-ink-dim">
                  Podświetl
                  <Switch label={`${name}: podświetl`} checked={color !== undefined} onChange={(v) => mark(key, v ? DEFAULT_TIMER_MARK : null)} />
                </span>
                {manual && (
                  <span className="flex gap-1">
                    <Arrow label={`${name}: na samą górę`} d="M3.500 3h9M8 13V6M4.800 9 8 5.800 11.200 9" disabled={i === 0} onClick={() => place(key, 0)} />
                    <Arrow label={`${name}: wyżej`} d="M8 13V3.500M4 7.500l4-4 4 4" disabled={i === 0} onClick={() => place(key, i - 1)} />
                    <Arrow label={`${name}: niżej`} d="M8 3v9.500M4 8.500l4 4 4-4" disabled={i === keys.length - 1} onClick={() => place(key, i + 1)} />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Section>
  );
}
