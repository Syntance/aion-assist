/** IPC channels of the Daevanion optimizer. Dependency-free: the sandboxed preload bundles this file. */
export const DAEVANION_IPC = {
  /** Opens (or brings forward) the optimizer window. */
  open: 'daevanion:open',
  /** Renderer -> main (invoke): the player's class (if known) for the optimizer's default. */
  context: 'daevanion:context',
  /** Optimizer -> main (invoke): all boards of the player's character, from the official character page. */
  player: 'daevanion:player',
  /** Optimizer -> main (invoke): read the unlocked glyphs of the board open in the game. */
  scan: 'daevanion:scan',
} as const;
