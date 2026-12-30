import type { FlightMode, FlightView } from '@shared/types';

/**
 * The wings' gauge. The game takes a fixed amount ten times a second, by the way you move: 750 gliding, 1000 flying
 * forward, 1500 sprinting (debug captures: 262, 159 and 21 steps, no others while flying). Time left is the gauge over
 * that rate; an effect that lowers the cost scales all three.
 */
const RATES: Record<FlightMode, number> = { glide: 7500, forward: 10_000, sprint: 15_000 };
const MODES: readonly FlightMode[] = ['glide', 'forward', 'sprint'];
/** No step down for this long = not flying any more. */
const LANDED_MS = 1500;

export class FlightGauge {
  private fp: number | null = null;
  private maxFp: number | null = null;
  private costCut = 0;
  private mode: FlightMode | null = null;
  private lastDrop = -Infinity;

  update(fp: number | null, maxFp: number | null, costCut: number | undefined, now: number): void {
    if (maxFp !== null && maxFp > 0) this.maxFp = maxFp;
    if (costCut !== undefined) this.costCut = costCut;
    if (fp === null) return;
    if (this.fp !== null && fp < this.fp) {
      const drop = (this.fp - fp) * 10;
      const mode = MODES.find((m) => Math.abs(drop - RATES[m] * (1 - this.costCut)) <= 30);
      // anything else is a one-off cost (taking off, starting a sprint)
      if (mode) this.mode = mode;
      this.lastDrop = now;
    }
    this.fp = fp;
    if (this.maxFp !== null && fp > this.maxFp) this.maxFp = fp;
  }

  view(now: number): FlightView | null {
    if (this.fp === null || this.maxFp === null) return null;
    const flying = now - this.lastDrop < LANDED_MS;
    const seconds = (raw: number, mode: FlightMode): number => (raw / (RATES[mode] * (1 - this.costCut))) * 1000;
    const { fp, maxFp } = this;
    return {
      pct: maxFp > 0 ? fp / maxFp : 0,
      flying,
      mode: flying ? this.mode : null,
      leftMs: { glide: seconds(fp, 'glide'), forward: seconds(fp, 'forward'), sprint: seconds(fp, 'sprint') },
      totalMs: { glide: seconds(maxFp, 'glide'), forward: seconds(maxFp, 'forward'), sprint: seconds(maxFp, 'sprint') },
    };
  }
}
