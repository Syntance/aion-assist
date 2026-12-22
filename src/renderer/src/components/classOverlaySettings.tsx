import { useState } from 'react';
import { CLASS_NAMES, DEFAULT_CLASS_OVERLAY, type ClassName, type ClassOverlaySettings as Cfg, type OverlaySnapshot } from '@shared/types';
import { classOverlayCfg, ClassOverlayView, selfClass, type OverlayView, type SkillState } from './classOverlay';
import { ClassIcon } from './ClassIcon';
import { ColorInput, control, Row, Section, Switch } from './Settings';
import { CatalogPicker, CLASS_LABEL, useCatalog } from './settingsExtras';

/** Settings of the class overlays: one class at a time, as in NotMeter (class strip, tabs, preview with states). */

type SubTab = 'display' | 'look' | 'skills' | 'alerts';
type PreviewState = 'inactive' | 1 | 2 | 3 | 'max' | 'expiring';

const SUBTABS: { id: SubTab; label: string }[] = [
  { id: 'display', label: 'Wyświetlanie' },
  { id: 'look', label: 'Wygląd' },
  { id: 'skills', label: 'Umiejętności' },
  { id: 'alerts', label: 'Alerty' },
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

export function ClassOverlaySettings({ snap }: { snap: OverlaySnapshot }) {
  const mine = selfClass(snap);
  const [cls, setCls] = useState<ClassName>(mine ?? 'gladiator');
  const [sub, setSub] = useState<SubTab>('display');
  const [state, setState] = useState<PreviewState>(2);
  const [zoom, setZoom] = useState(1);
  const cat = useCatalog();
  const cfg = classOverlayCfg(snap, cls);
  const all = snap.settings.classOverlays;
  const set = (patch: Partial<Cfg>): void => window.overlay.updateSettings({ classOverlays: { ...all, [cls]: { ...cfg, ...patch } } });
  const shown = snap.settings.panels.classOverlay.visible;

  // preview: the main buff in the picked state, the skills half on cooldown
  const entry = cat?.effects.find((e) => e.key === cfg.mainKey) ?? null;
  const slots = Math.max(1, cfg.stackSlots);
  const stacks = state === 'inactive' ? 0 : state === 'max' || state === 'expiring' ? slots : Math.min(slots, state);
  const main: OverlayView | null =
    cfg.mainKey === null
      ? null
      : {
          name: entry?.name ?? 'Główny buf',
          icon: entry?.icon ?? null,
          leftMs: state === 'inactive' ? null : state === 'expiring' ? Math.max(500, cfg.expiringSec * 1000 - 800) : 7000,
          durationMs: 12_000,
          stacks,
        };
  const skills: SkillState[] = cfg.skills.map((skill, i) => ({
    skill,
    cd: i % 2 === 0 ? { skill, name: null, icon: null, leftMs: 4200 + i * 1500, totalMs: 12_000 } : null,
  }));
  const skillInfo = (skill: number): { name: string | null; icon: string | null } => {
    const s = cat?.skills.find((x) => x.skill === skill);
    return { name: s?.name ?? null, icon: s?.icon ?? null };
  };
  const states: { id: PreviewState; label: string }[] = [
    { id: 'inactive', label: 'Nieaktywny' },
    { id: 1, label: '1' },
    { id: 2, label: '2' },
    { id: 3, label: '3' },
    { id: 'max', label: 'Pełne' },
    { id: 'expiring', label: 'Kończy się' },
  ];

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-[12px] text-ink-dim">
        Ustaw rozmiar, kolory i czasy osobno dla każdej klasy. Na grze widać nakładkę tylko tej klasy, którą grasz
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
              <p className="m-0 text-[15px] font-bold text-ink">{CLASS_LABEL[cls]}</p>
              <p className="m-0 text-[11.5px] text-ink-mute">Widać tylko, gdy grasz tą klasą.</p>
            </div>
            <span className="flex flex-col items-end gap-0.5">
              <Switch label={`Nakładka klasy ${CLASS_LABEL[cls]}`} checked={cfg.enabled} onChange={(v) => set({ enabled: v })} />
              <span className="text-[10.5px] text-ink-mute">{cfg.enabled ? 'Włączona' : 'Wyłączona'}</span>
            </span>
          </div>
          {!shown && (
            <p className="m-0 rounded-[8px] bg-[oklch(0.8_0.14_80/0.14)] px-3 py-2 text-[12px] text-[oklch(0.84_0.13_80)]">
              Floater „Nakładka klasy” jest wyłączony.{' '}
              <button type="button" className="font-bold underline" onClick={() => window.overlay.updatePanel({ id: 'classOverlay', layout: { visible: true } })}>
                Włącz go
              </button>
            </p>
          )}
          <div role="tablist" aria-label="Ustawienia nakładki" className="flex gap-1 border-b border-line">
            {SUBTABS.map((t) => (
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
            <button type="button" className="ml-auto px-2 text-[11.5px] font-semibold text-ink-mute hover:text-ink" onClick={() => set({ ...DEFAULT_CLASS_OVERLAY, enabled: cfg.enabled })}>
              Przywróć domyślne
            </button>
          </div>

          {sub === 'display' && (
            <>
              <CatalogPicker
                title="Główny buf"
                hint="Duża ikona z nazwą, stackami, czasem i paskiem. Wybierz jeden."
                kind="buffs"
                single
                selected={cfg.mainKey !== null ? [cfg.mainKey] : []}
                defaultClass={cls}
                onChange={(ids) => set({ mainKey: ids[0] ?? null })}
              />
              <Section title="Kiedy widać">
                <Row title="Tylko w walce" hint="Poza walką nakładka się chowa.">
                  <Switch label="Tylko w walce" checked={cfg.onlyInCombat} onChange={(v) => set({ onlyInCombat: v })} />
                </Row>
                <Row title="Chowaj, gdy buf nie jest aktywny" hint="Wyłączone: nakładka zostaje przygaszona, żeby było widać, że bufa brakuje.">
                  <Switch label="Chowaj nieaktywny buf" checked={cfg.hideInactive} onChange={(v) => set({ hideInactive: v })} />
                </Row>
              </Section>
            </>
          )}

          {sub === 'look' && (
            <Section title="Wygląd">
              <Size title="Wielkość głównej ikony" value={cfg.size} min={32} max={120} onChange={(v) => set({ size: v })} />
              <Size title="Wielkość ikon umiejętności" value={cfg.skillSize} min={20} max={64} onChange={(v) => set({ skillSize: v })} />
              <Row title="Segmenty stacków" hint="Ile kresek pod nazwą (0 = bez stacków).">
                <select className={`${control} w-20`} aria-label="Liczba segmentów stacków" value={cfg.stackSlots} onChange={(e) => set({ stackSlots: Number(e.target.value) })}>
                  {[0, 1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </Row>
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
              <Row title="Dziesiąte części sekundy" hint="Poniżej 10 s czas z ułamkiem, np. 4.3s.">
                <Switch label="Czas z dziesiątymi" checked={cfg.decimal} onChange={(v) => set({ decimal: v })} />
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
              <Row title="Alert przy pełnych stackach" hint="Raz, gdy stacki głównego bufa dojdą do maksimum; znowu dopiero po ich zużyciu.">
                <Switch label="Alert przy pełnych stackach" checked={cfg.alertMax} onChange={(v) => set({ alertMax: v })} />
              </Row>
              <Row title="Dźwięk">
                <Switch label="Dźwięk przy pełnych stackach" checked={cfg.alertSound} disabled={!cfg.alertMax} onChange={(v) => set({ alertSound: v })} />
              </Row>
              <Row title="Głos" hint="Głos i głośność z zakładki Alerty i głos.">
                <Switch label="Głos przy pełnych stackach" checked={cfg.alertVoice} disabled={!cfg.alertMax} onChange={(v) => set({ alertVoice: v })} />
              </Row>
            </Section>
          )}
        </div>

        <aside aria-label="Podgląd nakładki" className="flex w-[340px] shrink-0 flex-col gap-2 rounded-[10px] bg-panel-head/60 p-3 ring-1 ring-line">
          <p className="m-0 flex items-center gap-2 text-[12.5px] font-bold text-ink">
            Podgląd <span className="text-[10.5px] font-semibold text-good">● NA ŻYWO</span>
          </p>
          <div role="radiogroup" aria-label="Stan w podglądzie" className="grid grid-cols-6 gap-0.5 rounded-[8px] bg-black/30 p-0.5">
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
          <div className="grid min-h-[170px] place-items-center overflow-hidden rounded-[8px] p-3" style={{ background: 'radial-gradient(ellipse at 30% 20%, oklch(0.36 0.04 230), oklch(0.17 0.02 250) 75%)' }}>
            {main === null && skills.length === 0 ? (
              <p className="m-0 text-center text-[12px] text-ink-dim">Wybierz główny buf albo umiejętności.</p>
            ) : (
              <div style={{ zoom }}>
                <ClassOverlayView cls={cls} cfg={cfg} main={main} skills={skills} skillInfo={skillInfo} />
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
