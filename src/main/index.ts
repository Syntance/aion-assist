import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { effectGroup, effectInfo, effectMark, gameCatalog, skillInfo, skillMark } from './gameData';
import { release } from 'node:os';
import { join } from 'node:path';
import { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, shell, ipcMain, Menu, nativeImage, screen, Tray, utilityProcess } from 'electron';
import { DemoSource, demoLookup } from '@core/demo';
import { buildDetail, Engine, isWorldNpc } from '@core/engine/engine';
import type { CaptureToMain, MainToCapture } from '@shared/captureMessages';
import { IPC } from '@shared/ipc';
import { DAEVANION_IPC } from '@shared/daevanion/ipc';
import { adjustGuide, guideAdjustSchema, guideBounds, guideSchema, placementFor, type DaevanionGuide, type GuideView, type ScanResult } from '@shared/daevanion/guide';
import { cellScore, classifyOwned, fitGrid } from '@shared/daevanion/scan';
import {
  hitRectsSchema,
  kdaActionSchema,
  nameKindSchema,
  overlayModeSchema,
  DEFAULT_CLASS_OVERLAY,
  panelPatchSchema,
  settingsPatchSchema,
  type CaptureStatus,
  type HistoryData,
  type NamesData,
  type OverlayMode,
  type OverlaySnapshot,
  type BuffView,
  type EffectsSnapshot,
  type PanelId,
  type ClassName,
  type PlayerDetail,
  type BossRecord,
  type EncounterRecord,
} from '@shared/types';
import { PetBook, petForMonster } from '@core/pets/petBook';
import type { GameEvent } from '@core/protocol/events';
import { fpsGroupState, grantFpsAccess, logOffWindows } from './fpsAccess';
import { Logger } from './log';
import { Updater } from './updater';
import { Armory } from './armory';
import { NpcCatalog } from './catalog';
import { NPC_SEED } from './data/npcSeed';
import { importCatalogFromAbyss } from './catalogImport';
import { FpsMeter } from './fps';
import { HistoryStore, NamesStore } from './history';
import { loadPetStore, savePetStore } from './petStore';
import { readPetTrackerProfiles } from './petTrackerImport';
import { readContext, readIdentity, readOpcodeOverrides, Store, writeContext, writeIdentity } from './store';
import { acceleratorLabel } from '@shared/keys';
import { onlySent } from '@shared/patch';
import { dpsSeconds, type DpsMode } from '@shared/dps';
import { focusWindow, getCursorState, getForegroundWindow } from './win32';

const POLL_MS = 150;
const SNAPSHOT_MS = 250;
const SAVE_MS = 5_000;
const SELF_REFRESH_MS = 10 * 60_000;

/** Tried in order; Ctrl+Shift+M is often taken (Discord: toggle mute). */
const HOTKEY_MARK_CANDIDATES = ['Control+Shift+M', 'Control+Alt+M', 'Control+Shift+F9', 'F9'];
const demoMode = process.argv.includes('--demo');
const discoverMode = !demoMode && process.argv.includes('--discover');
const shotPath = process.argv.find((a) => a.startsWith('--shot='))?.slice('--shot='.length) ?? null;

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
/** Set by main(): what happens when the user starts a second copy (the running one speaks up). */
let announceRunning: (() => void) | null = null;
let editMode = false;
let pinned = demoMode || shotPath !== null;
let visible = false;
/** Manual override from the control window: the overlay sometimes drops out (e.g. while AFK). */
let overlayMode: OverlayMode = 'auto';
/** The game window is in the foreground: the toolbar shows even while menus are open. */
let gameFocused = false;
/** A text box in the overlay has focus (renaming, game title): the window is focusable meanwhile. */
let textInput = false;
/** Always false now: the game blocks outside key-state reads, so a "hold a key" mode cannot work (the pin hotkey replaces it). */
const altMode = false;
/** Rectangles (window DIP coords) that catch clicks; the rest of the window is click-through. */
let hitRects: { x: number; y: number; w: number; h: number }[] = [];
/** A window opened by the user is on screen: the mouse works over it without holding Alt (the game's cursor may be hidden). */
let windowsOpen = false;
/** The game's window, remembered so the focus can go back to it when the overlay's own windows close. */
let gameHwnd: bigint | null = null;
/** A drag is running: keep the mouse captured even outside the rectangles. */
let forceCapture = false;
let capturing = false;
const HIT_POLL_MS = 30;
let capture: CaptureStatus = { state: demoMode ? 'demo' : 'starting', detail: null, port: null };
/** Discovery mode: the marker hotkey that actually registered, shown on the overlay. */
let markHint: string | null = null;

/** False in a second copy of the app: it must exit without touching hotkeys, files or capture. */
const primaryInstance = app.requestSingleInstanceLock();
let markCount = 0;
const discoveryHint = (): string => `Odkrywanie · znacznik: ${markHint ?? 'BRAK SKRÓTU'} · ${markCount}×`;

