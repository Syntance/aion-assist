import type { ClassName, EnemySettings, OverlaySnapshot } from '@shared/types';
import { control, Row, Section, Switch } from './Settings';
import { CatalogPicker } from './settingsExtras';

/** Settings of the opponent window (the target window, in the Floatery tab). */
export function EnemySection({ snap, myClass }: { snap: OverlaySnapshot; myClass: ClassName | null }) {
  const cfg = snap.settings.enemy;
  const set = (patch: Partial<EnemySettings>): void => window.overlay.updateSettings({ enemy: { ...cfg, ...patch } });
  const toggle = (title: string, key: 'onlyFoes' | 'showHp' | 'showPower' | 'showBuffs' | 'showDebuffs' | 'showCooldowns' | 'showUses' | 'showItems' | 'showPermanent' | 'showNames', hint?: string) => (
    <Row title={title} hint={hint}>
      <Switch label={`Cel: ${title}`} checked={cfg[key]} onChange={(v) => set({ [key]: v })} />
    </Row>
  );
  return (
    <Section title="Cel">
      <Row title="Pokaż okno" hint="GS, CP, bufy i debuffy gracza, z którym walczysz, i jego użyte skille z czasem do powrotu.">
        <Switch label="Okno celu" checked={snap.settings.panels.target.visible} onChange={(v) => window.overlay.updatePanel({ id: 'target', layout: { visible: v } })} />
      </Row>
      <Row title="Kogo pokazywać" hint="Automatycznie: zaznaczony gracz, a gdy nikogo nie zaznaczasz, ten, z którym ostatnio wymieniłeś ciosy.">
        <select className={`${control} w-40`} aria-label="Kogo pokazywać" value={cfg.who} onChange={(e) => set({ who: e.target.value === 'selected' ? 'selected' : 'auto' })}>
          <option value="auto">Automatycznie</option>
          <option value="selected">Tylko zaznaczony</option>
        </select>
      </Row>
      {toggle('Tylko wrogowie', 'onlyFoes', 'Pomija graczy twojej frakcji, z którymi nie walczyłeś. Drużyny nie pokazuje nigdy.')}
      {toggle('Pasek HP', 'showHp')}
      {toggle('Gear score i combat power', 'showPower')}
      {toggle('Aktywne bufy', 'showBuffs')}
      {toggle('Debuffy i kontrola', 'showDebuffs')}
      {toggle('Skille na cooldownie', 'showCooldowns', 'Czas podaje gra przy każdym użyciu. Ciosy i niektóre skille potrafią go potem skrócić, a tego gra o innych graczach nie wysyła, więc skill może wrócić wcześniej.')}
      {cfg.showCooldowns && (
        <Row title="Cooldown od" hint="Krótszych nie pokazuje.">
          <select className={`${control} w-24`} aria-label="Najkrótszy pokazywany cooldown przeciwnika" value={cfg.minCooldownSec} onChange={(e) => set({ minCooldownSec: Number(e.target.value) })}>
            {[3, 5, 8, 10, 15, 20, 30, 45, 60, 90, 120].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
        </Row>
      )}
      {toggle('Ostatnio użyte', 'showUses', 'Także skille bez cooldownu, z ostatnich 30 sekund.')}
      {toggle('Jedzenie, zwoje i mikstury', 'showItems')}
      {toggle('Pasywne, postawy i aury', 'showPermanent', 'Efekty bez końca albo odnawiane co chwilę.')}
      <Row title="Wielkość ikon">
        <span className="flex items-center gap-2.5">
          <input type="range" min={18} max={64} step={1} value={cfg.iconSize} aria-label="Wielkość ikon przeciwnika" onChange={(e) => set({ iconSize: Number(e.target.value) })} />
          <span className="num w-10 text-right text-[12px] text-ink-dim">{cfg.iconSize} px</span>
        </span>
      </Row>
      {toggle('Nazwy pod ikonami', 'showNames')}
      <CatalogPicker title="Ukryte bufy" hint="Tych bufów okno nie pokaże." kind="buffs" selected={cfg.hiddenBuffs} defaultClass={myClass} onChange={(ids) => set({ hiddenBuffs: ids })} />
      <CatalogPicker title="Ukryte debuffy" hint="Tych debuffów okno nie pokaże." kind="debuffs" selected={cfg.hiddenDebuffs} defaultClass={myClass} onChange={(ids) => set({ hiddenDebuffs: ids })} />
      <CatalogPicker title="Ukryte skille" hint="Tych skilli okno nie pokaże na cooldownie." kind="skills" selected={cfg.hiddenSkills} defaultClass={myClass} onChange={(ids) => set({ hiddenSkills: ids })} />
    </Section>
  );
}
