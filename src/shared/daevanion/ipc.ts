/** IPC channels of the Daevanion optimizer. Dependency-free: the sandboxed preload bundles this file. */
export const DAEVANION_IPC = {
  /** Opens (or brings forward) the optimizer window. */
  open: 'daevanion:open',
  /** Optimizer -> main: show this guide in game (null hides it). */
  setGuide: 'daevanion:set-guide',
  /** Overlay / optimizer -> main: nudge the guide (move, zoom, step, reset). */
  adjust: 'daevanion:adjust',
  /** Main -> windows: the guide as it is now, with the game area. */
  guide: 'daevanion:guide',
  /** Renderer -> main (invoke): the guide as it is now. */
  current: 'daevanion:current',
  /** Renderer -> main: the player's class (if known) for the optimizer's default. */
  context: 'daevanion:context',
  /** Overlay / optimizer -> main: read the unlocked glyphs from the screen under the guide. */
  scan: 'daevanion:scan',
  /** Main -> optimizer: what the reading found. */
  scanned: 'daevanion:scanned',
} as const;
