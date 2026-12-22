import { DPS_MODES, type DpsMode } from '@shared/dps';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { speak } from './floaters';
import { CLASS_LEGEND, ClassIcon, ClassIconSetContext, hasAltClassIcons } from './ClassIcon';
import { FpsAccess } from './FpsAccess';
import { CastLogSection } from './castLogSettings';
import { ClassOverlaySettings } from './classOverlaySettings';
import { CatalogPicker, LivePreview, PREVIEW_FOR, WindowOpacity } from './settingsExtras';
import { acceleratorLabel, buildAccelerator, DEFAULT_HOTKEYS, HOTKEY_KEYS, isValidAccelerator, MODIFIERS, splitAccelerator } from '@shared/keys';
import { DEFAULT_CLASS_COLORS, DEFAULT_COLORS, DEFAULT_TAG_BG, DEFAULT_TAG_TEXT, DEFAULT_BOSS_FLOATER, PANEL_IDS, type ColorSettings, type OverlaySnapshot, type PanelId, type Settings } from '@shared/types';

export const PANEL_LABEL: Record<PanelId, string> = { meter: 'DPS i PvP', pvp: 'PvP', target: 'Cel', daily: 'Dzisiaj', pets: 'Zwierzaki', boss: 'HP bossa', stagger: 'Stagger bossa', popups: 'Powiadomienia o bufach', cdPopups: 'Powiadomienia o cooldownach', castLog: 'Użyte umiejętności', classOverlay: 'Nakładka klasy', alerts: 'Alerty', summary: 'Podsumowanie walki', buffs: 'Twoje bufy', partyBuffs: 'Bufy drużyny', debuffs: 'Debuffy na bossie', cooldowns: 'Cooldowny' };
const REGIONS: Settings['region'][] = ['eu', 'nae', 'naw', 'sa', 'asia'];

type TabId = 'look' | 'floaters' | 'classes' | 'meter' | 'boss' | 'buffs' | 'alerts' | 'pets' | 'behavior' | 'hotkeys' | 'privacy' | 'about';

const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: 'look', label: 'Okna i wygląd', icon: 'M2 4h12v8H2ZM2 7h12M5 4v8' },
  { id: 'floaters', label: 'Floatery', icon: 'M2.5 3.5h7v4h-7ZM6.5 9.5h7v3h-7ZM11 3.5h2.5' },
  { id: 'classes', label: 'Nakładki klas', icon: 'M8 1.5l5.5 3v7L8 14.5 2.5 11.5v-7ZM8 5v6M5.5 6.5 8 8l2.5-1.5' },
  { id: 'meter', label: 'Licznik DPS i PvP', icon: 'M3 13V8M8 13V3M13 13V6' },
  { id: 'boss', label: 'Boss i podsumowanie', icon: 'M2 6.5h12v3H2ZM3 12.5h10' },
  { id: 'buffs', label: 'Bufy i cooldowny', icon: 'M8 2.5a5.5 5.5 0 1 0 .01 0M8 5v3.2l2.2 1.3' },
  { id: 'alerts', label: 'Alerty i głos', icon: 'M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11ZM6.8 14h2.4' },
  { id: 'pets', label: 'Zwierzaki', icon: 'M5 6a1.5 1.5 0 1 0 .01 0M11 6a1.5 1.5 0 1 0 .01 0M4 12c1-2.5 7-2.5 8 0' },
  { id: 'behavior', label: 'Widoczność', icon: 'M3 4.5h10M3 8h10M3 11.5h10M6 3v3M10 6.5v3M5 10v3' },
  { id: 'hotkeys', label: 'Skróty klawiszowe', icon: 'M2 5h12v7H2ZM4.5 7.5h1M7.5 7.5h1M10.5 7.5h1M5 10h6' },
  { id: 'privacy', label: 'Dane i prywatność', icon: 'M8 1.5l5 2v4c0 3-2 5.2-5 7-3-1.8-5-4-5-7v-4Z' },
  { id: 'about', label: 'O aplikacji', icon: 'M8 2a6 6 0 1 0 0.01 0ZM8 7v4M8 5v.01' },
];

/** What each way of timing DPS means, under the choice. */
const DPS_MODE_HINT: Record<DpsMode, string> = {
  firstLast: 'Obrażenia gracza dzielone przez czas od jego pierwszego do ostatniego uderzenia, także w trakcie walki. Najbliżej tego, ile naprawdę zadaje, gdy bije: liczba nie spada, gdy czeka, przenosi się albo leży.',
  own: 'Od pierwszego uderzenia gracza do teraz, a po walce do jego ostatniego uderzenia. W trakcie walki DPS spada, gdy gracz przestaje bić.',
  fight: 'Ten sam czas dla wszystkich: cała walka od pierwszego uderzenia kogokolwiek do końca. Tak liczy większość rankingów; kto dołączył później albo padł, ma niższy DPS.',
};

