import { useMemo, useState, type ReactNode } from 'react';
import { iconUrl } from '@shared/types';
import { boardName, effectName, formatEffectValue, type DaevanionBoard } from '@shared/daevanion/boards';
import { applyMark, markOf, planBonuses, poolBoards, type DaevanionProfile, type OptimizerState } from '@shared/daevanion/planner';
import { buildPoints, isKeyGlyph, PICKS_DATE, pickRates, pickSource, READY_GUIDES, READY_KINDS, readyOrder, readySteps, topSkills, type ReadyKind } from '@shared/daevanion/readyBuilds';
import { BoardGrid, glyphName } from './BoardGrid';
import { CLASS_LABELS } from './classLabels';
import { BudgetInput, Section, seg } from './ui';

const KIND_INFO: Record<ReadyKind, { label: string; hint: string }> = {
  top: { label: 'Topowi gracze', hint: 'To, co najczęściej biorą najlepsi gracze tej klasy.' },
  pve: { label: 'PvE', hint: 'Najpierw obrażenia na potwory i bossów, odporność później.' },
  pvp: { label: 'PvP', hint: 'Obrażenia w PvP i wcześniej odporność.' },
};

const link = 'text-accent underline-offset-2 hover:underline';
const host = (url: string): string => new URL(url).hostname.replace(/^www\./, '');

