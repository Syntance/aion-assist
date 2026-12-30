import { useState } from 'react';
import type { TrainingRun } from '@shared/types';
import { compact, percent } from '../format';
import { ClassIcon } from './ClassIcon';

/** Saved runs on the training dummy; two picked ones are put side by side. */

const dps = (r: TrainingRun): number => r.damage / r.seconds;
const when = (ms: number): string => new Date(ms).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** B against A, in percent. */
export function change(a: number, b: number): string {
  if (a <= 0) return '';
  const pct = (b / a - 1) * 100;
  return `${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}%`;
}

function Compare({ a, b }: { a: TrainingRun; b: TrainingRun }) {
  const skills = new Map<number, { name: string; a: number; b: number }>();
  for (const [side, run] of [['a', a], ['b', b]] as const) {
    for (const s of run.skills) {
      const row = skills.get(s.skill) ?? { name: s.name ?? `Skill #${s.skill}`, a: 0, b: 0 };
      row[side] = s.damage / run.seconds;
      skills.set(s.skill, row);
    }
  }
  const rows = [...skills.values()].sort((x, y) => Math.max(y.a, y.b) - Math.max(x.a, x.b));
  const cell = 'num py-1 pl-3 text-right whitespace-nowrap';
  return (
    <table className="w-full border-collapse text-[12px]">
      <thead>
        <tr className="text-[11px] text-ink-mute">
          <th className="py-1 text-left font-semibold">DPS</th>
          <th className={cell}>{when(a.at)}</th>
          <th className={cell}>{when(b.at)}</th>
          <th className={cell}>Zmiana</th>
        </tr>
      </thead>
      <tbody>
        <tr className="border-t border-line font-bold text-ink">
          <td className="py-1">Razem</td>
          <td className={cell}>{compact(dps(a))}</td>
          <td className={cell}>{compact(dps(b))}</td>
          <td className={`${cell} ${dps(b) >= dps(a) ? 'text-good' : 'text-bad'}`}>{change(dps(a), dps(b))}</td>
        </tr>
        {rows.map((r) => (
          <tr key={r.name} className="border-t border-line/50 text-ink-dim">
            <td className="max-w-[190px] truncate py-1">{r.name}</td>
            <td className={cell}>{compact(r.a)}</td>
            <td className={cell}>{compact(r.b)}</td>
            <td className={`${cell} ${r.b >= r.a ? 'text-good' : 'text-bad'}`}>{r.a > 0 && r.b > 0 ? change(r.a, r.b) : r.b > 0 ? 'nowy' : 'brak'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TrainingList({ runs, onDelete }: { runs: TrainingRun[]; onDelete: (id: string) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  if (runs.length === 0) {
    return <p className="m-0 px-3 py-4 text-[12px] leading-relaxed text-ink-mute">Uderz manekina treningowego. Próba ruszy sama i skończy się po czasie z ustawień (zakładka Licznik DPS i PvP), a wynik pojawi się tutaj.</p>;
  }
  // the older one on the left
  const chosen = runs.filter((r) => picked.includes(r.id)).sort((x, y) => x.at - y.at);
  const best = new Map<number, number>();
  for (const r of runs) best.set(r.seconds, Math.max(best.get(r.seconds) ?? 0, dps(r)));
  return (
    <div className="flex flex-col gap-2 p-2.5">
      {chosen.length === 2 ? <Compare a={chosen[0]} b={chosen[1]} /> : <p className="m-0 text-[11.5px] text-ink-mute">Zaznacz dwie próby, żeby je porównać.</p>}
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {runs.map((r) => {
          const on = picked.includes(r.id);
          return (
            <li key={r.id} className="flex items-center gap-2 rounded-[8px] bg-row px-2.5 py-1.5">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-[12.5px]">
                <input type="checkbox" checked={on} onChange={() => setPicked((p) => (on ? p.filter((x) => x !== r.id) : [...p, r.id].slice(-2)))} />
                <ClassIcon className={r.className} />
                <span className="num font-bold text-ink">{compact(dps(r))} DPS</span>
                <span className="num text-ink-dim">{r.seconds} s</span>
                <span className="num text-ink-dim">kryt {percent(r.hits > 0 ? r.crits / r.hits : 0)}</span>
                {dps(r) === best.get(r.seconds) && <span className="text-[11px] font-bold text-good">najlepsza</span>}
                <span className="num ml-auto text-[11px] text-ink-mute">{when(r.at)}</span>
              </label>
              <button type="button" aria-label={`Usuń próbę z ${when(r.at)}`} onClick={() => onDelete(r.id)} className="grid size-6 place-items-center rounded-[5px] text-ink-dim hover:bg-panel-head hover:text-bad">
                ×
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
