import { useEffect, useRef, useState, type ReactNode } from 'react';
import { boardName, effectName, formatEffectValue, type DaevanionBoard } from '@shared/daevanion/boards';
import {
  applyMark,
  emptyScope,
  excludedByStat,
  GLYPH_MARKS,
  markOf,
  maximumBudget,
  planBonuses,
  priorityOf,
  rebuildInput,
  scopeOf,
  sharesPool,
  solveInput,
  statCounts,
  stepsOn,
  type DaevanionProfile,
  type GlyphMark,
  type OptimizerState,
  type ScopeSettings,
} from '@shared/daevanion/planner';
import { activeBuild, applyBuild, BUILD_KIND_LABELS, buildsFor } from '@shared/daevanion/presets';
import { boardChanges } from '@shared/daevanion/scan';
import type { Plan, PlanStatus, SolveInput } from '@shared/daevanion/solver';
import { BoardGrid } from './BoardGrid';
import { StatsSection } from './StatsSection';
import { btn, BudgetInput, MARK_INFO, Section, seg } from './ui';

const STATUS_TEXT: Record<Exclude<PlanStatus, 'ok'>, string> = {
  conflict: 'Sprzeczne oznaczenia: ten sam glif jest wymagany i unikany albo posiadane glify nie łączą się ze startem.',
  unreachable: 'Nie da się dojść do wymaganych glifów (odcinają je glify unikane lub wyłączone statystyki) albo plansza ma za mało glifów danej statystyki.',
  budget: 'Za mało punktów na wymagane glify. Zwiększ budżet albo zdejmij część wymagań.',
  limit: 'Za dużo możliwości, żeby policzyć dokładnie. Oznacz część glifów albo wyłącz statystyki, które cię nie interesują.',
};

/** What to change on one board: unlocked glyphs to take off, glyphs to unlock instead (in order). */
interface Changes {
  board: number;
  remove: number[];
  add: number[];
}

