import type { CustomTimer } from './types';

/** Timers the user makes: once at a date, on chosen days of the week, or every so many minutes, hours or days. Times are the computer's own. */

const DAY_MS = 86_400_000;
export const DAY_NAMES = ['nd.', 'pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.'] as const;
/** The week as it is written in Poland. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

const two = (n: number): string => String(n).padStart(2, '0');

/** The parts the date and time fields hold. */
export function localParts(ms: number): { date: string; time: string } {
  const d = new Date(ms);
  return { date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` };
}

/** That time on the timer's date moved by `days`; goes by the calendar, so 18:00 stays 18:00 through a change to summer time. */
function moment(t: Pick<CustomTimer, 'date' | 'time'>, days = 0): number {
  const [y, m, d] = t.date.split('-').map(Number);
  const [hh, mm] = t.time.split(':').map(Number);
  return new Date(y, m - 1, d + days, hh, mm).getTime();
}

/** The next time it goes off after `now`; null = a one-off that is over, or no day chosen. */
export function customNext(t: CustomTimer, now: number): number | null {
  if (t.repeat === 'weekly') {
    const { date } = localParts(now);
    for (let d = 0; d <= 7; d++) {
      const at = moment({ date, time: t.time }, d);
      if (at > now && t.days.includes(new Date(at).getDay())) return at;
    }
    return null;
  }
  const first = moment(t);
  if (first > now) return first;
  if (t.repeat === 'once') return null;
  if (t.unit !== 'day') {
    const step = t.every * (t.unit === 'hour' ? 3_600_000 : 60_000);
    return first + (Math.floor((now - first) / step) + 1) * step;
  }
  // one step early, as a day can have 23 or 25 hours
  let k = Math.max(0, Math.floor((now - first) / (t.every * DAY_MS)) - 1);
  while (moment(t, k * t.every) <= now) k++;
  return moment(t, k * t.every);
}

const everyText = (t: CustomTimer): string => {
  if (t.unit === 'min') return `co ${t.every} min`;
  if (t.unit === 'hour') return t.every === 1 ? 'co godzinę' : `co ${t.every} godz.`;
  return t.every === 1 ? 'codziennie' : `co ${t.every} dni`;
};

/** "30.12.2026, 18:00", "pon., śr. o 18:00", "co 45 min, od 30.12.2026, 18:00". */
export function customText(t: CustomTimer): string {
  const [y, m, d] = t.date.split('-');
  const start = `${d}.${m}.${y}, ${t.time}`;
  if (t.repeat === 'once') return start;
  if (t.repeat === 'weekly') return `${t.days.length === 7 ? 'codziennie' : WEEK.filter((x) => t.days.includes(x)).map((x) => DAY_NAMES[x]).join(', ')} o ${t.time}`;
  return `${everyText(t)}, od ${start}`;
}

/** What is wrong with it, or null. */
export function customProblem(t: CustomTimer, now: number): string | null {
  if (!t.name.trim()) return 'Wpisz nazwę timera.';
  if (!t.time || (t.repeat !== 'weekly' && !t.date)) return 'Podaj datę i godzinę.';
  if (t.repeat === 'weekly' && t.days.length === 0) return 'Wybierz przynajmniej jeden dzień.';
  if (t.repeat === 'every' && !(Number.isInteger(t.every) && t.every >= 1 && t.every <= 999)) return 'Podaj odstęp od 1 do 999.';
  if (t.repeat === 'once' && customNext(t, now) === null) return 'Ten termin już minął.';
  return null;
}
