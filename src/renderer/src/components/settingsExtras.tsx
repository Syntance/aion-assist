import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CLASS_NAMES, type BuffView, type ClassName, type EnemySnapshot, type GameCatalog, type OverlaySnapshot, type PanelId, type PvpSessionView, type StaggerView } from '@shared/types';
import { ClassIcon } from './ClassIcon';
import { BuffsFloater, CooldownsFloater, DebuffsFloater, PartyBuffsFloater } from './effects';
import { AlertsFloater, BossFloater, StaggerFloater, SummaryFloater, type Alert, type FightSummary } from './floaters';
import { GameIcon } from './GameIcon';
import { PopupsFloater } from './popups';
import { CastLogFloater } from './castLog';
import { CdPopupsFloater } from './cdPopups';
import { TargetFloater } from './enemy';
import { FlightFloater } from './flight';
import { PreviewContext } from './Panel';
import { PvpSessionFloater } from './pvpSession';
import { TimersFloater } from './timers';

/** Pickers over the game data, per-window opacity and the live preview of the on-screen windows (settings window). */

export const CLASS_LABEL: Record<ClassName, string> = {
  gladiator: 'Gladiator',
  templar: 'Templar',
  ranger: 'Ranger',
  assassin: 'Assassin',
  spiritmaster: 'Spiritmaster',
  sorcerer: 'Sorcerer',
  cleric: 'Cleric',
  chanter: 'Chanter',
  brawler: 'Brawler',
};

let catalogCache: Promise<GameCatalog> | null = null;
export function useCatalog(): GameCatalog | null {
  const [data, setData] = useState<GameCatalog | null>(null);
  useEffect(() => {
    catalogCache ??= window.overlay.gameCatalog();
    let live = true;
    void catalogCache.then((c) => live && setData(c));
    return () => {
      live = false;
    };
  }, []);
  return data;
}

type Entry = { id: number; name: string; icon: string | null; tag: string | null };
type PickerKind = 'skills' | 'buffs' | 'debuffs';

const KIND_LABEL = { buff: 'buff', debuff: 'debuff', passive: 'pasywka' } as const;

/** Rows of one class (or the general group) for the picker. */
function entriesFor(cat: GameCatalog, kind: PickerKind, cls: ClassName | 'general'): Entry[] {
  if (kind === 'skills') {
    return cat.skills.filter((s) => s.cls === cls && !s.passive).map((s) => ({ id: s.skill, name: s.name, icon: s.icon, tag: null }));
  }
  const want = (k: 'buff' | 'debuff' | 'passive'): boolean => (kind === 'debuffs' ? k === 'debuff' : k !== 'debuff');
  return cat.effects.filter((e) => want(e.kind) && (cls === 'general' ? e.cls === null : e.cls === cls)).map((e) => ({ id: e.key, name: e.name, icon: e.icon, tag: KIND_LABEL[e.kind] }));
}

/**
 * Picks skills or effects from the full game list: a class selector, a search box and every entry with its real name and
 * icon. Nothing picked = everything is shown.
 */
