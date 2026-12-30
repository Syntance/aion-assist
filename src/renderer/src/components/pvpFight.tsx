import { useContext, type ReactNode } from 'react';
import { UNKNOWN_SOURCE } from '@shared/opponents';
import type { OverlaySnapshot, PvpRow, RivalRecord } from '@shared/types';
import { clock, compact, percent } from '../format';
import { ClassIcon } from './ClassIcon';
import { FoldSection } from './foldSection';
import { ViewContext } from './Panel';
import { limitRows, MoreRows, SideMarks, type SideMark } from './panels';
import { GearLine } from './PlayerRow';

/** The current (or last) player fight, drawn in the PvP session window under the session's own numbers. */

function RecordBadge({ record }: { record: RivalRecord | null }) {
  const assists = record?.assists ?? 0;
  if (!record || record.wins + record.losses + assists === 0) return null;
  return (
    <span className="num shrink-0 whitespace-nowrap rounded-[3px] bg-panel-head/80 px-1 text-[10px] font-semibold" title="Twój bilans z tym graczem ze wszystkich zapisanych walk: zabójstwa – zgony – asysty">
      <span className="text-good">{record.wins}</span>
      <span className="text-ink-mute">–</span>
      <span className="text-bad">{record.losses}</span>
      <span className="text-ink-mute">–</span>
      <span className="text-ink">{assists}</span>
    </span>
  );
}

function duelMarks(row: PvpRow): SideMark[] {
  const marks: SideMark[] = [];
  const { kills = 0, deaths = 0 } = row.duel ?? {};
  if (kills > 0) marks.push({ key: 'k', n: kills, tone: 'good', icon: 'swords', title: `Zabiłeś go w tym starciu: ${kills}` });
  if (deaths > 0) marks.push({ key: 'd', n: deaths, tone: 'bad', icon: 'swords', title: `Zabił cię w tym starciu: ${deaths}` });
  return marks;
}

/** One player: class, nick, GS / CP, the numbers on the right and a thin bar along the bottom. */
function FightRow({ row, badge, numbers, bar, aside, onSelect }: { row: PvpRow; badge?: ReactNode; numbers: ReactNode; bar: ReactNode; aside?: ReactNode; onSelect: () => void }) {
  return (
    <li className="relative overflow-hidden rounded-[6px] bg-row hover:brightness-125">
      {aside}
      <button
        type="button"
        onClick={onSelect}
        aria-label={`Szczegóły: ${row.card.name}`}
        title="Pokaż szczegóły umiejętności"
        className="absolute inset-0 z-10 cursor-pointer rounded-[6px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      />
      <div className="flex items-center gap-2 px-2 py-1">
        <ClassIcon className={row.card.className} size={24} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className={`truncate text-[12.5px] font-semibold ${row.isSelf ? 'text-self' : 'text-ink'}`} title={row.card.name}>
              {row.card.name}
            </span>
            {badge}
          </span>
          {row.card.name !== UNKNOWN_SOURCE && <GearLine card={row.card} />}
        </span>
        <span className="num flex shrink-0 flex-col items-end leading-tight">{numbers}</span>
      </div>
      <div className="flex h-[3px]" aria-hidden="true">
        {bar}
      </div>
    </li>
  );
}

function MyRow({ row, onSelect }: { row: PvpRow; onSelect: () => void }) {
  const color = row.isSelf ? `var(--self-bar, var(--color-cls-${row.card.className ?? 'unknown'}))` : `var(--color-cls-${row.card.className ?? 'unknown'})`;
  return (
    <FightRow
      row={row}
      onSelect={onSelect}
      numbers={
        <>
          <b className="text-[13px] font-bold text-ink">{compact(row.damage)}</b>
          <span className="text-[10px] text-ink-dim">
            {compact(row.dps)}/s · {percent(row.share)}
          </span>
        </>
      }
      bar={<span style={{ width: `${Math.min(1, row.share) * 100}%`, background: color }} />}
    />
  );
}

/** An opponent: what you dealt to them (green) against what they dealt to you (red), like the session's bar above. */
function FoeRow({ row, show, onSelect }: { row: PvpRow; show: boolean; onSelect: () => void }) {
  const unknown = row.card.name === UNKNOWN_SOURCE;
  const dealt = row.duel?.dealtDmg ?? 0;
  const taken = row.duel?.takenDmg ?? row.damage;
  const all = dealt + taken;
  return (
    <FightRow
      row={row}
      onSelect={onSelect}
      aside={<SideMarks marks={duelMarks(row)} show={show} />}
      badge={<RecordBadge record={row.record} />}
      numbers={
        <>
          {!unknown && (
            <b className="text-[12.5px] font-bold text-good" title="Obrażenia, które ty zadałeś jemu">
              {compact(dealt)}
            </b>
          )}
          <b className="text-[12.5px] font-bold text-bad" title={unknown ? 'Obrażenia z nieznanego źródła na tobie' : 'Obrażenia, które on zadał tobie'}>
            {compact(taken)}
          </b>
        </>
      }
      bar={
        <>
          <span className="bg-good" style={{ width: `${all > 0 ? (dealt / all) * 100 : 0}%` }} />
          <span className={all > 0 ? 'flex-1 bg-bad' : ''} />
        </>
      }
    />
  );
}

export function PvpFight({ snap, onDetail }: { snap: OverlaySnapshot; onDetail?: (name: string, source: string) => void }) {
  const { pvp, settings } = snap;
  const view = useContext(ViewContext);
  if (pvp.mine.length + pvp.theirs.length === 0) return null;
  const windowOn = settings.panels.pvpSession.pinned ? view.shown : view.visible; // same rule as the window itself
  const limit = settings.maxPlayerRowsPvp ?? settings.maxPlayerRows;
  const mine = limitRows(pvp.mine, limit);
  const theirs = limitRows(pvp.theirs, limit);
  const list = 'm-0 flex list-none flex-col gap-1 p-0';
  const foesOpen = !settings.pvpSession.folded.includes('theirs');
  const time = <b className="font-semibold text-accent">{clock(pvp.durationMs)}</b>;
  return (
    <div className="flex flex-col gap-1 border-t border-line/60 pt-1">
      <FoldSection
        id="mine"
        snap={snap}
        title="Twoja strona"
        tone="text-good"
        aside={
          <>
            {pvp.active ? 'Starcie' : 'Ostatnie starcie'} {time}
          </>
        }
        folded={
          <>
            <b className="font-bold text-good">{compact(pvp.mineTotal)}</b> · {time}
          </>
        }
      >
        <ol className={list}>
          {mine.shown.map((row) => (
            <MyRow key={row.card.name} row={row} onSelect={() => onDetail?.(row.card.name, 'livepvp')} />
          ))}
          <MoreRows hidden={mine.hidden} />
        </ol>
      </FoldSection>
      <FoldSection id="theirs" snap={snap} title={`Przeciwnicy (${pvp.theirs.length})`} tone="text-bad" folded={<b className="font-bold text-bad">{compact(pvp.theirsTotal)}</b>}>
        <ol className={list}>
          {theirs.shown.map((row) => (
            <FoeRow key={row.card.name} row={row} show={windowOn && foesOpen} onSelect={() => onDetail?.(row.card.name, 'livepvp')} />
          ))}
          <MoreRows hidden={theirs.hidden} />
        </ol>
      </FoldSection>
    </div>
  );
}
