import type { TrainingLive, TrainingRun } from '@shared/types';

/** Timed runs on a training dummy: from your first hit for a set time, so that two builds or rotations can be compared. */

/** No hit for this long: the run is given up (nothing is saved), and after a finished one the next may start. */
const PAUSE_MS = 8000;
const KEPT_RUNS = 40;

interface Live {
  start: number;
  last: number;
  seconds: number;
  damage: number;
  hits: number;
  crits: number;
  skills: Map<number, { damage: number; hits: number }>;
}

export class TrainingRuns {
  private live: Live | null = null;
  /** Hits right after a finished run belong to it: a new one starts after a pause. */
  private restingSince = -Infinity;

  constructor(
    private readonly runs: () => TrainingRun[],
    private readonly save: (runs: TrainingRun[]) => void,
  ) {}

  /** Returns the run this hit closed, if any. */
  hit(skill: number, amount: number, crit: boolean, seconds: number, className: TrainingRun['className'], now: number): TrainingRun | null {
    const done = this.poll(className, now);
    if (now - this.restingSince < PAUSE_MS) {
      this.restingSince = now;
      return done;
    }
    this.live ??= { start: now, last: now, seconds, damage: 0, hits: 0, crits: 0, skills: new Map() };
    const run = this.live;
    run.last = now;
    run.damage += amount;
    run.hits++;
    if (crit) run.crits++;
    const row = run.skills.get(skill) ?? { damage: 0, hits: 0 };
    row.damage += amount;
    row.hits++;
    run.skills.set(skill, row);
    return done;
  }

  /** Closes a run whose time is up, or gives up one you walked away from. */
  poll(className: TrainingRun['className'], now: number): TrainingRun | null {
    const run = this.live;
    if (!run) return null;
    const end = run.start + run.seconds * 1000;
    if (now < end) {
      if (now - run.last > PAUSE_MS) this.live = null;
      return null;
    }
    this.live = null;
    // walked away before the end: the numbers would compare nothing
    if (end - run.last > PAUSE_MS) return null;
    this.restingSince = run.last;
    const done: TrainingRun = {
      id: `run-${run.start}`,
      at: run.start,
      seconds: run.seconds,
      className,
      damage: run.damage,
      hits: run.hits,
      crits: run.crits,
      skills: [...run.skills].map(([skill, s]) => ({ skill, name: null, icon: null, ...s })).sort((a, b) => b.damage - a.damage),
    };
    this.save([...this.runs(), done].slice(-KEPT_RUNS));
    return done;
  }

  view(now: number): TrainingLive | null {
    const run = this.live;
    if (!run) return null;
    return { leftMs: Math.max(0, run.start + run.seconds * 1000 - now), damage: run.damage, dps: Math.round((run.damage * 1000) / Math.max(1000, now - run.start)) };
  }
}