export function CatalogPicker({ title, hint, kind, selected, onChange, defaultClass, ordered = false, single = false, rowExtra }: {
  title: string;
  hint: string;
  kind: PickerKind;
  selected: number[];
  onChange: (ids: number[]) => void;
  defaultClass: ClassName | null;
  /** The picked entries are listed in order with arrows to move them (the order they show in). */
  ordered?: boolean;
  /** Only one entry can be picked (a new pick replaces it). */
  single?: boolean;
  /** Extra control on each picked row (ordered lists), e.g. a per-skill setting. */
  rowExtra?: (id: number, name: string) => ReactNode;
}) {
  const cat = useCatalog();
  const [open, setOpen] = useState(false);
  const [cls, setCls] = useState<ClassName | 'general'>(defaultClass ?? 'gladiator');
  const [query, setQuery] = useState('');
  const chosen = useMemo(() => new Set(selected), [selected]);
  const list = useMemo(() => {
    if (!cat) return [];
    const q = query.trim().toLowerCase();
    return entriesFor(cat, kind, cls).filter((e) => !q || e.name.toLowerCase().includes(q));
  }, [cat, kind, cls, query]);
  const names = useMemo(() => {
    if (!cat) return new Map<number, Entry>();
    const all = kind === 'skills' ? cat.skills.map((s) => ({ id: s.skill, name: s.name, icon: s.icon, tag: null })) : cat.effects.map((e) => ({ id: e.key, name: e.name, icon: e.icon, tag: null }));
    return new Map(all.map((e) => [e.id, e]));
  }, [cat, kind]);
  const toggle = (id: number): void => onChange(chosen.has(id) ? selected.filter((x) => x !== id) : single ? [id] : [...selected, id].slice(0, 500));
  const move = (i: number, d: -1 | 1): void => {
    const j = i + d;
    if (j < 0 || j >= selected.length) return;
    const next = [...selected];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };
  const classes: (ClassName | 'general')[] = kind === 'skills' ? [...CLASS_NAMES] : [...CLASS_NAMES, 'general'];

  return (
    <div className="flex flex-col gap-2 rounded-[9px] bg-panel-head/50 p-3 ring-1 ring-line/60">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[13px] font-semibold text-ink">{title}</p>
          <p className="m-0 mt-0.5 text-[11.5px] text-ink-mute">{hint}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            {selected.length === 0 ? (
              <span className={`text-[11.5px] font-semibold ${ordered || single ? 'text-ink-mute' : 'text-good'}`}>{ordered || single ? 'Nic nie wybrano' : 'Wszystkie'}</span>
            ) : ordered ? (
              <ol className="m-0 flex w-full list-none flex-col gap-1 p-0">
                {selected.map((id, i) => {
                  const e = names.get(id);
                  const arrow = 'grid size-6 place-items-center rounded-[5px] text-[12px] text-ink-dim ring-1 ring-line hover:bg-row hover:text-ink disabled:opacity-30';
                  return (
                    <li key={id} className="flex items-center gap-2 rounded-[7px] bg-row/60 px-1.5 py-1">
                      <span className="num w-5 text-right text-[11px] font-bold text-ink-mute">{i + 1}.</span>
                      <span className="overflow-hidden rounded-[4px]">
                        <GameIcon icon={e?.icon ?? null} name={e?.name ?? null} id={id} size={22} className="bg-row text-ink-dim" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-ink">{e?.name ?? `#${id}`}</span>
                      {rowExtra?.(id, e?.name ?? `#${id}`)}
                      <button type="button" className={arrow} disabled={i === 0} aria-label={`Wyżej: ${e?.name ?? id}`} onClick={() => move(i, -1)}>
                        ▲
                      </button>
                      <button type="button" className={arrow} disabled={i === selected.length - 1} aria-label={`Niżej: ${e?.name ?? id}`} onClick={() => move(i, 1)}>
                        ▼
                      </button>
                      <button type="button" className={arrow} aria-label={`Usuń: ${e?.name ?? id}`} onClick={() => toggle(id)}>
                        ✕
                      </button>
                    </li>
                  );
                })}
              </ol>
            ) : (
              selected.slice(0, 18).map((id) => {
                const e = names.get(id);
                return (
                  <span key={id} title={e?.name ?? `#${id}`} className="overflow-hidden rounded-[4px] ring-1 ring-line">
                    <GameIcon icon={e?.icon ?? null} name={e?.name ?? null} id={id} size={20} className="bg-row text-ink-dim" />
                  </span>
                );
              })
            )}
            {selected.length > 18 && <span className="text-[11px] text-ink-dim">+{selected.length - 18}</span>}
          </div>
        </div>
        {selected.length > 0 && (
          <button type="button" onClick={() => onChange([])} className="rounded-[6px] px-2 py-1 text-[11.5px] font-semibold text-ink-dim hover:bg-row hover:text-ink">
            Wyczyść
          </button>
        )}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="rounded-[6px] bg-accent/20 px-2.5 py-1 text-[12px] font-semibold text-accent transition-colors duration-150 hover:bg-accent/30"
        >
          {open ? 'Zamknij listę' : 'Wybierz z listy'}
        </button>
      </div>
      {open && (
        <>
          <div role="radiogroup" aria-label="Klasa" className="flex flex-wrap gap-1">
            {classes.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={cls === c}
                onClick={() => setCls(c)}
                className={`flex items-center gap-1.5 rounded-[7px] px-2 py-1 text-[12px] font-semibold ring-1 transition-colors duration-150 ${
                  cls === c ? 'bg-accent/20 text-accent ring-accent/60' : 'text-ink-dim ring-line hover:bg-row hover:text-ink'
                }`}
              >
                {c === 'general' ? <span className="grid size-[18px] place-items-center text-[11px]">✦</span> : <ClassIcon className={c} size={18} />}
                {c === 'general' ? 'Ogólne (jedzenie, zwoje…)' : CLASS_LABEL[c]}
              </button>
            ))}
          </div>
          <input
            type="search"
            className="rounded-[6px] border border-line bg-panel-head px-2 py-1 text-[12px] text-ink"
            placeholder="Szukaj po nazwie…"
            aria-label={`Szukaj: ${title}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!cat ? (
            <p className="m-0 text-[12px] text-ink-dim">Wczytuję listę…</p>
          ) : list.length === 0 ? (
            <p className="m-0 text-[12px] text-ink-dim">Nic tu nie ma.</p>
          ) : (
            <ul className="m-0 grid max-h-[300px] list-none grid-cols-2 gap-1 overflow-y-auto p-0 pr-1">
              {list.map((e) => {
                const on = chosen.has(e.id);
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => toggle(e.id)}
                      className={`flex w-full items-center gap-2 rounded-[7px] px-1.5 py-1 text-left ring-1 transition-colors duration-150 ${
                        on ? 'bg-good/15 ring-good/60' : 'ring-transparent hover:bg-row'
                      }`}
                    >
                      <span className="overflow-hidden rounded-[5px]">
                        <GameIcon icon={e.icon} name={e.name} id={e.id} size={26} className="bg-row text-ink-dim" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-semibold text-ink">{e.name}</span>
                        {e.tag && <span className="block text-[10.5px] text-ink-mute">{e.tag}</span>}
                      </span>
                      <span className={`grid size-4 shrink-0 place-items-center rounded-[4px] text-[10px] font-bold ${on ? 'bg-good text-panel-head' : 'ring-1 ring-line'}`} aria-hidden="true">
                        {on ? '✓' : ''}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** Background opacity of one window: its own value or the global one. */
export function WindowOpacity({ id, snap, label }: { id: PanelId; snap: OverlaySnapshot; label: string }) {
  const own = snap.settings.panels[id].opacity;
  const value = own ?? snap.settings.opacity;
  return (
    <span className="flex items-center gap-2">
      <input
        type="range"
        min={5}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        aria-label={`Przezroczystość: ${label}`}
        onChange={(e) => window.overlay.updatePanel({ id, layout: { opacity: Number(e.target.value) / 100 } })}
        className="w-24"
      />
      <span className="num w-9 text-right text-[11.5px] text-ink-dim">{Math.round(value * 100)}%</span>
      <button
        type="button"
        disabled={own === null}
        title="Jak wszystkie okna (ustawienie krycia na pasku)"
        onClick={() => window.overlay.updatePanel({ id, layout: { opacity: null } })}
        className="rounded-[5px] px-1.5 py-0.5 text-[11px] font-semibold text-ink-dim hover:bg-row hover:text-ink disabled:opacity-40"
      >
        Wspólne
      </button>
    </span>
  );
}

/* ---------- live preview ---------- */

const ago = (ms: number): number => ms;
const sampleBuff = (b: Partial<BuffView> & Pick<BuffView, 'id' | 'name' | 'icon'>): BuffView => ({
  key: b.id,
  skill: 10_000_000,
  kind: 'buff',
  leftMs: null,
  durationMs: null,
  mine: true,
  stacks: 1,
  ...b,
});

export const SAMPLE_PARTY_HP: OverlaySnapshot['effects']['partyHp'] = [
  { name: 'Kaamq', className: 'sorcerer', cur: 61_200, max: 98_400 },
  { name: 'Novenna', className: 'chanter', cur: 120_400, max: 131_000 },
  { name: 'Rhaegor', className: 'templar', cur: 34_100, max: 176_500 },
  { name: 'Vyss', className: 'ranger', cur: 0, max: 95_300 },
  { name: 'Odette', className: 'gladiator', cur: null, max: null },
];

/** A made-up opponent for the preview. */
function sampleEnemy(left: (total: number, offset?: number) => number): EnemySnapshot {
  return {
    card: { name: 'Velzyria', server: 1318, faction: 'elyos', className: 'assassin', level: 45, legion: null, gearScore: 2900, combatPower: 191_000, itemLevel: null, abyssRank: null, abyssPoints: null, lookup: 'ok' },
    source: 'selected',
    foe: true,
    hpCur: 14_200,
    hpMax: 23_400,
    effects: [
      { ...sampleBuff({ id: 21, name: 'Salvation', icon: 'CL_SKILL_027', leftMs: left(5000, 1), durationMs: 5000, mine: false }), group: 'immune', mark: 'invincible', ours: false },
      { ...sampleBuff({ id: 25, name: 'Protective Shield', icon: 'Common_Abnormal_HpBarrier', leftMs: left(8000, 2), durationMs: 8000, mine: false, amount: 5400 }), group: 'buff', mark: 'shield', ours: false },
      { ...sampleBuff({ id: 22, name: 'Swift Edge', icon: 'Common_Abnormal_AttackSpeedUp', leftMs: left(12_000, 4), durationMs: 12_000, mine: false, stacks: 2 }), group: 'buff', mark: 'attack', ours: false },
      { ...sampleBuff({ id: 23, name: 'Root', icon: 'Abnormal_HOLD', kind: 'debuff', leftMs: left(3000), durationMs: 3000 }), group: 'control', mark: 'control', ours: true },
      { ...sampleBuff({ id: 24, name: 'Poison', icon: 'Abnormal_DotHp', kind: 'debuff', leftMs: left(10_000, 2), durationMs: 10_000 }), group: 'debuff', mark: null, ours: true },
    ],
    cooldowns: [
      { skill: 13_130_000, name: 'Ambush', icon: 'AS_SKILL_016', leftMs: left(15_000, 3), totalMs: 15_000 },
      { skill: 13_070_000, name: 'Shadow Walk', icon: 'AS_SKILL_006', leftMs: left(30_000, 9), totalMs: 50_600 },
    ],
    uses: [{ id: 1, skill: 13_130_000, name: 'Ambush', icon: 'AS_SKILL_016', agoMs: 3000 }],
  };
}

const sampleSession: PvpSessionView = {
  durationMs: 492_000,
  dealt: 214_300,
  taken: 131_800,
  dps: 5120,
  kills: 6,
  deaths: 2,
  assists: 9,
  streak: 3,
  lastKiller: 'Velzyria',
  apGained: 1840,
  scores: [
    { id: 1, name: 'Rhaegor', className: 'templar', isSelf: false, kills: 11, deaths: 4, assists: 7 },
    { id: 2, name: 'Kaamq', className: 'sorcerer', isSelf: true, kills: 6, deaths: 2, assists: 9 },
    { id: 3, name: 'Novenna', className: 'chanter', isSelf: false, kills: 3, deaths: 5, assists: 14 },
  ],
};

/** A made-up fight for the "Walka" view: what the windows look like with things going on. */
function combatSample(snap: OverlaySnapshot): OverlaySnapshot {
  const now = Date.now();
  const t = (now % 15_000) / 1000; // the clocks keep ticking in the preview
  const left = (total: number, offset = 0): number => Math.max(300, (total - ((t + offset) % (total / 1000)) * 1000) | 0);
  const self: BuffView[] = [
    sampleBuff({ id: 1, name: 'Recuperation', icon: 'CL_SKILL_014', leftMs: left(4000), durationMs: 4000 }),
    sampleBuff({ id: 2, name: 'Power of Wind', icon: 'CH_SKILL_019', leftMs: left(12_000, 3), durationMs: 12_000 }),
    sampleBuff({ id: 3, name: 'Tenacity', icon: 'Common_Abnormal_DefenseUp', leftMs: left(10_000, 1), durationMs: 10_000 }),
    sampleBuff({ id: 4, name: 'Salvation', icon: 'Common_Abnormal_HpBarrier', leftMs: left(14_000, 2), durationMs: 14_000 }),
    sampleBuff({ id: 5, name: 'Bloodlust', icon: 'Common_Abnormal_AttackUp', leftMs: left(15_000, 5), durationMs: 15_000, stacks: 2 }),
    sampleBuff({ id: 6, name: 'Comrade in Arms', icon: 'Common_Abnormal_StatUp', skill: null }),
  ];
  return {
    ...snap,
    editMode: false,
    altMode: false,
    meter: {
      ...snap.meter,
      active: true,
      focus: { ...(snap.meter.focus ?? { id: 1, code: null, name: 'Multiverse Veltiras', partyDps: 263_400, hpCur: 8_420_000, hpMax: 22_190_000, hpPct: 0.379, ttkSec: 32 }), stagger: sampleStagger(now) },
    },
    pvp: { ...snap.pvp, session: snap.pvp.session ?? sampleSession },
    flight: { pct: 0.54, flying: true, mode: 'forward', leftMs: { glide: 25_300, forward: 19_000, sprint: 12_600 }, totalMs: { glide: 46_600, forward: 35_000, sprint: 23_300 } },
    effects: {
      self: snap.effects.self.length > 0 ? snap.effects.self : self,
      party:
        snap.effects.party.length > 0
          ? snap.effects.party
          : [
              { name: 'Kaamq', className: 'sorcerer', buffs: [sampleBuff({ id: 7, name: 'Blessing of Wind', icon: 'Common_Abnormal_MoveSpeedUp', leftMs: left(30_000), durationMs: 30_000 })] },
              { name: 'Novenna', className: 'chanter', buffs: [sampleBuff({ id: 8, name: 'Tenacity', icon: 'Common_Abnormal_DefenseUp', leftMs: left(10_000, 4), durationMs: 10_000 })] },
            ],
      partyHp: snap.effects.partyHp.length > 0 ? snap.effects.partyHp : SAMPLE_PARTY_HP,
      casts: snap.effects.casts,
      target:
        snap.effects.target.length > 0
          ? snap.effects.target
          : [
              sampleBuff({ id: 9, name: 'Poison', icon: 'Abnormal_DotHp', kind: 'debuff', leftMs: left(10_000, 2), durationMs: 10_000, stacks: 3 }),
              sampleBuff({ id: 10, name: 'Root', icon: 'Abnormal_HOLD', kind: 'debuff', leftMs: left(6000), durationMs: 6000 }),
            ],
      cooldowns:
        snap.effects.cooldowns.length > 0
          ? snap.effects.cooldowns
          : [
              { skill: 15_280_000, name: 'Bittercold Wind', icon: 'SO_SKILL_025', leftMs: left(12_000), totalMs: 12_000 },
              { skill: 15_060_000, name: 'Hellfire', icon: 'SO_SKILL_006', leftMs: left(30_000, 7), totalMs: 30_000 },
            ],
      known: snap.effects.known,
      enemy: snap.effects.enemy ?? sampleEnemy(left),
    },
  };
}

/** A gauge that runs down over 10 s, breaks for 5 s and starts again. */
function sampleStagger(now: number): StaggerView {
  const t = (now % 15_000) / 1000;
  if (t >= 10) return { pct: 0, broken: true, max: 1800, rest: 0, etaSec: null, windowMs: 5000, windowLeftMs: (15 - t) * 1000 };
  const rest = Math.round(1800 * (1 - t / 10));
  return { pct: rest / 1800, broken: false, max: 1800, rest, etaSec: 10 - t, windowMs: 5000, windowLeftMs: null };
}

const SAMPLE_ALERTS: Alert[] = [
  { id: 1, text: 'Boss: 30% HP', kind: 'boss', at: ago(0) },
  { id: 2, text: 'Kaamq zginął', kind: 'death', at: ago(0) },
];

/** The windows each settings tab previews. */
export const PREVIEW_FOR: Partial<Record<string, PanelId[]>> = {
  buffs: ['buffs', 'debuffs', 'partyBuffs', 'cooldowns'],
  boss: ['boss', 'stagger', 'summary'],
  alerts: ['alerts'],
  timers: ['timers'],
  floaters: ['cdPopups', 'castLog', 'popups', 'stagger', 'target', 'pvpSession', 'timers', 'flight'],
};

type Mode = 'live' | 'combat' | 'idle';

/**
 * The real windows drawn inside the settings (not on the game): `Na żywo` = what they show now, `Walka` = a made-up fight
 * so every option can be seen, `Czekanie` = no fight (what stays on screen between pulls).
 */
export function LivePreview({ snap, panels, summary }: { snap: OverlaySnapshot; panels: PanelId[]; summary: FightSummary | null }) {
  const [mode, setMode] = useState<Mode>('combat');
  const [zoom, setZoom] = useState(0.8);
  const [open, setOpen] = useState(true);
  const [, tick] = useState(0);
  useEffect(() => {
    if (mode !== 'combat') return;
    const timer = window.setInterval(() => tick((n) => n + 1), 200);
    return () => window.clearInterval(timer);
  }, [mode]);
  const view: OverlaySnapshot =
    mode === 'combat'
      ? combatSample(snap)
      : mode === 'idle'
        ? {
            ...snap,
            editMode: false,
            altMode: false,
            meter: { ...snap.meter, active: false, focus: null },
            effects: { ...snap.effects, self: snap.effects.self.filter((b) => b.leftMs === null), target: [], cooldowns: [], enemy: null },
          }
        : { ...snap, editMode: false, altMode: false };
  const sampleSummary: FightSummary = summary ?? { at: Date.now(), durationMs: 143_000, damage: 9_150_000, dps: 63_700, share: 0.238, rank: 2, of: 4, heal: 0, hps: 0, deaths: 0, boss: 'Multiverse Veltiras', detail: null };
  const body: Record<string, ReactNode> = {
    buffs: <BuffsFloater snap={view} />,
    debuffs: <DebuffsFloater snap={view} />,
    partyBuffs: <PartyBuffsFloater snap={view} />,
    cooldowns: <CooldownsFloater snap={view} />,
    boss: <BossFloater snap={view} />,
    stagger: <StaggerFloater snap={view} />,
    popups: <PopupsFloater snap={view} popups={[]} />,
    cdPopups: <CdPopupsFloater snap={view} popups={[]} />,
    castLog: <CastLogFloater snap={view} />,
    target: <TargetFloater snap={view} />,
    pvpSession: <PvpSessionFloater snap={view} />,
    timers: <TimersFloater snap={view} />,
    flight: <FlightFloater snap={view} />,
    summary: <SummaryFloater snap={view} summary={mode === 'idle' ? null : sampleSummary} />,
    alerts: <AlertsFloater snap={view} alerts={mode === 'combat' ? SAMPLE_ALERTS : []} />,
  };
  const tabs: { id: Mode; label: string }[] = [
    { id: 'live', label: 'Na żywo' },
    { id: 'combat', label: 'Walka' },
    { id: 'idle', label: 'Czekanie' },
  ];
  return (
    <section aria-label="Podgląd okien" className="shrink-0 border-t border-line bg-panel-head/60">
      <div className="flex items-center gap-1 px-4 py-2">
        <span className="mr-2 text-[12px] font-bold text-ink">Podgląd</span>
        {open &&
          tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={mode === t.id}
              onClick={() => setMode(t.id)}
              className={`rounded-[6px] px-2.5 py-1 text-[12px] font-semibold transition-colors duration-150 ${mode === t.id ? 'bg-row text-ink shadow-[inset_0_-2px_0_var(--color-accent)]' : 'text-ink-dim hover:text-ink'}`}
            >
              {t.label}
            </button>
          ))}
        <span className="ml-auto flex items-center gap-1">
          {open && (
            <>
              <button type="button" aria-label="Pomniejsz podgląd" onClick={() => setZoom((z) => Math.max(0.4, Math.round((z - 0.1) * 10) / 10))} className="grid size-7 place-items-center rounded-[6px] text-ink-dim ring-1 ring-line hover:bg-row hover:text-ink">
                −
              </button>
              <span className="num w-11 text-center text-[12px] text-ink">{Math.round(zoom * 100)}%</span>
              <button type="button" aria-label="Powiększ podgląd" onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 10) / 10))} className="grid size-7 place-items-center rounded-[6px] text-ink-dim ring-1 ring-line hover:bg-row hover:text-ink">
                +
              </button>
              <button type="button" onClick={() => setZoom(0.8)} className="rounded-[6px] px-2 py-1 text-[12px] font-semibold text-ink-dim ring-1 ring-line hover:bg-row hover:text-ink">
                Dopasuj
              </button>
            </>
          )}
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded-[6px] px-2 py-1 text-[12px] font-semibold text-ink-dim ring-1 ring-line hover:bg-row hover:text-ink">
            {open ? 'Zwiń podgląd ▾' : 'Rozwiń podgląd ▴'}
          </button>
        </span>
      </div>
      {open && (
        <div
          className="mx-4 mb-3 max-h-[300px] overflow-auto rounded-[10px] p-4 ring-1 ring-line"
          style={{ background: 'radial-gradient(ellipse at 30% 20%, oklch(0.42 0.05 230), oklch(0.2 0.03 250) 70%)' }}
        >
          <PreviewContext.Provider value={true}>
            <div className="flex flex-wrap items-start justify-center gap-6" style={{ zoom }}>
              {panels.map((id) => (
                <div key={id} className="flex flex-col items-center gap-1">
                  <span className="rounded-[5px] bg-black/40 px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-dim">{PREVIEW_LABEL[id]}</span>
                  {body[id]}
                </div>
              ))}
            </div>
          </PreviewContext.Provider>
        </div>
      )}
    </section>
  );
}

const PREVIEW_LABEL: Partial<Record<PanelId, string>> = {
  buffs: 'Twoje bufy',
  debuffs: 'Debuffy na bossie',
  partyBuffs: 'Bufy drużyny',
  cooldowns: 'Cooldowny',
  boss: 'HP bossa',
  summary: 'Podsumowanie walki',
  stagger: 'Stagger bossa',
  popups: 'Powiadomienia o bufach',
  cdPopups: 'Powiadomienia o cooldownach',
  castLog: 'Użyte umiejętności',
  target: 'Cel',
  pvpSession: 'Sesja PvP',
  timers: 'Timery',
  flight: 'Czas lotu',
  alerts: 'Alerty',
};
