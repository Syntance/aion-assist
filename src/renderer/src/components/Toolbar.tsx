import { createContext, useContext, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { acceleratorLabel } from '@shared/keys';
import { type OverlaySnapshot, type PanelId } from '@shared/types';

/**
 * Always-visible settings bar (shown whenever the game is in the foreground, menus included).
 * Only the bar itself catches the mouse; the rest of the screen stays click-through.
 */

const PANEL_META: Record<PanelId, { label: string; icon: string }> = {
  meter: { label: 'Licznik DPS', icon: 'M3 13V8M8 13V3M13 13V6' },
  pvp: { label: 'PvP', icon: 'M3 3l8 8M13 3L5 11M3.5 12.5l1.5-1.5M12.5 12.5L11 11M2.5 9.5l4 4M13.5 9.5l-4 4' },
  target: { label: 'Cel', icon: 'M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M8 4.5a3.5 3.5 0 1 0 0.01 0Z' },
  pets: { label: 'Zwierzaki', icon: 'M2.500 4.500L4.500 7H9.500L10.800 4.200 13 3.500l1 1.800-.7 1H12L11.200 8.200V13.500H9.800V10H6.200V13.500H4.800V8.500L4.500 7M12 4.800h.01' },
  boss: { label: 'HP bossa', icon: 'M2 6.500h12v3H2ZM8 2.500v2M5 3.500l1 1.500M11 3.500l-1 1.500M3 12.500h10' },
  alerts: { label: 'Alerty', icon: 'M4 11V7a4 4 0 0 1 8 0v4l1.500 1.500h-11ZM6.800 14h2.400' },
  buffs: { label: 'Bufy', icon: 'M8 2l1.800 3.700 4 .600-2.900 2.800.700 4L8 11.200 4.400 13.100l.7-4L2.200 6.300l4-.6Z' },
  partyBuffs: { label: 'Bufy drużyny', icon: 'M5.500 6a2 2 0 1 0 .01 0M10.500 6a2 2 0 1 0 .01 0M2 13c.5-2.200 2-3.300 3.500-3.300S8.500 10.800 9 13M7 13c.5-2.200 2-3.300 3.500-3.300S13.500 10.800 14 13' },
  debuffs: { label: 'Debuffy', icon: 'M8 2v7M8 12v.01M3 14h10L8 2Z' },
  cooldowns: { label: 'Cooldowny', icon: 'M8 2.500a5.500 5.500 0 1 0 .01 0M8 5v3.200l2.200 1.300' },
  stagger: { label: 'Stagger bossa', icon: 'M2 9.500h12v3H2ZM2 9.500h7v3H2ZM9.500 2.500 7 6h3L7.500 8.500' },
  classOverlay: { label: 'Nakładka klasy', icon: 'M8 1.500l5.500 3v7L8 14.500 2.500 11.500v-7ZM8 5v6' },
  castLog: { label: 'Użyte umiejętności', icon: 'M3 3.500h4v4H3ZM9 3.500h4v4H9ZM3 9.500h4v4H3ZM9.500 10.500l1.500 1.500 2-2.500' },
  cdPopups: { label: 'Powiadomienia o cooldownach', icon: 'M8 2.500a5.500 5.500 0 1 0 .01 0M5.800 8.200l1.600 1.600 3-3.200' },
  pvpSession: { label: 'Sesja PvP', icon: 'M8 2.500a3 3 0 1 0 .01 0M2.500 13.500c.6-3 2.700-4.500 5.500-4.500s4.900 1.500 5.500 4.500M11.500 2.500l2.500 2.500M14 2.500l-2.500 2.500' },
  timers: { label: 'Timery wydarzeń i bossów', icon: 'M8 4a5 5 0 1 0 .01 0M8 6.500V9l1.800 1.200M6.500 1.500h3M3 3.500l1.500 1.200M13 3.500l-1.500 1.200' },
  flight: { label: 'Czas lotu', icon: 'M2 5h7.500a1.800 1.800 0 1 0-1.800-1.800M2 8h10.500a1.800 1.800 0 1 1-1.800 1.800M2 11h5a1.600 1.600 0 1 1-1.600 1.600' },
  popups: { label: 'Powiadomienia o bufach', icon: 'M2.500 4h11v6h-6L4.500 12.500V10h-2ZM5 7h6' },
  summary: { label: 'Podsumowanie', icon: 'M3 2.500h10v11H3ZM5.500 5.500h5M5.500 8h5M5.500 10.500h3' },
};

const ICON_MOVE = 'M8 1.5v13M1.5 8h13M8 1.5L6 3.5M8 1.5l2 2M8 14.5l-2-2M8 14.5l2-2M1.5 8l2-2M1.5 8l2 2M14.5 8l-2-2M14.5 8l-2 2';
const ICON_RESET = 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3';
const ICON_HIDE = 'M1.5 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8ZM3 13L13 3';
const ICON_PIN ='M6 2h4l-.8 4 2.8 2.8H4L6.8 6ZM8 8.8V14';

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** The bar sits in the lower half of the screen: its labels and menus open above it. */
const OpenUp = createContext(false);

/** A quick name label under (or over) a toolbar button (the native tooltip takes a second to show). */
function Tip({ text }: { text: string }) {
  const up = useContext(OpenUp);
  return (
    <span
      role="tooltip"
      className={`pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 ${up ? 'bottom-full mb-2 -translate-y-1' : 'top-full mt-2 translate-y-1'} rounded-[7px] bg-panel-head px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap text-ink opacity-0 shadow-[0_6px_18px_oklch(0.1_0.02_255/0.6)] ring-1 ring-accent/40 transition-[opacity,transform] delay-100 duration-150 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100`}
    >
      {text}
    </span>
  );
}

/** Small green light in the corner: this window (or one of the group's) is on. */
const Lamp = () => (
  <span className="absolute top-0.5 right-0.5 size-[6px] rounded-full bg-good shadow-[0_0_6px_var(--color-good)] ring-1 ring-panel-head" aria-hidden="true" />
);

function ToolButton({ label, tip, active, lit, onClick, children, expanded }: {
  label: string;
  /** Short name in the hover label (label stays the full accessible name). */
  tip?: string;
  active?: boolean;
  lit?: boolean;
  expanded?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={expanded === undefined ? active : undefined}
      aria-expanded={expanded}
      onClick={onClick}
      className={`group relative grid size-7 place-items-center rounded-[6px] transition-[background-color,color] duration-150 hover:bg-row hover:text-ink ${
        active ? 'bg-accent/20 text-accent' : 'text-ink-dim'
      }`}
    >
      {children}
      {lit && <Lamp />}
      <Tip text={tip ?? label} />
    </button>
  );
}

/** Every floater without its own button on the bar sits under one button: a menu with their full names and switches. */
const EFFECT_PANELS = ['boss', 'stagger', 'alerts', 'summary', 'buffs', 'debuffs', 'partyBuffs', 'cooldowns', 'cdPopups', 'castLog', 'popups', 'classOverlay', 'timers', 'flight'] as const satisfies readonly PanelId[];
const EFFECT_NAMES: Record<(typeof EFFECT_PANELS)[number], string> = {
  boss: 'HP bossa',
  stagger: 'Stagger bossa',
  alerts: 'Alerty',
  summary: 'Podsumowanie walki',
  buffs: 'Twoje bufy',
  debuffs: 'Debuffy na bossie',
  partyBuffs: 'Bufy drużyny',
  cooldowns: 'Cooldowny umiejętności',
  cdPopups: 'Powiadomienia o cooldownach',
  castLog: 'Użyte umiejętności',
  popups: 'Powiadomienia o bufach',
  classOverlay: 'Nakładka klasy',
  timers: 'Timery wydarzeń i bossów',
  flight: 'Czas lotu',
};
const ICON_BURGER = 'M2.5 4h11M2.5 8h11M2.5 12h11';

function EffectsMenu({ snap }: { snap: OverlaySnapshot }) {
  const api = window.overlay;
  const [open, setOpen] = useState(false);
  const up = useContext(OpenUp);
  const panels = snap.settings.panels;
  const on = EFFECT_PANELS.filter((id) => panels[id].visible).length;
  return (
    <span className="relative">
      <ToolButton label="Floatery (menu)" tip={`Floatery${on > 0 ? ` · włączone ${on}` : ''}`} active={open} lit={on > 0} expanded={open} onClick={() => setOpen(!open)}>
        <span className="relative">
          <Icon d="M8 2 14 5 8 8 2 5ZM2 8l6 3 6-3M2 11l6 3 6-3" />
          <svg viewBox="0 0 16 16" width="8" height="8" className="absolute -right-1 -bottom-1 rounded-[2px] bg-panel-head" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d={ICON_BURGER} />
          </svg>
        </span>
      </ToolButton>
      {open && (
        <div data-hit="toolbar" role="menu" aria-label="Floatery" className={`absolute left-0 z-30 w-[17rem] ${up ? 'bottom-full mb-2' : 'top-full mt-2'} rounded-[10px] bg-panel-head p-1.5 shadow-[0_10px_28px_oklch(0.1_0.02_255/0.6)] ring-1 ring-line`}>
          {EFFECT_PANELS.map((id) => {
            const visible = panels[id].visible;
            return (
              <button
                key={id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={visible}
                onClick={() => api.updatePanel({ id, layout: { visible: !visible } })}
                className="flex w-full items-center gap-2.5 rounded-[7px] px-2 py-1.5 text-left text-[12.5px] font-semibold text-ink transition-colors duration-150 hover:bg-row"
              >
                <span className={visible ? 'text-accent' : 'text-ink-dim'}>
                  <Icon d={PANEL_META[id].icon} />
                </span>
                <span className="flex-1">{EFFECT_NAMES[id]}</span>
                <span className={`relative h-4 w-7 rounded-full transition-colors duration-150 ${visible ? 'bg-good/80' : 'bg-row ring-1 ring-line'}`} aria-hidden="true">
                  <span className={`absolute top-0.5 size-3 rounded-full bg-ink transition-[left] duration-150 ${visible ? 'left-3.5' : 'left-0.5'}`} />
                </span>
              </button>
            );
          })}
          <p className="m-0 px-2 pt-1 pb-0.5 text-[10.5px] text-ink-mute">Wygląd i opcje: Ustawienia → Floatery.</p>
        </div>
      )}
    </span>
  );
}

/** Windows with their own button on the bar. */
const BAR_PANELS = ['meter', 'pvpSession', 'target', 'pets'] as const satisfies readonly PanelId[];

const Sep = () => <span className="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />;

const ICON_HISTORY = 'M2.5 8a5.5 5.5 0 1 0 1.7-4M2.5 2.5v3h3M8 5v3.2l2.2 1.3';

const ICON_SETTINGS = 'M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6M10 3v3M6 10v3';

export function Toolbar({
  snap,
  shown,
  historyOpen,
  onHistory,
  settingsOpen,
  onSettings,
}: {
  snap: OverlaySnapshot;
  shown: boolean;
  historyOpen: boolean;
  onHistory: () => void;
  settingsOpen: boolean;
  onSettings: () => void;
}) {
  const api = window.overlay;
  const { settings, editMode, pinned } = snap;
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ startX: number; startY: number; x: number; y: number } | null>(null);
  const pos = draft ?? settings.toolbar;

  const begin = (e: PointerEvent<HTMLElement>) => {
    if (!editMode && !snap.altMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    api.setMouseCapture(true);
    drag.current = { startX: e.clientX, startY: e.clientY, ...settings.toolbar };
    setDraft(settings.toolbar);
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    setDraft({
      x: Math.min(Math.max(0, d.x + e.clientX - d.startX), window.innerWidth - 120),
      y: Math.min(Math.max(0, d.y + e.clientY - d.startY), window.innerHeight - 40),
    });
  };
  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    api.setMouseCapture(false);
    if (draft) api.updateSettings({ toolbar: { x: Math.round(draft.x), y: Math.round(draft.y) } });
    setDraft(null);
  };
  const step = (delta: number) =>
    api.updateSettings({ opacity: Math.round(Math.min(1, Math.max(0.05, settings.opacity + delta)) * 100) / 100 });

  const up = pos.y > window.innerHeight / 2;
  return (
    <OpenUp.Provider value={up}>
    <nav
      data-hit="toolbar"
      aria-label="Pasek Aion Assist"
      className={`absolute top-0 left-0 flex h-9 items-center gap-0.5 rounded-[10px] bg-panel-head/95 px-1.5 shadow-[0_6px_20px_oklch(0.1_0.02_255/0.5)] ring-1 transition-opacity duration-150 ${
        editMode || snap.altMode ? 'ring-accent/80' : 'ring-line'
      }`}
      style={{ transform: `translate(${pos.x}px, ${pos.y}px)`, opacity: shown ? 1 : 0, pointerEvents: shown ? 'auto' : 'none' }}
    >
      <span
        className={`flex items-center gap-1.5 pr-1.5 pl-0.5 text-[12px] font-bold text-ink ${editMode || snap.altMode ? 'cursor-move touch-none' : ''}`}
        title={editMode || snap.altMode ? 'Przeciągnij, aby przesunąć pasek' : undefined}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M8 1l7 7-7 7-7-7Z" fill="var(--color-accent)" />
          <path d="M8 4.5l3.5 3.5L8 11.5 4.5 8Z" fill="var(--color-panel-head)" />
        </svg>
        Aion Assist
      </span>
      <Sep />
      {BAR_PANELS.map((id) => (
        <ToolButton
          key={id}
          label={`${settings.panels[id].visible ? 'Ukryj' : 'Pokaż'} okno ${PANEL_META[id].label}`}
          tip={PANEL_META[id].label}
          active={settings.panels[id].visible}
          lit={settings.panels[id].visible}
          onClick={() => api.updatePanel({ id, layout: { visible: !settings.panels[id].visible } })}
        >
          {id === 'pvpSession' ? (
            <span className="text-[10.5px] leading-none font-extrabold tracking-[0.02em]" aria-hidden="true">
              PVP
            </span>
          ) : (
            <Icon d={PANEL_META[id].icon} />
          )}
        </ToolButton>
      ))}
      <EffectsMenu snap={snap} />
      <ToolButton label={historyOpen ? 'Zamknij historię dungeonów' : 'Historia dungeonów i bossów'} active={historyOpen} onClick={onHistory}>
        <Icon d={ICON_HISTORY} />
      </ToolButton>
      <ToolButton label="Optymalizator Daevanion (osobne okno)" tip="Daevanion" onClick={() => window.daevanion.open()}>
        <Icon d="M3 3h3v3H3zM10 3h3v3h-3zM3 10h3v3H3zM10 10h3v3h-3zM6 4.5h4M4.5 6v4M11.5 6v4M6 11.5h4" />
      </ToolButton>
      <ToolButton label={settingsOpen ? 'Zamknij ustawienia' : 'Ustawienia aplikacji'} active={settingsOpen} onClick={onSettings}>
        <Icon d={ICON_SETTINGS} />
      </ToolButton>
      <Sep />
      <ToolButton label="Zmniejsz krycie" onClick={() => step(-0.05)}>
        <Icon d="M3.5 8h9" />
      </ToolButton>
      <span className="num w-9 text-center text-[11px] text-ink-dim" aria-label="Krycie">
        {Math.round(settings.opacity * 100)}%
      </span>
      <ToolButton label="Zwiększ krycie" onClick={() => step(0.05)}>
        <Icon d="M3.5 8h9M8 3.5v9" />
      </ToolButton>
      <Sep />
      <ToolButton label={editMode ? 'Zablokuj układ (zapisz pozycje)' : 'Przestaw układ'} active={editMode} onClick={() => api.toggleEditMode()}>
        <Icon d={ICON_MOVE} />
      </ToolButton>
      <ToolButton label={pinned ? 'Odepnij (auto-ukrywanie)' : 'Przypnij (zawsze widoczna)'} active={pinned} onClick={() => api.setPinned(!pinned)}>
        <Icon d={ICON_PIN} />
      </ToolButton>
      <ToolButton
        label={`${snap.overlayMode === 'hide' ? 'Pokaż okna' : 'Ukryj wszystkie okna'} (${acceleratorLabel(settings.hotkeys.hideAll)})`}
        active={snap.overlayMode === 'hide'}
        onClick={() => api.setOverlayMode(snap.overlayMode === 'hide' ? 'auto' : 'hide')}
      >
        <Icon d={ICON_HIDE} />
      </ToolButton>
      <ToolButton
        label="Wyzeruj DPS i starcie PvP"
        onClick={() => {
          api.resetMeter();
          api.resetPvp();
        }}
      >
        <Icon d={ICON_RESET} />
      </ToolButton>
    </nav>
    </OpenUp.Provider>
  );
}
