import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CLASS_NAMES, iconUrl, type ClassName } from '@shared/types';
import { boardName, boardsFor, effectName, formatEffectValue, statName, type DaevanionBoard } from '@shared/daevanion/boards';
import { decodeBuild, encodeBuild } from '@shared/daevanion/codec';
import type { DaevanionGuide, GuideView, ScanResult } from '@shared/daevanion/guide';
import { boardChanges } from '@shared/daevanion/scan';
import type { Plan as SolverPlan, SolveInput } from '@shared/daevanion/solver';
import {
  applyMark,
  emptyProfile,
  emptyScope,
  excludedByStat,
  guideMarks,
  markOf,
  maximumBudget,
  optimizerStateSchema,
  planBonuses,
  priorityOf,
  profileKey,
  rebuildInput,
  scopeOf,
  selectedBoard,
  sharesPool,
  skillOf,
  solveInput,
  statCounts,
  withScannedOwned,
  stepsOn,
  type DaevanionProfile,
  type GlyphMark,
  type GuideStyle,
  type OptimizerState,
  type ScopeSettings,
} from '@shared/daevanion/planner';
import type { Plan, PlanStatus } from '@shared/daevanion/solver';
import { activeBuild, applyBuild, BUILD_KIND_LABELS, buildsFor, type ClassBuild } from '@shared/daevanion/presets';
import { CLASS_LABELS } from './classLabels';
import { GUIDE_STYLE_INFO, GuideMarks } from './GuideMarks';

const STORAGE_KEY = 'aion-assist.daevanion.v1';

function loadState(): OptimizerState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = optimizerStateSchema.safeParse(raw ? JSON.parse(raw) : {});
    if (parsed.success) return parsed.data;
  } catch {
    // unreadable saved state: start fresh
  }
  return optimizerStateSchema.parse({});
}

const STATUS_TEXT: Record<Exclude<PlanStatus, 'ok'>, string> = {
  conflict: 'Sprzeczne oznaczenia: ten sam glif jest wymagany i unikany albo posiadane glify nie łączą się ze startem.',
  unreachable: 'Nie da się dojść do wymaganych glifów (odcinają je glify unikane lub wyłączone statystyki) albo plansza ma za mało glifów danej statystyki.',
  budget: 'Za mało punktów na wymagane glify. Zwiększ budżet albo zdejmij część wymagań.',
  limit: 'Za dużo możliwości, żeby policzyć dokładnie. Oznacz część glifów albo wyłącz statystyki, które cię nie interesują.',
};

const GRADE_COLOR: Record<string, string> = {
  Start: 'oklch(0.8 0.12 188)',
  Common: 'oklch(0.62 0.02 240)',
  Rare: 'oklch(0.68 0.13 245)',
  Legend: 'oklch(0.78 0.14 70)',
  Unique: 'oklch(0.66 0.17 310)',
  Epic: 'oklch(0.66 0.17 310)',
};

const MARK_INFO: Record<GlyphMark, { label: string; hint: string; badge: string; color: string }> = {
  require: { label: 'Wymagaj', hint: 'Glif musi być na ścieżce.', badge: '!', color: 'var(--color-warm)' },
  avoid: { label: 'Unikaj', hint: 'Ścieżka omija ten glif.', badge: '×', color: 'var(--color-bad)' },
  owned: { label: 'Posiadane', hint: 'Glif już odblokowany w grze: nic nie kosztuje.', badge: '✓', color: 'var(--color-good)' },
};

const abbreviation = (name: string): string => {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean);
  if (words.length === 1) return (words[0] ?? '?').slice(0, 3);
  return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
};

const btn = 'rounded-[6px] bg-row px-2.5 py-1.5 text-[12px] font-semibold text-ink ring-1 ring-line hover:bg-line disabled:opacity-50';
const seg = (on: boolean): string => `rounded-[6px] px-2.5 py-1.5 text-[12px] font-semibold ring-1 ${on ? 'bg-accent/20 text-accent ring-accent/60' : 'bg-row text-ink-dim ring-line hover:text-ink'}`;

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-b border-line px-3 py-3 last:border-b-0">
      <div className="flex items-center gap-2">
        <h2 className="m-0 text-[13px] font-bold">{title}</h2>
        <div className="ml-auto">{aside}</div>
      </div>
      {children}
    </section>
  );
}

/** Ready-made class builds: one click sets the stat priorities of every board (not the path, not the budget). */
function BuildSection({ builds, active, onApply }: { builds: ClassBuild[]; active: ClassBuild['kind'] | null; onApply: (build: ClassBuild) => void }) {
  const uncertain = builds.some((b) => b.uncertain);
  const sources = [...new Set(builds.flatMap((b) => b.sources))];
  return (
    <Section title="Gotowy build">
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Gotowy build">
        {builds.map((b) => (
          <button key={b.kind} type="button" className={seg(active === b.kind)} aria-pressed={active === b.kind} onClick={() => onApply(b)}>
            {BUILD_KIND_LABELS[b.kind]}
          </button>
        ))}
      </div>
      <p className="m-0 text-[11px] leading-snug text-ink-dim">
        Ustawia kolejność umiejętności i statystyk na wszystkich planszach według poradników społeczności. Ścieżkę liczy optymalizator pod twoje punkty i posiadane glify.
        {uncertain && ' Dla tej klasy źródeł jest mało — traktuj build jako punkt wyjścia.'}
      </p>
      <details className="text-[11px] text-ink-dim">
        <summary className="cursor-pointer">Źródła</summary>
        <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
          {sources.map((u) => (
            <li key={u} className="truncate" title={u}>
              {new URL(u).hostname.replace(/^www\./, '')}
            </li>
          ))}
        </ul>
      </details>
    </Section>
  );
}

