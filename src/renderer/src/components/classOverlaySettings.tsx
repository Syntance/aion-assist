import { useState } from 'react';
import { CLASS_NAMES, type ClassName, type ClassOverlaySettings as Cfg, type OverlaySnapshot, type PartyHpLayout } from '@shared/types';
import { CLASS_INFO, classDefaults, classOverlayCfg, ClassOverlayView, cleanseTargets, mainKeyOf, partyView, selfClass, type CleanseTarget, type OverlayView, type PartyMemberView, type SkillState } from './classOverlay';
import { ClassIcon } from './ClassIcon';
import { AcceleratorField, ColorInput, control, Row, Section, Switch } from './Settings';
import { CatalogPicker, CLASS_LABEL, SAMPLE_PARTY_HP, useCatalog } from './settingsExtras';

/** Settings of the class overlays: one class at a time (class strip, tabs, preview with states). */

type SubTab = 'display' | 'party' | 'look' | 'skills' | 'alerts';
type PreviewState = ClassInfoState | 'expiring';
type ClassInfoState = (typeof CLASS_INFO)[ClassName]['states'][number];

const LAYOUTS: { id: PartyHpLayout; label: string }[] = [
  { id: 'list', label: 'Pionowo' },
  { id: 'row', label: 'Poziomo' },
  { id: 'split', label: '3 nad, 2 pod' },
];

function Size({ title, value, min, max, onChange }: { title: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <Row title={title}>
      <span className="flex items-center gap-2.5">
        <input type="range" min={min} max={max} step={1} value={value} aria-label={title} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="num w-10 text-right text-[12px] text-ink-dim">{value} px</span>
      </span>
    </Row>
  );
}

function Count({ title, hint, value, options, onChange }: { title: string; hint?: string; value: number; options: number[]; onChange: (v: number) => void }) {
  return (
    <Row title={title} hint={hint}>
      <select className={`${control} w-20`} aria-label={title} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </Row>
  );
}

