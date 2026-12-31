import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClassIcon } from '../components/ClassIcon';
import { CLASS_NAMES } from '@shared/types';
import { boardName, boardsFor, DAEVANION_CLASSES, type DaevanionBoard } from '@shared/daevanion/boards';
import { emptyProfile, emptyScope, optimizerStateSchema, poolBoards, profileKey, markOf, selectedBoard, spentPoints, withScannedOwned, type DaevanionProfile, type OptimizerState } from '@shared/daevanion/planner';
import { applyBuild, buildsFor } from '@shared/daevanion/presets';
import { buildPoints, readyOrder, readySteps } from '@shared/daevanion/readyBuilds';
import { BuildCodes } from './BuildCodes';
import { CLASS_LABELS } from './classLabels';
import { MyBoards } from './MyBoards';
import { OwnView } from './OwnView';
import { ReadyView } from './ReadyView';
import { btn, seg } from './ui';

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

/** The Daevanion window: ready-made builds of the class, or the player's own optimization on the same boards. */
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
  const setProfile = useCallback(
    (fn: (p: DaevanionProfile) => DaevanionProfile) => setState((s) => ({ ...s, profiles: { ...s.profiles, [key]: fn(s.profiles[key] ?? emptyProfile()) } })),
    [key],
  );

  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => setMessage(null), [state.cls, state.region, state.view]);
  // skill icons from the game data
  const [icons, setIcons] = useState<Map<number, string | null>>(new Map());
  useEffect(() => {
    void window.overlay.gameCatalog().then((c) => setIcons(new Map(c.skills.map((s) => [s.skill, s.icon]))));
  }, []);

  // what the player has unlocked: every board from the character page, or the open one from the game screen
  const [reading, setReading] = useState(false);
  // said about one character's boards: gone when another class is looked at
  const [readNote, setReadNote] = useState<{ key: string; text: string } | null>(null);
  const readAll = async (): Promise<void> => {
    setReading(true);
    setReadNote(null);
    const r = await window.daevanion.player();
    setReading(false);
    const cls = DAEVANION_CLASSES[Math.floor((r.boards[0]?.id ?? 0) / 10) - 1];
    if (r.error || !cls) {
      setReadNote({ key, text: r.error ?? 'Profil postaci nie ma jeszcze plansz Daevanion.' });
      return;
    }
    // the character's own class opens, with the points it has already spent
    const own = boardsFor('global', cls);
    const mineKey = profileKey('global', cls);
    setState((s) => {
      const next = own.reduce((p, b) => withScannedOwned(p, b, r.boards.find((x) => x.id === b.id)?.open ?? []), s.profiles[mineKey] ?? emptyProfile());
      const spent = spentPoints(own, next);
      const points = { ...s.points, ...Object.fromEntries([...spent].map(([currency, p]) => [`${cls}:${currency}`, p])) };
      return { ...s, region: 'global', cls, points, profiles: { ...s.profiles, [mineKey]: next } };
    });
    const count = r.boards.reduce((n, b) => n + b.open.length, 0);
    setReadNote({ key: mineKey, text: `Wczytano tablicę postaci ${r.name ?? ''}: ${count} glifów. Świeże zmiany z gry mogą pojawić się w profilu później.` });
  };
  const readScreen = async (): Promise<void> => {
    const start = board.nodes.find((n) => n.start);
    setReading(true);
    setReadNote(null);
    const r = await window.daevanion.scan({ cells: board.nodes.filter((n) => !n.start).map((n) => [n.id, n.row, n.col]), start: start ? [start.row, start.col] : null, placement: state.placement });
    setReading(false);
    const found = r.placement;
    if (found) setState((s) => ({ ...s, placement: found }));
    if (r.error || !r.sure) {
      setReadNote({ key, text: r.error ?? 'Na tej planszy nie widać odblokowanych glifów. Otwórz ją w grze i spróbuj jeszcze raz.' });
      return;
    }
    setProfile((p) => withScannedOwned(p, board, r.owned));
    setReadNote({ key, text: `Odczytano ${r.owned.length} glifów na planszy ${boardName(board)}. Sprawdź, czy zgadzają się z grą.` });
  };
  const ownedIds = useMemo(() => new Set(boards.flatMap((b) => b.nodes.filter((n) => markOf(profile, n.id) === 'owned').map((n) => n.id))), [boards, profile]);
  const mine = (
    <MyBoards
      board={boardName(board)}
      owned={ownedIds.size}
      reading={reading}
      message={readNote?.key === key ? readNote.text : null}
      onAll={() => void readAll()}
      onScreen={() => void readScreen()}
      onClear={() => {
        setReadNote(null);
        setProfile((p) => boards.reduce((acc, b) => withScannedOwned(acc, b, []), p));
      }}
    />
  );

  /** Takes a ready-made build into the own optimization: its path, its points and stats set for its mode. */
  const tune = (steps: number[], points: number): void => {
    const group = poolBoards(boards, board);
    const scopeKey = group.length > 1 ? `pool${board.currency}` : `board${board.id}`;
    const preset = buildsFor(state.region, state.cls).find((b) => b.kind === (state.build === 'pvp' ? 'pvp' : 'pve'));
    const costs = new Map(group.flatMap((b) => b.nodes.map((n) => [n.id, n.cost] as const)));
    setProfile((p) => {
      const next = preset ? applyBuild(boards, p, preset) : p;
      const owned = [...costs.keys()].filter((id) => p.marks[String(id)] === 'owned');
      const spent = owned.reduce((s, id) => s + (costs.get(id) ?? 0), 0);
      const free = steps.filter((id) => !owned.includes(id));
      const freeCost = free.reduce((s, id) => s + (costs.get(id) ?? 0), 0);
      return {
        ...next,
        single: next.single.filter((c) => c !== board.currency),
        scopes: { ...next.scopes, [scopeKey]: { ...(next.scopes[scopeKey] ?? emptyScope()), budget: Math.max(0, points - spent), plan: { status: 'ok', steps: free, cost: freeCost, score: 0 } } },
      };
    });
    setState((s) => ({ ...s, view: 'own' }));
  };

  const ready = state.view === 'ready';
  // per board: what the player has, and in the ready builds how much of it differs from the build
  const tabNotes = new Map<number, string>();
  for (const b of boards) {
    const have = b.nodes.filter((n) => ownedIds.has(n.id));
    if (have.length === 0) continue;
    let note = `masz ${have.reduce((s, n) => s + n.cost, 0)} P`;
    if (ready && state.region === 'global') {
      const group = poolBoards(boards, b);
      const { points } = buildPoints(state.cls, group, state.points[`${state.cls}:${b.currency}`], ownedIds);
      const want = new Set(readySteps(group, readyOrder(state.cls, group, state.build), points).ids);
      const add = b.nodes.filter((n) => want.has(n.id) && !ownedIds.has(n.id)).length;
      note += ` · −${have.filter((n) => !want.has(n.id)).length} +${add}`;
    }
    tabNotes.set(b.id, note);
  }
  return (
    <div className="flex h-full flex-col bg-panel-head text-ink">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-3 py-2">
        <div role="tablist" aria-label="Widok" className="flex gap-1.5">
          {(
            [
              ['ready', 'Gotowe buildy'],
              ['own', 'Własna optymalizacja'],
            ] as const
          ).map(([v, label]) => (
            <button key={v} type="button" role="tab" aria-selected={state.view === v} className={`${seg(state.view === v)} text-[13px]`} onClick={() => setState((s) => ({ ...s, view: v }))}>
              {label}
            </button>
          ))}
        </div>
        <div role="radiogroup" aria-label="Klasa" className="flex items-center gap-1">
          {CLASS_NAMES.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={state.cls === c}
              aria-label={CLASS_LABELS[c]}
              onClick={() => setState((s) => ({ ...s, cls: c }))}
              className={`grid size-9 place-items-center rounded-[7px] ring-1 ${state.cls === c ? 'bg-accent/20 ring-accent/70' : 'bg-transparent opacity-60 ring-transparent hover:bg-row hover:opacity-100'}`}
            >
              <ClassIcon className={c} size={26} />
            </button>
          ))}
          <span className="ml-1.5 text-[14px] font-bold">{CLASS_LABELS[state.cls]}</span>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {!ready && <BuildCodes state={state} setState={setState} profile={profile} onMessage={setMessage} />}
          <div role="group" aria-label="Region" className="flex gap-1">
            {(['kr', 'global'] as const).map((r) => (
              <button key={r} type="button" className={seg(state.region === r)} aria-pressed={state.region === r} onClick={() => setState((s) => ({ ...s, region: r }))}>
                {r === 'kr' ? 'KR / TW' : 'Global'}
              </button>
            ))}
          </div>
        </div>
      </header>
      <BoardTabs boards={boards} board={board} notes={tabNotes} onPick={(id) => setProfile((p) => ({ ...p, board: id }))} />
      {!ready ? (
        <OwnView state={state} boards={boards} board={board} profile={profile} setProfile={setProfile} icons={icons} message={message} setMessage={setMessage} mine={mine} />
      ) : state.region === 'global' ? (
        <ReadyView state={state} setState={setState} boards={boards} board={board} profile={profile} setProfile={setProfile} icons={icons} mine={mine} onTune={tune} />
      ) : (
        <div className="grid flex-1 place-items-center p-6">
          <div className="flex max-w-[420px] flex-col items-center gap-3 text-center">
            <p className="m-0 text-[13px] leading-relaxed text-ink-dim">Gotowe buildy są dla wersji Global. W KR / TW plansze mają inny układ, a nikt nie udostępnia statystyk ich graczy.</p>
            <div className="flex gap-2">
              <button type="button" className={btn} onClick={() => setState((s) => ({ ...s, region: 'global' }))}>
                Pokaż Global
              </button>
              <button type="button" className={btn} onClick={() => setState((s) => ({ ...s, view: 'own' }))}>
                Optymalizuj samemu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BoardTabs({ boards, board, notes, onPick }: { boards: DaevanionBoard[]; board: DaevanionBoard; notes: Map<number, string>; onPick: (id: number) => void }) {
  return (
    <nav aria-label="Plansze" className="flex gap-1.5 overflow-x-auto border-b border-line px-2 py-2">
      {boards.map((b) => {
        const on = b.id === board.id;
        return (
          <button
            key={b.id}
            type="button"
            aria-current={on ? 'page' : undefined}
            onClick={() => onPick(b.id)}
            className={`flex min-w-[112px] flex-1 flex-col items-start rounded-[8px] px-3 py-1.5 text-left ring-1 ${on ? 'bg-accent/15 ring-accent/70' : 'bg-panel ring-line hover:bg-row'}`}
          >
            <span className={`text-[13px] font-bold ${on ? 'text-accent' : 'text-ink'}`}>{boardName(b)}</span>
            <span className="text-[11px] text-ink-dim">
              {notes.get(b.id) ?? `${b.total} P${poolBoards(boards, b).length > 1 ? ' · wspólne' : ''}`}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