/** The player's own optimization: points, stats and marked glyphs in, the exactly computed best path out. */
export function OwnView({
  state,
  boards,
  board,
  profile,
  setProfile,
  icons,
  message,
  setMessage,
  mine,
}: {
  state: OptimizerState;
  boards: DaevanionBoard[];
  board: DaevanionBoard;
  profile: DaevanionProfile;
  setProfile: (fn: (p: DaevanionProfile) => DaevanionProfile) => void;
  icons: Map<number, string | null>;
  message: string | null;
  setMessage: (m: string | null) => void;
  /** The section that loads the player's own boards. */
  mine: ReactNode;
}) {
  const scope = scopeOf(boards, board, profile);
  const saved = profile.scopes[scope.key];
  const settings = saved ?? emptyScope();
  const priority = priorityOf(scope, settings);
  const maxBudget = maximumBudget(scope, profile);
  const budget = Math.min(settings.budget, maxBudget);
  const plan = settings.plan;
  const builds = buildsFor(state.region, state.cls);
  const preset = activeBuild(boards, profile, builds);

  const [mode, setMode] = useState<GlyphMark>('require');
  const [running, setRunning] = useState(false);
  const [changes, setChanges] = useState<Changes | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  // changed marks or settings make the shown changes stale
  useEffect(() => setChanges(null), [profile.marks, saved, state.cls, state.region]);

  /** Changes the current scope's settings; any change drops the old plan. */
  const setSettings = (fn: (s: ScopeSettings) => ScopeSettings) =>
    setProfile((p) => ({ ...p, scopes: { ...p.scopes, [scope.key]: { ...fn(p.scopes[scope.key] ?? emptyScope()), plan: null } } }));

  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    setRunning(false);
  };
  /** Runs one search in a worker; the callback only gets a finished path. */
  const search = (input: SolveInput, done: (plan: Plan) => void) => {
    stop();
    const w = new Worker(new URL('./solverWorker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    setRunning(true);
    w.onmessage = (e: MessageEvent<Plan>) => {
      stop();
      if (e.data.status === 'ok') done(e.data);
      else setMessage(STATUS_TEXT[e.data.status]);
    };
    w.onerror = () => {
      stop();
      setMessage('Obliczenia przerwane błędem.');
    };
    w.postMessage(input);
  };

  const optimize = () => {
    if (budget <= 0) {
      setMessage('Najpierw podaj wolne punkty po lewej: liczbę przed „/” przy krysztale na górze planszy w grze.');
      return;
    }
    setMessage('Liczę najlepszą ścieżkę…');
    const key = scope.key;
    search(solveInput(scope, settings, profile), (result) => {
      setMessage(result.steps.length === 0 ? 'Przy tych ustawieniach nic nie warto odblokować (zaznacz statystyki albo zwiększ budżet).' : `Ścieżka gotowa: ${result.steps.length} glifów za ${result.cost} P.`);
      setProfile((p) => ({ ...p, scopes: { ...p.scopes, [key]: { ...(p.scopes[key] ?? emptyScope()), plan: result } } }));
    });
  };

  const owned = board.nodes.filter((n) => markOf(profile, n.id) === 'owned').map((n) => n.id);
  /** Compares the unlocked glyphs with the best build for the same points. */
  const compare = () => {
    setMessage('Liczę, co zmienić…');
    search(rebuildInput(scope, settings, profile), (ideal) => {
      const best = stepsOn(ideal, board);
      const diff = boardChanges(owned, best);
      if (diff.remove.length === 0 && diff.add.length === 0) {
        setMessage('Ta plansza jest już ułożona najlepiej dla tych ustawień. Nic nie trzeba zmieniać.');
        return;
      }
      setMessage(`Zmiany na ${boardName(board)}: zdejmij ${diff.remove.length} (czerwone ✕), odblokuj ${diff.add.length} (złote numery).`);
      setChanges({ board: board.id, remove: diff.remove, add: best.filter((id) => !owned.includes(id)) });
    });
  };

  const shown = changes?.board === board.id ? changes : null;
  const steps = shown ? shown.add : stepsOn(plan, board);
  const stepIndex = new Map(steps.map((id, i) => [id, i]));
  const remove = new Set(shown?.remove);
  const bonuses = planBonuses(scope, plan, priority);
  const glyphs = board.nodes.filter((n) => !n.start).length;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[290px_minmax(0,1fr)_300px] gap-2 p-2">
      <aside className="flex min-h-0 flex-col overflow-y-auto rounded-[10px] bg-panel ring-1 ring-line" aria-label="Punkty i statystyki">
        {mine}
        <Section title="Wolne punkty" aside={<span className="text-[11px] text-ink-dim">maks. {maxBudget} P</span>}>
          <BudgetInput value={budget} max={maxBudget} label="Wolne punkty" onChange={(v) => setSettings((s) => ({ ...s, budget: v }))} />
          <p className="m-0 text-[11px] leading-snug text-ink-dim">Wpisz liczbę sprzed „/” przy krysztale u góry okna Daevanion w grze. Odblokowane już glify oznacz jako posiadane.</p>
          {sharesPool(boards, board) && (
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Zakres liczenia">
              <button type="button" className={seg(scope.boards.length > 1)} aria-pressed={scope.boards.length > 1} onClick={() => setProfile((p) => ({ ...p, single: p.single.filter((c) => c !== board.currency) }))}>
                Wspólne punkty ({boards.filter((b) => b.currency === board.currency).length})
              </button>
              <button type="button" className={seg(scope.boards.length === 1)} aria-pressed={scope.boards.length === 1} onClick={() => setProfile((p) => ({ ...p, single: [...new Set([...p.single, board.currency])] }))}>
                Tylko ta plansza
              </button>
            </div>
          )}
        </Section>
        <Section title="Ustaw statystyki pod">
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Statystyki pod tryb gry">
            {builds.map((b) => (
              <button
                key={b.kind}
                type="button"
                className={seg(preset === b.kind)}
                aria-pressed={preset === b.kind}
                onClick={() => {
                  setProfile((p) => applyBuild(boards, p, b));
                  setMessage(`Statystyki na wszystkich planszach ustawione pod ${BUILD_KIND_LABELS[b.kind]}. Kliknij „Optymalizuj”, żeby policzyć ścieżkę.`);
                }}
              >
                {BUILD_KIND_LABELS[b.kind]}
              </button>
            ))}
          </div>
        </Section>
        <StatsSection scope={scope} settings={settings} priority={priority} counts={statCounts(scope)} region={state.region} setSettings={setSettings} />
      </aside>

      <main className="flex min-h-0 flex-col rounded-[10px] bg-panel ring-1 ring-line">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
          <h1 className="m-0 text-[14px] font-bold">{boardName(board)}</h1>
          <span className="text-[12px] text-ink-dim">poz. {board.level}</span>
          <div role="group" aria-label="Tryb klikania" className="ml-auto flex gap-1.5">
            {GLYPH_MARKS.map((m) => (
              <button key={m} type="button" className={seg(mode === m)} aria-pressed={mode === m} title={MARK_INFO[m].hint} onClick={() => setMode(m)}>
                <span aria-hidden="true" style={{ color: MARK_INFO[m].color }}>
                  {MARK_INFO[m].badge}
                </span>{' '}
                {MARK_INFO[m].label}
              </button>
            ))}
            <button
              type="button"
              className={btn}
              title="Czyści oznaczenia na tej planszy i ustawienia liczenia"
              onClick={() =>
                setProfile((p) => {
                  const ids = new Set(scope.boards.flatMap((b) => b.nodes.map((n) => String(n.id))));
                  const marks = Object.fromEntries(Object.entries(p.marks).filter(([id]) => !ids.has(id)));
                  return { ...p, marks, scopes: { ...p.scopes, [scope.key]: { ...emptyScope(), budget: settings.budget } } };
                })
              }
            >
              Wyczyść
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 p-3">
          <BoardGrid
            board={board}
            region={state.region}
            icons={icons}
            onHover={setHover}
            onPick={(id) => setProfile((p) => applyMark(p, [id], mode))}
            look={(n) => {
              const mark = markOf(profile, n.id);
              const excluded = excludedByStat(n, settings, profile);
              return {
                mark,
                step: stepIndex.get(n.id),
                remove: remove.has(n.id),
                dim: excluded || mark === 'avoid',
                ...(excluded ? { note: 'Pomijany (odznaczona statystyka).' } : {}),
              };
            }}
          />
        </div>
        <div className="flex min-h-9 items-center gap-3 border-t border-line px-3 py-2 text-[12px] text-ink-dim">
          <span className="min-w-0 flex-1 truncate">
            {hover ?? (
              <>
                Ścieżka na tej planszy: <b className="text-ink">{steps.length}</b> / {glyphs} glifów
              </>
            )}
          </span>
          <span className="shrink-0">
            <b className="text-ink">{plan?.cost ?? 0}</b> / {budget} P
          </span>
        </div>
      </main>

      <aside className="flex min-h-0 flex-col rounded-[10px] bg-panel ring-1 ring-line" aria-label="Wynik">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Section title="Wynik">
            <p className="m-0 text-[12px] leading-snug" role="status" aria-live="polite">
              {message ?? (plan ? `Zapisana ścieżka: ${plan.steps.length} glifów za ${plan.cost} P.` : 'Brak policzonej ścieżki.')}
            </p>
            {bonuses.length > 0 && !shown && (
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[12px]">
                {bonuses.map((b) => (
                  <li key={b.key} className="flex gap-2">
                    <span className="min-w-0 flex-1 truncate text-ink-dim">{effectName(b.effect, state.region)}</span>
                    <span className="num font-semibold text-good">{b.effect.skill > 0 ? `+${b.effect.value} poz.` : formatEffectValue(b.effect)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          {!plan && !shown && (
            <Section title="Jak zacząć">
              <ol className="m-0 flex list-decimal flex-col gap-1 pl-4 text-[12px] leading-snug text-ink-dim">
                <li>Podaj wolne punkty i wczytaj swoją tablicę albo sam oznacz glify, które już masz (Posiadane).</li>
                <li>Odznacz zbędne statystyki i ustaw priorytety, a w razie potrzeby wymagane glify.</li>
                <li>Kliknij „Optymalizuj”. Numery na planszy to kolejność odblokowywania.</li>
              </ol>
            </Section>
          )}
        </div>
        <div className="flex flex-col gap-2 border-t border-line p-3">
          {owned.length > 0 && (
            <button type="button" className={btn} disabled={running} title="Porównuje posiadane glify z najlepszą ścieżką za te same punkty" onClick={compare}>
              Pokaż, co zmienić
            </button>
          )}
          {running ? (
            <button
              type="button"
              className={`${btn} py-2.5`}
              onClick={() => {
                stop();
                setMessage('Przerwano.');
              }}
            >
              Przerwij liczenie
            </button>
          ) : (
            <button type="button" className="rounded-[8px] bg-warm px-3 py-2.5 text-[13px] font-bold text-panel-head hover:brightness-110" onClick={optimize}>
              Optymalizuj
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
