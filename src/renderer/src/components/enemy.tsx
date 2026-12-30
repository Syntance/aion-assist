import { useContext, type ReactNode } from 'react';
import { EFFECT_MARKS, type EffectMark, type EnemyEffect, type EnemySettings, type EnemySnapshot, type OverlaySnapshot } from '@shared/types';
import { compact, grouped } from '../format';
import { ClassIcon } from './ClassIcon';
import { CLASS_VAR, IconTile, secText } from './effects';
import { MARK_TEXT, tileMark } from './marks';
import { Panel, PreviewContext } from './Panel';

/**
 * The opponent: what the player you selected (or fight) has running on them and which skills they already used, with the
 * time until each is ready. Drawn bare on the game like the other floaters: clicks go through it.
 */

const skillBase = (skill: number): number => Math.floor(skill / 10_000) * 10_000;

/** Whether the settings want this player shown. */
export function enemyWanted(enemy: EnemySnapshot | null, cfg: EnemySettings, selfFaction: string | null): enemy is EnemySnapshot {
  if (!enemy) return false;
  if (cfg.who === 'selected' && enemy.source !== 'selected') return false;
  if (!cfg.onlyFoes || enemy.foe) return true;
  return enemy.card.faction !== null && selfFaction !== null && enemy.card.faction !== selfFaction;
}

const GROUP_RANK: Record<EnemyEffect['group'], number> = { immune: 0, control: 0, buff: 1, debuff: 1, item: 2, aura: 3 };

/** Marks that make your hits or stuns useless: these effects come first and are never left out as items or endless ones. */
const URGENT = new Set<EffectMark>(['invincible', 'shield', 'ccImmune', 'reflect', 'evade', 'stealth']);

/** The effects to draw, split into what helps the opponent and what is on them against their will; the important and soonest-ending first. */
export function enemyEffects(list: EnemyEffect[], cfg: EnemySettings): { own: EnemyEffect[]; against: EnemyEffect[] } {
  const hidden = new Set([...cfg.hiddenBuffs, ...cfg.hiddenDebuffs]);
  const urgent = (b: EnemyEffect): boolean => tileMark(cfg, b.mark) !== null && b.mark !== null && URGENT.has(b.mark) && b.kind !== 'passive';
  const rank = (b: EnemyEffect): number => (urgent(b) && b.mark ? EFFECT_MARKS.indexOf(b.mark) - EFFECT_MARKS.length : GROUP_RANK[b.group]);
  const kept = list
    .filter(
      (b) =>
        !hidden.has(b.key) &&
        !hidden.has(b.id) &&
        (!cfg.onlyMarked || cfg.markStyle === 'off' || tileMark(cfg, b.mark) !== null) &&
        (cfg.showItems || b.group !== 'item' || urgent(b)) &&
        (cfg.showPermanent || urgent(b) || (b.leftMs !== null && b.group !== 'aura' && (b.kind !== 'passive' || b.group !== 'buff'))),
    )
    .sort((a, b) => rank(a) - rank(b) || (a.leftMs ?? Infinity) - (b.leftMs ?? Infinity));
  const isAgainst = (b: EnemyEffect): boolean => b.group === 'control' || b.group === 'debuff';
  return { own: cfg.showBuffs ? kept.filter((b) => !isAgainst(b)) : [], against: cfg.showDebuffs ? kept.filter(isAgainst) : [] };
}

const GROUP_TEXT: Record<EnemyEffect['group'], string> = { immune: 'nietykalność', control: 'kontrola', debuff: 'debuff', buff: 'buf', item: 'jedzenie, zwój lub mikstura', aura: 'aura' };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col gap-1.5">
      <h3 className="on-game m-0 text-[10px] leading-none font-bold text-ink-dim">{label}</h3>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">{children}</ul>
    </section>
  );
}