function main(): void {
  // Makes the running app belong to the pinned taskbar icon / shortcut (the installer uses the same id).
  app.setAppUserModelId('app.aionassist.overlay');
  const store = new Store(app.getPath('userData'), !demoMode && shotPath === null);
  const settings = () => store.data.settings;
  const armory = new Armory();
  const persistData = !demoMode && shotPath === null;
  const history = new HistoryStore(app.getPath('userData'), persistData, () => store.data.settings.dpsMode);
  const names = new NamesStore(app.getPath('userData'), persistData);
  const petFile = loadPetStore(app.getPath('userData'), persistData);
  const pets = new PetBook({
    store: petFile.data,
    rowLimit: () => settings().petsRows,
    hideMaxed: () => settings().petsHideMaxed,
    sortMax: () => settings().petsSortMax,
  });
  /** Copies the collection from the standalone PetTracker app for the current character; returns how many pets were taken. */
  const importPetTracker = (): number => {
    const name = pets.currentCharacter;
    if (!name) return 0;
    const match = readPetTrackerProfiles(process.env.LOCALAPPDATA).find((p) => p.character === name);
    return match ? pets.importPets(match.pets, Date.now()) : 0;
  };
  const log = new Logger(app.getPath('userData'), () => settings().debugLog);
  appLog = log;
  log.info(`start v${app.getVersion()} electron ${process.versions.electron} ${process.platform} ${release()} packaged=${app.isPackaged} demo=${demoMode} discover=${discoverMode}`);
  /** Events decoded since the last detailed-log line, by type. */
  const eventCounts = new Map<string, number>();
  const updater = new Updater(
    () => push(),
    () => settings().autoUpdate && !demoMode && shotPath === null,
    (level, text) => (level === 'WARN' ? log.warn(text) : log.info(text)),
  );
  const fpsMeter = new FpsMeter();
  /** Starts or stops the frame tracing to follow the setting (it only runs while the FPS option is on). */
  const syncFps = (): void => {
    if (demoMode || shotPath !== null) return;
    if (settings().showFps) fpsMeter.start();
    else if (fpsMeter.state !== 'off') fpsMeter.stop();
  };
  syncFps();
  // Frame tracing sometimes fails to come up right after an update or a crash (a leftover session, the old process still
  // closing). A failed start (not a missing permission) is simply tried again, so no restart of the app is needed.
  let fpsRetries = 0;
  let lastFpsState = fpsMeter.state;
  setInterval(() => {
    if (fpsMeter.state !== lastFpsState) {
      lastFpsState = fpsMeter.state;
      log.info(`fps: ${fpsMeter.state}${fpsMeter.lastCode ? ` (code ${fpsMeter.lastCode})` : ''}`);
    }
    if (demoMode || shotPath !== null || !settings().showFps) return;
    if (fpsMeter.state === 'running') {
      fpsRetries = 0;
      return;
    }
    if (fpsMeter.state === 'error' && fpsRetries < 30) {
      fpsRetries++;
      fpsMeter.stop();
      fpsMeter.start();
    }
  }, 8_000);
  const catalog = new NpcCatalog(app.getPath('userData'), NPC_SEED);
  /** A name you typed wins over the catalog's. */
  const npcName = (code: number): string | null => names.get().npcs[String(code)] ?? catalog.npc(code)?.name ?? null;

  /** A skill's name (one you gave it, else the official site's, else the game data's) and icon. */
  const skillView = (skill: number): { name: string | null; icon: string | null } => {
    const info = skillInfo(skill);
    return { name: names.get().skills[String(skill)] ?? info.name, icon: info.icon };
  };
  /** Effects never shown as buffs: the dodge roll (all its variants) is only noise there. */
  const HIDDEN_BUFF = /^Dodge\b/;
  /** Buff and cooldown names and icons: a name you gave the effect id wins, else the game data, else the skill it comes from. */
  const withEffectNames = (e: EffectsSnapshot): EffectsSnapshot => {
    const skills = names.get().skills;
    const buff = (b: BuffView): BuffView => {
      const info = effectInfo(b.id, b.skill);
      const own = skills[String(b.id)] ?? (b.skill !== null ? skills[String(b.skill)] : undefined);
      return { ...b, key: info.key, name: skills[String(b.id)] ?? info.name ?? own ?? null, icon: info.icon, kind: info.kind };
    };
    const shown = (list: BuffView[]): BuffView[] => list.map(buff).filter((b) => !(b.name && HIDDEN_BUFF.test(b.name)));
    return {
      self: shown(e.self),
      party: e.party.map((p) => ({ ...p, buffs: shown(p.buffs) })),
      partyHp: e.partyHp,
      casts: e.casts.map((c) => ({ ...c, ...skillView(c.skill) })),
      target: shown(e.target),
      enemy: e.enemy && {
        ...e.enemy,
        effects: e.enemy.effects
          .map((b) => {
            const named = buff(b);
            const group = effectGroup(b.id, named.kind, b.ours);
            const mark = effectMark(b.id, group);
            return { ...named, amount: mark === 'shield' ? b.amount : undefined, ours: b.ours, group, mark, name: named.name ?? (group === 'immune' ? 'Nietykalność' : null) };
          })
          // the dodge roll and the game's own sub-second markers say nothing about what the opponent used
          .filter((b) => !(b.name && HIDDEN_BUFF.test(b.name)) && !(b.durationMs !== null && b.durationMs < 500 && b.group !== 'control')),
        cooldowns: e.enemy.cooldowns.map((c) => ({ ...c, ...skillView(c.skill), mark: skillMark(c.skill) })),
        uses: e.enemy.uses.map((u) => ({ ...u, ...skillView(u.skill), mark: skillMark(u.skill) })),
      },
      cooldowns: e.cooldowns.map((c) => ({ ...c, ...skillView(c.skill) })),
      known: e.known.map((k) => ({ ...k, ...skillView(k.skill) })),
    };
  };
  const knownDungeon = (mapId: number): boolean | null => (catalog.size === 0 ? null : catalog.dungeon(mapId) !== null);
  /**
   * Monsters with no pet in either table, once per code with the map they were on: after a game update this shows which
   * new monsters the pet list is missing (2026-12-22: the user saw no pets in the new dungeons). Capped per run.
   */
  const unknownMonsters = new Set<number>();
  let monsterMap: number | null = null;
  let lastWorldMap = '';
  const noteUnknownMonster = (ev: GameEvent): void => {
    if (ev.t === 'fieldBosses') {
      const line = `world map: ${ev.mapId}, bosses ${ev.bosses.length}`;
      if (line !== lastWorldMap) log.info(line);
      lastWorldMap = line;
      return;
    }
    if (ev.t === 'mapLoad') {
      monsterMap = ev.mapId;
      log.info(`map: ${ev.mapId}${knownDungeon(ev.mapId) ? ' (dungeon)' : ''}`);
      return;
    }
    if (ev.t !== 'npc' || ev.owner !== null || unknownMonsters.has(ev.code) || unknownMonsters.size >= 400) return;
    if (petForMonster(ev.code) !== undefined) return;
    unknownMonsters.add(ev.code);
    log.info(`monster without pet: ${ev.code} ${npcName(ev.code) ?? '?'} map=${monsterMap ?? '?'}`);
  };
  const fixHistory = (): void => {
    if (catalog.size > 0) history.normalize(isWorldNpc, knownDungeon);
  };
  fixHistory();

  const DUMMY_NAME = /scarecrow|punching bag/i;
  /** Your best DPS on each boss, per way of timing it; before there is one, the saved history gives it. */
  let bossRecord: BossRecord | null = null;
  const ownDps = (rec: EncounterRecord, mode: DpsMode): number | null => {
    const row = rec.rows.find((r) => r.isSelf);
    return row && rec.durationMs >= 15_000 ? Math.round(row.damage / dpsSeconds(rec.durationMs, row.joinedMs, row.lastMs, { mode })) : null;
  };
  function noteRecord(rec: EncounterRecord): void {
    if (rec.kind === 'pvp' || rec.npcCode === null || catalog.npc(rec.npcCode)?.boss !== true) return;
    const name = npcName(rec.npcCode);
    if (name === null || DUMMY_NAME.test(name)) return;
    const mode = settings().dpsMode;
    const dps = ownDps(rec, mode);
    if (dps === null || dps <= 0) return;
    const bests = (store.data.bests ??= {});
    const key = `${mode}:${rec.npcCode}`;
    const previous = bests[key] ?? Math.max(0, ...history.encounters().filter((e) => e.npcCode === rec.npcCode).map((e) => ownDps(e, mode) ?? 0));
    if (dps > previous && previous > 0) bossRecord = { id: rec.id, boss: name, dps, previous };
    bests[key] = Math.max(dps, previous);
    store.saveSoon();
  }

  const engine: Engine = new Engine({
    store: store.data,
    knownDungeon,
    fightIdleMs: () => settings().fightIdleSec * 1000,
    dpsMode: () => settings().dpsMode,
    debugLog: (text) => log.info(text),
    pvpIdleMs: () => settings().pvpIdleSec * 1000,
    bossOnly: () => settings().historyBossOnly,
    npcName,
    npcBoss: (code) => catalog.npc(code)?.boss ?? null,
    npcDummy: (code) => DUMMY_NAME.test(npcName(code) ?? ''),
    trainingSec: () => (settings().training.enabled ? settings().training.seconds : null),
    onEncounter: (record) => {
      noteRecord(record);
      history.add(record);
    },
    requestLookup: (name, server) => {
      if (demoMode) {
        setTimeout(() => engine.applyLookup(name, demoLookup(name), Date.now()), 600);
        return true;
      }
      if (!settings().armoryLookup) return false;
      armory.lookup(name, server, settings().region, (outcome) => engine.applyLookup(name, outcome, Date.now()));
      return true;
    },
  });

  // --- overlay window -------------------------------------------------------------

  /**
   * The overlay covers its monitor except for the last pixel row. A topmost window that covers a monitor
   * exactly can make Windows think a full-screen app is running (it then hides the taskbar and stops
   * notifications); one pixel short, it never does.
   */
  /** One pixel short of the screen, so Windows does not take the overlay for a fullscreen app (that hides the taskbar in a windowed game). */
  const overlayBounds = (b: Electron.Rectangle, cover = false): Electron.Rectangle => ({ x: b.x, y: b.y, width: b.width, height: cover ? b.height : b.height - 1 });
  const display = screen.getPrimaryDisplay();
  win = new BrowserWindow({
    ...overlayBounds(display.bounds),
    title: 'Aion Assist',
    transparent: !shotPath,
    backgroundColor: shotPath ? '#27313a' : '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => win?.showInactive());

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(__dirname, '../renderer/index.html'));

  // --- app window (taskbar) -------------------------------------------------------
  // The overlay itself is a transparent click-through window with no taskbar button, so nothing would show
  // the app is running. This ordinary window has one, holds the settings, and closing it only minimizes it.
  let quitting = false;
  let controlWin: BrowserWindow | null = null;
  if (!demoMode && shotPath === null) {
    const size = settings().controlWindow;
    // never larger than the screen it opens on (a size saved on a bigger monitor)
    const area = screen.getPrimaryDisplay().workAreaSize;
    controlWin = new BrowserWindow({
      width: Math.min(size.w, area.width),
      height: Math.min(size.h, area.height),
      minWidth: 760,
      minHeight: 560,
      resizable: true,
      maximizable: true,
      title: 'Aion Assist',
      backgroundColor: '#141d27',
      autoHideMenuBar: true,
      show: false,
      webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    controlWin.removeMenu();
    controlWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    controlWin.webContents.on('will-navigate', (e) => e.preventDefault());
    controlWin.once('ready-to-show', () => {
      if (size.maximized) controlWin?.maximize();
      controlWin?.show();
    });
    // the size the user leaves it at is kept for the next start
    const keepSize = (): void => {
      if (!controlWin || controlWin.isDestroyed() || controlWin.isMinimized()) return;
      const maximized = controlWin.isMaximized();
      const [w, h] = maximized ? [size.w, size.h] : controlWin.getSize();
      const next = { w: Math.max(600, Math.round(w ?? size.w)), h: Math.max(400, Math.round(h ?? size.h)), maximized };
      const cur = store.data.settings.controlWindow;
      if (cur.w === next.w && cur.h === next.h && cur.maximized === next.maximized) return;
      store.data.settings.controlWindow = next;
      size.w = next.w;
      size.h = next.h;
      store.saveSoon();
    };
    controlWin.on('resized', keepSize);
    controlWin.on('maximize', keepSize);
    controlWin.on('unmaximize', keepSize);
    controlWin.on('close', (e) => {
      if (quitting) return;
      e.preventDefault();
      controlWin?.minimize();
    });
    if (!app.isPackaged && devUrl) void controlWin.loadURL(`${devUrl}?control=1`);
    else void controlWin.loadFile(join(__dirname, '../renderer/index.html'), { query: { control: '1' } });
    app.on('before-quit', () => {
      quitting = true;
    });
  }
  const showControlWindow = (): void => {
    if (!controlWin || controlWin.isDestroyed()) return;
    if (controlWin.isMinimized()) controlWin.restore();
    controlWin.show();
    controlWin.focus();
  };

  // --- Daevanion optimizer (its own ordinary window) and its in-game guide ------------
  let daevWin: BrowserWindow | null = null;
  let daevGuide: DaevanionGuide | null = null;
  /** The game window's rectangle (screen pixels), last seen while the game was in front. */
  let gameRect: { left: number; top: number; right: number; bottom: number } | null = null;
  const openDaevanion = (): void => {
    if (daevWin && !daevWin.isDestroyed()) {
      if (daevWin.isMinimized()) daevWin.restore();
      daevWin.show();
      daevWin.focus();
      return;
    }
    const area = screen.getPrimaryDisplay().workAreaSize;
    daevWin = new BrowserWindow({
      width: Math.min(1320, area.width),
      height: Math.min(860, area.height),
      minWidth: 980,
      minHeight: 640,
      title: 'Optymalizator Daevanion',
      backgroundColor: '#141d27',
      autoHideMenuBar: true,
      show: false,
      webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    daevWin.removeMenu();
    daevWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    daevWin.webContents.on('will-navigate', (e) => e.preventDefault());
    daevWin.once('ready-to-show', () => daevWin?.show());
    daevWin.on('closed', () => {
      daevWin = null;
    });
    if (!app.isPackaged && devUrl) void daevWin.loadURL(`${devUrl}?daevanion=1`);
    else void daevWin.loadFile(join(__dirname, '../renderer/index.html'), { query: { daevanion: '1' } });
  };
  let daevScanning = false;
  const guideView = (): GuideView => {
    if (!daevGuide || !win || win.isDestroyed()) return { guide: daevGuide, area: null, scanning: daevScanning };
    const b = win.getBounds();
    // until the game was seen in front, the guide assumes it fills the overlay's monitor
    if (!gameRect) return { guide: daevGuide, area: { x: 0, y: 0, w: b.width, h: b.height }, scanning: daevScanning };
    const dip = screen.screenToDipRect(null, { x: gameRect.left, y: gameRect.top, width: gameRect.right - gameRect.left, height: gameRect.bottom - gameRect.top });
    return { guide: daevGuide, area: { x: dip.x - b.x, y: dip.y - b.y, w: dip.width, h: dip.height }, scanning: daevScanning };
  };
  /**
   * Reads the unlocked glyphs from the screen under the lined-up guide: hides the guide for a moment, takes an
   * ordinary screenshot of the monitor (the same Windows capture any screenshot tool uses), scores each glyph square.
   */
  const scanBoard = async (): Promise<ScanResult> => {
    const guide = daevGuide;
    const view = guideView();
    if (!guide || !view.area || !win || win.isDestroyed()) return { title: guide?.title ?? '', owned: [], sure: false, placement: null, error: 'Najpierw pokaż przewodnik i dopasuj go do planszy w grze.' };
    const area = view.area;
    const wb = win.getBounds();
    const box = guideBounds(area, guide.placement);
    const boardDip = { x: wb.x + box.x, y: wb.y + box.y, width: box.w, height: box.h };
    const display = screen.getDisplayMatching({ x: Math.round(boardDip.x), y: Math.round(boardDip.y), width: Math.round(boardDip.width), height: Math.round(boardDip.height) });
    daevScanning = true;
    pushGuide();
    // the optimizer window must not cover the board on the screenshot
    const optimizer = daevWin && !daevWin.isDestroyed() && daevWin.isVisible() && !daevWin.isMinimized() ? daevWin : null;
    optimizer?.hide();
    try {
      await new Promise((r) => setTimeout(r, 350)); // let the screen repaint without the guide and the window
      const scale = display.scaleFactor;
      const size = { width: Math.round(display.bounds.width * scale), height: Math.round(display.bounds.height * scale) };
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
      const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
      if (!source || source.thumbnail.isEmpty()) return { title: guide.title, owned: [], sure: false, placement: null, error: 'Nie udało się zrobić zrzutu ekranu.' };
      const shot = source.thumbnail;
      const { width, height } = shot.getSize();
      const k = width / display.bounds.width; // thumbnail pixels per DIP
      const bitmap = shot.toBitmap();
      const hand = { x: (boardDip.x - display.bounds.x) * k, y: (boardDip.y - display.bounds.y) * k, cell: (boardDip.width / 15) * k };
      const grid = fitGrid(bitmap, width, height, guide.cells, hand);
      const half = grid.cell * 0.26; // the middle of the glyph, inside its frame
      const samples = guide.cells.map(([id, row, col]) => ({ id, row, col, score: cellScore(bitmap, width, height, grid.x + (col - 0.5) * grid.cell, grid.y + (row - 0.5) * grid.cell, half) }));
      const out = classifyOwned(samples, guide.start);
      // move the guide onto the glyphs it was snapped to
      const placement = placementFor(area, { x: grid.x / k + display.bounds.x - wb.x, y: grid.y / k + display.bounds.y - wb.y, w: (grid.cell * 15) / k });
      if (daevGuide === guide) daevGuide = { ...guide, placement };
      log.info(`daevanion scan ${guide.title}: ${out.owned.length} owned, sure=${out.sure}, grid ${JSON.stringify(hand)} -> ${JSON.stringify(grid)}`);
      return { title: guide.title, owned: out.owned, sure: out.sure, placement, error: null };
    } catch (err) {
      log.warn(`daevanion scan failed: ${String(err)}`);
      return { title: guide.title, owned: [], sure: false, placement: null, error: 'Odczyt ekranu się nie udał.' };
    } finally {
      daevScanning = false;
      pushGuide();
      optimizer?.showInactive();
    }
  };
  const pushGuide = (): void => {
    const view = guideView();
    for (const w of [win, daevWin]) if (w && !w.isDestroyed()) w.webContents.send(DAEVANION_IPC.guide, view);
  };
  ipcMain.on(DAEVANION_IPC.open, () => openDaevanion());
  let scanBusy = false;
  ipcMain.on(DAEVANION_IPC.scan, () => {
    if (scanBusy) return;
    scanBusy = true;
    void scanBoard().then((result) => {
      scanBusy = false;
      if (!daevWin || daevWin.isDestroyed()) openDaevanion();
      const target = daevWin;
      if (!target) return;
      const send = (): void => target.webContents.send(DAEVANION_IPC.scanned, result);
      if (target.webContents.isLoading()) target.webContents.once('did-finish-load', send);
      else send();
    });
  });
  ipcMain.handle(DAEVANION_IPC.current, () => guideView());
  ipcMain.handle(DAEVANION_IPC.context, () => ({ cls: engine.selfSnapshot()?.className ?? null }));
  ipcMain.on(DAEVANION_IPC.setGuide, (_e, raw: unknown) => {
    if (raw === null) daevGuide = null;
    else {
      const parsed = guideSchema.safeParse(raw);
      if (!parsed.success) return;
      daevGuide = parsed.data;
    }
    pushGuide();
  });
  ipcMain.on(DAEVANION_IPC.adjust, (_e, raw: unknown) => {
    if (!daevGuide) return;
    const parsed = guideAdjustSchema.safeParse(raw);
    if (!parsed.success) return;
    daevGuide = adjustGuide(daevGuide, parsed.data);
    pushGuide();
  });

  // --- snapshot -------------------------------------------------------------------

  function snapshot(): OverlaySnapshot {
    const now = Date.now();
    return {
      visible,
      editMode,
      gameFocused,
      altMode,
      overlayMode,
      death: settings().deathPopup ? engine.deathSnapshot(now, settings().deathPopupClose === 'respawn') : null,
      selfDead: engine.selfDead(),
      pets: pets.snapshot(now, settings().petsMode),
      update: updater.snapshot,
      odyle: engine.odyleSnapshot(),
      hotkeyConflicts,
      ping: engine.pingSnapshot(now),
      fps: demoMode ? { value: 96 + Math.round(Math.sin(now / 1500) * 6), state: 'running' } : { value: fpsMeter.value(now), state: fpsMeter.state },
      pinned,
      capture,
      self: engine.selfSnapshot(),
      meter: engine.meterSnapshot(now),
      pvp: engine.pvpSnapshot(now),
      lobby: engine.lobbySnapshot(),
      effects: withEffectNames(engine.effectsSnapshot(now)),
      daily: engine.dailySnapshot(now),
      flight: engine.flightSnapshot(now),
      training: engine.trainingSnapshot(now),
      record: bossRecord,
      fieldBosses: engine.fieldBossSnapshot(),
      settings: settings(),
    };
  }
  const push = (): void => {
    const snap = snapshot();
    if (win && !win.isDestroyed()) win.webContents.send(IPC.snapshot, snap);
    if (controlWin && !controlWin.isDestroyed() && !controlWin.isMinimized()) controlWin.webContents.send(IPC.snapshot, snap);
  };

  // --- auto-hide ------------------------------------------------------------------

  function followGameWindow(rect: { left: number; top: number; right: number; bottom: number }): void {
    if (!win) return;
    const center = screen.screenToDipPoint({
      x: Math.round((rect.left + rect.right) / 2),
      y: Math.round((rect.top + rect.bottom) / 2),
    });
    const target = overlayBounds(screen.getDisplayNearestPoint(center).bounds);
    const current = win.getBounds();
    if (current.x !== target.x || current.y !== target.y || current.width !== target.width || current.height !== target.height) {
      win.setBounds(target);
    }
  }

  function poll(): void {
    const fg = getForegroundWindow();
    const focused = textInput || windowsOpen || (fg !== null && fg.title.toLowerCase().includes(settings().gameTitle.toLowerCase()));
    const overlayHasFocus = textInput || windowsOpen;
    if (fg && !overlayHasFocus && fg.title.toLowerCase().includes(settings().gameTitle.toLowerCase())) {
      gameHwnd = fg.hwnd;
      const r = fg.rect;
      if (r && (!gameRect || r.left !== gameRect.left || r.top !== gameRect.top || r.right !== gameRect.right || r.bottom !== gameRect.bottom)) {
        gameRect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        if (daevGuide) pushGuide();
      }
    }
    if (focused && !overlayHasFocus && fg?.rect && !editMode && !pinned) followGameWindow(fg.rect);
    if (focused && !overlayHasFocus && fg?.pid != null) fpsMeter.setPid(fg.pid);
    let next = editMode || pinned;
    if (!next && focused) next = !(settings().hideOnCursor && getCursorState().visible);
    if (overlayMode === 'show') next = true;
    else if (overlayMode === 'hide' && !editMode) next = false;
    if (focused !== gameFocused) {
      gameFocused = focused;
      push();
    }
    if (next !== visible) {
      visible = next;
      push();
    }
  }

  /**
   * Click-through hit test done here instead of relying on mouse-move forwarding (unreliable
   * on transparent windows): the window catches the mouse only while the cursor is over a
   * reported rectangle (panels, toolbar), or during a drag.
   */
  function hitTest(): void {
    if (!win || win.isDestroyed()) return;
    if (editMode) return; // edit mode catches everything
    let over = forceCapture;
    if (!over && gameFocused) {
      const cur = getCursorState();
      // only meaningful while a cursor exists: Alt held or a menu open
      if (cur.visible || altMode || windowsOpen) {
        const dip = screen.screenToDipPoint({ x: cur.x, y: cur.y });
        const b = win.getBounds();
        const x = dip.x - b.x;
        const y = dip.y - b.y;
        over = hitRects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
      }
    }
    if (over !== capturing) {
      capturing = over;
      win.setIgnoreMouseEvents(!over, { forward: true });
    }
  }

  function setEditMode(on: boolean): void {
    if (!win || editMode === on) return;
    editMode = on;
    if (on) {
      win.setIgnoreMouseEvents(false);
      win.setFocusable(true);
      win.focus();
    } else {
      win.setIgnoreMouseEvents(true, { forward: true });
      capturing = false;
      win.setFocusable(false);
      win.blur();
      if (gameHwnd !== null) focusWindow(gameHwnd);
      store.save();
    }
    poll();
    push();
    refreshTray();
  }

  function setPinned(on: boolean): void {
    pinned = on;
    poll();
    push();
    refreshTray();
  }

  // Launching the app again while it runs: a notification from the tray icon, and for a few seconds the
  // windows are shown even if the game is not in front, so it is plain that the app is alive.
  announceRunning = () => {
    if (controlWin && !controlWin.isDestroyed()) {
      showControlWindow();
      return;
    }
    tray?.displayBalloon({ title: 'Aion Assist już działa', content: 'Okna pojawiają się, gdy gra jest na wierzchu.' });
    if (!pinned) {
      setPinned(true);
      setTimeout(() => setPinned(false), 8000);
    }
  };
  ipcMain.on(IPC.quitApp, () => app.quit());
  ipcMain.handle(IPC.importPetTracker, () => {
    const n = importPetTracker();
    push();
    return n;
  });
  ipcMain.handle(IPC.fpsAccess, async (_e, action: unknown) => {
    if (action === 'grant') {
      const result = await grantFpsAccess();
      log.info(`fps access: ${result}`);
      return result;
    }
    if (action === 'logoff') {
      log.info('fps access: signing out of Windows');
      logOffWindows();
      return 'granted' as const;
    }
    return fpsGroupState();
  });
  ipcMain.on(IPC.openLogFolder, () => void shell.openPath(app.getPath('userData')));
  ipcMain.handle(IPC.saveReport, async () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const target = controlWin && !controlWin.isDestroyed() ? controlWin : win;
    const options = { title: 'Zapisz raport diagnostyczny', defaultPath: join(app.getPath('desktop'), `aion-assist-raport-${stamp}.txt`), filters: [{ name: 'Tekst', extensions: ['txt'] }] };
    const picked = target ? await dialog.showSaveDialog(target, options) : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return null;
    const self = engine.selfSnapshot();
    const counts = [...eventCounts].map(([k, v]) => `${k}=${v}`).join(' ');
    const crash = ((): string => {
      try {
        const file = join(app.getPath('userData'), 'crash.log');
        return existsSync(file) ? readFileSync(file, 'utf8').slice(-20_000) : '';
      } catch {
        return '';
      }
    })();
    const text = [
      'Aion Assist: raport diagnostyczny',
      `Utworzono: ${new Date().toISOString()}`,
      `Wersja: ${app.getVersion()} (spakowana: ${app.isPackaged})`,
      `Electron ${process.versions.electron}, Chrome ${process.versions.chrome}, Node ${process.versions.node}`,
      `System: ${process.platform} ${release()} ${process.arch}`,
      `Przechwytywanie: ${capture.state}${capture.detail ? ` (${capture.detail})` : ''}, port ${capture.port ?? '-'}`,
      `Postać: ${self?.name ?? 'nierozpoznana'}`,
      `Zdarzenia od uruchomienia (od ostatniego wpisu szczegółowego): ${counts || 'brak'}`,
      '',
      '--- Ustawienia ---',
      JSON.stringify(settings(), null, 2),
      '',
      '--- app.log (koniec) ---',
      log.tail(),
      '',
      '--- crash.log (koniec) ---',
      crash || '(brak)',
      '',
    ].join('\n');
    writeFileSync(picked.filePath, text, 'utf8');
    log.info(`report saved: ${picked.filePath}`);
    return picked.filePath;
  });
  ipcMain.on(IPC.checkUpdate, () => void updater.check(true));
  ipcMain.on(IPC.installUpdate, () => updater.install());
  ipcMain.handle(IPC.getPets, () => pets.all(Date.now()));
  ipcMain.on(IPC.togglePetPin, (_e, id: unknown) => {
    if (typeof id !== 'number' || !Number.isInteger(id)) return;
    pets.togglePin(id);
    push();
  });
  ipcMain.on(IPC.resetPetSession, () => {
    pets.newSession();
    push();
  });
  ipcMain.on(IPC.dismissDeath, () => {
    engine.dismissDeath();
    push();
  });
  ipcMain.on(IPC.adjustKda, (_e, rawName: unknown, rawAction: unknown) => {
    const action = kdaActionSchema.safeParse(rawAction);
    if (!action.success || typeof rawName !== 'string' || rawName.length === 0 || rawName.length > 64) return;
    engine.manualKda(rawName, action.data, Date.now());
    push();
  });
  function applyOverlayMode(mode: OverlayMode): void {
    overlayMode = mode;
    if (overlayMode === 'show' && win && !win.isDestroyed()) {
      win.showInactive();
      win.moveTop();
    }
    poll();
    push();
    refreshTray();
  }
  /** Hides every overlay window (or brings them back to the automatic behavior). */
  function toggleHideAll(): void {
    applyOverlayMode(overlayMode === 'hide' ? 'auto' : 'hide');
  }
  ipcMain.on(IPC.setOverlayMode, (_e, mode: unknown) => {
    const parsed = overlayModeSchema.safeParse(mode);
    if (parsed.success) applyOverlayMode(parsed.data);
  });

  // --- tray -----------------------------------------------------------------------

  function trayIcon(): Electron.NativeImage {
    const size = 16;
    const pixels = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.abs(x - 7.5) + Math.abs(y - 7.5); // diamond
        const i = (y * size + x) * 4;
        if (d <= 7) pixels.set(d <= 4 ? [0xf2, 0xe6, 0xd8, 0xff] : [0xd6, 0x8a, 0x4a, 0xff], i); // BGRA
      }
    }
    return nativeImage.createFromBitmap(pixels, { width: size, height: size });
  }

  function refreshTray(): void {
    tray?.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Otwórz okno aplikacji (ustawienia)', click: () => showControlWindow() },
        { type: 'separator' },
        { label: `Tryb edycji (${acceleratorLabel(settings().hotkeys.edit)})`, type: 'checkbox', checked: editMode, click: () => setEditMode(!editMode) },
        { label: `Zawsze widoczna (${acceleratorLabel(settings().hotkeys.pin)})`, type: 'checkbox', checked: pinned, click: () => setPinned(!pinned) },
        { label: `Ukryj wszystkie okna (${acceleratorLabel(settings().hotkeys.hideAll)})`, type: 'checkbox', checked: overlayMode === 'hide', click: () => toggleHideAll() },
        { type: 'separator' },
        { label: 'Wyzeruj licznik DPS', click: () => engine.resetMeter() },
        { label: 'Wyzeruj sesję PvP', click: () => engine.resetPvp() },
        { type: 'separator' },
        { label: 'Zakończ', click: () => app.quit() },
      ]),
    );
  }
  tray = new Tray(trayIcon());
  tray.setToolTip('Aion Assist');
  refreshTray();

  // Global shortcuts are re-registered whenever the settings change; ones the OS refuses
  // (already taken by another app) are reported to the settings window.
  let hotkeyConflicts: string[] = [];
  let activeHotkeys: string[] = [];
  let registeredHotkeys = '';
  function registerHotkeys(): void {
    const { pin, edit, hideAll } = settings().hotkeys;
    const panelKeys = Object.entries(settings().panelHotkeys).filter((e): e is [PanelId, string] => typeof e[1] === 'string');
    const classKeys = Object.entries(settings().classOverlays).flatMap(([cls, cfg]) => (cfg?.hotkey ? [[cls as ClassName, cfg.hotkey] as const] : []));
    const wanted = `${pin}|${edit}|${hideAll}|${panelKeys.map(([id, key]) => `${id}=${key}`).join(',')}|${classKeys.map(([cls, key]) => `${cls}=${key}`).join(',')}`;
    if (wanted === registeredHotkeys) return;
    registeredHotkeys = wanted;
    for (const accelerator of activeHotkeys) globalShortcut.unregister(accelerator);
    activeHotkeys = [];
    hotkeyConflicts = [];
    const bind = (id: string, accelerator: string, action: () => void): void => {
      if (activeHotkeys.includes(accelerator) || !globalShortcut.register(accelerator, action)) hotkeyConflicts.push(id);
      else activeHotkeys.push(accelerator);
    };
    bind('edit', edit, () => setEditMode(!editMode));
    bind('pin', pin, () => setPinned(!pinned));
    bind('hideAll', hideAll, () => toggleHideAll());
    for (const [id, accelerator] of panelKeys) {
      bind(`panel:${id}`, accelerator, () => {
        const layout = settings().panels[id];
        layout.pinned = !layout.pinned; // pins / unpins just this window
        store.saveSoon();
        push();
      });
    }
    for (const [cls, accelerator] of classKeys) {
      bind(`class:${cls}`, accelerator, () => {
        const all = settings().classOverlays;
        const cfg = all[cls] ?? { ...DEFAULT_CLASS_OVERLAY };
        all[cls] = { ...cfg, enabled: !cfg.enabled }; // switches this class's overlay on / off
        store.saveSoon();
        push();
      });
    }
    refreshTray();
    push();
  }
  registerHotkeys();

  // --- IPC (renderer -> main), validated ------------------------------------------

  ipcMain.on(IPC.ready, push);
  ipcMain.on(IPC.updateSettings, (_e, raw: unknown) => {
    const patch = settingsPatchSchema.safeParse(raw);
    if (!patch.success) return;
    Object.assign(store.data.settings, onlySent(patch.data, raw));
    store.saveSoon();
    registerHotkeys();
    syncFps();
    push();
  });
  ipcMain.on(IPC.updatePanel, (_e, raw: unknown) => {
    const patch = panelPatchSchema.safeParse(raw);
    if (!patch.success) return;
    const sentLayout = typeof raw === 'object' && raw !== null && 'layout' in raw ? raw.layout : undefined;
    Object.assign(store.data.settings.panels[patch.data.id], onlySent(patch.data.layout, sentLayout));
    store.saveSoon();
    push();
  });
  ipcMain.on(IPC.resetMeter, () => engine.resetMeter());
  ipcMain.on(IPC.resetPvp, () => engine.resetPvp());
  ipcMain.on(IPC.exitEdit, () => setEditMode(false));
  // Rectangles that catch clicks (reported by the renderer) and drag capture
  ipcMain.on(IPC.setWindowsOpen, (_e, open: unknown) => {
    if (typeof open !== 'boolean' || open === windowsOpen || !win) return;
    windowsOpen = open;
    // While the overlay has the focus it covers the whole screen: the taskbar would otherwise pop up over the game
    // when the game is no longer the foreground window.
    win.setBounds(overlayBounds(screen.getDisplayMatching(win.getBounds()).bounds, open));
    // The overlay takes the keyboard focus while its windows are open: a game in the foreground keeps the mouse
    // pinned to the middle of the screen (mouse-look), so the pointer could never reach the windows.
    if (open) {
      win.setFocusable(true);
      win.focus();
    } else if (!editMode && !textInput) {
      win.setFocusable(false);
      win.blur();
      if (gameHwnd !== null) focusWindow(gameHwnd); // the focus goes back to the game, so the overlay keeps showing
    }
    poll();
    push();
  });
  ipcMain.on(IPC.hitRects, (_e, raw: unknown) => {
    const parsed = hitRectsSchema.safeParse(raw);
    if (parsed.success) hitRects = parsed.data;
  });
  ipcMain.on(IPC.mouseCapture, (_e, raw: unknown) => {
    if (typeof raw === 'boolean') forceCapture = raw;
  });
  ipcMain.on(IPC.toggleEdit, () => setEditMode(!editMode));

  // --- history, detail and names (request / response) ------------------------------
  const resolveSkills = (detail: PlayerDetail): PlayerDetail => ({
    ...detail,
    skills: detail.skills.map((sk) => ({ ...sk, ...skillView(sk.skill) })),
  });
  const wantSkillNames = (detail: PlayerDetail): void => {
    if (!settings().armoryLookup || demoMode) return;
    if (!detail.skills.some((sk) => sk.name === null)) return;
    const card = engine.cardFor(detail.name);
    armory.skills(detail.name, card?.server ?? null, settings().region, (found) => {
      names.merge('skills', found);
      push();
    });
  };
  ipcMain.handle(IPC.gameCatalog, () => gameCatalog());
  ipcMain.handle(IPC.detail, (_e, rawName: unknown, rawSource: unknown): PlayerDetail | null => {
    if (typeof rawName !== 'string' || typeof rawSource !== 'string' || rawName.length > 64 || rawSource.length > 64) return null;
    let detail: PlayerDetail | null = null;
    if (rawSource === 'live') {
      detail = engine.liveDetail(rawName, Date.now());
    } else if (rawSource === 'livepvp') {
      detail = engine.livePvpDetail(rawName, Date.now());
    } else {
      const rec = history.encounter(rawSource);
      const row = rec?.rows.find((r) => r.name === rawName);
      if (rec && row) {
        const boss = rec.kind === 'pvp' ? 'PvP' : rec.npcCode !== null ? (npcName(rec.npcCode) ?? `NPC #${rec.npcCode}`) : 'Walka';
        detail = buildDetail(row, rec.durationMs, boss, true, settings().dpsMode);
      }
    }
    if (!detail) return null;
    wantSkillNames(detail);
    return resolveSkills(detail);
  });
  ipcMain.handle(IPC.history, () => {
    // Names for just the codes in the history: yours first, then the catalog's (it is far too big to send whole).
    const base = names.get();
    const merged: NamesData = { ...base, npcs: { ...base.npcs }, maps: { ...base.maps }, dungeons: { ...base.dungeons } };
    const daily: HistoryData['daily'] = {};
    for (const [date, d] of Object.entries(store.data.daily)) {
      daily[date] = { kills: d.kills, deaths: d.deaths, assists: d.assists, ap: d.apStart !== null && d.apLast !== null ? d.apBanked + d.apLast - d.apStart : null };
    }
    const data = history.data(merged, daily, [...(store.data.killLog ?? [])].reverse(), store.data.rivals);
    data.training = [...(store.data.training ?? [])].reverse().map((r) => ({ ...r, skills: r.skills.map((s) => ({ ...s, ...skillView(s.skill) })) }));
    const bossCodes = new Set<number>();
    for (const run of data.runs) {
      for (const enc of run.encounters) if (enc.npcCode !== null) bossCodes.add(enc.npcCode);
      if (run.dungeonId === null && catalog.size > 0) {
        run.world = true;
        run.tag = 'Open World';
      }
      const dungeon = run.dungeonId !== null ? catalog.dungeon(run.dungeonId) : null;
      if (dungeon) {
        run.tag = [dungeon.category, dungeon.tier].filter(Boolean).join(' · ');
        if (run.dungeonId !== null && merged.dungeons[String(run.dungeonId)] === undefined) merged.dungeons[String(run.dungeonId)] = dungeon.name;
      }
    }
    for (const code of bossCodes) {
      const name = npcName(code);
      if (name) merged.npcs[String(code)] = name;
    }
    return data;
  });
  ipcMain.handle(IPC.encounter, (_e, rawId: unknown) => (typeof rawId === 'string' && rawId.length < 64 ? history.encounter(rawId) : null));
  // A text box in the overlay (rename, game title) needs keystrokes: make the window focusable while
  // it has focus, and keep treating the game as focused meanwhile (our own window is then in front).
  ipcMain.on(IPC.textInput, (_e, on: unknown) => {
    const next = on === true;
    if (next === textInput || !win) return;
    textInput = next;
    if (next) {
      win.setFocusable(true);
      win.focus();
    } else if (!editMode && !windowsOpen) {
      win.setFocusable(false);
      win.blur();
    }
    poll();
    push();
  });
  ipcMain.handle(IPC.importCatalog, () => {
    const result = importCatalogFromAbyss(app.getPath('userData'));
    if (result.ok) {
      catalog.reload();
      fixHistory();
      push();
    }
    return result;
  });
  ipcMain.on(IPC.deleteHistory, (_e, rawKind: unknown, rawId: unknown) => {
    if ((rawKind !== 'run' && rawKind !== 'encounter' && rawKind !== 'pvpday' && rawKind !== 'training') || typeof rawId !== 'string' || rawId.length > 64) return;
    if (rawKind === 'run') history.deleteRun(rawId);
    else if (rawKind === 'pvpday') history.deletePvpDay(rawId);
    else if (rawKind === 'training') {
      store.data.training = (store.data.training ?? []).filter((r) => r.id !== rawId);
      store.saveSoon();
    }
    else history.deleteEncounter(rawId);
  });
  ipcMain.on(IPC.setName, (_e, rawKind: unknown, rawKey: unknown, rawName: unknown) => {
    const kind = nameKindSchema.safeParse(rawKind);
    if (!kind.success || typeof rawKey !== 'string' || typeof rawName !== 'string' || rawKey.length > 24) return;
    names.set(kind.data, rawKey, rawName);
  });
  ipcMain.on(IPC.setPinned, (_e, raw: unknown) => {
    if (typeof raw === 'boolean') setPinned(raw);
  });

  // --- event sources --------------------------------------------------------------

  if (demoMode) {
    const demo = new DemoSource();
    setInterval(() => {
      const now = Date.now();
      for (const event of demo.step()) engine.apply(event, now);
    }, 200);
  } else {
    const child = utilityProcess.fork(join(__dirname, 'capture.js'), [], { serviceName: 'Aion Assist capture' });
    const discoveryLog = join(app.getPath('userData'), 'discovery-log.txt');
    const userData = app.getPath('userData');
    let currentFlow: string | null = null;
    let contextRestored = false;
    setInterval(() => {
      if (!currentFlow || !engine.contextDirty) return;
      engine.contextDirty = false;
      writeContext(userData, { flow: currentFlow, ...engine.exportContext() });
    }, 3000);
    const diag = {
      damage: 0,
      ownDamage: 0,
      selfIdHint: (): number | null => {
        const m = /selfId=(\d+)/.exec(engine.debugState(Date.now()));
        return m ? Number(m[1]) : null;
      },
    };
    if (discoverMode) {
      setInterval(() => {
        const stamp = new Date().toTimeString().slice(0, 8);
        const line = `${stamp} ENGINE ${engine.debugState(Date.now())} damageEvents=${diag.damage} ownDamageEvents=${diag.ownDamage} flow=${currentFlow ?? '-'}`;
        appendFileSync(discoveryLog, `${line}\n`, 'utf8');
      }, 10_000);
    }
    child.on('message', (message: CaptureToMain) => {
      if (message.type === 'ticket') {
        log.info(`tickets: ${message.hex}`);
        return;
      }
      if (message.type === 'discovery') {
        appendFileSync(discoveryLog, `${message.lines.join('\n')}\n`, 'utf8');
        return;
      }
      if (message.type === 'status') {
        currentFlow = message.flow ?? null;
        // same game connection as when the character was last announced: restore it
        const saved = currentFlow ? readIdentity(userData) : null;
        if (saved && saved.flow === currentFlow && engine.selfCharacter === null) {
          const { flow: _flow, ...rest } = saved;
          void _flow;
          engine.apply({ t: 'self', ...rest }, Date.now());
          pets.apply({ t: 'self', ...rest }, Date.now());
        }
        // same connection: also restore who was in the zone and the party (lost on a restart)
        const ctx = currentFlow && !contextRestored ? readContext(userData) : null;
        if (currentFlow) contextRestored = true;
        if (ctx && ctx.flow === currentFlow) {
          const { flow: _f, ...rest } = ctx;
          void _f;
          engine.restoreContext(rest, Date.now());
        }
        const hint = discoverMode && message.state === 'locked' ? discoveryHint() : null;
        if (capture.state !== message.state || capture.port !== message.port) log.info(`capture: ${message.state} port=${message.port ?? '-'}${message.detail ? ` (${message.detail})` : ''}`);
        capture = { state: message.state, detail: message.detail ?? hint, port: message.port };
        push();
        return;
      }
      const now = Date.now();
      for (const event of message.events) {
        if (event.t === 'damage') {
          diag.damage++;
          if (event.actor === diag.selfIdHint()) diag.ownDamage++;
        }
        eventCounts.set(event.t, (eventCounts.get(event.t) ?? 0) + 1);
        engine.apply(event, now);
        pets.apply(event, now);
        noteUnknownMonster(event);
        if (event.t === 'self' && event.name && !pets.hasCollection()) importPetTracker(); // first run: take what PetTracker already knows
        if (event.t === 'self' && event.name && currentFlow) {
          writeIdentity(userData, {
            flow: currentFlow,
            id: event.id,
            name: event.name,
            server: event.server,
            classCode: event.classCode,
            level: event.level,
            ...(event.gearScore !== undefined ? { gearScore: event.gearScore } : {}),
          });
        }
      }
    });
    child.on('exit', (code) => {
      log.error(`capture process exited (code ${code})`);
      capture = { state: 'error', detail: `Proces nasłuchu zakończył się (kod ${code}). Czy Npcap jest zainstalowany?`, port: null };
      push();
    });
    const init: MainToCapture = {
      type: 'init',
      opcodes: readOpcodeOverrides(app.getPath('userData')),
      discover: discoverMode,
      // the last known character name, so discovery can find every packet that carries it
      watchNames: discoverMode ? [readIdentity(app.getPath('userData'))?.name].filter((n): n is string => !!n) : [],
      rawTcpPath: discoverMode || settings().rawCapture ? join(app.getPath('userData'), 'raw_tcp_ours.log') : null,
    };
    child.once('spawn', () => child.postMessage(init));
    if (discoverMode) {
      writeFileSync(discoveryLog, `# Aion Assist discovery ${new Date().toISOString()}\n`, 'utf8');
      const mark: MainToCapture = { type: 'mark' };
      const registered: string[] = [];
      const failed: string[] = [];
      for (const accelerator of HOTKEY_MARK_CANDIDATES) {
        const ok = globalShortcut.register(accelerator, () => {
          child.postMessage(mark);
          markCount++;
          // visible feedback that the key press actually reached the app
          if (capture.state === 'locked') capture = { ...capture, detail: discoveryHint() };
          push();
        });
        (ok ? registered : failed).push(accelerator);
      }
      const summary = `HOTKEYS ok=[${registered.join(', ')}] zajęte=[${failed.join(', ')}]`;
      appendFileSync(discoveryLog, `${summary}\n`, 'utf8');
      console.warn(`[discover] log: ${discoveryLog}\n[discover] ${summary}`);
      markHint = registered[0]?.replaceAll('Control', 'Ctrl') ?? null;
    }
    app.on('before-quit', () => child.kill());

    // keep own Abyss rank / ranking points fresh for the daily counter
    setInterval(() => {
      const self = engine.selfCharacter;
      if (!self || !settings().armoryLookup) return;
      armory.lookup(self.name, self.server, settings().region, (outcome) => engine.applyLookup(self.name, outcome, Date.now()), true);
    }, SELF_REFRESH_MS);
  }

  setInterval(() => engine.pollHistory(Date.now()), 1000);
  setInterval(() => {
    history.save();
    names.save();
  }, 3000);
  setInterval(poll, POLL_MS);
  setInterval(hitTest, HIT_POLL_MS);
  setInterval(push, SNAPSHOT_MS);
  setInterval(() => {
    if (pets.dirty) {
      pets.dirty = false;
      savePetStore(petFile.file, petFile.data);
    }
    if (!engine.dirty) return;
    engine.dirty = false;
    store.save();
  }, SAVE_MS);

  setInterval(() => {
    if (!settings().debugLog) return;
    const counts = [...eventCounts].map(([k, v]) => `${k}=${v}`).join(' ');
    eventCounts.clear();
    log.debug(`events/30s: ${counts || 'none'} | capture=${capture.state} ping=${engine.pingSnapshot(Date.now()).ms ?? '-'} fps=${fpsMeter.value(Date.now()) ?? '-'}`);
  }, 30_000);
  setInterval(() => store.saveIfChanged(), 5_000); // settings, layout and statistics always reach the disk, even without a clean exit
  updater.start();
  app.on('will-quit', () => {
    engine.pollHistory(Date.now() + 3_600_000); // archive a fight still on the screen
    history.save();
    names.save();
    if (pets.dirty) savePetStore(petFile.file, petFile.data);
    fpsMeter.stop();
    globalShortcut.unregisterAll();
    store.save();
  });
  app.on('window-all-closed', () => app.quit());

  if (shotPath) {
    setTimeout(() => {
      void win?.webContents.capturePage().then((image) => {
        writeFileSync(shotPath, image.toPNG());
        app.quit();
      });
    }, 9_000);
  }
}

