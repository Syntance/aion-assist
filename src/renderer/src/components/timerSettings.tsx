import { useState } from 'react';
import { BOSS_REGIONS, bossStatus, FIELD_BOSSES, type BossRegion } from '@shared/fieldBosses';
import { breakText, EVENT_IDS, EVENT_NAMES, eventTime, openText, SCHEDULE_REGIONS, siegeDelay, type EventAlert, type EventId, type ScheduleRegion } from '@shared/schedule';
import { customKey } from '@shared/timerOrder';
import type { FlightSettings, OverlaySnapshot, PvpSessionSettings, TimersSettings, TrainingSettings } from '@shared/types';
import { CustomTimerSection } from './customTimerSettings';
import { playStreak } from './pvpSession';
import { control, Row, Section, Switch } from './Settings';
import { TimerOrderSection } from './timerOrderSettings';
import { countdown, useNow } from './timers';

const LEADS = [0, 1, 2, 3, 5, 10, 15, 20, 30, 45, 60];
const DEFAULT_ALERT: EventAlert = { on: false, leadMin: 10, atStart: true };
const isRegion = (v: string): v is ScheduleRegion => v in SCHEDULE_REGIONS;
const head = 'py-1.5 pr-3 text-left text-[11px] font-semibold text-ink-mute';

function LeadSelect({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <select className={`${control} w-[92px]`} aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {LEADS.map((n) => (
        <option key={n} value={n}>
          {n === 0 ? 'bez' : `${n} min`}
        </option>
      ))}
    </select>
  );
}