/** 8703 -> 8,7k: what fits on an icon. */
const short = (n: number): string => (n >= 99_500 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')}k` : String(Math.round(n)));

function EffectTiles({ list, cfg }: { list: EnemyEffect[]; cfg: EnemySettings }) {
  return list.map((b) => (
    <IconTile
      key={b.id}
      id={b.id}
      icon={b.icon}
      name={b.name}
      title={`${b.name ?? `Efekt #${b.id}`} · ${b.mark ? MARK_TEXT[b.mark].name.toLowerCase() : GROUP_TEXT[b.group]}${b.amount !== undefined ? ` ${grouped(b.amount)}` : ''}${b.leftMs !== null ? ` · ${secText(b.leftMs)} s` : ''}${b.mine ? ' · twój' : ''} · nr ${b.key}`}
      fraction={b.leftMs !== null && b.durationMs ? b.leftMs / b.durationMs : null}
      timeMs={b.leftMs}
      warnSec={0}
      size={cfg.iconSize}
      stacks={b.stacks}
      showTime
      showName={cfg.showNames}
      tone={cfg.markStyle === 'off' && (b.group === 'immune' || b.group === 'control') ? b.group : undefined}
      mark={tileMark(cfg, b.mark)}
      amount={cfg.showShieldLeft && b.amount !== undefined ? short(b.amount) : null}
      debuff={b.group === 'debuff'}
    />
  ));
}

function Head({ enemy, showHp, showPower }: { enemy: EnemySnapshot; showHp: boolean; showPower: boolean }) {
  const { card, hpCur, hpMax } = enemy;
  const gear = card.gearScore ?? card.itemLevel;
  const pct = hpCur !== null && hpMax ? Math.min(1, hpCur / hpMax) : null;
  return (
    <div className="flex items-center gap-2">
      <ClassIcon className={card.className} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-baseline gap-2">
          <span className="on-game min-w-0 truncate text-[13px] leading-tight font-bold" style={{ color: CLASS_VAR(card.className) }}>
            {card.name}
          </span>
          {showHp && pct !== null && <span className="on-game num ml-auto shrink-0 text-[12px] font-bold text-ink">{hpCur === 0 ? 'nie żyje' : `${Math.max(1, Math.round(pct * 100))}%`}</span>}
        </span>
        {showPower && (gear !== null || card.combatPower !== null) && (
          <span className="on-game num flex gap-3 text-[11.5px] leading-tight font-bold text-ink">
            {gear !== null && (
              <span>
                <span className="font-semibold text-ink-dim">GS</span> {grouped(gear)}
              </span>
            )}
            {card.combatPower !== null && (
              <span>
                <span className="font-semibold text-ink-dim">CP</span> {compact(card.combatPower)}
              </span>
            )}
          </span>
        )}
        {showHp && pct !== null && (
          <span className="block h-1.5 overflow-hidden rounded-full bg-black/50" aria-hidden="true">
            <span className="block h-full rounded-full bg-bad" style={{ width: `${pct * 100}%` }} />
          </span>
        )}
      </div>
    </div>
  );
}

export function TargetFloater({ snap }: { snap: OverlaySnapshot }) {
  const preview = useContext(PreviewContext);
  const cfg = snap.settings.enemy;
  const editMode = !preview && (snap.editMode || snap.altMode);
  const enemy = enemyWanted(snap.effects.enemy, cfg, snap.self?.faction ?? null) ? snap.effects.enemy : null;
  if (!enemy && !editMode && !preview) return null;
  const { own, against } = enemyEffects(enemy?.effects ?? [], cfg);
  const cooldowns = cfg.showCooldowns ? (enemy?.cooldowns ?? []).filter((c) => c.totalMs >= cfg.minCooldownSec * 1000 && !cfg.hiddenSkills.includes(skillBase(c.skill))) : [];
  const uses = cfg.showUses ? (enemy?.uses ?? []).filter((u) => !cfg.hiddenSkills.includes(skillBase(u.skill))).slice(0, 8) : [];
  return (
    <Panel id="target" title="Cel" layout={snap.settings.panels.target} editMode={editMode} bare>
      <div className="flex flex-col gap-2 p-1.5">
        {!enemy ? (
          <p className="on-game m-0 text-[11px] text-ink-dim">Zaznacz gracza albo zacznij z nim walkę, a zobaczysz jego GS, CP, bufy i użyte skille.</p>
        ) : (
          <>
            <Head enemy={enemy} showHp={cfg.showHp} showPower={cfg.showPower} />
            {own.length > 0 && (
              <Row label="Aktywne">
                <EffectTiles list={own} cfg={cfg} />
              </Row>
            )}
            {against.length > 0 && (
              <Row label="Debuffy i kontrola">
                <EffectTiles list={against} cfg={cfg} />
              </Row>
            )}
            {cooldowns.length > 0 && (
              <Row label="Cooldowny · gotowe najpóźniej za">
                {cooldowns.map((c) => (
                  <IconTile
                    key={c.skill}
                    id={c.skill}
                    icon={c.icon}
                    name={c.name}
                    title={`${c.name ?? `Umiejętność #${c.skill}`} · ${c.charges === undefined ? 'gotowa' : `zostało ładunków: ${c.charges}, następny`} najpóźniej za ${secText(c.leftMs)} s`}
                    fraction={c.totalMs > 0 ? 1 - c.leftMs / c.totalMs : null}
                    timeMs={c.leftMs}
                    warnSec={3}
                    size={cfg.iconSize}
                    stacks={c.charges ?? 1}
                    mark={cfg.markSkills ? tileMark(cfg, c.mark) : null}
                    showTime
                    showName={cfg.showNames}
                  />
                ))}
              </Row>
            )}
            {uses.length > 0 && (
              <Row label="Ostatnio użyte">
                {uses.map((u) => (
                  <IconTile key={u.id} id={u.skill} icon={u.icon} name={u.name} title={`${u.name ?? `Umiejętność #${u.skill}`} · ${secText(u.agoMs)} s temu`} fraction={null} timeMs={u.agoMs} warnSec={0} size={Math.round(cfg.iconSize * 0.8)} stacks={1} showTime showName={cfg.showNames} mark={cfg.markSkills ? tileMark(cfg, u.mark) : null} />
                ))}
              </Row>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
