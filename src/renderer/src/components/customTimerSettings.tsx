import { useState } from 'react';
import { customNext, customProblem, customText, DAY_NAMES, localParts, WEEK } from '@shared/customTimers';
import type { CustomTimer } from '@shared/types';
import { control, Section, Switch } from './Settings';
import { countdown } from './timers';

const LEADS = [0, 1, 2, 3, 5, 10, 15, 20, 30, 45, 60];
const plain = 'rounded-[6px] px-2.5 py-1 text-[12px] font-semibold text-ink-dim ring-1 ring-line hover:bg-row hover:text-ink';
const field = 'flex flex-col gap-1 text-[11px] font-semibold text-ink-mute';

const isRepeat = (v: string): v is CustomTimer['repeat'] => v === 'once' || v === 'weekly' || v === 'every';
const isUnit = (v: string): v is CustomTimer['unit'] => v === 'min' || v === 'hour' || v === 'day';

/** A new timer: the next full hour. */
function blank(now: number): CustomTimer {
  const hour = 3_600_000;
  return {
    id: `${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    repeat: 'once',
    ...localParts((Math.floor(now / hour) + 1) * hour),
    days: [],
    every: 30,
    unit: 'min',
    shown: true,
    alert: { on: true, leadMin: 5, atStart: true },
  };
}

function TimerForm({ start, isNew, now, onSave, onCancel }: { start: CustomTimer; isNew: boolean; now: number; onSave: (t: CustomTimer) => void; onCancel: () => void }) {
  // not at the top of the file: Settings.tsx, where control comes from, is still loading then
  const picker = `${control} [color-scheme:dark]`;
  const [t, setT] = useState(start);
  const [tried, setTried] = useState(false);
  const patch = (p: Partial<CustomTimer>): void => setT((old) => ({ ...old, ...p }));
  const problem = customProblem(t, now);
  const next = problem === null ? customNext(t, now) : null;
  const when = (
    <>
      {t.repeat !== 'weekly' && (
        <label className={field}>
          {t.repeat === 'once' ? 'Dzień' : 'Od dnia'}
          <input type="date" className={`${picker} w-36`} value={t.date} onChange={(e) => patch({ date: e.target.value })} />
        </label>
      )}
      <label className={field}>
        Godzina
        <input type="time" className={`${picker} w-24`} value={t.time} onChange={(e) => patch({ time: e.target.value })} />
      </label>
    </>
  );
  return (
    <form
      className="mb-3 flex flex-col gap-3 rounded-[8px] bg-row/60 p-3 ring-1 ring-line"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (problem === null) onSave({ ...t, name: t.name.trim() });
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className={`${field} min-w-44 flex-1`}>
          Nazwa
          <input type="text" className={control} maxLength={40} value={t.name} placeholder="np. Rajd legionu" autoFocus onChange={(e) => patch({ name: e.target.value })} />
        </label>
        <label className={field}>
          Powtarzanie
          <select className={`${control} w-44`} value={t.repeat} onChange={(e) => isRepeat(e.target.value) && patch({ repeat: e.target.value })}>
            <option value="once">Raz, w wybranym dniu</option>
            <option value="weekly">W dni tygodnia</option>
            <option value="every">Cyklicznie, co ile czasu</option>
          </select>
        </label>
        {t.repeat === 'every' && (
          <div className={field}>
            <span>Co ile</span>
            <span className="flex gap-1.5">
              <input type="number" min={1} max={999} className={`${control} num w-16`} aria-label="Co ile" value={t.every || ''} onChange={(e) => patch({ every: Number(e.target.value) })} />
              <select className={`${control} w-24`} aria-label="Jednostka odstępu" value={t.unit} onChange={(e) => isUnit(e.target.value) && patch({ unit: e.target.value })}>
                <option value="min">minut</option>
                <option value="hour">godzin</option>
                <option value="day">dni</option>
              </select>
            </span>
          </div>
        )}
        {when}
      </div>
      {t.repeat === 'weekly' && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dni tygodnia">
          {WEEK.map((d) => {
            const on = t.days.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} onClick={() => setT((old) => ({ ...old, days: old.days.includes(d) ? old.days.filter((x) => x !== d) : [...old.days, d] }))} className={`rounded-[6px] px-2.5 py-1 text-[12px] font-semibold ring-1 ${on ? 'bg-accent/25 text-accent ring-accent/50' : 'text-ink-dim ring-line hover:bg-row hover:text-ink'}`}>
                {DAY_NAMES[d]}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="rounded-[6px] bg-accent/25 px-3 py-1.5 text-[12px] font-bold text-accent hover:bg-accent/35">
          {isNew ? 'Dodaj timer' : 'Zapisz zmiany'}
        </button>
        <button type="button" className={plain} onClick={onCancel}>
          Anuluj
        </button>
        <span className={`text-[12px] ${tried && problem ? 'text-bad' : 'text-ink-dim'}`} role="status">
          {problem !== null ? (tried ? problem : '') : next !== null ? `Najbliższy raz za ${countdown(next - now)}` : ''}
        </span>
      </div>
    </form>
  );
}

/** The user's own timers: the list, and the form that adds or changes one. */
export function CustomTimerSection({ list, now, onChange }: { list: CustomTimer[]; now: number; onChange: (list: CustomTimer[]) => void }) {
  const [draft, setDraft] = useState<CustomTimer | null>(null);
  const isNew = draft !== null && !list.some((t) => t.id === draft.id);
  const update = (id: string, p: Partial<CustomTimer>): void => onChange(list.map((t) => (t.id === id ? { ...t, ...p } : t)));
  const head = 'py-1.5 pr-3 text-left text-[11px] font-semibold text-ink-mute';
  return (
    <Section title="Własne timery">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="m-0 max-w-[62ch] text-[12px] leading-relaxed text-ink-dim">Raz w wybranym dniu, w dni tygodnia albo cyklicznie co kilka minut, godzin lub dni. Godziny są z zegara twojego komputera.</p>
        {!draft && list.length < 50 && (
          <button type="button" className={`${plain} shrink-0`} onClick={() => setDraft(blank(now))}>
            Nowy timer
          </button>
        )}
      </div>
      {draft && (
        <TimerForm
          key={draft.id}
          start={draft}
          isNew={isNew}
          now={now}
          onCancel={() => setDraft(null)}
          onSave={(t) => {
            onChange(isNew ? [...list, t] : list.map((x) => (x.id === t.id ? { ...t, shown: x.shown, alert: x.alert } : x)));
            setDraft(null);
          }}
        />
      )}
      {list.length > 0 && (
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr>
              <th className={head}>Timer</th>
              <th className={head}>Następny za</th>
              <th className={head}>W oknie</th>
              <th className={head}>Powiadom</th>
              <th className={head}>Wcześniej</th>
              <th className={head}>Na start</th>
              <th className={head}>
                <span className="sr-only">Zmień lub usuń</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map((t) => {
              const next = customNext(t, now);
              return (
                <tr key={t.id} className="border-t border-line/60">
                  <td className="py-2 pr-3">
                    <span className="block font-semibold break-words text-ink">{t.name}</span>
                    <span className="num block text-[11px] text-ink-mute">{customText(t)}</span>
                  </td>
                  <td className="num py-2 pr-3 whitespace-nowrap text-ink-dim">{next === null ? 'minął' : countdown(next - now)}</td>
                  <td className="py-2 pr-3">
                    <Switch label={`${t.name}: pokaż w oknie`} checked={t.shown} onChange={(v) => update(t.id, { shown: v })} />
                  </td>
                  <td className="py-2 pr-3">
                    <Switch label={`${t.name}: powiadom`} checked={t.alert.on} onChange={(v) => update(t.id, { alert: { ...t.alert, on: v } })} />
                  </td>
                  <td className="py-2 pr-3">
                    <select className={`${control} w-[92px]`} aria-label={`${t.name}: ile minut wcześniej`} value={t.alert.leadMin} onChange={(e) => update(t.id, { alert: { ...t.alert, leadMin: Number(e.target.value) } })}>
                      {LEADS.map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? 'bez' : `${n} min`}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 pr-3">
                    <Switch label={`${t.name}: powiadom na start`} checked={t.alert.atStart} onChange={(v) => update(t.id, { alert: { ...t.alert, atStart: v } })} />
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <button type="button" className={plain} aria-label={`Zmień: ${t.name}`} onClick={() => setDraft(t)}>
                      Zmień
                    </button>{' '}
                    <button
                      type="button"
                      className={`${plain} hover:text-bad`}
                      aria-label={`Usuń: ${t.name}`}
                      onClick={() => {
                        if (draft?.id === t.id) setDraft(null);
                        onChange(list.filter((x) => x.id !== t.id));
                      }}
                    >
                      Usuń
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Section>
  );
}