/** Event timetable and field bosses, with what to announce and how. */
export function TimerSettings({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.timers;
  const set = (patch: Partial<TimersSettings>): void => window.overlay.updateSettings({ timers: { ...cfg, ...patch } });
  const now = useNow();
  const alertOf = (id: EventId): EventAlert => cfg.events[id] ?? DEFAULT_ALERT;
  const setAlert = (id: EventId, patch: Partial<EventAlert>): void => set({ events: { ...cfg.events, [id]: { ...alertOf(id), ...patch } } });
  const setCustom = (custom: TimersSettings['custom']): void => {
    // a deleted timer takes its place in the order and its colour with it
    const gone = new Set(cfg.custom.filter((t) => !custom.some((x) => x.id === t.id)).map((t) => customKey(t.id)));
    set({ custom, order: cfg.order.filter((k) => !gone.has(k)), marks: Object.fromEntries(Object.entries(cfg.marks).filter(([k]) => !gone.has(k))) });
  };
  return (
    <>
      <Section title="Okno i powiadomienia">
        <Row title="Pokaż okno Timery" hint="Odliczanie do zaznaczonych wydarzeń i bossów polowych.">
          <Switch label="Okno Timery" checked={snap.settings.panels.timers.visible} onChange={(v) => window.overlay.updatePanel({ id: 'timers', layout: { visible: v } })} />
        </Row>
        <Row title="Region serwera" hint="Godziny wydarzeń są stałe dla regionu.">
          <select className={`${control} w-44`} aria-label="Region serwera" value={cfg.region} onChange={(e) => isRegion(e.target.value) && set({ region: e.target.value })}>
            {Object.entries(SCHEDULE_REGIONS).map(([id, r]) => (
              <option key={id} value={id}>
                {r.label}
              </option>
            ))}
          </select>
        </Row>
        <Row title="Ile wierszy w oknie">
          <select className={`${control} w-24`} aria-label="Ile wierszy w oknie Timery" value={cfg.rows} onChange={(e) => set({ rows: Number(e.target.value) })}>
            {[3, 5, 8, 10, 15, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Row>
        <Row title="Głos" hint="Czyta powiadomienie głosem z zakładki Alerty i głos.">
          <Switch label="Czytaj powiadomienia o wydarzeniach" checked={cfg.voice} onChange={(v) => set({ voice: v })} />
        </Row>
        <Row title="Dźwięk">
          <Switch label="Dźwięk powiadomień o wydarzeniach" checked={cfg.chime} onChange={(v) => set({ chime: v })} />
        </Row>
        <Row title="Powiadomienie Windows" hint="Widać je także poza grą. Aplikacja musi być włączona.">
          <Switch label="Powiadomienie Windows o wydarzeniach" checked={cfg.windows} onChange={(v) => set({ windows: v })} />
        </Row>
      </Section>
      <TimerOrderSection snap={snap} now={now} set={set} />
      <Section title="Wydarzenia">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr>
              <th className={head}>Wydarzenie</th>
              <th className={head}>Następne za</th>
              <th className={head}>W oknie</th>
              <th className={head}>Powiadom</th>
              <th className={head}>Wcześniej</th>
              <th className={head}>Na start</th>
            </tr>
          </thead>
          <tbody>
            {EVENT_IDS.map((id) => {
              const t = eventTime(id, cfg.region, now, siegeDelay(id, cfg.region, snap.fieldBosses));
              const a = alertOf(id);
              const name = EVENT_NAMES[id];
              return (
                <tr key={id} className="border-t border-line/60">
                  <td className="py-2 pr-3 font-semibold text-ink">{name}</td>
                  <td className="num py-2 pr-3 whitespace-nowrap text-ink-dim">
                    {t.openUntil !== null && <span className="mr-2 font-bold text-good">{openText(id)}</span>}
                    {breakText(id, t.next, now) ?? countdown(t.next - now)}
                  </td>
                  <td className="py-2 pr-3">
                    <Switch label={`${name}: pokaż w oknie`} checked={cfg.shown.includes(id)} onChange={(v) => set({ shown: v ? [...cfg.shown, id] : cfg.shown.filter((x) => x !== id) })} />
                  </td>
                  <td className="py-2 pr-3">
                    <Switch label={`${name}: powiadom`} checked={a.on} onChange={(v) => setAlert(id, { on: v })} />
                  </td>
                  <td className="py-2 pr-3">
                    <LeadSelect label={`${name}: ile minut wcześniej`} value={a.leadMin} onChange={(v) => setAlert(id, { leadMin: v })} />
                  </td>
                  <td className="py-2">
                    <Switch label={`${name}: powiadom na start`} checked={a.atStart} onChange={(v) => setAlert(id, { atStart: v })} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>
      <CustomTimerSection list={cfg.custom} now={now} onChange={setCustom} />
      <FieldBossSection snap={snap} now={now} set={set} />
    </>
  );
}

const REGION_IDS = Object.keys(BOSS_REGIONS).filter((id): id is BossRegion => id in BOSS_REGIONS);

function FieldBossSection({ snap, now, set }: { snap: OverlaySnapshot; now: number; set: (patch: Partial<TimersSettings>) => void }) {
  const cfg = snap.settings.timers;
  const [region, setRegion] = useState<BossRegion | 'followed'>(REGION_IDS[0]);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const states = new Map(snap.fieldBosses.map((b) => [b.id, b]));
  const list = FIELD_BOSSES.filter((b) => (q ? b.name.toLowerCase().includes(q) : region === 'followed' ? cfg.bossAlerts.includes(b.id) : b.region === region));
  const unread = !q && region !== 'followed' && list.every((b) => !states.has(b.id));
  return (
    <Section title="Bossowie polowi">
      <p className="m-0 mb-2 max-w-[62ch] text-[12px] leading-relaxed text-ink-dim">Czasy odrodzeń podaje gra. Otwórz w grze mapę świata danego regionu, a lista się uzupełni i będzie odliczać dalej sama.</p>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {[...REGION_IDS, 'followed' as const].map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={!q && region === id}
            onClick={() => {
              setRegion(id);
              setQuery('');
            }}
            className={`rounded-[6px] px-2.5 py-1 text-[12px] font-semibold ${!q && region === id ? 'bg-accent/25 text-accent' : 'text-ink-dim hover:bg-row hover:text-ink'}`}
          >
            {id === 'followed' ? `Śledzone (${cfg.bossAlerts.length})` : BOSS_REGIONS[id]}
          </button>
        ))}
        <input type="search" className={`${control} ml-auto w-44`} aria-label="Szukaj bossa" placeholder="Szukaj bossa" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <Row title="Powiadom przed odrodzeniem" hint="Dla śledzonych bossów. Drugie powiadomienie jest w chwili odrodzenia.">
        <LeadSelect label="Ile minut przed odrodzeniem bossa" value={cfg.bossLeadMin} onChange={(v) => set({ bossLeadMin: v })} />
      </Row>
      {unread && (
        <p className="m-0 my-2 rounded-[6px] bg-accent/12 px-3 py-2 text-[12.5px] text-ink" role="status">
          Nie mam jeszcze czasów z tej mapy. Otwórz w grze mapę świata i wybierz region {BOSS_REGIONS[region]}, wystarczy raz.
        </p>
      )}
      {list.length === 0 ? (
        <p className="m-0 py-3 text-[12px] text-ink-mute">{q ? 'Nie ma takiego bossa.' : 'Nie śledzisz jeszcze żadnego bossa.'}</p>
      ) : (
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr>
              <th className={head}>Boss</th>
              <th className={head}>Stan</th>
              <th className={head}>Odczytano</th>
              <th className={head}>Śledź</th>
            </tr>
          </thead>
          <tbody>
            {list.map((b) => {
              const state = states.get(b.id);
              const s = bossStatus(state, now);
              const on = cfg.bossAlerts.includes(b.id);
              return (
                <tr key={b.id} className="border-t border-line/60">
                  <td className="py-2 pr-3 font-semibold text-ink">{b.name}</td>
                  <td className="num py-2 pr-3 whitespace-nowrap">
                    {s.kind === 'alive' ? (
                      <span className="font-bold text-good">żyje</span>
                    ) : s.kind === 'waiting' ? (
                      <span className="text-ink">za {countdown(s.leftMs)}</span>
                    ) : s.kind === 'due' ? (
                      <span className="font-bold text-accent">powinien już być</span>
                    ) : s.kind === 'dead' ? (
                      <span className="text-ink-dim">zabity, gra nie podaje czasu</span>
                    ) : (
                      <span className="text-ink-mute">nieznany</span>
                    )}
                  </td>
                  <td className="num py-2 pr-3 whitespace-nowrap text-ink-dim">{state ? `${countdown(now - state.readAt)} temu` : 'jeszcze nie'}</td>
                  <td className="py-2">
                    <Switch label={`Śledź: ${b.name}`} checked={on} onChange={(v) => set({ bossAlerts: v ? [...cfg.bossAlerts, b.id] : cfg.bossAlerts.filter((x) => x !== b.id) })} />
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

/** The PvP session window, in the Floatery tab. */
export function PvpSessionSection({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.pvpSession;
  const set = (patch: Partial<PvpSessionSettings>): void => window.overlay.updateSettings({ pvpSession: { ...cfg, ...patch } });
  return (
    <Section title="Sesja PvP">
      <Row title="Zadane i otrzymane" hint="Pasek obrażeń, DPS i kto ostatnio cię zabił.">
        <Switch label="Sesja PvP: obrażenia" checked={cfg.showDamage} onChange={(v) => set({ showDamage: v })} />
      </Row>
      <Row title="Wyniki pola bitwy" hint="Zabicia, śmierci i asysty wszystkich graczy.">
        <span className="flex items-center gap-3">
          <select className={`${control} w-24`} aria-label="Ile miejsc w wynikach pola bitwy" value={cfg.scoreRows} disabled={!cfg.showScores} onChange={(e) => set({ scoreRows: Number(e.target.value) })}>
            {[3, 5, 8, 10, 15, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n} miejsc
              </option>
            ))}
          </select>
          <Switch label="Sesja PvP: wyniki pola bitwy" checked={cfg.showScores} onChange={(v) => set({ showScores: v })} />
        </span>
      </Row>
      <Row title="Zdobyte Abyss Points">
        <Switch label="Sesja PvP: Abyss Points" checked={cfg.showAp} onChange={(v) => set({ showAp: v })} />
      </Row>
      <Row title="Dźwięk zabójstwa" hint="Każde kolejne bez śmierci brzmi wyżej.">
        <span className="flex items-center gap-2.5">
          <button type="button" className="rounded-[6px] px-2 py-1 text-[12px] font-semibold text-ink-dim ring-1 ring-line hover:bg-row hover:text-ink" onClick={() => [1, 2, 3].forEach((n) => window.setTimeout(() => playStreak(n, cfg.streakVolume), (n - 1) * 600))}>
            Posłuchaj
          </button>
          <input type="range" min={0} max={1} step={0.05} value={cfg.streakVolume} aria-label="Głośność dźwięku zabójstwa" onChange={(e) => set({ streakVolume: Number(e.target.value) })} />
          <Switch label="Dźwięk zabójstwa" checked={cfg.streakSound} onChange={(v) => set({ streakSound: v })} />
        </span>
      </Row>
    </Section>
  );
}

/** The flight window, in the Floatery tab. */
export function FlightSection({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.flight;
  const set = (patch: Partial<FlightSettings>): void => window.overlay.updateSettings({ flight: { ...cfg, ...patch } });
  return (
    <Section title="Czas lotu">
      <Row title="Chowaj na ziemi" hint="Gdy nie lecisz, a pasek jest pełny.">
        <Switch label="Czas lotu: chowaj na ziemi" checked={cfg.hideFull} onChange={(v) => set({ hideFull: v })} />
      </Row>
      <Row title="Czasy innych sposobów lotu" hint="Pod głównym czasem, np. ile starczy na szybowanie.">
        <Switch label="Czas lotu: inne sposoby" checked={cfg.showOthers} onChange={(v) => set({ showOthers: v })} />
      </Row>
      <Row title="Ostrzegaj poniżej" hint="Czas robi się czerwony. Z głosem usłyszysz też „Kończy się lot”.">
        <span className="flex items-center gap-3">
          <select className={`${control} w-20`} aria-label="Ostrzeżenie o końcu lotu" value={cfg.warnSec} onChange={(e) => set({ warnSec: Number(e.target.value) })}>
            {[0, 3, 5, 8, 10, 15, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
          <Switch label="Czas lotu: głos" checked={cfg.voice} onChange={(v) => set({ voice: v })} />
        </span>
      </Row>
    </Section>
  );
}

/** Dummy runs and boss records, in the DPS tab. */
export function TrainingSection({ snap }: { snap: OverlaySnapshot }) {
  const cfg = snap.settings.training;
  const set = (patch: Partial<TrainingSettings>): void => window.overlay.updateSettings({ training: { ...cfg, ...patch } });
  return (
    <Section title="Manekin i rekordy">
      <Row title="Próby na manekinie" hint="Pierwszy cios w manekina zaczyna pomiar na ustawiony czas. Wyniki i porównanie dwóch prób są w Historii, w zakładce Manekin.">
        <span className="flex items-center gap-3">
          <select className={`${control} w-24`} aria-label="Czas próby na manekinie" value={cfg.seconds} disabled={!cfg.enabled} onChange={(e) => set({ seconds: Number(e.target.value) })}>
            {[15, 30, 60, 90, 120, 180, 300, 600].map((n) => (
              <option key={n} value={n}>
                {n < 120 ? `${n} s` : `${n / 60} min`}
              </option>
            ))}
          </select>
          <Switch label="Próby na manekinie" checked={cfg.enabled} onChange={(v) => set({ enabled: v })} />
        </span>
      </Row>
      <Row title="Powiadom o rekordzie" hint="Gdy pobijesz swój najlepszy DPS na danym bossie.">
        <Switch label="Powiadom o rekordzie DPS" checked={cfg.records} onChange={(v) => set({ records: v })} />
      </Row>
    </Section>
  );
}