/** Ready-made builds: pick one, say how many points you have, unlock glyph by glyph in the shown order. */
export function ReadyView({
  state,
  setState,
  boards,
  board,
  profile,
  setProfile,
  icons,
  mine,
  onTune,
}: {
  state: OptimizerState;
  setState: (fn: (s: OptimizerState) => OptimizerState) => void;
  boards: DaevanionBoard[];
  board: DaevanionBoard;
  profile: DaevanionProfile;
  setProfile: (fn: (p: DaevanionProfile) => DaevanionProfile) => void;
  icons: Map<number, string | null>;
  /** The section that loads the player's own boards. */
  mine: ReactNode;
  /** Moves to the own optimization with this build as the start. */
  onTune: (steps: number[], points: number) => void;
}) {
  const { cls, build } = state;
  const [percent, setPercent] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const group = useMemo(() => poolBoards(boards, board), [boards, board]);
  const rates = pickRates(cls);
  const source = pickSource(cls);
  const isOwned = (id: number): boolean => markOf(profile, id) === 'owned';
  const pointsKey = `${cls}:${board.currency}`;
  const { points, spent, typical, max } = buildPoints(cls, group, state.points[pointsKey], new Set(group.flatMap((b) => b.nodes.filter((n) => isOwned(n.id)).map((n) => n.id))));
  const setPoints = (v: number) => setState((s) => ({ ...s, points: { ...s.points, [pointsKey]: v } }));

  const order = useMemo(() => readyOrder(cls, group, build), [cls, group, build]);
  const taken = useMemo(() => readySteps(group, order, points), [group, order, points]);
  const chosen = new Set(taken.ids);
  const byId = new Map(board.nodes.map((n) => [n.id, n]));
  const here = taken.ids.filter((id) => byId.has(id));
  const hereCost = here.reduce((s, id) => s + (byId.get(id)?.cost ?? 0), 0);
  const todo = here.filter((id) => !isOwned(id));
  const stepIndex = new Map(todo.map((id, i) => [id, i]));
  const ownedHere = board.nodes.filter((n) => isOwned(n.id));
  const remove = new Set(ownedHere.filter((n) => !chosen.has(n.id)).map((n) => n.id));

  // the order on this board, one line per goal
  const legs = order
    .filter((l) => l.board === board.id)
    .map((l) => ({ target: l.target, steps: l.ids.flatMap((id) => (stepIndex.has(id) ? [stepIndex.get(id) as number] : [])), cost: l.ids.filter((id) => stepIndex.has(id)).reduce((s, id) => s + (byId.get(id)?.cost ?? 0), 0) }))
    .filter((l) => l.steps.length > 0);
  const bonuses = planBonuses({ key: 'ready', boards: [board] }, { status: 'ok', steps: here, cost: 0, score: 0 }, []).sort((a, b) => Number(b.effect.skill > 0) - Number(a.effect.skill > 0));
  const skills = topSkills(cls).filter((s) => s.rate >= 90).slice(0, 8);

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[290px_minmax(0,1fr)_300px] gap-2 p-2">
      <aside className="flex min-h-0 flex-col overflow-y-auto rounded-[10px] bg-panel ring-1 ring-line" aria-label="Gotowe buildy i punkty">
        {mine}
        <Section title={`Gotowe buildy: ${CLASS_LABELS[cls]}`}>
          <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Gotowy build">
            {READY_KINDS.map((k) => {
              const on = build === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setState((s) => ({ ...s, build: k }))}
                  className={`flex flex-col gap-0.5 rounded-[8px] px-3 py-2 text-left ring-1 ${on ? 'bg-accent/15 ring-accent/70' : 'bg-row ring-line hover:bg-line'}`}
                >
                  <span className={`text-[13px] font-bold ${on ? 'text-accent' : 'text-ink'}`}>{KIND_INFO[k].label}</span>
                  <span className="text-[11px] leading-snug text-ink-dim">{KIND_INFO[k].hint}</span>
                </button>
              );
            })}
          </div>
        </Section>
        <Section title="Twoje punkty" aside={<span className="text-[11px] text-ink-dim">maks. {max} P</span>}>
          <BudgetInput value={points} max={max} label="Wszystkie punkty" onChange={setPoints} />
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className={seg(points === typical)} aria-pressed={points === typical} title="Tyle punktów mają tu średnio najlepsi gracze" onClick={() => setPoints(typical)}>
              Jak topowi: {typical}
            </button>
            <button type="button" className={seg(points === max)} aria-pressed={points === max} onClick={() => setPoints(max)}>
              Wszystko: {max}
            </button>
          </div>
          <p className="m-0 text-[11px] leading-snug text-ink-dim">
            {spent > 0 ? `Wydane masz ${spent} P. Dodaj do nich wolne punkty.` : 'Wpisz razem wydane i wolne punkty.'}{group.length > 1 && ` ${group.map((b) => boardName(b)).join(', ')} mają wspólne punkty, więc build dzieli je między te plansze.`}
          </p>
        </Section>
        <Section title="Najczęściej brane umiejętności">
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {skills.map((s) => {
              const icon = icons.get(s.skill);
              return (
                <li key={s.name} className="flex items-center gap-2 text-[12px]">
                  {icon ? <img src={iconUrl(icon) ?? undefined} alt="" width={20} height={20} className="rounded-[4px]" /> : <span className="size-5 rounded-[4px] bg-row" aria-hidden="true" />}
                  <span className="min-w-0 flex-1 truncate">{effectName({ name: s.name, value: 0, percent: false, skill: s.skill }, 'global')}</span>
                  <span className="num font-semibold text-ink-dim">{Math.round(s.rate)}%</span>
                </li>
              );
            })}
          </ul>
        </Section>
        <div className="mt-auto flex flex-col gap-1 border-t border-line px-3 py-2.5 text-[11px] leading-snug text-ink-dim">
          <p className="m-0">
            Statystyki:{' '}
            <a className={link} href={source.source} target="_blank">
              MetaBot.GG
            </a>
            , {source.sample.toLocaleString('pl-PL')} graczy, stan z {PICKS_DATE.split('-').reverse().join('.')}.{source.sample < 500 && ' To mała próba, więc traktuj ten build ostrożnie.'}
          </p>
          {build !== 'top' && (
            <p className="m-0">
              Nikt nie publikuje osobnych statystyk PvE i PvP. Ta kolejność łączy powyższe dane z trasami z poradników:{' '}
              {READY_GUIDES.map((u, i) => (
                <span key={u}>
                  {i > 0 && ', '}
                  <a className={link} href={u} target="_blank">
                    {host(u)}
                  </a>
                </span>
              ))}
              .
            </p>
          )}
        </div>
      </aside>

      <main className="flex min-h-0 flex-col rounded-[10px] bg-panel ring-1 ring-line">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
          <h1 className="m-0 text-[14px] font-bold">{boardName(board)}</h1>
          <span className="text-[12px] text-ink-dim">
            {KIND_INFO[build].label} · {hereCost} z {board.total} P
          </span>
          <div role="group" aria-label="Podpisy glifów" className="ml-auto flex gap-1.5">
            <button type="button" className={seg(!percent)} aria-pressed={!percent} onClick={() => setPercent(false)}>
              Kolejność
            </button>
            <button type="button" className={seg(percent)} aria-pressed={percent} title="Ilu topowych graczy bierze glif" onClick={() => setPercent(true)}>
              % graczy
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 p-3">
          <BoardGrid
            board={board}
            region="global"
            icons={icons}
            onHover={setHover}
            onPick={(id) => setProfile((p) => applyMark(p, [id], 'owned'))}
            look={(n) => {
              const rate = Math.round(rates.get(n.id) ?? 0);
              return {
                mark: isOwned(n.id) ? 'owned' : undefined,
                step: stepIndex.get(n.id),
                remove: remove.has(n.id),
                dim: !chosen.has(n.id) && !isOwned(n.id) && !percent,
                ...(percent ? { caption: `${rate}%` } : {}),
                note: `Bierze ${rate}% topowych graczy.`,
              };
            }}
          />
        </div>
        <p className="m-0 min-h-9 border-t border-line px-3 py-2 text-[12px] text-ink-dim">{hover ?? 'Numery to kolejność odblokowywania. Kliknij glif, który już masz, żeby oznaczyć go jako posiadany.'}</p>
      </main>

      <aside className="flex min-h-0 flex-col rounded-[10px] bg-panel ring-1 ring-line" aria-label="Kolejność i efekt">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {ownedHere.length > 0 && (
            <Section title="Co zmienić">
              {remove.size === 0 && todo.length === 0 ? (
                <p className="m-0 text-[12px] leading-snug">Ta plansza jest już ułożona jak w tym buildzie.</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12px]">
                  <li>
                    <b className="num text-bad">{remove.size}</b> glifów do zdjęcia (czerwone ✕), oddaje {[...remove].reduce((s, id) => s + (byId.get(id)?.cost ?? 0), 0)} P
                  </li>
                  <li>
                    <b className="num text-warm">{todo.length}</b> do odblokowania (numery), kosztuje {todo.reduce((s, id) => s + (byId.get(id)?.cost ?? 0), 0)} P
                  </li>
                  <li>
                    <b className="num text-good">{ownedHere.length - remove.size}</b> zostaje (✓)
                  </li>
                </ul>
              )}
            </Section>
          )}
          <Section title="Kolejność na tej planszy" aside={<span className="num text-[11px] text-ink-dim">{todo.length} glifów</span>}>
            {legs.length === 0 ? (
              <p className="m-0 text-[12px] text-ink-dim">{here.length > 0 ? 'Masz już wszystko z tego buildu na tej planszy.' : 'Przy tylu punktach build jeszcze nie wchodzi na tę planszę.'}</p>
            ) : (
              <ol className="m-0 flex list-none flex-col gap-0.5 p-0 text-[12px]">
                {legs.map((l) => {
                  const node = byId.get(l.target);
                  const from = Math.min(...l.steps) + 1;
                  const to = Math.max(...l.steps) + 1;
                  return (
                    <li key={l.target} className="flex items-baseline gap-2">
                      <span className="num w-12 shrink-0 text-right text-ink-mute">{from === to ? from : `${from}–${to}`}</span>
                      <span className={`min-w-0 flex-1 truncate ${node && isKeyGlyph(node) && chosen.has(l.target) ? 'font-semibold text-ink' : 'text-ink-dim'}`}>{node ? `${chosen.has(l.target) ? '' : 'W stronę: '}${glyphName(node, 'global')}` : ''}</span>
                      <span className="num shrink-0 text-ink-dim">{l.cost} P</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </Section>
          {bonuses.length > 0 && (
            <Section title="Co daje ta plansza">
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[12px]">
                {bonuses.map((b) => (
                  <li key={b.key} className="flex gap-2">
                    <span className="min-w-0 flex-1 truncate text-ink-dim">{effectName(b.effect, 'global')}</span>
                    <span className="num font-semibold text-good">{b.effect.skill > 0 ? `+${b.effect.value} poz.` : formatEffectValue(b.effect)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        <div className="flex flex-col gap-2 border-t border-line p-3">
          <button type="button" className="rounded-[8px] bg-warm px-3 py-2.5 text-[13px] font-bold text-panel-head hover:brightness-110" onClick={() => onTune(taken.ids, points)}>
            Dopasuj ten build po swojemu
          </button>
        </div>
      </aside>
    </div>
  );
}