/** Appends an error to crash.log in the user-data folder (a second copy of the app, or a failed start, must leave a trace). */
let appLog: Logger | null = null;

function logCrash(where: string, err: unknown): void {
  const text = err instanceof Error ? `${err.stack ?? err.message}` : String(err);
  appLog?.error(`[${where}] ${text.split('\n')[0] ?? ''}`);
  try {
    appendFileSync(join(app.getPath('userData'), 'crash.log'), `${new Date().toISOString()} [${where}] ${text}\n`, 'utf8');
  } catch {
    /* nowhere to write */
  }
}

// An error in one timer or handler must not take the whole overlay down (or leave it half-alive and invisible).
process.on('uncaughtException', (err) => logCrash('uncaughtException', err));
process.on('unhandledRejection', (err) => logCrash('unhandledRejection', err));

if (primaryInstance) {
  // Starting the app again while it already runs: say so, instead of exiting without a word.
  app.on('second-instance', () => announceRunning?.());
  app
    .whenReady()
    .then(main)
    .catch((err: unknown) => {
      // A start that fails must be visible and must end the process: otherwise it lingers with no window, and
      // every later launch quits at once because "the app is already running".
      logCrash('start', err);
      dialog.showErrorBox('Aion Assist nie uruchomił się', `${err instanceof Error ? err.message : String(err)}\n\nSzczegóły: ${join(app.getPath('userData'), 'crash.log')}`);
      app.exit(1);
    });
} else {
  app.quit();
}