export function Switch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${checked ? 'bg-accent' : 'bg-line'}`}
    >
      <span
        className={`absolute top-0.5 size-4 rounded-full bg-ink transition-[left] duration-150 ${checked ? 'left-[18px] !bg-panel-head' : 'left-0.5'}`}
        aria-hidden="true"
      />
    </button>
  );
}

/** One setting: title + explanation on the left, control on the right. */
export function Row({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 border-b border-line/60 py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-ink">{title}</div>
        {hint && <div className="mt-0.5 text-[11px] leading-snug text-ink-mute">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mb-5">
    <h3 className="m-0 mb-1 text-[10px] font-bold uppercase tracking-[0.1em] text-ink-mute">{title}</h3>
    <div className="rounded-[8px] bg-row px-3.5">{children}</div>
  </section>
);

export const control = 'rounded-[6px] border border-line bg-panel-head px-2 py-1 text-[12px] text-ink';
const button = 'rounded-[6px] bg-panel-head px-3 py-1.5 text-[12px] font-semibold text-ink ring-1 ring-line hover:bg-line';

function ClassLegend({ snap }: { snap: OverlaySnapshot }) {
  const api = window.overlay;
  return (
    <Section title="Ikony klas">
      <Row title="Zestaw ikon" hint={hasAltClassIcons ? 'Zestaw 1: emblematy z listy klas. Zestaw 2: kolorowe herby. Zmiana działa od razu we wszystkich oknach.' : 'Drugi zestaw nie jest dostępny w tej wersji (grafik nie ma w repozytorium).'}>
        <select
          className={control}
          aria-label="Zestaw ikon klas"
          value={snap.settings.classIcons}
          disabled={!hasAltClassIcons}
          onChange={(e) => api.updateSettings({ classIcons: e.target.value === 'alt' ? 'alt' : 'game' })}
        >
          <option value="game">Zestaw 1</option>
          <option value="alt">Zestaw 2</option>
        </select>
      </Row>
      <ClassIconSetContext.Provider value={snap.settings.classIcons}>
      <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-1.5 p-0">
        {CLASS_LEGEND.map((c) => (
          <li key={c.id} className="flex items-center gap-2.5 rounded-[8px] bg-row px-2.5 py-1.5">
            <ClassIcon className={c.id} size={30} />
            <span className="text-[13px] font-semibold">{c.label}</span>
          </li>
        ))}
      </ul>
      </ClassIconSetContext.Provider>
    </Section>
  );
}

export function ColorInput({ value, onChange, label }: { value: string; onChange: (hex: string) => void; label: string }) {
  return (
    <input
      type="color"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-7 w-10 cursor-pointer rounded-[5px] border border-line bg-panel-head p-0.5"
    />
  );
}

function ColorSettingsSection({ snap }: { snap: OverlaySnapshot }) {
  const colors = snap.settings.colors;
  const api = window.overlay;
  const set = (next: Partial<ColorSettings>) => api.updateSettings({ colors: { ...colors, ...next } });
  return (
    <Section title="Kolory">
      {CLASS_LEGEND.map((c) => (
        <Row key={c.id} title={c.label}>
          <span className="flex items-center gap-2">
            <ClassIcon className={c.id} size={24} />
            <ColorInput label={`Kolor paska: ${c.label}`} value={colors.classes[c.id] ?? DEFAULT_CLASS_COLORS[c.id]} onChange={(hex) => set({ classes: { ...colors.classes, [c.id]: hex } })} />
            <button
              type="button"
              className={button}
              disabled={colors.classes[c.id] === undefined}
              onClick={() => {
                const { [c.id]: _drop, ...rest } = colors.classes;
                void _drop;
                set({ classes: rest });
              }}
            >
              Domyślny
            </button>
          </span>
        </Row>
      ))}
      <Row title="Mój pasek" hint="Własny kolor twojego paska w licznikach, niezależnie od klasy. „Kolor klasy” wraca do koloru wybranego wyżej.">
        <span className="flex items-center gap-2">
          <ColorInput label="Kolor mojego paska" value={colors.self ?? DEFAULT_CLASS_COLORS.assassin} onChange={(hex) => set({ self: hex })} />
          <button type="button" className={button} disabled={colors.self === null} onClick={() => set({ self: null })}>
            Kolor klasy
          </button>
        </span>
      </Row>
      <Row title="Znaczek „JA”" hint="Tło i kolor napisu znaczka przy twoim nicku.">
        <span className="flex items-center gap-2">
          <span className="rounded-[3px] px-1.5 py-0.5 text-[10px] font-extrabold tracking-[0.06em]" style={{ background: colors.tagBg, color: colors.tagText }}>
            JA
          </span>
          <ColorInput label="Tło znaczka JA" value={colors.tagBg} onChange={(hex) => set({ tagBg: hex })} />
          <ColorInput label="Napis znaczka JA" value={colors.tagText} onChange={(hex) => set({ tagText: hex })} />
          <button type="button" className={button} onClick={() => set({ tagBg: DEFAULT_TAG_BG, tagText: DEFAULT_TAG_TEXT })}>
            Domyślne
          </button>
        </span>
      </Row>
      <Row title="Wszystkie kolory" hint="Przywraca kolory klas, paska i znaczka „JA” do wbudowanych.">
        <button type="button" className={button} onClick={() => api.updateSettings({ colors: DEFAULT_COLORS })}>
          Przywróć domyślne
        </button>
      </Row>
    </Section>
  );
}

const FLOATER_IDS = ['boss', 'stagger', 'alerts', 'summary', 'buffs', 'partyBuffs', 'debuffs', 'cooldowns', 'cdPopups', 'castLog', 'popups', 'classOverlay'] as const satisfies readonly PanelId[];

/** Windows voices the speech engine knows (the list fills in a moment after start). */
function useVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => window.speechSynthesis?.getVoices() ?? []);
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const load = (): void => setVoices(synth.getVoices());
    synth.addEventListener('voiceschanged', load);
    load();
    return () => synth.removeEventListener('voiceschanged', load);
  }, []);
  return voices;
}

function Floaters({ snap, part }: { snap: OverlaySnapshot; part: 'boss' | 'alerts' }) {
  const api = window.overlay;
  const { settings } = snap;
  const boss = settings.bossFloater;
  const alerts = settings.alerts;
  const summary = settings.summary;
  const voices = useVoices();
  const setBoss = (patch: Partial<typeof boss>): void => api.updateSettings({ bossFloater: { ...boss, ...patch } });
  const setAlerts = (patch: Partial<typeof alerts>): void => api.updateSettings({ alerts: { ...alerts, ...patch } });
  const setSummary = (patch: Partial<typeof summary>): void => api.updateSettings({ summary: { ...summary, ...patch } });
  const [stepsText, setStepsText] = useState(alerts.bossHpSteps.join(', '));
  const saveSteps = (): void => {
    const steps = [...new Set(stepsText.split(/[,; ]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 99))].slice(0, 10);
    setStepsText(steps.join(', '));
    setAlerts({ bossHpSteps: steps });
  };

  return (
    <>
      {part === 'boss' && (
      <>
      <Section title="HP bossa">
        <Row title="Tylko w trakcie walki" hint="Bez tej opcji pasek ostatniego bossa zostaje na ekranie do następnej walki.">
          <Switch label="HP bossa tylko w walce" checked={boss.onlyInCombat} onChange={(v) => setBoss({ onlyInCombat: v })} />
        </Row>
        <Row title="HP liczbowo">
          <Switch label="HP liczbowo" checked={boss.showValue} onChange={(v) => setBoss({ showValue: v })} />
        </Row>
        <Row title="HP w procentach">
          <Switch label="HP w procentach" checked={boss.showPct} onChange={(v) => setBoss({ showPct: v })} />
        </Row>
        <Row title="Czas do zabicia" hint="Szacunek przy obecnym DPS drużyny.">
          <Switch label="Czas do zabicia" checked={boss.showTtk} onChange={(v) => setBoss({ showTtk: v })} />
        </Row>
        <Row title="Party DPS">
          <Switch label="Party DPS" checked={boss.showPartyDps} onChange={(v) => setBoss({ showPartyDps: v })} />
        </Row>
        <Row title="Pasek staggera">
          <Switch label="Pasek staggera" checked={boss.showStagger} onChange={(v) => setBoss({ showStagger: v })} />
        </Row>
        <Row title="Wysokość paska">
          <span className="flex items-center gap-2.5">
            <input type="range" min={6} max={48} step={1} value={boss.barHeight} aria-label="Wysokość paska HP bossa" onChange={(e) => setBoss({ barHeight: Number(e.target.value) })} />
            <span className="num w-10 text-right text-[12px] text-ink-dim">{boss.barHeight} px</span>
          </span>
        </Row>
        <Row title="Kolor paska">
          <span className="flex items-center gap-2">
            <ColorInput value={boss.barColor} label="Kolor paska HP bossa" onChange={(hex) => setBoss({ barColor: hex })} />
            <button type="button" className={button} onClick={() => setBoss({ barColor: DEFAULT_BOSS_FLOATER.barColor })}>
              Domyślny
            </button>
          </span>
        </Row>
      </Section>

      </>
      )}
      {part === 'alerts' && (
      <>
      <Section title="Alerty">
        <Row title="Śmierć w drużynie" hint="Gdy ktoś z drużyny zginie w walce z bossem.">
          <Switch label="Alert: śmierć w drużynie" checked={alerts.partyDeath} onChange={(v) => setAlerts({ partyDeath: v })} />
        </Row>
        <Row title="Twoja śmierć" hint="Razem z tym, kto cię zabił, gdy wiadomo.">
          <Switch label="Alert: twoja śmierć" checked={alerts.selfDeath} onChange={(v) => setAlerts({ selfDeath: v })} />
        </Row>
        <Row title="Progi HP bossa" hint="Alert raz na bossa, gdy jego HP spadnie poniżej każdego progu. Wpisz procenty po przecinku, np. 50, 30, 10.">
          <span className="flex items-center gap-2">
            <input
              className={`${control} w-28`}
              aria-label="Progi HP bossa w procentach"
              value={stepsText}
              onChange={(e) => setStepsText(e.target.value)}
              onBlur={saveSteps}
              onKeyDown={(e) => e.key === 'Enter' && saveSteps()}
            />
            <Switch label="Alert: progi HP bossa" checked={alerts.bossHp} onChange={(v) => setAlerts({ bossHp: v })} />
          </span>
        </Row>
        <Row title="Złamany stagger">
          <Switch label="Alert: złamany stagger" checked={alerts.staggerBreak} onChange={(v) => setAlerts({ staggerBreak: v })} />
        </Row>
        <Row title="Skok pingu" hint="Gdy realne opóźnienie przekroczy próg (najwyżej raz na minutę).">
          <span className="flex items-center gap-2">
            <select className={`${control} w-24`} aria-label="Próg pingu" value={alerts.pingMs} onChange={(e) => setAlerts({ pingMs: Number(e.target.value) })}>
              {[100, 150, 200, 250, 300, 400, 500, 750, 1000].map((n) => (
                <option key={n} value={n}>
                  {n} ms
                </option>
              ))}
            </select>
            <Switch label="Alert: skok pingu" checked={alerts.pingSpike} onChange={(v) => setAlerts({ pingSpike: v })} />
          </span>
        </Row>
        <Row title="Nowa osoba w drużynie" hint="Gdy ktoś dołączy do lobby twojej drużyny.">
          <Switch label="Alert: nowa osoba w drużynie" checked={alerts.lobbyJoin} onChange={(v) => setAlerts({ lobbyJoin: v })} />
        </Row>
        <Row title="Czas wyświetlania" hint="Jak długo napis zostaje w oknie Alerty.">
          <select className={`${control} w-24`} aria-label="Czas wyświetlania alertu" value={alerts.bannerSec} onChange={(e) => setAlerts({ bannerSec: Number(e.target.value) })}>
            {[3, 4, 6, 8, 10, 15, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
        </Row>
      </Section>

      <Section title="Głos alertów">
        <Row title="Czytaj alerty na głos" hint="Głosy Windows (działa bez internetu, nic nie jest wysyłane). Polski głos instaluje się w Ustawieniach Windows → Czas i język → Mowa.">
          <Switch label="Czytaj alerty na głos" checked={alerts.voice} onChange={(v) => setAlerts({ voice: v })} />
        </Row>
        <Row title="Głos">
          <select className={`${control} w-56`} aria-label="Głos alertów" value={alerts.voiceName} onChange={(e) => setAlerts({ voiceName: e.target.value })}>
            <option value="">Domyślny (polski, jeśli jest)</option>
            {voices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </Row>
        <Row title="Głośność">
          <span className="flex items-center gap-2.5">
            <input type="range" min={0} max={1} step={0.05} value={alerts.volume} aria-label="Głośność alertów" onChange={(e) => setAlerts({ volume: Number(e.target.value) })} />
            <span className="num w-10 text-right text-[12px] text-ink-dim">{Math.round(alerts.volume * 100)}%</span>
          </span>
        </Row>
        <Row title="Tempo mowy">
          <span className="flex items-center gap-2.5">
            <input type="range" min={0.5} max={2} step={0.05} value={alerts.rate} aria-label="Tempo mowy alertów" onChange={(e) => setAlerts({ rate: Number(e.target.value) })} />
            <span className="num w-10 text-right text-[12px] text-ink-dim">{alerts.rate.toFixed(2)}×</span>
          </span>
        </Row>
        <Row title="Sprawdź">
          <button type="button" className={button} onClick={() => speak('Boss: 30% HP', alerts)}>
            Odtwórz próbkę
          </button>
        </Row>
      </Section>

      </>
      )}
      {part === 'boss' && (
      <Section title="Podsumowanie walki">
        <Row title="Jak długo widać" hint="Po tylu sekundach podsumowanie znika; zawsze znika też, gdy zaczyna się nowa walka.">
          <select className={`${control} w-32`} aria-label="Czas widoczności podsumowania" value={summary.autoHideSec} onChange={(e) => setSummary({ autoHideSec: Number(e.target.value) })}>
            {[10, 20, 30, 60, 120, 300].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
            <option value={0}>Do następnej walki</option>
          </select>
        </Row>
        <Row title="Najkrótsza walka" hint="Krótsze walki (pojedyncze moby) nie pokazują podsumowania.">
          <select className={`${control} w-24`} aria-label="Najkrótsza walka z podsumowaniem" value={summary.minFightSec} onChange={(e) => setSummary({ minFightSec: Number(e.target.value) })}>
            {[0, 5, 15, 30, 60, 120].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
        </Row>
        <Row title="Miejsce w drużynie">
          <Switch label="Miejsce w drużynie" checked={summary.showRank} onChange={(v) => setSummary({ showRank: v })} />
        </Row>
        <Row title="Trafienia" hint="Procent krytyków, ciosów z tyłu i z przodu, parowanych, perfect i podwójnych wśród twoich trafień.">
          <Switch label="Trafienia" checked={summary.showHitRates} onChange={(v) => setSummary({ showHitRates: v })} />
        </Row>
        <Row title="Leczenie">
          <Switch label="Leczenie w podsumowaniu" checked={summary.showHeal} onChange={(v) => setSummary({ showHeal: v })} />
        </Row>
      </Section>
      )}
    </>
  );
}

const FLOATER_HINT: Record<(typeof FLOATER_IDS)[number], string> = {
  buffs: 'Efekty na twojej postaci z odliczaniem czasu.',
  partyBuffs: 'Efekty na członkach drużyny (domyślnie tylko te, które rzuciłeś).',
  debuffs: 'Efekty na bossie, którego bijesz (domyślnie tylko twoje).',
  cooldowns: 'Twoje umiejętności na cooldownie; długości aplikacja uczy się z twoich użyć.',
  boss: 'Duży pasek HP bossa, którego bijesz: HP, procent, czas do zabicia, Party DPS i stagger.',
  alerts: 'Napisy o ważnych zdarzeniach w walce. Głos działa też bez tego okna.',
  castLog: 'Ikony umiejętności, których właśnie użyłeś; znikają po kilku sekundach. Które pokazywać i jak długo ustawisz niżej.',
  cdPopups: 'Okienko „gotowe”, gdy umiejętność wraca; z wyprzedzeniem odlicza sekundy, a po użyciu zmienia się w zielony ✓.',
  classOverlay: 'Główny buf twojej klasy duży (stacki, czas, pasek) i wybrane umiejętności z cooldownami. Każda klasa ma swoje ustawienia w zakładce Nakładki klas.',
  popups: 'Okienko, gdy wejdzie na ciebie buf („Bloodlust · trwa 7 s”) albo umiejętność jest znów gotowa.',
  stagger: 'Pasek staggera bossa: ile punktów brakuje, ile boss wymaga, za ile sekund padnie przy obecnym tempie i ile trwa jeszcze stagger.',
  summary: 'Po walce: twoje obrażenia, DPS, wkład, miejsce w drużynie i procent trafień.',
};

function SizeRow({ title, value, min, max, step, onChange }: { title: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <Row title={title}>
      <span className="flex items-center gap-2.5">
        <input type="range" min={min} max={max} step={step} value={value} aria-label={title} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="num w-10 text-right text-[12px] text-ink-dim">{value} px</span>
      </span>
    </Row>
  );
}

function EffectsSettings({ snap }: { snap: OverlaySnapshot }) {
  const api = window.overlay;
  const cfg = snap.settings.effectsUi;
  const alerts = snap.settings.alerts;
  const set = (patch: Partial<typeof cfg>): void => api.updateSettings({ effectsUi: { ...cfg, ...patch } });
  const setAlerts = (patch: Partial<typeof alerts>): void => api.updateSettings({ alerts: { ...alerts, ...patch } });
  const myClass = snap.meter.rows.find((r) => r.isSelf)?.card.className ?? null;
  return (
    <>
      <Section title="Wygląd">
        <Row title="Twoje bufy" hint="Lista: buf, który kończy się najszybciej, duży na górze, reszta z nazwą, czasem i paskiem. Albo same ikonki.">
          <select className={`${control} w-44`} aria-label="Wygląd twoich bufów" value={cfg.buffStyle} onChange={(e) => set({ buffStyle: e.target.value === 'tiles' ? 'tiles' : 'list' })}>
            <option value="list">Lista z nazwami</option>
            <option value="tiles">Same ikonki</option>
          </select>
        </Row>
        {cfg.buffStyle === 'list' && (
          <>
            <Row title="Duży buf na górze" hint="Pierwszy buf (przypięty albo kończący się najszybciej) z dużą ikoną i nazwą.">
              <Switch label="Duży buf na górze" checked={cfg.showLead} onChange={(v) => set({ showLead: v })} />
            </Row>
            <SizeRow title="Wielkość dużego bufa" value={cfg.leadSize} min={20} max={96} step={2} onChange={(v) => set({ leadSize: v })} />
            <SizeRow title="Wielkość ikon pozostałych" value={cfg.rowIconSize} min={12} max={40} step={1} onChange={(v) => set({ rowIconSize: v })} />
            <SizeRow title="Wielkość napisów pozostałych" value={cfg.rowTextSize} min={9} max={18} step={1} onChange={(v) => set({ rowTextSize: v })} />
            <Row title="Kolumny">
              <select className={`${control} w-24`} aria-label="Liczba kolumn listy bufów" value={cfg.listColumns} onChange={(e) => set({ listColumns: Number(e.target.value) })}>
                {[1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Row>
            <Row title="Paski czasu" hint="Cienki pasek pod każdym bufem, który kurczy się do końca.">
              <Switch label="Paski czasu pod bufami" checked={cfg.listBars} onChange={(v) => set({ listBars: v })} />
            </Row>
          </>
        )}
        <Row title="Rozmiar kafelka">
          <span className="flex items-center gap-2.5">
            <input type="range" min={20} max={72} step={2} value={cfg.iconSize} aria-label="Rozmiar kafelka bufa" onChange={(e) => set({ iconSize: Number(e.target.value) })} />
            <span className="num w-10 text-right text-[12px] text-ink-dim">{cfg.iconSize} px</span>
          </span>
        </Row>
        <Row title="Układ">
          <select className={`${control} w-32`} aria-label="Układ kafelków" value={cfg.layout} onChange={(e) => set({ layout: e.target.value === 'column' ? 'column' : 'row' })}>
            <option value="row">Poziomo</option>
            <option value="column">Pionowo</option>
          </select>
        </Row>
        <Row title="Kolejność">
          <select className={`${control} w-44`} aria-label="Kolejność bufów" value={cfg.sort} onChange={(e) => set({ sort: e.target.value === 'name' ? 'name' : e.target.value === 'newest' ? 'newest' : 'left' })}>
            <option value="left">Najkrócej zostało</option>
            <option value="newest">Najnowsze</option>
            <option value="name">Po nazwie</option>
          </select>
        </Row>
        <Row title="Czas na kafelku">
          <Switch label="Czas na kafelku" checked={cfg.showTime} onChange={(v) => set({ showTime: v })} />
        </Row>
        <Row title="Nazwa pod kafelkiem">
          <Switch label="Nazwa pod kafelkiem" checked={cfg.showNames} onChange={(v) => set({ showNames: v })} />
        </Row>
        <Row title="Ostrzeżenie przed końcem" hint="Czas zmienia kolor na czerwony tyle sekund przed końcem.">
          <select className={`${control} w-24`} aria-label="Ostrzeżenie przed końcem" value={cfg.warnSec} onChange={(e) => set({ warnSec: Number(e.target.value) })}>
            {[0, 2, 3, 5, 10, 15, 30].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
        </Row>
        <Row title="Najwięcej kafelków" hint="Na jednym pasku (przypięte zawsze się mieszczą).">
          <select className={`${control} w-28`} aria-label="Najwięcej kafelków" value={cfg.maxShown} onChange={(e) => set({ maxShown: Number(e.target.value) })}>
            {[4, 6, 8, 12, 16, 24, 32].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            <option value={0}>Wszystkie</option>
          </select>
        </Row>
      </Section>

      <Section title="Bufy">
        <Row title="Tylko w trakcie walki">
          <Switch label="Bufy tylko w walce" checked={cfg.onlyInCombat} onChange={(v) => set({ onlyInCombat: v })} />
        </Row>
        <Row title="Efekty bez końca" hint="Pasywki i postawy, które trwają bez limitu czasu.">
          <Switch label="Efekty bez końca" checked={cfg.showPermanent} onChange={(v) => set({ showPermanent: v })} />
        </Row>
        <Row title="Drużyna i boss: tylko twoje" hint="Na pasku drużyny i bossa pokazuj tylko efekty, które sam rzuciłeś.">
          <Switch label="Tylko twoje efekty" checked={cfg.onlyMine} onChange={(v) => set({ onlyMine: v })} />
        </Row>
        <Row title="Bufy ze zwojów i jedzenia" hint="Efekty, które nie pochodzą z umiejętności: jedzenie, zwoje, mikstury, przedmioty.">
          <Switch label="Bufy ze zwojów i jedzenia" checked={cfg.showScrolls} onChange={(v) => set({ showScrolls: v })} />
        </Row>
        <CatalogPicker
          title="Śledzone bufy (twoje i drużyny)"
          hint="Wybierz klasę i zaznacz bufy, które mają się pokazywać. Nic nie zaznaczone = wszystkie."
          kind="buffs"
          selected={cfg.trackedBuffs}
          defaultClass={myClass}
          onChange={(ids) => set({ trackedBuffs: ids })}
        />
        <CatalogPicker
          title="Śledzone debuffy na bossie"
          hint="Nic nie zaznaczone = wszystkie (z opcją „tylko twoje” wyżej)."
          kind="debuffs"
          selected={cfg.trackedDebuffs}
          defaultClass={myClass}
          onChange={(ids) => set({ trackedDebuffs: ids })}
        />
        <CatalogPicker
          title="Twoja kolejność (zawsze na początku)"
          hint="Wybrane bufy są pierwsze, w kolejności z tej listy (strzałki ▲ ▼), i mieszczą się zawsze. Pierwszy z nich jest duży na górze listy."
          kind="buffs"
          ordered
          selected={cfg.pinned}
          defaultClass={myClass}
          onChange={(ids) => set({ pinned: ids })}
        />
      </Section>

      <Section title="Cooldowny">
        <Row title="Pokazuj też gotowe" hint="Śledzone umiejętności z zieloną ramką, gdy cooldown się skończył.">
          <Switch label="Pokazuj gotowe umiejętności" checked={cfg.showReady} onChange={(v) => set({ showReady: v })} />
        </Row>
        <Row title="Najkrótszy cooldown">
          <select className={`${control} w-24`} aria-label="Najkrótszy pokazywany cooldown" value={cfg.minCooldownSec} onChange={(e) => set({ minCooldownSec: Number(e.target.value) })}>
            {[3, 5, 8, 10, 15, 20, 30, 60].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
        </Row>
        <CatalogPicker
          title="Śledzone cooldowny"
          hint="Wybierz klasę i zaznacz umiejętności. Nic nie zaznaczone = każda, której cooldown aplikacja już zmierzyła (po dwóch użyciach)."
          kind="skills"
          selected={cfg.tracked}
          defaultClass={myClass}
          onChange={(ids) => set({ tracked: ids })}
        />
        {snap.effects.known.length > 0 && (
          <p className="m-0 text-[11px] text-ink-mute">
            Zmierzone cooldowny: {snap.effects.known.map((k) => `${k.name ?? k.skill} ${(k.cooldownMs / 1000).toFixed(1)} s`).join(' · ')}
          </p>
        )}
      </Section>

      <Section title="Alerty bufów i cooldownów">
        <Row title="Koniec twojego bufa" hint="Napis i głos (jeśli włączony) przed końcem bufa, który rzuciłeś.">
          <span className="flex items-center gap-2">
            <select className={`${control} w-20`} aria-label="Ile sekund przed końcem bufa" value={alerts.buffEndSec} onChange={(e) => setAlerts({ buffEndSec: Number(e.target.value) })}>
              {[0, 1, 2, 3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {n} s
                </option>
              ))}
            </select>
            <Switch label="Alert: koniec bufa" checked={alerts.buffEnd} onChange={(v) => setAlerts({ buffEnd: v })} />
          </span>
        </Row>
        <CatalogPicker title="Alert końca: tylko te bufy" hint="Nic nie zaznaczone = każdy twój buf trwający co najmniej 10 s." kind="buffs" selected={alerts.buffEndIds} defaultClass={myClass} onChange={(ids) => setAlerts({ buffEndIds: ids })} />
        <Row title="Cooldown gotowy">
          <Switch label="Alert: cooldown gotowy" checked={alerts.cooldownReady} onChange={(v) => setAlerts({ cooldownReady: v })} />
        </Row>
        <CatalogPicker title="Alert gotowości: tylko te umiejętności" hint="Nic nie zaznaczone = każda śledzona umiejętność." kind="skills" selected={alerts.cooldownIds} defaultClass={myClass} onChange={(ids) => setAlerts({ cooldownIds: ids })} />
      </Section>
    </>
  );
}

function FloatersTab({ snap }: { snap: OverlaySnapshot }) {
  const { settings } = snap;
  const api = window.overlay;
  const cfg = settings.popups;
  const set = (patch: Partial<typeof cfg>): void => api.updateSettings({ popups: { ...cfg, ...patch } });
  const myClass = snap.meter.rows.find((r) => r.isSelf)?.card.className ?? null;
  return (
    <>
      <Section title="Floatery na ekranie">
        {FLOATER_IDS.map((id) => (
          <Row key={id} title={PANEL_LABEL[id]} hint={FLOATER_HINT[id]}>
            <span className="flex items-center gap-4">
              <WindowOpacity id={id} snap={snap} label={PANEL_LABEL[id]} />
              <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] font-semibold text-ink-dim">
                <input
                  type="checkbox"
                  className="size-3.5 accent-[var(--color-accent)]"
                  checked={settings.panels[id].onlyInCombat}
                  onChange={(e) => api.updatePanel({ id, layout: { onlyInCombat: e.target.checked } })}
                />
                Tylko w walce
              </label>
              <Switch label={`Pokaż ${PANEL_LABEL[id]}`} checked={settings.panels[id].visible} onChange={(v) => api.updatePanel({ id, layout: { visible: v } })} />
            </span>
          </Row>
        ))}
        <p className="m-0 text-[11px] text-ink-mute">Floatery przesuwasz i powiększasz w trybie edycji układu (przycisk ze strzałkami na pasku). Poza edycją widać je tylko wtedy, gdy mają coś do pokazania. „Tylko w walce”: okno chowa się 8 s po końcu walki; bez zaznaczenia widać je cały czas.</p>
      </Section>
      <Section title="Powiadomienia o bufach">
        <Row title="Gdy wejdzie na ciebie buf" hint="Ikona, nazwa i czas trwania, np. „Bloodlust · trwa 7 s”.">
          <Switch label="Powiadomienie o nowym bufie" checked={cfg.buffStart} onChange={(v) => set({ buffStart: v })} />
        </Row>
        <CatalogPicker title="Tylko te bufy" hint={`Nic nie zaznaczone = każdy twój buf trwający co najmniej ${cfg.minSec} s.`} kind="buffs" selected={cfg.buffIds} defaultClass={myClass} onChange={(ids) => set({ buffIds: ids })} />
        <Row title="Najkrótszy buf" hint="Krótsze bufy nie dają powiadomienia (gdy nic nie wybrano wyżej).">
          <select className={`${control} w-24`} aria-label="Najkrótszy buf z powiadomieniem" value={cfg.minSec} onChange={(e) => set({ minSec: Number(e.target.value) })}>
            {[0, 3, 5, 8, 10, 15, 30].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
        </Row>
      </Section>
      <Section title="Powiadomienia o cooldownach">
        <Row title="Gdy umiejętność jest gotowa" hint="Okienko „gotowe” zostaje, aż jej użyjesz: wtedy zmienia się w zielony ✓ i znika.">
          <Switch label="Powiadomienie o gotowej umiejętności" checked={cfg.cooldownReady} onChange={(v) => set({ cooldownReady: v })} />
        </Row>
        <CatalogPicker
          title="Śledzone umiejętności i wyprzedzenie"
          hint="Przy każdej wpisz klawisz z gry (kliknij pole i naciśnij klawisz), a powiadomienie pokaże go obok nazwy. Ustaw też, ile sekund wcześniej ma się pokazać i odliczać (0 = dopiero, gdy gotowa). Cooldowny i ładunki aplikacja czyta prosto z gry; ładunki i CD ustawiasz tylko, gdyby coś się nie zgadzało. Nic nie wybrane = każdy śledzony cooldown, bez wyprzedzenia."
          kind="skills"
          ordered
          selected={cfg.skillIds}
          defaultClass={myClass}
          onChange={(ids) => set({ skillIds: ids })}
          rowExtra={(id, name) => (
            <>
            <input
              type="text"
              maxLength={12}
              placeholder="klawisz"
              className={`${control} w-[72px] text-center font-bold`}
              aria-label={`Klawisz w grze: ${name}`}
              value={cfg.skillKeys[String(id)] ?? ''}
              onKeyDown={(e) => {
                // pressing the key itself fills it in (letters, digits, F-keys, with Shift/Ctrl/Alt)
                if (e.key === 'Tab' || e.key === 'Backspace' || e.key === 'Delete') return;
                e.preventDefault();
                if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
                const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean).join('+');
                const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
                const v = (mods ? `${mods}+${k}` : k).slice(0, 12);
                set({ skillKeys: { ...cfg.skillKeys, [String(id)]: v } });
              }}
              onChange={(e) => {
                const v = e.target.value.trim();
                const { [String(id)]: _drop, ...rest } = cfg.skillKeys;
                void _drop;
                set({ skillKeys: v ? { ...rest, [String(id)]: v } : rest });
              }}
            />
            <select
              className={`${control} w-[104px]`}
              aria-label={`Wyprzedzenie: ${name}`}
              value={cfg.skillLead[String(id)] ?? 0}
              onChange={(e) => {
                const v = Number(e.target.value);
                const { [String(id)]: _drop, ...rest } = cfg.skillLead;
                void _drop;
                set({ skillLead: v > 0 ? { ...rest, [String(id)]: v } : rest });
              }}
            >
              {[0, 1, 2, 3, 4, 5, 7, 10, 15].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'od razu' : `${n} s wcześniej`}
                </option>
              ))}
            </select>
            <select
              className={`${control} w-[78px]`}
              aria-label={`Ładunki: ${name}`}
              title="Ładunki: auto z gry; ustaw tylko, jeśli się nie zgadzają"
              value={cfg.skillCharges[String(id)] ?? 1}
              onChange={(e) => {
                const v = Number(e.target.value);
                const { [String(id)]: _drop, ...rest } = cfg.skillCharges;
                void _drop;
                set({ skillCharges: v > 1 ? { ...rest, [String(id)]: v } : rest });
              }}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? 'ładunki: auto' : `${n} ładunki`}
                </option>
              ))}
            </select>
            <select
              className={`${control} w-[92px]`}
              aria-label={`Cooldown: ${name}`}
              title="Cooldown: auto z gry albo wpisany na sztywno"
              value={cfg.skillCooldown[String(id)] ?? 0}
              onChange={(e) => {
                const v = Number(e.target.value);
                const { [String(id)]: _drop, ...rest } = cfg.skillCooldown;
                void _drop;
                set({ skillCooldown: v > 0 ? { ...rest, [String(id)]: v } : rest });
              }}
            >
              {[0, 5, 6, 8, 10, 12, 15, 18, 20, 24, 25, 30, 36, 40, 45, 60, 90, 120, 180].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'CD: auto' : `CD ${n} s`}
                </option>
              ))}
            </select>
            </>
          )}
        />
        <Row title="Ile naraz" hint="Najwięcej powiadomień o cooldownach na ekranie jednocześnie.">
          <select className={`${control} w-24`} aria-label="Najwięcej powiadomień o cooldownach naraz" value={cfg.cdMaxShown} onChange={(e) => set({ cdMaxShown: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Row>
        <Row title="Po użyciu znika po" hint="Tyle widać zielony ✓, zanim okienko zniknie.">
          <select className={`${control} w-24`} aria-label="Czas widoczności ptaszka po użyciu" value={cfg.usedHideSec} onChange={(e) => set({ usedHideSec: Number(e.target.value) })}>
            {[0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3].map((n) => (
              <option key={n} value={n}>
                {String(n).replace('.', ',')} s
              </option>
            ))}
          </select>
        </Row>
        <Row title="Całe okno znika po walce" hint="Po tylu sekundach bez walki chowa wszystkie powiadomienia o cooldownach (wracają w następnej walce). „Nigdy” = widać je cały czas.">
          <select className={`${control} w-24`} aria-label="Kiedy znika całe okno powiadomień o cooldownach" value={cfg.cdHideAfterFightSec} onChange={(e) => set({ cdHideAfterFightSec: Number(e.target.value) })}>
            {[0, 5, 10, 15, 30, 60, 120, 300].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'nigdy' : n >= 60 ? `${n / 60} min` : `${n} s`}
              </option>
            ))}
          </select>
        </Row>
        <Row title="Nieużyte znika po" hint="Gdy nie użyjesz gotowej umiejętności. „Nigdy” = zostaje do użycia.">
          <select className={`${control} w-24`} aria-label="Kiedy znika nieużyte powiadomienie" value={cfg.readyMaxSec} onChange={(e) => set({ readyMaxSec: Number(e.target.value) })}>
            {[0, 5, 10, 15, 30, 60, 120].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'nigdy' : `${n} s`}
              </option>
            ))}
          </select>
        </Row>
      </Section>
      <CastLogSection snap={snap} myClass={myClass} />
      <Section title="Wygląd powiadomień">
        <Row title="Czas na ekranie (bufy)">
          <select className={`${control} w-24`} aria-label="Jak długo widać powiadomienie" value={cfg.showSec} onChange={(e) => set({ showSec: Number(e.target.value) })}>
            {[1, 1.5, 2, 2.5, 3, 4, 5, 7, 10].map((n) => (
              <option key={n} value={n}>
                {String(n).replace('.', ',')} s
              </option>
            ))}
          </select>
        </Row>
        <Row title="Najwięcej naraz">
          <select className={`${control} w-24`} aria-label="Najwięcej powiadomień naraz" value={cfg.maxShown} onChange={(e) => set({ maxShown: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Row>
        <PopupSize title="Wielkość ikony" value={cfg.iconSize} min={16} max={64} onChange={(v) => set({ iconSize: v })} />
        <PopupSize title="Wielkość napisu" value={cfg.textSize} min={10} max={28} onChange={(v) => set({ textSize: v })} />
        <Row title="Kolor nazwy">
          <ColorInput label="Kolor nazwy bufa w powiadomieniu" value={cfg.nameColor} onChange={(hex) => set({ nameColor: hex })} />
        </Row>
        <Row title="Kolor czasu">
          <ColorInput label="Kolor czasu w powiadomieniu" value={cfg.timeColor} onChange={(hex) => set({ timeColor: hex })} />
        </Row>
        <Row title="Ciemne tło" hint="Bez tła zostaje sam napis z cieniem, jak w grze.">
          <Switch label="Ciemne tło powiadomień" checked={cfg.background} onChange={(v) => set({ background: v })} />
        </Row>
        <Row title="Animacja wejścia">
          <Switch label="Animacja powiadomień" checked={cfg.animate} onChange={(v) => set({ animate: v })} />
        </Row>
        <Row title="Dźwięk" hint="Krótki sygnał; głośność jak w zakładce Alerty i głos.">
          <Switch label="Dźwięk powiadomień" checked={cfg.sound} onChange={(v) => set({ sound: v })} />
        </Row>
        <Row title="Głos" hint="Czyta nazwę bufa głosem z zakładki Alerty i głos.">
          <Switch label="Czytaj powiadomienia" checked={cfg.voice} onChange={(v) => set({ voice: v })} />
        </Row>
      </Section>
    </>
  );
}

function PopupSize({ title, value, min, max, onChange }: { title: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <Row title={title}>
      <span className="flex items-center gap-2.5">
        <input type="range" min={min} max={max} step={1} value={value} aria-label={title} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="num w-10 text-right text-[12px] text-ink-dim">{value} px</span>
      </span>
    </Row>
  );
}

function Look({ snap }: { snap: OverlaySnapshot }) {
  const { settings } = snap;
  const api = window.overlay;
  return (
    <>
      <Section title="Okna na ekranie">
        {PANEL_IDS.filter((id) => id !== 'pvp' && !(FLOATER_IDS as readonly PanelId[]).includes(id)).map((id) => (
          <Row key={id} title={PANEL_LABEL[id]}>
            <span className="flex items-center gap-4">
              <WindowOpacity id={id} snap={snap} label={PANEL_LABEL[id]} />
              <Switch label={`Pokaż okno ${PANEL_LABEL[id]}`} checked={settings.panels[id].visible} onChange={(v) => api.updatePanel({ id, layout: { visible: v } })} />
            </span>
          </Row>
        ))}
        <Row title="Godzina w oknie DPS" hint="Pokazuje aktualną godzinę (czas lokalny) w prawym dolnym rogu okna DPS.">
          <Switch label="Godzina w oknie DPS" checked={settings.showClock} onChange={(v) => api.updateSettings({ showClock: v })} />
        </Row>
        <Row title="Ping w oknie DPS" hint="Pokazuje na dole okna realne opóźnienie w grze: czas sieci do serwera (zmierzony) plus to, o ile później od normy nadchodzą sygnały serwera. Przy zdrowym połączeniu jest bliski zwykłemu pingowi, a przy laguje i zacięciach rośnie do setek ms. W podpowiedzi są składowe. Pomiar jest bierny, nic nie jest wysyłane.">
          <Switch label="Ping w oknie DPS" checked={settings.showPing} onChange={(v) => api.updateSettings({ showPing: v })} />
        </Row>
        <Row
          title="FPS gry w oknie DPS"
          hint={
            snap.settings.showFps && snap.fps.state === 'denied' ? (
              <FpsAccess />
            ) : snap.settings.showFps && snap.fps.state === 'error' ? (
              <span className="text-bad">Nie udało się uruchomić śledzenia klatek gry.</span>
            ) : (
              'Pokazuje obok pingu klatki na sekundę, które gra faktycznie wyświetla. Dane pochodzą ze zdarzeń Windows (ETW, jak w PresentMon): nic nie jest wstrzykiwane do gry, nie otwieram jej procesu. Śledzenie działa tylko przy włączonej opcji.'
            )
          }
        >
          <Switch label="FPS gry w oknie DPS" checked={snap.settings.showFps} onChange={(v) => api.updateSettings({ showFps: v })} />
        </Row>
        <Row title="Zakładka Lobby w oknie DPS" hint="Trzecia zakładka obok Bossy i PvP: drużyna z gotowością, GS i CP. Włącza się sama, gdy pojawia się lobby i nie trwa walka.">
          <Switch label="Lobby w oknie DPS" checked={settings.showLobby} onChange={(v) => api.updateSettings({ showLobby: v })} />
        </Row>
      </Section>
      <ClassLegend snap={snap} />
      <ColorSettingsSection snap={snap} />
      <Section title="Przezroczystość">
        <Row title="Krycie okien" hint="Przyciemnia tylko tło okien z licznikami (do 5%); napisy i ikony zostają w pełni widoczne. Pasek, historia i ustawienia zawsze mają pełne tło.">
          <span className="flex items-center gap-2.5">
            <input
              type="range"
              aria-label="Krycie"
              min={0.05}
              max={1}
              step={0.02}
              value={settings.opacity}
              onChange={(e) => api.updateSettings({ opacity: Number(e.target.value) })}
              className="w-40 accent-[var(--color-accent)]"
            />
            <span className="num w-9 text-right text-[12px] text-ink-dim">{Math.round(settings.opacity * 100)}%</span>
          </span>
        </Row>
      </Section>
    </>
  );
}

const Kbd = ({ children }: { children: ReactNode }) => (
  <kbd className="num rounded-[5px] bg-panel-head px-2 py-1 text-[11px] font-semibold text-ink ring-1 ring-line">{children}</kbd>
);

const MODIFIER_LABEL: Record<string, string> = { Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift' };

/** One global shortcut: modifier toggles plus a key. Works while the game is in front. */
function HotkeyRow({ id, title, hint, snap }: { id: 'pin' | 'edit' | 'hideAll'; title: string; hint: string; snap: OverlaySnapshot }) {
  const current = snap.settings.hotkeys[id];
  const { modifiers, key } = splitAccelerator(current);
  const conflict = snap.hotkeyConflicts.includes(id);
  const save = (nextModifiers: string[], nextKey: string) => {
    const accelerator = buildAccelerator(nextModifiers, nextKey);
    if (!isValidAccelerator(accelerator)) return; // at least one modifier is required
    window.overlay.updateSettings({ hotkeys: { ...snap.settings.hotkeys, [id]: accelerator } });
  };
  const toggle = (m: string) => save(modifiers.includes(m) ? modifiers.filter((x) => x !== m) : [...modifiers, m], key);
  return (
    <Row
      title={title}
      hint={
        conflict ? (
          <span className="text-bad">Ten skrót jest zajęty przez inny program albo powtarza się z drugim skrótem. Wybierz inną kombinację.</span>
        ) : (
          hint
        )
      }
    >
      <span className="flex items-center gap-2">
        <span className="flex gap-1" role="group" aria-label={`Modyfikatory: ${title}`}>
          {MODIFIERS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={modifiers.includes(m)}
              onClick={() => toggle(m)}
              className={`num rounded-[5px] px-2 py-1 text-[11px] font-semibold ring-1 transition-[background-color,color] duration-150 ${
                modifiers.includes(m) ? 'bg-accent/25 text-accent ring-accent/60' : 'bg-panel-head text-ink-dim ring-line hover:text-ink'
              }`}
            >
              {MODIFIER_LABEL[m]}
            </button>
          ))}
        </span>
        <span className="text-ink-mute">+</span>
        <select className={`${control} w-[68px]`} aria-label={`Klawisz: ${title}`} value={key} onChange={(e) => save(modifiers, e.target.value)}>
          {HOTKEY_KEYS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        {current !== DEFAULT_HOTKEYS[id] && (
          <button type="button" className={button} onClick={() => window.overlay.updateSettings({ hotkeys: { ...snap.settings.hotkeys, [id]: DEFAULT_HOTKEYS[id] } })}>
            Domyślny
          </button>
        )}
      </span>
    </Row>
  );
}

const PANEL_KEY_SUGGESTION: Record<PanelId, string> = {
  meter: 'Control+Alt+1',
  pvp: 'Control+Alt+2',
  target: 'Control+Alt+3',
  daily: 'Control+Alt+4',
  pets: 'Control+Alt+6',
  boss: 'Control+Alt+7',
  alerts: 'Control+Alt+8',
  summary: 'Control+Alt+9',
  stagger: 'Control+Alt+0',
  popups: 'Control+Shift+5',
  cdPopups: 'Control+Shift+7',
  castLog: 'Control+Shift+8',
  classOverlay: 'Control+Shift+6',
  buffs: 'Control+Shift+1',
  partyBuffs: 'Control+Shift+2',
  debuffs: 'Control+Shift+3',
  cooldowns: 'Control+Shift+4',
};

/** The shortcut that pins / unpins one window: unassigned until you choose modifiers and a key. */
function PanelHotkeyRow({ id, snap }: { id: PanelId; snap: OverlaySnapshot }) {
  const current = snap.settings.panelHotkeys[id] ?? null;
  const title = PANEL_LABEL[id];
  const conflict = snap.hotkeyConflicts.includes(`panel:${id}`);
  const set = (accelerator: string | null) => {
    const { [id]: _drop, ...rest } = snap.settings.panelHotkeys;
    void _drop;
    window.overlay.updateSettings({ panelHotkeys: accelerator === null ? rest : { ...rest, [id]: accelerator } });
  };
  const { modifiers, key } = current ? splitAccelerator(current) : { modifiers: [] as string[], key: 'A' };
  const save = (nextModifiers: string[], nextKey: string) => {
    const accelerator = buildAccelerator(nextModifiers, nextKey);
    if (isValidAccelerator(accelerator)) set(accelerator);
  };
  return (
    <Row
      title={title}
      hint={conflict ? <span className="text-bad">Ten skrót jest zajęty przez inny program albo powtarza się z innym skrótem. Wybierz inną kombinację.</span> : 'Przypina albo odpina tylko to okno (przypięte nie chowa się przy kursorze).'}
    >
      {current === null ? (
        <button type="button" className={button} onClick={() => set(PANEL_KEY_SUGGESTION[id])}>
          Przypisz skrót
        </button>
      ) : (
        <span className="flex items-center gap-2">
          <span className="flex gap-1" role="group" aria-label={`Modyfikatory: ${title}`}>
            {MODIFIERS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={modifiers.includes(m)}
                onClick={() => save(modifiers.includes(m) ? modifiers.filter((x) => x !== m) : [...modifiers, m], key)}
                className={`num rounded-[5px] px-2 py-1 text-[11px] font-semibold ring-1 transition-[background-color,color] duration-150 ${
                  modifiers.includes(m) ? 'bg-accent/25 text-accent ring-accent/60' : 'bg-panel-head text-ink-dim ring-line hover:text-ink'
                }`}
              >
                {MODIFIER_LABEL[m]}
              </button>
            ))}
          </span>
          <span className="text-ink-mute">+</span>
          <select className={`${control} w-[68px]`} aria-label={`Klawisz: ${title}`} value={key} onChange={(e) => save(modifiers, e.target.value)}>
            {HOTKEY_KEYS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <button type="button" className={button} onClick={() => set(null)}>
            Usuń
          </button>
        </span>
      )}
    </Row>
  );
}

function Hotkeys({ snap }: { snap: OverlaySnapshot }) {
  return (
    <>
      <Section title="Skróty globalne">
        <HotkeyRow
          id="pin"
          title="Przypięcie okien"
          hint="Działa w grze jak pinezka na pasku: włączony trzyma wszystkie okna widoczne mimo kursora, wyłączony przywraca chowanie."
          snap={snap}
        />
        <HotkeyRow id="edit" title="Przesuwanie okien" hint="Włącza i wyłącza tryb przesuwania okien (to samo robi przycisk ze strzałkami na pasku)." snap={snap} />
        <HotkeyRow id="hideAll" title="Ukryj wszystkie okna" hint="Chowa wszystkie okna oprócz paska; ten sam skrót je przywraca. Działa też z menu ikony w zasobniku systemowym i z przycisku oka na pasku." snap={snap} />
      </Section>
      <Section title="Przypięcie pojedynczych okien">
        {PANEL_IDS.filter((id) => id !== 'pvp').map((id) => (
          <PanelHotkeyRow key={id} id={id} snap={snap} />
        ))}
      </Section>
      <p className="m-0 text-[11px] leading-snug text-ink-mute">
        Skróty działają także w grze. Kombinacja musi zawierać co najmniej jeden modyfikator (Ctrl, Alt lub Shift). Jeśli inny program już ją zajął, zobaczysz ostrzeżenie. Skrót z samych modyfikatorów
        (np. „przytrzymaj Ctrl+Alt") nie jest możliwy, bo gra blokuje odczyt stanu klawiszy.
      </p>
    </>
  );
}

function PetImport() {
  const [state, setState] = useState<string>('');
  return (
    <span className="flex items-center gap-2">
      {state && <span className="text-[11px] text-ink-dim">{state}</span>}
      <button
        type="button"
        className={button}
        onClick={() => {
          setState('…');
          void window.overlay.importPetTracker().then((n) => setState(n > 0 ? `Zaimportowano ${n} petów.` : 'Nie znaleziono zapisu dla tej postaci (zaloguj się postacią w grze).'));
        }}
      >
        Importuj
      </button>
    </span>
  );
}

function Behavior({ snap, part }: { snap: OverlaySnapshot; part: 'visibility' | 'meter' | 'pets' }) {
  const { settings } = snap;
  const api = window.overlay;
  return (
    <>
      {part === 'visibility' && (
      <Section title="Widoczność">
        <Row title="Ukrywaj przy kursorze" hint="Okna z licznikami znikają, gdy w grze pojawia się kursor (mapa, ekwipunek, menu).">
          <Switch label="Ukrywaj przy kursorze" checked={settings.hideOnCursor} onChange={(v) => api.updateSettings({ hideOnCursor: v })} />
        </Row>
        <Row title="Tytuł okna gry" hint="Nakładka pokazuje się tylko, gdy na pierwszym planie jest okno z tym tekstem w tytule.">
          <input
            className={`${control} w-32`}
            aria-label="Tytuł okna gry"
            value={settings.gameTitle}
            maxLength={64}
            onChange={(e) => e.target.value && api.updateSettings({ gameTitle: e.target.value })}
          />
        </Row>
      </Section>
      )}
      {part === 'meter' && (
      <>
      <Section title="Okienko po śmierci">
        <Row title="Pokazuj okienko po śmierci" hint="Po twoim zgonie pokazuje, kto cię zabił (klasa, GS, CP), i daje przyciski +K / +D / cofnij do ręcznej poprawki K/D/A. Wyłączone: okienko w ogóle się nie pojawia, a zgony nadal liczą się w K/D/A.">
          <Switch label="Pokazuj okienko po śmierci" checked={settings.deathPopup} onChange={(v) => api.updateSettings({ deathPopup: v })} />
        </Row>
        {settings.deathPopup && (
          <Row title="Kiedy znika" hint="Po odrodzeniu: okienko chowa się samo, gdy znowu grasz (ekran ładowania, rzucanie umiejętności, odzyskane HP) albo po 30 s. Ręcznie: zostaje, dopóki go nie zamkniesz krzyżykiem albo nie zginiesz ponownie.">
            <select
              className={control}
              aria-label="Kiedy znika okienko po śmierci"
              value={settings.deathPopupClose}
              onChange={(e) => api.updateSettings({ deathPopupClose: e.target.value === 'manual' ? 'manual' : 'respawn' })}
            >
              <option value="respawn">Po odrodzeniu</option>
              <option value="manual">Po ręcznym zamknięciu</option>
            </select>
          </Row>
        )}
      </Section>
      <Section title="Historia">
        <Row title="Tylko bossy" hint="Do historii trafiają walki z celami o dużej puli HP (główne i poboczne bossy), bez zwykłych mobów. Wyłącz, żeby zapisywać też walki na kukle.">
          <Switch label="Historia: tylko bossy" checked={settings.historyBossOnly} onChange={(v) => api.updateSettings({ historyBossOnly: v })} />
        </Row>
      </Section>
      </>
      )}
      {part === 'pets' && (
      <Section title="Zwierzaki">
        <Row title="Liczba wierszy" hint="Ile petów pokazuje okno naraz (przypięte liczą się do limitu). Rangi i dusze wczytują się przy logowaniu postaci; później rosną na bieżąco z nagród.">
          <select className={`${control} w-16`} aria-label="Liczba wierszy petów" value={settings.petsRows} onChange={(e) => api.updateSettings({ petsRows: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Row>
        <Row title="Import z Pet Trackera" hint="Kopiuje rangi i dusze z zapisu osobnej aplikacji Pet Tracker (folder %LOCALAPPDATA%\PetTracker). Dzieje się też samo przy pierwszym uruchomieniu postaci bez danych. Własne dane aplikacja i tak odświeża przy każdym logowaniu postaci.">
          <PetImport />
        </Row>
        <Row title="Ukryj pety na MAX" hint="Pety z maksymalną rangą znikają z listy ostatnich i bliskich.">
          <Switch label="Ukryj pety na MAX" checked={settings.petsHideMaxed} onChange={(v) => api.updateSettings({ petsHideMaxed: v })} />
        </Row>
        <Row title="Najbliżej MAX na górze" hint="Listy ostatnich i bliskich petów zaczynają się od tych, którym brakuje najmniej dusz do maksymalnej rangi (reszta etapu i kolejne etapy). Wyłączone: najnowsze na górze. W liście „W pobliżu” pety, których nie masz, są zawsze na samej górze. Przypięte pety zostają na górze. Wyszukiwarka i mapa mają własne sortowanie.">
          <Switch label="Najbliżej MAX na górze" checked={settings.petsSortMax} onChange={(v) => api.updateSettings({ petsSortMax: v })} />
        </Row>
      </Section>
      )}
      {part === 'meter' && (
      <>
      <Section title="Liczenie DPS">
        <Row
          title="Sposób liczenia"
          hint={DPS_MODE_HINT[settings.dpsMode]}
        >
          <select
            className={`${control} w-72`}
            aria-label="Sposób liczenia DPS"
            value={settings.dpsMode}
            onChange={(e) => {
              const mode = DPS_MODES.find((m) => m === e.target.value);
              if (mode) api.updateSettings({ dpsMode: mode });
            }}
          >
            <option value="firstLast">Od pierwszego do ostatniego uderzenia</option>
            <option value="own">Od pierwszego uderzenia do teraz</option>
            <option value="fight">Cała walka (jak w rankingach)</option>
          </select>
        </Row>
      </Section>
      <Section title="Leczenie w tabeli DPS">
        <Row
          title="Pokaż leczenie"
          hint="Przy każdym graczu, który leczył, pojawia się zielona plakietka z leczeniem w tej walce (z rekordów leczenia z gry, między tobą a drużyną). Leczenie nie zmienia obrażeń, DPS ani udziałów. Ticki leczenia w czasie (HoT) nie są wliczane."
        >
          <Switch label="Pokaż leczenie w tabeli DPS" checked={settings.showHeal} onChange={(v) => api.updateSettings({ showHeal: v })} />
        </Row>
        <Row title="Moje leczenie" hint="Plakietka przy twoim wierszu: ile wyleczyłeś (siebie i drużynę).">
          <Switch label="Pokaż moje leczenie" checked={settings.healSelf} disabled={!settings.showHeal} onChange={(v) => api.updateSettings({ healSelf: v })} />
        </Row>
        <Row title="Leczenie innych graczy" hint="Plakietki przy wierszach pozostałych graczy z drużyny (np. kleryka).">
          <Switch label="Pokaż leczenie innych graczy" checked={settings.healOthers} disabled={!settings.showHeal} onChange={(v) => api.updateSettings({ healOthers: v })} />
        </Row>
        <Row title="Co pokazuje plakietka" hint="Sumę wyleczonych punktów, leczenie na sekundę (liczone od pierwszego leczenia gracza, tak jak jego DPS) albo oba naraz.">
          <select
            className={`${control} w-36`}
            aria-label="Co pokazuje plakietka leczenia"
            value={settings.healValue}
            disabled={!settings.showHeal}
            onChange={(e) => api.updateSettings({ healValue: e.target.value === 'hps' ? 'hps' : e.target.value === 'both' ? 'both' : 'total' })}
          >
            <option value="total">Suma</option>
            <option value="hps">Na sekundę</option>
            <option value="both">Suma i na sekundę</option>
          </select>
        </Row>
        <Row title="Ukryj symboliczne leczenie" hint="Pomija plakietki poniżej 5% leczenia całej drużyny, np. wysysanie życia gracza zadającego obrażenia obok kleryka.">
          <Switch label="Ukryj symboliczne leczenie" checked={settings.healHideSmall} disabled={!settings.showHeal} onChange={(v) => api.updateSettings({ healHideSmall: v })} />
        </Row>
      </Section>
      <Section title="Liczniki">
        <Row title="Maks. graczy na liście (Bossy)" hint="Ile graczy pokazuje okno DPS przy bossach i mobach. Zostają ci z największymi obrażeniami, a ty zawsze jesteś na liście. Sumy i paski liczą wszystkich graczy.">
          <select className={`${control} w-24`} aria-label="Maksymalna liczba graczy na liście, bossy" value={settings.maxPlayerRows} onChange={(e) => api.updateSettings({ maxPlayerRows: Number(e.target.value) })}>
            {[3, 5, 8, 10, 15, 20, 30, 50].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            <option value={0}>Bez limitu</option>
          </select>
        </Row>
        <Row title="Maks. graczy na liście (PvP)" hint="Ile graczy pokazuje okno PvP na każdej liście (po stronie twojej i przeciwników). Przy masowym PvP zostają ci z największymi obrażeniami, a ty zawsze jesteś na liście. Sumy i paski liczą wszystkich graczy.">
          <select
            className={`${control} w-24`}
            aria-label="Maksymalna liczba graczy na liście, PvP"
            value={settings.maxPlayerRowsPvp ?? settings.maxPlayerRows}
            onChange={(e) => api.updateSettings({ maxPlayerRowsPvp: Number(e.target.value) })}
          >
            {[3, 5, 8, 10, 15, 20, 30, 50].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            <option value={0}>Bez limitu</option>
          </select>
        </Row>
        <Row title="Reset licznika po przerwie (Bossy)" hint="Po ilu sekundach bez zadawanych obrażeń walka się kończy, a następne trafienie zaczyna nowy licznik. Przy bossie z długimi mechanikami walka i tak trwa, dopóki boss żyje (do 15 minut ciszy). Domyślnie 8 s.">
          <select className={control} aria-label="Reset licznika po przerwie, bossy" value={settings.fightIdleSec} onChange={(e) => api.updateSettings({ fightIdleSec: Number(e.target.value) })}>
            {[3, 5, 8, 10, 15, 20, 30, 45, 60, 90, 120].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
        </Row>
        <Row title="Reset licznika po przerwie (PvP)" hint="Po ilu sekundach bez trafień starcie z graczami się kończy, zapisuje w historii i następne trafienie zaczyna nowe. Wtedy też zerują się paski % HP przeciwników (śmierć ich nie zeruje). Domyślnie 20 s.">
          <select className={control} aria-label="Reset licznika po przerwie, PvP" value={settings.pvpIdleSec} onChange={(e) => api.updateSettings({ pvpIdleSec: Number(e.target.value) })}>
            {[5, 8, 10, 15, 20, 30, 45, 60, 90, 120].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
        </Row>
        <Row title="Wyzeruj DPS" hint="Czyści bieżącą walkę w liczniku bossów.">
          <button type="button" className={button} onClick={() => api.resetMeter()}>
            Wyzeruj
          </button>
        </Row>
        <Row title="Wyzeruj PvP" hint="Czyści bieżące starcie w zakładce PvP. Zapisana historia zostaje.">
          <button type="button" className={button} onClick={() => api.resetPvp()}>
            Wyzeruj
          </button>
        </Row>
      </Section>
      </>
      )}
    </>
  );
}

/** Gets boss / dungeon names from another DPS meter program installed on this PC (the game sends only numbers). */
function CatalogRow() {
  const [state, setState] = useState<{ busy: boolean; ok: boolean | null; message: string }>({ busy: false, ok: null, message: '' });
  const run = () => {
    setState({ busy: true, ok: null, message: '' });
    void window.overlay.importCatalog().then((r) => setState({ busy: false, ok: r.ok, message: r.message }));
  };
  return (
    <Row
      title="Uzupełnij z zainstalowanego licznika DPS (opcjonalnie)"
      hint={
        state.message ? (
          <span className={state.ok ? 'text-good' : 'text-bad'}>{state.message}</span>
        ) : (
          'Gra wysyła tylko numery NPC, a aplikacja ma wbudowaną tabelę nazw bossów, mobów i instancji, więc nie potrzebujesz niczego instalować. Jeśli masz zainstalowany inny licznik DPS z taką tabelą, ten przycisk jednorazowo dopisze z niego poziomy trudności instancji i brakujące nazwy (nic nie jest pobierane z internetu).'
        )
      }
    >
      <button type="button" className={button} disabled={state.busy} onClick={run}>
        {state.busy ? 'Importuję…' : 'Importuj'}
      </button>
    </Row>
  );
}

function Privacy({ snap }: { snap: OverlaySnapshot }) {
  const { settings } = snap;
  const api = window.overlay;
  return (
    <>
      <p className="m-0 mb-4 rounded-[8px] bg-accent/10 px-3.5 py-2.5 text-[12px] leading-snug text-ink-dim ring-1 ring-accent/30">
        Aplikacja tylko słucha ruchu sieciowego gry (nic do gry nie wysyła) i nie dotyka jej procesu ani pamięci. Opcje poniżej dotyczą danych o <b>innych graczach</b> i zwiększają ryzyko
        związane z regulaminem wydawcy. Wszystko jest domyślnie wyłączone lub ograniczone do minimum.
      </p>
      <Section title="Profile z oficjalnej strony">
        <Row title="Pobieraj profile graczy" hint="Karta „Cel” i lista graczy pobierają CP, item level i rangę z oficjalnej strony postaci (zapytania z Twojego IP, najwyżej raz na sekundę). Wyłączone: karta pokazuje tylko to, co przyszło z gry.">
          <Switch label="Pobieraj profile graczy" checked={settings.armoryLookup} onChange={(v) => api.updateSettings({ armoryLookup: v })} />
        </Row>
        <Row title="Region profili">
          <select
            className={control}
            aria-label="Region profili"
            value={settings.region}
            onChange={(e) => {
              const region = REGIONS.find((r) => r === e.target.value);
              if (region) api.updateSettings({ region });
            }}
          >
            {REGIONS.map((r) => (
              <option key={r} value={r}>
                {r.toUpperCase()}
              </option>
            ))}
          </select>
        </Row>
      </Section>
      <Section title="Nazwy bossów i instancji">
        <CatalogRow />
      </Section>
    </>
  );
}

function UpdateSection({ snap }: { snap: OverlaySnapshot }) {
  const { update, settings } = snap;
  const api = window.overlay;
  const status =
    update.state === 'off'
      ? 'Aktualizacje działają tylko w zainstalowanej wersji.'
      : update.state === 'checking'
        ? 'Sprawdzam…'
        : update.state === 'downloading'
          ? `Pobieram wersję ${update.available ?? ''} (${update.percent ?? 0}%)…`
          : update.state === 'ready'
            ? `Wersja ${update.available ?? ''} pobrana. Zainstaluje się przy zamknięciu aplikacji albo od razu przyciskiem.`
            : update.state === 'current'
              ? 'Masz najnowszą wersję.'
              : update.state === 'error'
                ? `Nie udało się sprawdzić: ${update.error ?? 'brak odpowiedzi'}`
                : 'Jeszcze nie sprawdzano.';
  return (
    <Section title="Aktualizacje">
      <Row title={`Wersja ${update.version}`} hint={status}>
        {update.state === 'ready' ? (
          <button type="button" className={button} onClick={() => api.installUpdate()}>
            Zainstaluj i uruchom ponownie
          </button>
        ) : (
          <button type="button" className={button} disabled={update.state === 'checking' || update.state === 'downloading' || update.state === 'off'} onClick={() => api.checkUpdate()}>
            Sprawdź aktualizacje
          </button>
        )}
      </Row>
      <Row title="Sprawdzaj automatycznie" hint="Co godzinę pyta GitHub, czy jest nowsza wersja, i pobiera ją w tle. Instalacja następuje dopiero po zamknięciu aplikacji albo na twoje kliknięcie.">
        <Switch label="Sprawdzaj aktualizacje automatycznie" checked={settings.autoUpdate} onChange={(v) => api.updateSettings({ autoUpdate: v })} />
      </Row>
    </Section>
  );
}

function Diagnostics({ snap }: { snap: OverlaySnapshot }) {
  const { settings } = snap;
  const api = window.overlay;
  const [saved, setSaved] = useState('');
  return (
    <Section title="Diagnostyka">
      <Row title="Szczegółowe logi" hint="Zapisuje do pliku app.log dodatkowe wpisy co 30 s (liczba zdarzeń z gry, ping, FPS, stan przechwytywania). Podstawowe wpisy (start, błędy, aktualizacje) zapisują się zawsze. Plik ma najwyżej ok. 2 MB i zostaje na komputerze.">
        <Switch label="Szczegółowe logi" checked={settings.debugLog} onChange={(v) => api.updateSettings({ debugLog: v })} />
      </Row>
      <Row title="Nagrywaj surowe pakiety" hint="Zaawansowane: zapisuje ruch gry do pliku raw_tcp_ours.log (do analizy nowych pakietów). Plik szybko rośnie (do ok. 400 MB, potem nagrywanie się zatrzymuje) i zawiera nicki graczy z okolicy. Zmiana działa po ponownym uruchomieniu aplikacji.">
        <Switch label="Nagrywaj surowe pakiety" checked={settings.rawCapture} onChange={(v) => api.updateSettings({ rawCapture: v })} />
      </Row>
      <Row title="Folder z logami" hint="Otwiera folder %APPDATA%\\aion-assist (app.log, crash.log, ustawienia, historia).">
        <button type="button" className={button} onClick={() => api.openLogFolder()}>
          Otwórz folder
        </button>
      </Row>
      <Row title="Raport diagnostyczny" hint={saved ? `Zapisano: ${saved}` : 'Zapisuje plik tekstowy z wersjami, stanem przechwytywania, ustawieniami i końcówką logów, do wysłania w razie problemu. Zawiera nazwę twojej postaci; nie ma w nim historii walk ani danych innych graczy.'}>
          <button
            type="button"
            className={button}
            onClick={() => {
              void api.saveReport().then((p) => setSaved(p ?? ''));
            }}
          >
            Zapisz raport
          </button>
        </Row>
    </Section>
  );
}

function About({ hotkeys, snap }: { hotkeys: { pin: string; edit: string; hideAll: string }; snap: OverlaySnapshot }) {
  const keys: [string, string][] = [
    [acceleratorLabel(hotkeys.edit), 'Przesuwanie okien (to samo robi przycisk na pasku)'],
    [acceleratorLabel(hotkeys.pin), 'Przypięcie: wszystkie okna widoczne mimo kursora'],
  ];
  return (
    <>
      <UpdateSection snap={snap} />
      <Diagnostics snap={snap} />
      <Section title="Skróty">
        {keys.map(([k, v]) => (
          <Row key={k} title={v}>
            <Kbd>{k}</Kbd>
          </Row>
        ))}
      </Section>
      <Section title="Dane na dysku">
        <Row title="Gdzie są zapisywane dane" hint="Ustawienia, historia walk, nazwy bossów i umiejętności oraz rozpoznane postacie leżą w folderze %APPDATA%\aion-assist. Nic nie jest wysyłane poza zapytaniami o profile z oficjalnej strony (jeśli są włączone).">
          <span />
        </Row>
      </Section>
    </>
  );
}

/** Large settings popup with a tab sidebar; new groups of options are added as tabs/sections. */
export function SettingsWindow({ snap, onClose, embedded = false }: { snap: OverlaySnapshot; onClose: () => void; embedded?: boolean }) {
  const [tab, setTab] = useState<TabId>('look');
  const saved = snap.settings.settingsDialog;
  // the size while dragging the corner; saved when the drag ends
  const [drag, setDrag] = useState<{ w: number; h: number } | null>(null);
  const start = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const maxW = Math.round(window.innerWidth * 0.98);
  const maxH = Math.round(window.innerHeight * 0.96);
  const size = saved.maximized ? { w: maxW, h: maxH } : { w: Math.min(drag?.w ?? saved.w, maxW), h: Math.min(drag?.h ?? saved.h, maxH) };
  const onResizeDown = (e: PointerEvent<HTMLSpanElement>): void => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY, w: size.w, h: size.h };
    setDrag({ w: size.w, h: size.h });
  };
  const onResizeMove = (e: PointerEvent<HTMLSpanElement>): void => {
    const s = start.current;
    if (!s) return;
    // the window is centred, so it grows on both sides: twice the pointer's move
    setDrag({ w: Math.max(640, Math.min(maxW, s.w + (e.clientX - s.x) * 2)), h: Math.max(420, Math.min(maxH, s.h + (e.clientY - s.y) * 2)) });
  };
  const onResizeUp = (): void => {
    if (start.current && drag) window.overlay.updateSettings({ settingsDialog: { w: Math.round(drag.w), h: Math.round(drag.h), maximized: false } });
    start.current = null;
    setDrag(null);
  };
  return (
    <>
    {drag && !embedded && <div data-hit="settings" className="fixed inset-0 z-40 cursor-nwse-resize" aria-hidden="true" />}
    <section
      data-hit={embedded ? undefined : 'settings'}
      aria-label="Ustawienia"
      className={
        embedded
          ? 'flex h-full w-full flex-col overflow-hidden bg-panel'
          : 'absolute left-1/2 top-1/2 z-40 flex -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[12px] bg-panel shadow-[0_20px_60px_oklch(0.1_0.02_255/0.75)] ring-1 ring-line'
      }
      style={embedded ? undefined : { width: size.w, height: size.h }}
    >
      <header className={`flex items-center gap-2 bg-panel-head px-4 py-2.5 ${embedded ? 'hidden' : ''}`}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M8 1l7 7-7 7-7-7Z" fill="var(--color-accent)" />
          <path d="M8 4.5l3.5 3.5L8 11.5 4.5 8Z" fill="var(--color-panel-head)" />
        </svg>
        <h2 className="m-0 text-[15px] font-bold">Ustawienia</h2>
        {!embedded && (
          <button
            type="button"
            aria-label={saved.maximized ? 'Przywróć rozmiar ustawień' : 'Powiększ ustawienia na cały ekran'}
            title={saved.maximized ? 'Przywróć rozmiar' : 'Na cały ekran'}
            onClick={() => window.overlay.updateSettings({ settingsDialog: { ...saved, maximized: !saved.maximized } })}
            className="ml-auto grid size-7 place-items-center rounded-[6px] text-ink-dim hover:bg-row hover:text-ink"
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
              {saved.maximized ? <path d="M5 3.5h7.5V11M3.5 5.5h7v7h-7Z" /> : <path d="M3 3h10v10H3Z" />}
            </svg>
          </button>
        )}
        <button type="button" aria-label="Zamknij ustawienia" onClick={onClose} className="grid size-7 place-items-center rounded-[6px] text-ink-dim hover:bg-row hover:text-ink">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Kategorie ustawień" role="tablist" aria-orientation="vertical" className="flex w-[190px] shrink-0 flex-col gap-0.5 border-r border-line bg-panel-head/50 p-2.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left text-[13px] font-semibold transition-[background-color,color] duration-150 ${
                tab === t.id ? 'bg-accent/20 text-accent' : 'text-ink-dim hover:bg-row hover:text-ink'
              }`}
            >
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={t.icon} />
              </svg>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
        <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto p-5">
          <h3 className="m-0 mb-4 text-[18px] font-bold">{TABS.find((t) => t.id === tab)?.label}</h3>
          {tab === 'look' && <Look snap={snap} />}
          {tab === 'floaters' && <FloatersTab snap={snap} />}
          {tab === 'classes' && <ClassOverlaySettings snap={snap} />}
          {tab === 'meter' && <Behavior snap={snap} part="meter" />}
          {tab === 'boss' && <Floaters snap={snap} part="boss" />}
          {tab === 'buffs' && <EffectsSettings snap={snap} />}
          {tab === 'alerts' && <Floaters snap={snap} part="alerts" />}
          {tab === 'pets' && <Behavior snap={snap} part="pets" />}
          {tab === 'behavior' && <Behavior snap={snap} part="visibility" />}
          {tab === 'hotkeys' && <Hotkeys snap={snap} />}
          {tab === 'privacy' && <Privacy snap={snap} />}
          {tab === 'about' && <About hotkeys={snap.settings.hotkeys} snap={snap} />}
        </div>
        {PREVIEW_FOR[tab] && <LivePreview snap={snap} panels={PREVIEW_FOR[tab]} summary={null} />}
        </div>
      </div>
      {!embedded && !saved.maximized && (
        <span
          role="separator"
          aria-label="Zmień rozmiar ustawień (przeciągnij)"
          title="Przeciągnij, aby zmienić rozmiar"
          onPointerDown={onResizeDown}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
          className="absolute right-0 bottom-0 z-10 size-5 cursor-nwse-resize touch-none text-ink-mute hover:text-ink"
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" stroke="currentColor" strokeWidth="1.4">
            <path d="M14 6 6 14M14 10l-4 4" />
          </svg>
        </span>
      )}
    </section>
    </>
  );
}
