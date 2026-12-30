import { useState, type ReactNode } from 'react';
import type { PvpBattle } from '@shared/types';
import { clock } from '../format';
import { ClassIcon } from './ClassIcon';
import { CLASS_VAR } from './effects';

/** One saved battlefield in the PvP history: a line with your place and K/D/A that opens the whole score list. */
export function BattleBlock({ battle, mapName, trash }: { battle: PvpBattle; mapName: string | null; trash: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { scores } = battle;
  const place = scores.findIndex((p) => p.isSelf) + 1;
  const me = scores[place - 1];
  const at = new Date(battle.startedAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  return (
    <li className="rounded-[9px] bg-panel-head/40 p-1 ring-1 ring-line/60">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? 'Zwiń' : 'Rozwiń'} wyniki pola bitwy z ${at}`}
          onClick={() => setOpen(!open)}
          className="num flex min-w-0 flex-1 items-center gap-2 rounded-[7px] px-2 py-1 text-left text-[12px] hover:brightness-125"
        >
          <span className="grid size-4 shrink-0 place-items-center text-ink-dim">
            <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={open ? 'rotate-90' : ''} aria-hidden="true">
              <path d="M6 3.500 10.500 8 6 12.500" />
            </svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{mapName ? `Pole bitwy: ${mapName}` : 'Pole bitwy'}</span>
            <span className="block text-[11px] text-ink-mute">
              {at} · {clock(battle.endedAt - battle.startedAt)}
            </span>
          </span>
          <span className="shrink-0 text-ink-dim" title="Twoje miejsce według zabić">
            {me ? (
              <>
                <b className="font-semibold text-accent">{place}.</b> z {scores.length}
              </>
            ) : (
              `${scores.length} graczy`
            )}
          </span>
          {me && (
            <span className="shrink-0 text-[13px] font-bold" title="Twoje zabicia / śmierci / asysty w tej bitwie">
              <span className="text-good">{me.kills}</span> K <span className="text-bad">{me.deaths}</span> D <span className="text-ink">{me.assists}</span> A
            </span>
          )}
        </button>
        {trash}
      </div>
      {open && (
        <table className="mt-1 w-full border-collapse text-[12px]">
          <caption className="sr-only">Wyniki pola bitwy</caption>
          <thead>
            <tr className="text-[11px] text-ink-mute">
              <th scope="col" className="w-7 py-0.5 text-right font-semibold">
                <span className="sr-only">Miejsce</span>
              </th>
              <th scope="col" className="py-0.5 pl-2 text-left font-semibold">Gracz</th>
              <th scope="col" className="w-16 py-0.5 text-right font-semibold">Zabicia</th>
              <th scope="col" className="w-16 py-0.5 text-right font-semibold">Śmierci</th>
              <th scope="col" className="w-16 py-0.5 pr-2 text-right font-semibold">Asysty</th>
            </tr>
          </thead>
          <tbody>
            {scores.map((p, i) => (
              <tr key={p.id} className={p.isSelf ? 'bg-accent/10 font-bold text-accent' : ''}>
                <td className="num py-0.5 text-right text-ink-mute">{i + 1}</td>
                <td className="max-w-0 py-0.5 pl-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <ClassIcon className={p.className} />
                    <span className="truncate" style={p.isSelf ? undefined : { color: CLASS_VAR(p.className) }}>
                      {p.name ?? 'Nieznany'}
                    </span>
                  </span>
                </td>
                <td className="num py-0.5 text-right">{p.kills}</td>
                <td className="num py-0.5 text-right">{p.deaths}</td>
                <td className="num py-0.5 pr-2 text-right">{p.assists}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </li>
  );
}