/** The Daevanion optimizer window: boards, glyph marks, stat choices, the computed path, presets and the in-game guide. */
export function DaevanionApp() {
  const [state, setState] = useState<OptimizerState>(loadState);
  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);
  // first start: the recognised character's class
  useEffect(() => {
    if (window.localStorage.getItem(STORAGE_KEY + '.seen')) return;
    window.localStorage.setItem(STORAGE_KEY + '.seen', '1');
    void window.daevanion.context().then(({ cls }) => cls && setState((s) => ({ ...s, cls })));
  }, []);
  useEffect(() => {
    document.title = 'Optymalizator Daevanion — Aion Assist';
  }, []);

  const boards = useMemo(() => boardsFor(state.region, state.cls), [state.region, state.cls]);
  const key = profileKey(state.region, state.cls);
  const profile = state.profiles[key] ?? emptyProfile();
  const board = selectedBoard(boards, profile) ?? boards[0];
  if (!board) throw new Error('no Daevanion boards');
  const scope = scopeOf(boards, board, profile);
  const settings = profile.scopes[scope.key] ?? emptyScope();
  const priority = priorityOf(scope, settings);
  const maxBudget = maximumBudget(scope, profile);
  const plan = settings.plan;

  const setProfile = useCallback(
    (fn: (p: DaevanionProfile) => DaevanionProfile) => setState((s) => ({ ...s, profiles: { ...s.profiles, [key]: fn(s.profiles[key] ?? emptyProfile()) } })),
    [key],
  );
  /** Changes the current scope's settings; any change but a new plan drops the old plan. */
  const setSettings = (fn: (s: ScopeSettings) => ScopeSettings, keepPlan = false) =>
    setProfile((p) => {
      const cur = p.scopes[scope.key] ?? emptyScope();
      const next = fn(cur);
      return { ...p, scopes: { ...p.scopes, [scope.key]: keepPlan ? next : { ...next, plan: null } } };
    });

  const [mode, setMode] = useState<GlyphMark>('require');
  const [message, setMessage] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [preview, setPreview] = useState(false);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);

  // skill icons from the game data
  const [icons, setIcons] = useState<Map<number, string | null>>(new Map());
  useEffect(() => {
    void window.overlay.gameCatalog().then((c) => setIcons(new Map(c.skills.map((s) => [s.skill, s.icon]))));
  }, []);

  // the guide shown in game (the overlay can step and nudge it: keep its placement)
  const [view, setView] = useState<GuideView>({ guide: null, area: null });
  useEffect(() => window.daevanion.onGuide(setView), []);
  const shown = view.guide;
  useEffect(() => {
    if (!shown) return;
    const p = shown.placement;
    setState((s) => (s.placement.x === p.x && s.placement.y === p.y && s.placement.zoom === p.zoom ? s : { ...s, placement: p }));
  }, [shown]);

  const buildGuide = (target: DaevanionBoard, withPlan: Plan | null, style: GuideStyle): DaevanionGuide => {
    const marks = guideMarks(target, scope, settings, profile, withPlan);
    const steps = stepsOn(withPlan, target);
    const sameRoute = shown && shown.title === boardName(target) && shown.steps.join() === steps.join();
    const start = target.nodes.find((n) => n.start);
    return {
      title: boardName(target),
      cells: target.nodes.filter((n) => !n.start).map((n) => [n.id, n.row, n.col] as [number, number, number]),
      steps,
      ...marks,
      remove: [],
      start: start ? [start.row, start.col] : null,
      style,
      cursor: sameRoute ? shown.cursor : 0,
      placement: state.placement,
    };
  };
  // keep a shown guide in step with the selected board, plan and style
  const guideKey = `${board.id}|${plan?.steps.join() ?? ''}|${state.guideStyle}|${scope.boards.some((b) => b.id === board.id)}`;
  const lastGuideKey = useRef(guideKey);
  useEffect(() => {
    if (lastGuideKey.current === guideKey) return;
    lastGuideKey.current = guideKey;
    if (shown) window.daevanion.setGuide(plan ? buildGuide(board, plan, state.guideStyle) : null);
  }, [guideKey]);

  const optimize = (show: boolean) => {
    if (Math.min(settings.budget, maxBudget) <= 0) {
      setMessage('Najpierw podaj wolne punkty po lewej: liczbę przed „/” przy krysztale na górze planszy w grze.');
      return;
    }
    worker.current?.terminate();
    const w = new Worker(new URL('./solverWorker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    setRunning(true);
    setMessage('Liczę najlepszą ścieżkę…');
    const scopeKey = scope.key;
    w.onmessage = (e: MessageEvent<Plan>) => {
      w.terminate();
      worker.current = null;
      setRunning(false);
      const result = e.data;
      if (result.status !== 'ok') {
        setMessage(STATUS_TEXT[result.status]);
        return;
      }
      setMessage(result.steps.length === 0 ? 'Przy tych ustawieniach nic nie warto odblokować (zaznacz statystyki albo zwiększ budżet).' : `Ścieżka gotowa: ${result.steps.length} glifów za ${result.cost} P.`);
      setProfile((p) => ({ ...p, scopes: { ...p.scopes, [scopeKey]: { ...(p.scopes[scopeKey] ?? emptyScope()), plan: result } } }));
      if (show && result.steps.length > 0) {
        lastGuideKey.current = `${board.id}|${result.steps.join()}|${state.guideStyle}|true`;
        window.daevanion.setGuide(buildGuide(board, result, state.guideStyle));
      }
    };
    w.onerror = () => {
      w.terminate();
      worker.current = null;
      setRunning(false);
      setMessage('Obliczenia przerwane błędem.');
    };
    w.postMessage(solveInput(scope, settings, profile));
  };
  /** Runs one search in a worker and calls back with its plan (null when it failed). */
  const solveInWorker = (input: SolveInput, done: (plan: SolverPlan | null) => void) => {
    worker.current?.terminate();
    const w = new Worker(new URL('./solverWorker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    setRunning(true);
    w.onmessage = (e: MessageEvent<SolverPlan>) => {
      w.terminate();
      worker.current = null;
      setRunning(false);
      done(e.data);
    };
    w.onerror = () => {
      w.terminate();
      worker.current = null;
      setRunning(false);
      done(null);
    };
    w.postMessage(input);
  };

  /** What to change on one board: the unlocked glyphs against the best build for the same points, drawn in game. */
  const showChanges = (target: DaevanionBoard, withOwned: DaevanionProfile, placement?: DaevanionGuide['placement']) => {
    const targetScope = scopeOf(boards, target, withOwned);
    const targetSettings = withOwned.scopes[targetScope.key] ?? emptyScope();
    const owned = target.nodes.filter((n) => markOf(withOwned, n.id) === 'owned').map((n) => n.id);
    setMessage('Liczę, co zmienić…');
    solveInWorker(rebuildInput(targetScope, targetSettings, withOwned), (ideal) => {
      if (!ideal) {
        setMessage('Obliczenia przerwane błędem.');
        return;
      }
      if (ideal.status !== 'ok') {
        setMessage(STATUS_TEXT[ideal.status]);
        return;
      }
      const best = stepsOn(ideal, target);
      const diff = boardChanges(owned, best);
      if (diff.remove.length === 0 && diff.add.length === 0) {
        setMessage('Ta plansza jest już ułożona najlepiej dla tych ustawień. Nic nie trzeba zmieniać.');
        return;
      }
      setMessage(`Zmiany na ${boardName(target)}: zdejmij ${diff.remove.length} (czerwone ✕), odblokuj ${diff.add.length} (złote). Przewodnik pokazuje je w grze.`);
      const adds = best.filter((id) => !owned.includes(id));
      const guide = buildGuide(target, null, state.guideStyle === 'steps' ? 'steps' : 'numbers');
      window.daevanion.setGuide({ ...guide, steps: adds, owned: diff.keep, remove: diff.remove, cursor: 0, placement: placement ?? guide.placement });
    });
  };

  // a reading of the game screen: mark what is unlocked, then show what to change
  const onScanned = (r: ScanResult) => {
    if (r.error) {
      setMessage(r.error);
      return;
    }
    if (!r.sure) {
      setMessage('Na zrzucie nie widać odblokowanych glifów. Otwórz tę planszę w grze, dopasuj przewodnik do glifów i spróbuj jeszcze raz.');
      return;
    }
    const target = boards.find((b) => boardName(b) === r.title) ?? board;
    const next = withScannedOwned(profile, target, r.owned);
    setProfile(() => next);
    showChanges(target, next, r.placement ?? undefined);
  };
  const scannedRef = useRef(onScanned);
  scannedRef.current = onScanned;
  useEffect(() => window.daevanion.onScanned((r) => scannedRef.current(r)), []);

  const cancel = () => {
    worker.current?.terminate();
    worker.current = null;
    setRunning(false);
    setMessage('Przerwano.');
  };

  const steps = stepsOn(plan, board);
  const stepIndex = new Map(steps.map((id, i) => [id, i]));
  const glyphs = board.nodes.filter((n) => !n.start);
  const counts = statCounts(scope);
  const bonuses = planBonuses(scope, plan, priority);

  return (
    <div className="flex h-full flex-col bg-panel-head text-ink">
      <Header state={state} setState={setState} profile={profile} onMessage={setMessage} />
      <BoardTabs boards={boards} board={board} region={state.region} profile={profile} onPick={(id) => setProfile((p) => ({ ...p, board: id }))} />
      <div className="grid min-h-0 flex-1 grid-cols-[290px_minmax(0,1fr)_300px] gap-2 p-2">
        {/* left: budget and stats */}
        <aside className="flex min-h-0 flex-col overflow-y-auto rounded-[10px] bg-panel ring-1 ring-line" aria-label="Punkty i statystyki">
          <Section title="Punkty do wydania" aside={<span className="text-[11px] text-ink-dim">maks. {maxBudget} P</span>}>
            <BudgetInput value={Math.min(settings.budget, maxBudget)} max={maxBudget} onChange={(v) => setSettings((s) => ({ ...s, budget: v }))} />
            <p className="m-0 text-[11px] leading-snug text-ink-dim">Wpisz liczbę sprzed „/” przy krysztale u góry okna Daevanion w grze (wolne punkty). Odblokowane już glify oznacz jako posiadane.</p>
            {sharesPool(boards, board) && (
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Zakres liczenia">
                <button type="button" className={seg(scope.boards.length > 1)} aria-pressed={scope.boards.length > 1} onClick={() => setProfile((p) => ({ ...p, single: p.single.filter((c) => c !== board.currency) }))}>
                  Plansze na ten kryształ ({boards.filter((b) => b.currency === board.currency).length})
                </button>
                <button type="button" className={seg(scope.boards.length === 1)} aria-pressed={scope.boards.length === 1} onClick={() => setProfile((p) => ({ ...p, single: [...new Set([...p.single, board.currency])] }))}>
                  Tylko ta plansza
                </button>
              </div>
            )}
          </Section>
          <BuildSection
            builds={buildsFor(state.region, state.cls)}
            active={activeBuild(boards, profile, buildsFor(state.region, state.cls))}
            onApply={(b) => {
              setProfile((p) => applyBuild(boards, p, b));
              setMessage(`Ustawiono build ${BUILD_KIND_LABELS[b.kind]} dla klasy ${CLASS_LABELS[state.cls]} na wszystkich planszach. Posiadane glify i budżet bez zmian — kliknij „Optymalizuj i pokaż w grze”, żeby wyznaczyć ścieżkę.`);
            }}
          />
          <StatsSection scope={scope} settings={settings} priority={priority} counts={counts} region={state.region} setSettings={setSettings} />
        </aside>

        {/* centre: the board */}
        <main className="flex min-h-0 flex-col rounded-[10px] bg-panel ring-1 ring-line">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
            <h1 className="m-0 text-[14px] font-bold">{boardName(board)}</h1>
            <span className="text-[12px] text-ink-dim">poz. {board.level}</span>
            <div role="group" aria-label="Tryb klikania" className="ml-auto flex gap-1.5">
              {(Object.keys(MARK_INFO) as GlyphMark[]).map((m) => (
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
          <div className="relative grid min-h-0 flex-1 place-items-center overflow-auto p-3">
            <BoardGrid
              board={board}
              profile={profile}
              settings={settings}
              stepIndex={stepIndex}
              icons={icons}
              region={state.region}
              preview={preview && plan ? buildGuide(board, plan, state.guideStyle) : null}
              onMark={(id) => setProfile((p) => applyMark(p, [id], mode))}
            />
          </div>
          <div className="flex items-center gap-3 border-t border-line px-3 py-2 text-[12px] text-ink-dim">
            <span>
              Proponowana ścieżka: <b className="text-ink">{steps.length}</b> / {glyphs.length}
            </span>
            <span className="ml-auto">
              <b className="text-ink">{plan?.cost ?? 0}</b> / {Math.min(settings.budget, maxBudget)} P
            </span>
          </div>
        </main>

        {/* right: how-to, result, guide */}
        <aside className="flex min-h-0 flex-col overflow-y-auto rounded-[10px] bg-panel ring-1 ring-line" aria-label="Wynik i przewodnik">
          <Section title="Jak zacząć">
            <ol className="m-0 flex list-decimal flex-col gap-1 pl-4 text-[12px] leading-snug text-ink-dim">
              <li>Wybierz klasę i region. Plansze na ten sam kryształ dzielą punkty, więc liczą się razem.</li>
              <li>Podaj wolne punkty i oznacz glify, które już masz (Posiadane).</li>
              <li>Odznacz zbędne statystyki, ustaw priorytety, a w razie potrzeby wymagane glify.</li>
              <li>Kliknij „Optymalizuj i pokaż w grze”, otwórz tę samą planszę w grze i dopasuj przewodnik strzałkami.</li>
            </ol>
          </Section>
          <Section title="Wynik">
            <p className="m-0 text-[12px] leading-snug" role="status" aria-live="polite">
              {message ?? (plan ? `Zapisana ścieżka: ${plan.steps.length} glifów za ${plan.cost} P.` : 'Brak policzonej ścieżki.')}
            </p>
            {bonuses.length > 0 && (
              <ul className="m-0 flex max-h-44 list-none flex-col gap-0.5 overflow-y-auto p-0 text-[12px]">
                {bonuses.map((b) => (
                  <li key={b.key} className="flex gap-2">
                    <span className="min-w-0 flex-1 truncate text-ink-dim">{effectName(b.effect, state.region)}</span>
                    <span className="num font-semibold text-good">{b.effect.skill > 0 ? `+${b.effect.value} poz.` : formatEffectValue(b.effect)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Wygląd przewodnika">
            <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Styl przewodnika">
              {GUIDE_STYLE_INFO.map((g) => (
                <button key={g.style} type="button" role="radio" aria-checked={state.guideStyle === g.style} title={`${g.name}: ${g.hint}`} className={seg(state.guideStyle === g.style)} onClick={() => setState((s) => ({ ...s, guideStyle: g.style }))}>
                  {g.letter}
                </button>
              ))}
            </div>
            <p className="m-0 text-[11px] leading-snug text-ink-dim">
              <b className="text-ink">{GUIDE_STYLE_INFO.find((g) => g.style === state.guideStyle)?.name}</b>: {GUIDE_STYLE_INFO.find((g) => g.style === state.guideStyle)?.hint} Przewodnik
              rysuje się na ekranie gry, gdy gra jest na wierzchu; przyciski obok niego przesuwają go i przełączają kroki.
            </p>
          </Section>
          <div className="mt-auto flex flex-col gap-2 p-3">
            <button type="button" className={btn} aria-pressed={preview} disabled={!plan || plan.steps.length === 0} onClick={() => setPreview((v) => !v)}>
              {preview ? 'Zamknij podgląd' : 'Podgląd przewodnika'}
            </button>
            {shown && (
              <button type="button" className={btn} onClick={() => window.daevanion.setGuide(null)}>
                Ukryj przewodnik w grze
              </button>
            )}
            <button
              type="button"
              className={btn}
              disabled={running}
              title="Otwórz tę planszę w grze i dopasuj do niej przewodnik. Aplikacja zrobi zrzut ekranu, rozpozna odblokowane glify i pokaże, co zdjąć, a co dodać."
              onClick={() => {
                if (shown && shown.title === boardName(board)) {
                  window.daevanion.scan();
                  return;
                }
                // no guide yet: show the board's glyphs so it can be lined up first
                window.daevanion.setGuide(buildGuide(board, plan, state.guideStyle));
                setMessage(`Przewodnik planszy ${boardName(board)} jest w grze (białe narożniki na wszystkich glifach). Otwórz tę planszę w grze, dopasuj narożniki strzałkami i kliknij „Odczytaj planszę” przy przewodniku albo tutaj jeszcze raz.`);
              }}
            >
              {shown && shown.title === boardName(board) ? 'Odczytaj planszę z gry i pokaż zmiany' : 'Dopasuj przewodnik i odczytaj planszę'}
            </button>
            {!plan && <p className="m-0 text-[11px] leading-snug text-ink-dim">Podgląd pojawi się po policzeniu ścieżki. Odczyt planszy działa bez niej.</p>}
            {shown && (
              <button type="button" className={btn} disabled={running} onClick={() => showChanges(board, profile)}>
                Pokaż zmiany dla zaznaczonych ✓
              </button>
            )}
            {running ? (
              <button type="button" className={`${btn} py-2.5`} onClick={cancel}>
                Przerwij liczenie
              </button>
            ) : (
              <button type="button" className="rounded-[8px] bg-warm px-3 py-2.5 text-[13px] font-bold text-panel-head hover:brightness-110" onClick={() => optimize(true)}>
                Optymalizuj i pokaż w grze
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function Header({
  state,
  setState,
  profile,
  onMessage,
}: {
  state: OptimizerState;
  setState: (fn: (s: OptimizerState) => OptimizerState) => void;
  profile: DaevanionProfile;
  onMessage: (m: string) => void;
}) {
  const [panel, setPanel] = useState<'presets' | 'share' | 'import' | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const toggle = (p: typeof panel) => setPanel((cur) => (cur === p ? null : p));
  const current = () => encodeBuild({ region: state.region, cls: state.cls, profile });
  const apply = async (text: string): Promise<boolean> => {
    const build = await decodeBuild(text);
    if (!build) return false;
    setState((s) => ({ ...s, region: build.region, cls: build.cls, profiles: { ...s.profiles, [profileKey(build.region, build.cls)]: build.profile } }));
    return true;
  };
  return (
    <header className="relative flex flex-wrap items-center gap-2 border-b border-line bg-panel-head px-3 py-2">
      <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
        <path d="M3 3h3v3H3zM10 3h3v3h-3zM3 10h3v3H3zM10 10h3v3h-3zM6 4.5h4M4.5 6v4M11.5 6v4M6 11.5h4" fill="none" stroke="var(--color-accent)" strokeWidth="1.5" />
      </svg>
      <span className="text-[15px] font-bold">Optymalizator Daevanion</span>
      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <button type="button" className={seg(panel === 'presets')} aria-expanded={panel === 'presets'} onClick={() => toggle('presets')}>
          Presety
        </button>
        <button
          type="button"
          className={seg(panel === 'share')}
          aria-expanded={panel === 'share'}
          onClick={() => {
            toggle('share');
            void current().then((c) => {
              setCode(c);
              void navigator.clipboard.writeText(c).then(
                () => onMessage('Kod buildu skopiowany do schowka.'),
                () => onMessage('Skopiuj kod z pola „Udostępnij”.'),
              );
            });
          }}
        >
          Udostępnij
        </button>
        <button type="button" className={seg(panel === 'import')} aria-expanded={panel === 'import'} onClick={() => toggle('import')}>
          Importuj
        </button>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
        <div role="group" aria-label="Region" className="flex gap-1">
          {(['kr', 'global'] as const).map((r) => (
            <button key={r} type="button" className={seg(state.region === r)} aria-pressed={state.region === r} onClick={() => setState((s) => ({ ...s, region: r }))}>
              {r === 'kr' ? 'KR / TW' : 'Global'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-[12px] text-ink-dim">
          Klasa
          <select value={state.cls} onChange={(e) => setState((s) => ({ ...s, cls: e.target.value as ClassName }))} className="rounded-[6px] border border-line bg-row px-2 py-1.5 text-[12px] text-ink">
            {CLASS_NAMES.map((c) => (
              <option key={c} value={c}>
                {CLASS_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {panel && (
        <div className="absolute right-3 top-full z-20 mt-1 flex w-[420px] flex-col gap-2 rounded-[10px] bg-panel-head p-3 shadow-[0_10px_28px_oklch(0.1_0.02_255/0.6)] ring-1 ring-line">
          {panel === 'presets' && (
            <>
              <form
                className="flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = name.trim().slice(0, 40);
                  if (!n) return;
                  void current().then((c) => {
                    setState((s) => ({ ...s, presets: [{ name: n, code: c, savedAt: Date.now() }, ...s.presets.filter((p) => p.name !== n)].slice(0, 50) }));
                    setName('');
                    onMessage(`Zapisano preset „${n}”.`);
                  });
                }}
              >
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Nazwa presetu" aria-label="Nazwa presetu" className="min-w-0 flex-1 rounded-[6px] border border-line bg-row px-2 py-1.5 text-[12px] text-ink" />
                <button type="submit" className={btn}>
                  Zapisz obecny
                </button>
              </form>
              {state.presets.length === 0 ? (
                <p className="m-0 text-[12px] text-ink-dim">Brak zapisanych presetów.</p>
              ) : (
                <ul className="m-0 flex max-h-64 list-none flex-col gap-1 overflow-y-auto p-0">
                  {state.presets.map((p) => (
                    <li key={p.name} className="flex items-center gap-1.5 rounded-[6px] bg-row px-2 py-1 text-[12px]">
                      <span className="min-w-0 flex-1 truncate">{p.name}</span>
                      <button
                        type="button"
                        className={btn}
                        onClick={() => void apply(p.code).then((ok) => onMessage(ok ? `Wczytano preset „${p.name}”.` : 'Ten preset jest uszkodzony.'))}
                      >
                        Wczytaj
                      </button>
                      <button type="button" className={`${btn} text-bad`} aria-label={`Usuń preset ${p.name}`} onClick={() => setState((s) => ({ ...s, presets: s.presets.filter((x) => x.name !== p.name) }))}>
                        Usuń
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {panel === 'share' && (
            <>
              <p className="m-0 text-[12px] text-ink-dim">Kod całego buildu tej klasy (oznaczenia, budżety, statystyki, ścieżki). Wklej go w „Importuj”.</p>
              <textarea readOnly value={code} rows={4} aria-label="Kod buildu" className="w-full resize-none rounded-[6px] border border-line bg-row p-2 font-mono text-[11px] text-ink" onFocus={(e) => e.currentTarget.select()} />
            </>
          )}
          {panel === 'import' && (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void apply(code).then((ok) => {
                  onMessage(ok ? 'Build zaimportowany.' : 'To nie jest poprawny kod buildu Daevanion.');
                  if (ok) setPanel(null);
                });
              }}
            >
              <textarea value={code} onChange={(e) => setCode(e.target.value)} rows={4} maxLength={20000} placeholder="DAEV1.…" aria-label="Kod buildu do importu" className="w-full resize-none rounded-[6px] border border-line bg-row p-2 font-mono text-[11px] text-ink" />
              <button type="submit" className={btn}>
                Importuj build
              </button>
            </form>
          )}
        </div>
      )}
    </header>
  );
}

function BoardTabs({ boards, board, region, profile, onPick }: { boards: DaevanionBoard[]; board: DaevanionBoard; region: string; profile: DaevanionProfile; onPick: (id: number) => void }) {
  return (
    <nav aria-label="Plansze" className="flex gap-1.5 overflow-x-auto border-b border-line px-2 py-2">
      {boards.map((b) => {
        const on = b.id === board.id;
        const planned = Object.values(profile.scopes).some((s) => s.plan?.steps.some((id) => Math.floor(id / 10000) === b.id));
        return (
          <button
            key={`${region}${b.id}`}
            type="button"
            aria-current={on ? 'page' : undefined}
            onClick={() => onPick(b.id)}
            className={`flex min-w-[120px] flex-1 flex-col items-start rounded-[8px] px-3 py-1.5 text-left ring-1 ${on ? 'bg-accent/15 ring-accent/70' : 'bg-panel ring-line hover:bg-row'}`}
          >
            <span className={`text-[13px] font-bold ${on ? 'text-accent' : 'text-ink'}`}>
              {boardName(b)} {planned && <span className="text-good" aria-label="ma ścieżkę">•</span>}
            </span>
            <span className="text-[11px] text-ink-dim">
              {b.total} P · kryształ {b.currency}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function BudgetInput({ value, max, onChange }: { value: number; max: number; onChange: (v: number) => void }) {
  const set = (v: number) => onChange(Math.max(0, Math.min(max, Math.round(v))));
  return (
    <div className="flex items-stretch gap-1.5">
      <button type="button" className={`${btn} w-9 text-[16px]`} aria-label="Mniej punktów" onClick={() => set(value - 1)}>
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        value={value}
        aria-label="Wolne punkty"
        onChange={(e) => set(Number(e.target.value) || 0)}
        className="num min-w-0 flex-1 rounded-[6px] border border-line bg-row px-2 text-center text-[15px] font-bold text-ink"
      />
      <button type="button" className={`${btn} w-9 text-[16px]`} aria-label="Więcej punktów" onClick={() => set(value + 1)}>
        +
      </button>
    </div>
  );
}

function StatsSection({
  scope,
  settings,
  priority,
  counts,
  region,
  setSettings,
}: {
  scope: ReturnType<typeof scopeOf>;
  settings: ScopeSettings;
  priority: string[];
  counts: Map<string, number>;
  region: 'global' | 'kr';
  setSettings: (fn: (s: ScopeSettings) => ScopeSettings) => void;
}) {
  const [tab, setTab] = useState<'all' | 'priority' | 'required'>('all');
  const name = (k: string) => statName(k, region, skillOf(scope, k));
  const enabled = priority.filter((k) => !settings.disabled.includes(k));
  const move = (k: string, dir: -1 | 1) =>
    setSettings((s) => {
      const list = [...priority];
      const i = list.indexOf(k);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return s;
      [list[i], list[j]] = [list[j] ?? k, list[i] ?? k];
      return { ...s, priority: list };
    });
  return (
    <Section
      title="Statystyki"
      aside={
        <button
          type="button"
          className="text-[11px] font-semibold text-accent hover:underline"
          onClick={() => setSettings((s) => ({ ...s, disabled: s.disabled.length === 0 ? [...priority] : [] }))}
        >
          {settings.disabled.length === 0 ? 'Odznacz wszystkie' : 'Zaznacz wszystkie'}
        </button>
      }
    >
      <div role="tablist" aria-label="Widok statystyk" className="grid grid-cols-3 gap-1">
        {(
          [
            ['all', 'Wszystkie'],
            ['priority', 'Priorytety'],
            ['required', 'Wymagane'],
          ] as const
        ).map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={seg(tab === t)} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'all' && (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {priority.map((k) => (
            <li key={k}>
              <label className="flex cursor-pointer items-center gap-2 rounded-[5px] px-1.5 py-1 text-[12px] hover:bg-row">
                <input
                  type="checkbox"
                  checked={!settings.disabled.includes(k)}
                  onChange={() => setSettings((s) => ({ ...s, disabled: s.disabled.includes(k) ? s.disabled.filter((x) => x !== k) : [...s.disabled, k] }))}
                  className="accent-[var(--color-warm)]"
                />
                <span className="min-w-0 flex-1 truncate">{name(k)}</span>
                <span className="num text-ink-mute">×{counts.get(k) ?? 0}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {tab === 'priority' && (
        <>
          <p className="m-0 text-[11px] text-ink-dim">Wyżej = ważniejsze. Liczą się tylko zaznaczone statystyki.</p>
          <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
            {enabled.map((k, i) => (
              <li key={k} className="flex items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 text-[12px] hover:bg-row">
                <span className="num w-5 text-right text-ink-mute">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate">{name(k)}</span>
                <button type="button" className="grid size-6 place-items-center rounded-[4px] text-ink-dim hover:bg-line hover:text-ink disabled:opacity-30" disabled={i === 0} aria-label={`${name(k)} wyżej`} onClick={() => move(k, -1)}>
                  ↑
                </button>
                <button type="button" className="grid size-6 place-items-center rounded-[4px] text-ink-dim hover:bg-line hover:text-ink disabled:opacity-30" disabled={i === enabled.length - 1} aria-label={`${name(k)} niżej`} onClick={() => move(k, 1)}>
                  ↓
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      {tab === 'required' && (
        <>
          <p className="m-0 text-[11px] text-ink-dim">Ile glifów danej statystyki ścieżka musi zawierać (0 = bez wymogu).</p>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {priority.map((k) => {
              const max = counts.get(k) ?? 0;
              const value = settings.counts[k] ?? 0;
              return (
                <li key={k} className="flex items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 text-[12px] hover:bg-row">
                  <span className="min-w-0 flex-1 truncate">{name(k)}</span>
                  <input
                    type="number"
                    min={0}
                    max={max}
                    value={value}
                    aria-label={`Wymagane glify: ${name(k)}`}
                    onChange={(e) => {
                      const v = Math.max(0, Math.min(max, Math.round(Number(e.target.value) || 0)));
                      setSettings((s) => {
                        const next = { ...s.counts };
                        if (v === 0) delete next[k];
                        else next[k] = v;
                        return { ...s, counts: next };
                      });
                    }}
                    className="num w-14 rounded-[5px] border border-line bg-row px-1.5 py-0.5 text-right text-ink"
                  />
                  <span className="num w-8 text-ink-mute">/{max}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <label className="mt-1 flex cursor-pointer items-start gap-2 rounded-[6px] bg-row px-2 py-1.5 text-[12px] ring-1 ring-line">
        <input type="checkbox" checked={settings.allowConnections} onChange={() => setSettings((s) => ({ ...s, allowConnections: !s.allowConnections }))} className="mt-0.5 accent-[var(--color-warm)]" />
        <span>Pozwól przechodzić przez glify odznaczonych statystyk, gdy łączą ścieżkę</span>
      </label>
    </Section>
  );
}

function BoardGrid({
  board,
  profile,
  settings,
  stepIndex,
  icons,
  region,
  preview,
  onMark,
}: {
  board: DaevanionBoard;
  profile: DaevanionProfile;
  settings: ScopeSettings;
  stepIndex: Map<number, number>;
  icons: Map<number, string | null>;
  region: 'global' | 'kr';
  preview: DaevanionGuide | null;
  onMark: (id: number) => void;
}) {
  const rows = board.nodes.map((n) => n.row);
  const cols = board.nodes.map((n) => n.col);
  const top = Math.min(...rows);
  const left = Math.min(...cols);
  const height = Math.max(...rows) - top + 1;
  const width = Math.max(...cols) - left + 1;
  const pitch = width > 12 ? 42 : 50;
  const cell = pitch - 6;
  return (
    <div className="relative" style={{ width: width * pitch, height: height * pitch }}>
      {board.nodes.map((n) => {
        const mark = markOf(profile, n.id);
        const step = stepIndex.get(n.id);
        const excluded = !n.start && excludedByStat(n, settings, profile);
        const first = n.effects[0];
        const skill = first && first.skill > 0 ? first.skill : 0;
        const label = n.start ? 'Start' : n.effects.map((e) => `${effectName(e, region)} ${skill ? '' : formatEffectValue(e)}`.trim()).join(', ');
        const icon = skill ? icons.get(skill) : undefined;
        const lit = n.start || mark === 'owned' || step !== undefined;
        const describe = `${label}. ${n.start ? '' : `Koszt ${n.cost} P.`}${mark ? ` ${MARK_INFO[mark].label}.` : ''}${step !== undefined ? ` Krok ${step + 1}.` : ''}${excluded ? ' Pomijany (odznaczona statystyka).' : ''}`;
        return (
          <button
            key={n.id}
            type="button"
            disabled={n.start}
            title={describe}
            aria-label={describe}
            onClick={() => onMark(n.id)}
            className="absolute grid place-items-center rounded-[7px] text-[10px] font-bold transition-[transform,opacity] duration-100 hover:scale-110 focus-visible:scale-110 disabled:hover:scale-100"
            style={{
              left: (n.col - left) * pitch + 3,
              top: (n.row - top) * pitch + 3,
              width: cell,
              height: cell,
              background: lit ? 'oklch(0.3 0.04 245)' : 'oklch(0.22 0.025 245)',
              boxShadow: `inset 0 0 0 2px ${GRADE_COLOR[n.grade] ?? GRADE_COLOR.Common}`,
              opacity: excluded || mark === 'avoid' ? 0.35 : lit || !stepIndex.size ? 1 : 0.6,
              color: GRADE_COLOR[n.grade] ?? 'var(--color-ink)',
            }}
          >
            {n.start ? (
              <span aria-hidden="true">◆</span>
            ) : icon ? (
              <img src={iconUrl(icon) ?? undefined} alt="" width={cell - 8} height={cell - 8} draggable={false} className="rounded-[4px]" onError={(e) => (e.currentTarget.style.display = 'none')} />
            ) : (
              <span aria-hidden="true" className="leading-none">
                {abbreviation(first ? effectName(first, region) : '?')}
              </span>
            )}
            {mark && (
              <span aria-hidden="true" className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-panel-head text-[10px] ring-1 ring-line" style={{ color: MARK_INFO[mark].color }}>
                {MARK_INFO[mark].badge}
              </span>
            )}
            {step !== undefined && !preview && (
              <span aria-hidden="true" className="num absolute -bottom-1 -left-1 rounded-[4px] bg-warm px-1 text-[9px] leading-[14px] text-panel-head">
                {step + 1}
              </span>
            )}
          </button>
        );
      })}
      {preview && (
        <div className="pointer-events-none absolute" style={{ left: -(left - 1) * pitch, top: -(top - 1) * pitch, width: 15 * pitch, height: 15 * pitch }}>
          <GuideMarks guide={preview} />
        </div>
      )}
    </div>
  );
}
