import type { ClassName } from '../types';
import type { DaevanionGuide, GuideAdjust, GuideView, ScanResult } from './guide';

/** What the preload exposes as window.daevanion. */
export interface DaevanionApi {
  /** Opens the optimizer window (or brings it forward). */
  open(): void;
  /** Shows the guide in game; null hides it. */
  setGuide(guide: DaevanionGuide | null): void;
  /** Nudges the shown guide: move, zoom, next / previous step, reset placement. */
  adjust(change: GuideAdjust): void;
  /** Calls back with the guide as it is now and on every change. Returns an unsubscribe function. */
  onGuide(listener: (view: GuideView) => void): () => void;
  /** The recognised player's class, for the optimizer's default. */
  context(): Promise<{ cls: ClassName | null }>;
  /** Reads the unlocked glyphs from the game screen under the lined-up guide. */
  scan(): void;
  /** Calls back with every reading. Returns an unsubscribe function. */
  onScanned(listener: (result: ScanResult) => void): () => void;
}
