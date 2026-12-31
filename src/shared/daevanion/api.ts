import type { ClassName } from '../types';
import type { ScanRequest, ScanResult } from './screen';

/** The unlocked glyphs of the player's character on every board. */
export interface PlayerBoards {
  /** Whose boards these are (null: the app does not know the character yet). */
  name: string | null;
  boards: { id: number; open: number[] }[];
  /** Why nothing could be read. */
  error: string | null;
}

/** What the preload exposes as window.daevanion. */
export interface DaevanionApi {
  /** Opens the optimizer window (or brings it forward). */
  open(): void;
  /** The recognised player's class, for the optimizer's default. */
  context(): Promise<{ cls: ClassName | null }>;
  /** Reads every board of the player's own character from the official character page. */
  player(): Promise<PlayerBoards>;
  /** Reads the unlocked glyphs of a board open in the game, from one ordinary screenshot. */
  scan(request: ScanRequest): Promise<ScanResult>;
}
