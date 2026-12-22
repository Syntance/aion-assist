import type { CastLogSettings, ClassName, OverlaySnapshot } from '@shared/types';
import { control, Row, Section, Switch } from './Settings';
import { CatalogPicker } from './settingsExtras';

/** Settings of the "used skills" floater (in the Floatery tab). */
export function CastLogSection({ snap, myClass }: { snap: OverlaySnapshot; myClass: ClassName | null }) {
  const cfg = snap.settings.castLog;
  const set = (patch: Partial<CastLogSettings>): void => window.overlay.updateSettings({ castLog: { ...cfg, ...patch } });
  const pick = (title: string, value: number, options: number[], unit: string, onChange: (v: number) => void, hint?: string) => (
    <Row title={title} hint={hint}>
      <select className={`${control} w-24`} aria-label={title} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map((n) => (
          <option key={n} value={n}>
            {`${String(n).replace('.', ',')}${unit}`}
          </option>
        ))}
      </select>
    </Row>
  );
  return (
    <>
      <Section title="Użyte umiejętności">
        <Row title="Pokaż floater" hint="Ikony umiejętności, których właśnie użyłeś; znikają po ustawionym czasie.">
          <Switch
            label="Floater użytych umiejętności"
            checked={snap.settings.panels.castLog.visible}
            onChange={(v) => window.overlay.updatePanel({ id: 'castLog', layout: { visible: v } })}
          />
        </Row>
        <CatalogPicker
          title="Śledzone umiejętności"
          hint="Nic nie wybrane = każda umiejętność, której użyjesz."
          kind="skills"
          selected={cfg.skillIds}
          defaultClass={myClass}
          onChange={(ids) => set({ skillIds: ids })}
        />
        <Row title="Tylko z cooldownem" hint="Pomija ataki podstawowe i umiejętności bez cooldownu.">
          <Switch label="Tylko umiejętności z cooldownem" checked={cfg.onlyWithCooldown} onChange={(v) => set({ onlyWithCooldown: v })} />
        </Row>
        {pick('Jak długo widać', cfg.showSec, [1, 2, 3, 4, 5, 7, 10, 15, 20, 30], ' s', (v) => set({ showSec: v }))}
        {pick('Ile naraz', cfg.maxShown, [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20], '', (v) => set({ maxShown: v }))}
      </Section>
      <Section title="Wygląd użytych umiejętności">
        <Row title="Układ">
          <select className={`${control} w-40`} aria-label="Układ użytych umiejętności" value={cfg.layout} onChange={(e) => set({ layout: e.target.value === 'column' ? 'column' : 'row' })}>
            <option value="row">Obok siebie</option>
            <option value="column">Jedna pod drugą</option>
          </select>
        </Row>
        <Row title="Najnowsza" hint="Gdzie pojawia się ostatnio użyta.">
          <select className={`${control} w-40`} aria-label="Gdzie najnowsza" value={cfg.newestFirst ? 'first' : 'last'} onChange={(e) => set({ newestFirst: e.target.value === 'first' })}>
            <option value="first">Na początku</option>
            <option value="last">Na końcu</option>
          </select>
        </Row>
        <Row title="Wielkość ikon">
          <span className="flex items-center gap-2.5">
            <input type="range" min={20} max={80} step={1} value={cfg.iconSize} aria-label="Wielkość ikon użytych umiejętności" onChange={(e) => set({ iconSize: Number(e.target.value) })} />
            <span className="num w-10 text-right text-[12px] text-ink-dim">{cfg.iconSize} px</span>
          </span>
        </Row>
        <Row title="Nazwa umiejętności">
          <Switch label="Pokaż nazwę umiejętności" checked={cfg.showName} onChange={(v) => set({ showName: v })} />
        </Row>
        <Row title="Ile sekund temu">
          <Switch label="Pokaż, ile sekund temu" checked={cfg.showAgo} onChange={(v) => set({ showAgo: v })} />
        </Row>
        <Row title="Wygaszanie" hint="Ikona blednie pod koniec swojego czasu.">
          <Switch label="Wygaszanie ikon" checked={cfg.fade} onChange={(v) => set({ fade: v })} />
        </Row>
      </Section>
    </>
  );
}