export function ClassOverlaySettings({ snap }: { snap: OverlaySnapshot }) {
  const mine = selfClass(snap);
  const [cls, setCls] = useState<ClassName>(mine ?? 'gladiator');
  const [sub, setSub] = useState<SubTab>('display');
  const [state, setState] = useState<PreviewState>('active');
  const [zoom, setZoom] = useState(1);
  const cat = useCatalog();
  const cfg = classOverlayCfg(snap, cls);
  const info = CLASS_INFO[cls];
  const all = snap.settings.classOverlays;
  const set = (patch: Partial<Cfg>): void => window.overlay.updateSettings({ classOverlays: { ...all, [cls]: { ...cfg, ...patch } } });
  const setParty = (patch: Partial<Cfg['party']>): void => set({ party: { ...cfg.party, ...patch } });
  const shown = snap.settings.panels.classOverlay.visible;
  const enable = (v: boolean): void => set({ enabled: v });
  const effState: PreviewState = info.states.includes(state as ClassInfoState) || state === 'expiring' ? state : 'active';

  // preview: the buffs in the picked state, the skills half on cooldown, a made-up party
  const counted = info.stackFrom !== null && mainKeyOf(cls, cfg) === info.mainKey;
  const stateStacks = (slots: number): number => {
    const n = Math.max(1, slots);
    if (effState === 'inactive') return 0;
    if (typeof effState === 'number') return Math.min(n, effState);
    return n;
  };
  // counted stacks (Templar) run without the buff; the buff itself is the "active" state
  const buffOn = effState !== 'inactive' && !(counted && typeof effState === 'number');
  const leftMs = !buffOn ? null : effState === 'expiring' ? Math.max(500, cfg.expiringSec * 1000 - 800) : 7000;
  const sample = (key: number | null, slots: number, fallback: string): OverlayView | null => {
    if (key === null) return null;
    const entry = cat?.effects.find((e) => e.key === key) ?? cat?.skills.find((x) => x.skill === key) ?? null;
    return { name: entry?.name ?? fallback, icon: entry?.icon ?? null, leftMs, durationMs: 12_000, stacks: stateStacks(slots) };
  };
  const main = sample(mainKeyOf(cls, cfg), cfg.stackSlots, info.title);
  const second = sample(cfg.secondKey, cfg.secondSlots, 'Drugi buf');
  const extras = cfg.extraKeys.flatMap((k) => sample(k, 1, `#${k}`) ?? []);
  const party: PartyMemberView[] = cfg.party.show
    ? (snap.effects.partyHp.length > 0 ? partyView(snap, cfg, cat) : SAMPLE_PARTY_HP.map((m) => ({ ...m, effects: [] }))).map((m, i) => {
        if (m.effects.length > 0 || cfg.party.effects.length === 0 || i % 2 === 1) return m;
        const e = cat?.effects.find((x) => x.key === cfg.party.effects[0]);
        return { ...m, effects: [{ key: cfg.party.effects[0] ?? 0, name: e?.name ?? 'Efekt', icon: e?.icon ?? null, leftMs: 9000 }] };
      })
    : [];
  // live list when someone has a cleansable debuff, otherwise a made-up one
  const liveCleanse = cleanseTargets(snap, cat);
  const cleanse: CleanseTarget[] =
    liveCleanse.length > 0 ? liveCleanse : [{ name: SAMPLE_PARTY_HP[0]?.name ?? 'Kaamq', className: SAMPLE_PARTY_HP[0]?.className ?? null, debuffs: [{ id: 100000031, name: 'Trucizna', icon: null, leftMs: 7000 }] }];
  const skills: SkillState[] = cfg.skills.map((skill, i) => ({
    skill,
    cd: i % 2 === 0 ? { skill, name: null, icon: null, leftMs: 4200 + i * 1500, totalMs: 12_000 } : null,
  }));
  const skillInfo = (skill: number): { name: string | null; icon: string | null } => {
    const s = cat?.skills.find((x) => x.skill === skill);
    return { name: s?.name ?? null, icon: s?.icon ?? null };
  };
  const STATE_LABEL: Record<string, string> = { inactive: 'Nieaktywny', active: 'Aktywny', enhanced: 'Wzmocniony', expiring: 'Kończy się' };
  const states: { id: PreviewState; label: string }[] = [...info.states, 'expiring' as const].map((id) => ({ id, label: STATE_LABEL[String(id)] ?? String(id) }));
  const subtabs: { id: SubTab; label: string }[] = [
    { id: 'display', label: 'Wyświetlanie' },
    { id: 'party', label: info.party === 'effects' ? 'Drużyna i efekty' : 'Drużyna' },
    { id: 'look', label: 'Wygląd' },
    { id: 'skills', label: 'Umiejętności' },
    { id: 'alerts', label: 'Alerty' },
  ];
  const empty = main === null && second === null && party.length === 0 && skills.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-[12px] text-ink-dim">
        Każda klasa ma swój główny element i osobne ustawienia. Na grze widać nakładkę tylko tej klasy, którą grasz
        {mine ? ` (teraz: ${CLASS_LABEL[mine]})` : ''}.
      </p>
      <div role="radiogroup" aria-label="Klasa" className="flex flex-wrap gap-1.5">
        {CLASS_NAMES.map((c) => {
          const on = all[c]?.enabled ?? false;
          return (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={cls === c}
              aria-label={`${CLASS_LABEL[c]}: ${on ? 'włączona' : 'wyłączona'}`}
              onClick={() => setCls(c)}
              className={`flex w-[62px] flex-col items-center gap-1 rounded-[9px] px-1 py-1.5 ring-1 transition-colors duration-150 ${
                cls === c ? 'bg-row ring-accent/70' : 'ring-line hover:bg-row/60'
              }`}
            >
              <ClassIcon className={c} size={26} />
              <span className={`text-[10px] font-bold ${on ? 'text-good' : 'text-ink-mute'}`}>{on ? 'ON' : 'OFF'}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-[420px] flex-1 flex-col gap-3">
          <div className="flex items-center gap-3 rounded-[10px] bg-panel-head/60 p-3 ring-1 ring-line">
            <ClassIcon className={cls} size={36} />
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[15px] font-bold text-ink">
                {CLASS_LABEL[cls]} <span className="text-[12px] font-semibold text-ink-dim">Nakładka {info.title}</span>
              </p>
              <p className="m-0 text-[11.5px] text-ink-dim">{info.about}</p>
            </div>
            <span className="flex flex-col items-end gap-0.5">
              <Switch label={`Nakładka klasy ${CLASS_LABEL[cls]}`} checked={cfg.enabled} onChange={enable} />
              <span className="text-[10.5px] text-ink-mute">{cfg.enabled ? 'Włączona' : 'Wyłączona'}</span>
            </span>
          </div>
          {info.note && <p className="m-0 rounded-[8px] bg-row/70 px-3 py-2 text-[12px] text-ink-dim">{info.note}</p>}
          {!shown && (
            <p className="m-0 rounded-[8px] bg-[oklch(0.8_0.14_80/0.14)] px-3 py-2 text-[12px] text-[oklch(0.84_0.13_80)]">
              Floater „Nakładka klasy” jest wyłączony.{' '}
              <button type="button" className="font-bold underline" onClick={() => window.overlay.updatePanel({ id: 'classOverlay', layout: { visible: true } })}>
                Włącz go
              </button>
            </p>
          )}
          <div role="tablist" aria-label="Ustawienia nakładki" className="flex flex-wrap gap-1 border-b border-line">
            {subtabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={sub === t.id}
                onClick={() => setSub(t.id)}
                className={`px-3 py-2 text-[12.5px] font-semibold transition-colors duration-150 ${sub === t.id ? 'text-ink shadow-[inset_0_-2px_0_var(--color-accent)]' : 'text-ink-dim hover:text-ink'}`}
              >
                {t.label}
              </button>
            ))}
            <button
              type="button"
              className="ml-auto px-2 text-[11.5px] font-semibold text-ink-mute hover:text-ink"
              onClick={() => set({ ...classDefaults(cls), enabled: cfg.enabled, hotkey: cfg.hotkey })}
            >
              Przywróć domyślne
            </button>
          </div>

          {sub === 'display' && (
            <>
              {(info.alt || info.summons) && (
                <Section title="Główny widok">
                  <div role="radiogroup" aria-label="Główny widok" className="flex flex-wrap gap-1 rounded-[8px] bg-black/30 p-0.5">
                    {[
                      { id: 'main' as const, label: info.mainLabel },
                      ...(info.alt ? [{ id: 'alt' as const, label: info.alt.label }] : []),
                      ...(info.summons ? [{ id: 'summons' as const, label: 'Tylko przywołańce' }] : []),
                    ].map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        role="radio"
                        aria-checked={cfg.mainDisplay === o.id}
                        onClick={() => set({ mainDisplay: o.id })}
                        className={`rounded-[6px] px-3 py-1.5 text-[12px] font-semibold transition-colors duration-150 ${cfg.mainDisplay === o.id ? 'bg-row text-ink' : 'text-ink-dim hover:text-ink'}`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </Section>
              )}
              <Section title="Kiedy widać">
                <Row title="Chowaj nakładki klas po śmierci" hint="Dotyczy wszystkich klas. Po wskrzeszeniu wracają twoje zwykłe zasady.">
                  <Switch label="Chowaj nakładki klas po śmierci" checked={snap.settings.classOverlayHideDead} onChange={(v) => window.overlay.updateSettings({ classOverlayHideDead: v })} />
                </Row>
                <Row title="Tylko w walce" hint="Pojawia się, gdy użyjesz umiejętności albo dostaniesz obrażenia. Chowa się po wybranym czasie bez walki.">
                  <Switch label="Tylko w walce" checked={cfg.onlyInCombat} onChange={(v) => set({ onlyInCombat: v, onlyBossFights: v ? cfg.onlyBossFights : false })} />
                </Row>
                <Row title="Tylko podczas walk z bossem" hint="Widać podczas walki z bossem i przy biciu manekina. Chowa się, gdy walka się skończy.">
                  <Switch label="Tylko podczas walk z bossem" checked={cfg.onlyBossFights} disabled={!cfg.onlyInCombat} onChange={(v) => set({ onlyBossFights: v })} />
                </Row>
                <Row title="Opóźnienie auto-ukrywania" hint="Domyślnie 10 s, od 5 do 30 s.">
                  <span className="flex items-center gap-2.5">
                    <input type="range" min={5} max={30} step={1} value={cfg.combatHideSec} aria-label="Opóźnienie auto-ukrywania" onChange={(e) => set({ combatHideSec: Number(e.target.value) })} />
                    <span className="num w-10 text-right text-[12px] text-ink-dim">{cfg.combatHideSec} s</span>
                  </span>
                </Row>
                <Row title={info.hideLabel} hint={info.hideHint}>
                  <Switch label={info.hideLabel} checked={cfg.hideInactive} onChange={(v) => set({ hideInactive: v, hideSkillsInactive: v })} />
                </Row>
                {cls === 'brawler' && (
                  <Row title="Pokaż tylko Martial Spirit" hint="Bez umiejętności obok bufa.">
                    <Switch label="Pokaż tylko Martial Spirit" checked={cfg.mainOnly} onChange={(v) => set({ mainOnly: v })} />
                  </Row>
                )}
                <Row title="Animacje" hint="Płynne pojawianie się i zmiany. Wyłączone: wszystko przełącza się od razu.">
                  <Switch label="Animacje nakładki" checked={cfg.animations} onChange={(v) => set({ animations: v })} />
                </Row>
                <Row title="Skrót włącz / wyłącz" hint={snap.hotkeyConflicts.includes(`class:${cls}`) ? <span className="text-bad">Ten skrót jest zajęty. Wybierz inną kombinację.</span> : `Włącza i wyłącza nakładkę klasy ${CLASS_LABEL[cls]}.`}>
                  <AcceleratorField label={`Skrót nakładki ${CLASS_LABEL[cls]}`} value={cfg.hotkey} suggestion="Control+Shift+O" onChange={(v) => set({ hotkey: v })} />
                </Row>
              </Section>
              <CatalogPicker
                title={info.party === null ? 'Główny buf' : 'Główny buf (opcjonalnie)'}
                hint={`Duża ikona z nazwą, stackami, czasem i paskiem. Domyślnie: ${info.mainLabel || 'brak'}.`}
                kind="buffs"
                single
                selected={cfg.mainKey !== null ? [cfg.mainKey] : []}
                defaultClass={cls}
                onChange={(ids) => set({ mainKey: ids[0] ?? null })}
              />
              <CatalogPicker
                title="Drugi buf"
                hint="Opcjonalny mniejszy rząd pod głównym, z własnymi stackami."
                kind="buffs"
                single
                selected={cfg.secondKey !== null ? [cfg.secondKey] : []}
                defaultClass={cls}
                onChange={(ids) => set({ secondKey: ids[0] ?? null })}
              />
              <CatalogPicker
                title="Więcej bufów"
                hint="Każdy w osobnym małym rzędzie pod drugim: ikona, nazwa, stacki (×N) i czas. Kolejność jak na liście."
                kind="buffs"
                ordered
                selected={cfg.extraKeys}
                defaultClass={cls}
                onChange={(ids) => set({ extraKeys: ids.slice(0, 20) })}
              />
            </>
          )}

          {sub === 'party' && (
            <>
              <Section title="HP drużyny">
                <Row title="Pokaż drużynę" hint="Do 5 osób bez ciebie: klasa, nick, HP teraz / maks i pasek. W Forsie tylko twoja grupa. Nieznane HP to „—”.">
                  <Switch label="Pokaż HP drużyny" checked={cfg.party.show} onChange={(v) => setParty({ show: v })} />
                </Row>
                <Row title="Układ">
                  <select className={`${control} w-36`} aria-label="Układ drużyny" value={cfg.party.layout} onChange={(e) => setParty({ layout: e.target.value as PartyHpLayout })}>
                    {LAYOUTS.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </Row>
                <Size title="Szerokość wiersza" value={cfg.party.width} min={120} max={400} onChange={(v) => setParty({ width: v })} />
                <Row title="Pulsuj przy niskim HP" hint="Pasek osoby pulsuje na czerwono, gdy HP spadnie do progu. Kończy się po leczeniu, śmierci albo wyjściu z drużyny.">
                  <Switch label="Pulsuj przy niskim HP" checked={cfg.party.lowPulse} onChange={(v) => setParty({ lowPulse: v })} />
                </Row>
                <Row title="Próg niskiego HP">
                  <select className={`${control} w-20`} aria-label="Próg niskiego HP" value={cfg.party.lowPct} onChange={(e) => setParty({ lowPct: Number(e.target.value) })}>
                    {[10, 15, 20, 25, 30, 40, 50, 60, 70].map((n) => (
                      <option key={n} value={n}>
                        {n}%
                      </option>
                    ))}
                  </select>
                </Row>
                <Row title="Lista do oczyszczenia" hint="Obok drużyny: kto ma debuff, który możesz zdjąć (trucizny, krwawienia i inne), z nazwą i czasem. Pusta lista się chowa.">
                  <Switch label="Lista do oczyszczenia" checked={cfg.party.cleanse} onChange={(v) => setParty({ cleanse: v })} />
                </Row>
                <Row title="Kolor pustego paska">
                  <span className="flex items-center gap-2">
                    <ColorInput label="Kolor pustego paska HP" value={cfg.party.emptyColor ?? '#2a3340'} onChange={(hex) => setParty({ emptyColor: hex })} />
                    <button type="button" disabled={cfg.party.emptyColor === null} onClick={() => setParty({ emptyColor: null })} className="rounded-[6px] px-2 py-1 text-[11.5px] font-semibold text-ink-dim ring-1 ring-line hover:bg-row disabled:opacity-40">
                      Domyślny
                    </button>
                  </span>
                </Row>
              </Section>
              <CatalogPicker
                title="Efekty przy członkach drużyny"
                hint="Wybrane bufy (np. mantry) pokazują się przy osobie, która je ma, z czasem do końca."
                kind="buffs"
                ordered
                selected={cfg.party.effects}
                defaultClass={cls}
                onChange={(ids) => setParty({ effects: ids })}
              />
            </>
          )}

          {sub === 'look' && (
            <Section title="Wygląd">
              <Size title="Wielkość głównej ikony" value={cfg.size} min={32} max={120} onChange={(v) => set({ size: v })} />
              <Size title="Wielkość ikon umiejętności" value={cfg.skillSize} min={20} max={64} onChange={(v) => set({ skillSize: v })} />
              <Count title="Segmenty stacków" hint="Ile kresek pod głównym bufem (0 = bez stacków)." value={cfg.stackSlots} options={[0, 1, 2, 3, 4, 5, 6, 8, 10]} onChange={(v) => set({ stackSlots: v })} />
              <Count title="Segmenty drugiego bufa" value={cfg.secondSlots} options={[0, 1, 2, 3, 4, 5, 6, 8, 10]} onChange={(v) => set({ secondSlots: v })} />
              <Row title="Puste segmenty" hint="Wyłączone: widać tylko zapełnione.">
                <Switch label="Pokaż puste segmenty" checked={cfg.showEmpty} onChange={(v) => set({ showEmpty: v })} />
              </Row>
              {cfg.stackSlots > 0 && (
                <Row title="Kolory etapów" hint="Osobny kolor każdego segmentu, np. fragmenty Sorcerera.">
                  <span className="flex flex-wrap items-center gap-1.5">
                    {Array.from({ length: cfg.stackSlots }, (_, i) => (
                      <ColorInput
                        key={i}
                        label={`Kolor segmentu ${i + 1}`}
                        value={cfg.segmentColors[i] ?? cfg.color ?? '#b48cf0'}
                        onChange={(hex) => {
                          const next = Array.from({ length: cfg.stackSlots }, (_, j) => cfg.segmentColors[j] ?? cfg.color ?? '#b48cf0');
                          next[i] = hex;
                          set({ segmentColors: next });
                        }}
                      />
                    ))}
                    <button type="button" disabled={cfg.segmentColors.length === 0} onClick={() => set({ segmentColors: [] })} className="rounded-[6px] px-2 py-1 text-[11.5px] font-semibold text-ink-dim ring-1 ring-line hover:bg-row disabled:opacity-40">
                      Jeden kolor
                    </button>
                  </span>
                </Row>
              )}
              <Row title="Kolor" hint="Nazwa, segmenty i pasek. Domyślnie kolor klasy.">
                <span className="flex items-center gap-2">
                  <ColorInput label={`Kolor nakładki ${CLASS_LABEL[cls]}`} value={cfg.color ?? '#b48cf0'} onChange={(hex) => set({ color: hex })} />
                  <button type="button" disabled={cfg.color === null} onClick={() => set({ color: null })} className="rounded-[6px] px-2 py-1 text-[11.5px] font-semibold text-ink-dim ring-1 ring-line hover:bg-row disabled:opacity-40">
                    Kolor klasy
                  </button>
                </span>
              </Row>
              <Row title="Nazwa bufa">
                <Switch label="Pokaż nazwę bufa" checked={cfg.showName} onChange={(v) => set({ showName: v })} />
              </Row>
              <Row title="Pasek czasu">
                <Switch label="Pokaż pasek czasu" checked={cfg.showBar} onChange={(v) => set({ showBar: v })} />
              </Row>
              <Row title="Dziesiąte części sekundy" hint="Czas jak 4.3s. Wyłączone: pełne sekundy.">
                <Switch label="Czas z dziesiątymi" checked={cfg.tenths} onChange={(v) => set({ tenths: v })} />
              </Row>
              <Row title="Złota ramka przy pełnych stackach">
                <Switch label="Złota ramka przy pełnych stackach" checked={cfg.highlightMax} onChange={(v) => set({ highlightMax: v })} />
              </Row>
              <Row title="Kończy się" hint="Tyle ostatnich sekund czas i pasek są czerwone.">
                <select className={`${control} w-20`} aria-label="Ostrzeżenie przed końcem bufa" value={cfg.expiringSec} onChange={(e) => set({ expiringSec: Number(e.target.value) })}>
                  {[0, 1, 2, 3, 4, 5, 8, 10, 15].map((n) => (
                    <option key={n} value={n}>
                      {n} s
                    </option>
                  ))}
                </select>
              </Row>
            </Section>
          )}

          {sub === 'skills' && (
            <CatalogPicker
              title="Umiejętności pod buffem"
              hint="Ikony pokazują cooldown, gotowe mają zieloną ramkę. Kolejność ustawisz strzałkami."
              kind="skills"
              ordered
              selected={cfg.skills}
              defaultClass={cls}
              onChange={(ids) => set({ skills: ids })}
            />
          )}

          {sub === 'alerts' && (
            <Section title="Pełne stacki">
              <Row title="Główny buf: pełne stacki" hint="Raz, gdy stacki dojdą do maksimum; znowu dopiero po ich zużyciu.">
                <Switch label="Alert przy pełnych stackach głównego bufa" checked={cfg.alertMax} onChange={(v) => set({ alertMax: v })} />
              </Row>
              <Row title="Drugi buf: pełne stacki" hint="Np. Insignia przy 5 stackach.">
                <Switch label="Alert przy pełnych stackach drugiego bufa" checked={cfg.alertSecondMax} onChange={(v) => set({ alertSecondMax: v })} />
              </Row>
              <Row title="Dźwięk">
                <Switch label="Dźwięk przy pełnych stackach" checked={cfg.alertSound} disabled={!cfg.alertMax && !cfg.alertSecondMax} onChange={(v) => set({ alertSound: v })} />
              </Row>
              <Row title="Głos" hint="Głos i głośność z zakładki Alerty i głos.">
                <Switch label="Głos przy pełnych stackach" checked={cfg.alertVoice} disabled={!cfg.alertMax && !cfg.alertSecondMax} onChange={(v) => set({ alertVoice: v })} />
              </Row>
            </Section>
          )}
        </div>

        <aside aria-label="Podgląd nakładki" className="flex w-[340px] shrink-0 flex-col gap-2 rounded-[10px] bg-panel-head/60 p-3 ring-1 ring-line">
          <p className="m-0 flex items-center gap-2 text-[12.5px] font-bold text-ink">
            Podgląd <span className="text-[10.5px] font-semibold text-good">● NA ŻYWO</span>
          </p>
          <div role="radiogroup" aria-label="Stan w podglądzie" className="grid gap-0.5 rounded-[8px] bg-black/30 p-0.5" style={{ gridTemplateColumns: `repeat(${states.length}, minmax(0, 1fr))` }}>
            {states.map((s) => (
              <button
                key={String(s.id)}
                type="button"
                role="radio"
                aria-checked={state === s.id}
                onClick={() => setState(s.id)}
                className={`rounded-[6px] px-1 py-1 text-[10.5px] font-semibold transition-colors duration-150 ${state === s.id ? 'bg-row text-ink' : 'text-ink-dim hover:text-ink'}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="grid min-h-[170px] place-items-center overflow-auto rounded-[8px] p-3" style={{ background: 'radial-gradient(ellipse at 30% 20%, oklch(0.36 0.04 230), oklch(0.17 0.02 250) 75%)' }}>
            {empty ? (
              <p className="m-0 text-center text-[12px] text-ink-dim">Wybierz bufy, umiejętności albo włącz drużynę.</p>
            ) : (
              <div style={{ zoom }}>
                <ClassOverlayView cls={cls} cfg={cfg} main={main} second={second} extras={extras} party={party} skills={skills} skillInfo={skillInfo} enhanced={effState === 'enhanced'} cleanse={cleanse} />
              </div>
            )}
          </div>
          {!cfg.enabled && <p className="m-0 text-[11px] text-[oklch(0.84_0.13_80)]">● Nakładka wyłączona: ustawienia i podgląd działają dalej.</p>}
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Pomniejsz podgląd" onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 10) / 10))} className="grid size-7 place-items-center rounded-[6px] text-ink-dim ring-1 ring-line hover:bg-row hover:text-ink">
              −
            </button>
            <span className="num flex-1 text-center text-[12px] text-ink">{Math.round(zoom * 100)}%</span>
            <button type="button" aria-label="Powiększ podgląd" onClick={() => setZoom((z) => Math.min(1.6, Math.round((z + 0.1) * 10) / 10))} className="grid size-7 place-items-center rounded-[6px] text-ink-dim ring-1 ring-line hover:bg-row hover:text-ink">
              +
            </button>
          </div>
          <p className="m-0 text-[11px] text-ink-mute">Na grze nakładkę przesuwasz i powiększasz w trybie edycji układu.</p>
        </aside>
      </div>
    </div>
  );
}
