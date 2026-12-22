/**
 * Buffs and cooldowns, from passive packets only.
 *
 * Buffs: the game announces each effect put on an entity (who cast it, how long it lasts) and takes it off
 * by its slot. Cooldowns: the game does not say when one starts, so the length of each of your skills is
 * learned from your own casts and corrected by the cooldown-change packet the game sends when something cuts or
 * resets a cooldown. Every gap between two casts is at most the cooldown, so the shortest one is the best guess, but a
 * single reset (a proc, a charge) gives a gap that is too short: the guess is the second shortest of the recent gaps,
 * and a gap that ran through a cut or reset does not count at all.
 */

export interface BuffState {
  id: number;
  caster: number;
  start: number;
  /** null = no end (a passive or a stance). */
  durationMs: number | null;
}

/** Skill id the buff comes from (its base id, as the skill names are keyed), or null for effects that are not skills (food, potions). */
export function buffSkill(id: number): number | null {
  if (id >= 100_000_000) return Math.floor(id / 100_000) * 10_000; // 140500002 -> skill 14050000
  if (id >= 10_000_000) return Math.floor(id / 10_000) * 10_000; // 19102702 -> skill 19100000
  return null;
}

/** Base skill id (the names are keyed by it): the packet code without its last four digits. */
export const baseSkill = (skill: number): number => Math.floor(skill / 10_000) * 10_000;

/** Cooldowns shorter than this are not worth a timer (fillers, skills with charges). */
export const MIN_COOLDOWN_MS = 3000;
/** Gaps longer than this say nothing about a cooldown. */
const MAX_COOLDOWN_MS = 10 * 60_000;
/** Recent gaps kept per skill. */
const GAPS_KEPT = 8;

/** The cooldown the gaps point to: the shortest, or with 3+ gaps the second shortest (one reset does not count). */
export function cooldownFromGaps(gaps: number[]): number | null {
  if (gaps.length === 0) return null;
  const sorted = [...gaps].sort((a, b) => a - b);
  return gaps.length >= 3 ? (sorted[1] ?? null) : (sorted[0] ?? null);
}

export class EffectTracker {
  /** entity -> slot -> buff */
  private readonly buffs = new Map<number, Map<number, BuffState>>();
  /** skill -> learned cooldown (ms) */
  readonly learned: Record<string, number>;
  /** skill -> { cast at, ends at } of your skills */
  private readonly running = new Map<number, { at: number; ends: number }>();
  private readonly lastCast = new Map<number, number>();
  /** skill -> recent gaps between two casts (ms) */
  private readonly gaps = new Map<number, number[]>();
  /** Skills whose running cooldown the game cut or reset: the next gap says nothing about it. */
  private readonly cut = new Set<number>();

  constructor(learned: Record<string, number> = {}) {
    this.learned = learned;
  }

  add(target: number, slot: number, id: number, durationMs: number | null, caster: number, now: number): void {
    let slots = this.buffs.get(target);
    if (!slots) this.buffs.set(target, (slots = new Map()));
    slots.set(slot, { id, caster, start: now, durationMs });
  }

  remove(target: number, slots: number[]): void {
    const held = this.buffs.get(target);
    if (!held) return;
    for (const s of slots) held.delete(s);
    if (held.size === 0) this.buffs.delete(target);
  }

  /** The entity left (zone change, death): its effects are gone. */
  clear(target?: number): void {
    if (target === undefined) this.buffs.clear();
    else this.buffs.delete(target);
  }

  /** Buffs on one entity that still run, newest first. */
  on(target: number, now: number): BuffState[] {
    const held = this.buffs.get(target);
    if (!held) return [];
    const out: BuffState[] = [];
    for (const [slot, b] of held) {
      if (b.durationMs !== null && now - b.start > b.durationMs + 1500) held.delete(slot); // the end packet was lost
      else out.push(b);
    }
    return out.sort((a, b) => b.start - a.start);
  }

  /** One of your casts: learns the cooldown from the gap since the previous cast of the same skill and starts its timer. */
  cast(skill: number, now: number): void {
    const prev = this.lastCast.get(skill);
    this.lastCast.set(skill, now);
    const key = String(skill);
    const wasCut = this.cut.delete(skill);
    if (prev !== undefined && !wasCut) {
      const gap = now - prev;
      if (gap >= MIN_COOLDOWN_MS && gap <= MAX_COOLDOWN_MS) {
        const list = [...(this.gaps.get(skill) ?? []), gap].slice(-GAPS_KEPT);
        this.gaps.set(skill, list);
        // until there are 3 gaps a value learned before stays unless a gap proves it too long
        const guess = cooldownFromGaps(list);
        const before = this.learned[key];
        if (guess !== null) this.learned[key] = list.length >= 3 || before === undefined ? guess : Math.min(before, guess);
      }
    }
    const cd = this.learned[key];
    if (cd !== undefined && cd >= MIN_COOLDOWN_MS) this.running.set(skill, { at: now, ends: now + cd });
  }

  /** The game cut or reset a cooldown: what is left of it now. */
  cooldownLeft(skill: number, leftMs: number, now: number): void {
    this.cut.add(skill);
    if (leftMs <= 0) {
      this.running.delete(skill);
      return;
    }
    const run = this.running.get(skill);
    this.running.set(skill, { at: run?.at ?? now, ends: now + leftMs });
  }

  /** Your skills still cooling down, the soonest ready first. */
  cooldowns(now: number): { skill: number; leftMs: number; totalMs: number }[] {
    const out: { skill: number; leftMs: number; totalMs: number }[] = [];
    for (const [skill, run] of this.running) {
      const left = run.ends - now;
      if (left <= 0) {
        this.running.delete(skill);
        continue;
      }
      out.push({ skill, leftMs: left, totalMs: Math.max(left, run.ends - run.at) });
    }
    return out.sort((a, b) => a.leftMs - b.leftMs);
  }

  /** Skills with a learned cooldown (for the settings: which ones to track). */
  known(): { skill: number; cooldownMs: number }[] {
    return Object.entries(this.learned)
      .filter(([, ms]) => ms >= MIN_COOLDOWN_MS)
      .map(([skill, ms]) => ({ skill: Number(skill), cooldownMs: ms }))
      .sort((a, b) => a.skill - b.skill);
  }
}
