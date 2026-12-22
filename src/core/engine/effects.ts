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

/**
 * Whether a cast record is the press of a skill. The variant digit tells: a press ends in 0 (Illusive Clone 13310040,
 * Heart Gore 13352450), its follow-up hits, combo parts and summoned attacks end in 1-9 (13310047 = the clone hitting,
 * 13350008, 13000101). Skill groups 70-99 of a class are passives and procs (13720010, 11800010), never a press.
 * Checked on the debug captures of every class, 2026-11 / 12.
 */
export const isSkillPress = (skill: number): boolean => skill % 10 === 0 && Math.floor(skill / 10_000) % 100 < 70;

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

/**
 * Charges from your presses: every press takes one, and they come back one at a time, each after the cooldown. Presses
 * are how long ago they were (ms); before the first one seen the skill is taken as full. nextMs = time to the next
 * charge (null = full).
 */
export function chargeState(pressesAgo: number[], max: number, cdMs: number): { charges: number; nextMs: number | null } {
  let charges = max;
  let refill: number | null = null; // when the charge being refilled comes back, in "ms ago" (counts down to 0 = now)
  const advance = (at: number): void => {
    while (refill !== null && at <= refill) {
      charges = Math.min(max, charges + 1);
      refill = charges < max ? refill - cdMs : null;
    }
  };
  for (const ago of [...pressesAgo].sort((a, b) => b - a)) {
    advance(ago);
    charges = Math.max(0, charges - 1);
    if (refill === null) refill = ago - cdMs;
  }
  advance(0);
  return { charges, nextMs: refill === null ? null : -refill };
}

/**
 * The cooldown per charge your presses point to. With N charges a skill can be pressed at most N+1 times within one
 * cooldown, so every run of N+1 presses spans at least one cooldown: the shortest span is the guess (the second
 * shortest with 3+, so one reset does not count). With 1 charge that is the gap between two presses. A run through a
 * cut or reset says nothing and is skipped.
 */
export function cooldownFromPresses(presses: { at: number; cut: boolean }[], charges: number): number | null {
  const spans: number[] = [];
  for (let i = 0; i + charges < presses.length; i++) {
    const run = presses.slice(i + 1, i + charges + 1);
    if (run.some((p) => p.cut)) continue;
    const first = presses[i];
    const last = presses[i + charges];
    if (!first || !last) continue;
    const span = last.at - first.at;
    if (span >= MIN_COOLDOWN_MS && span <= MAX_COOLDOWN_MS) spans.push(span);
  }
  return cooldownFromGaps(spans.slice(-GAPS_KEPT));
}

/** What the settings say about a skill: its charges and a cooldown set by hand (null = learned). */
export type SkillSetup = (skill: number) => { charges: number; cdMs: number | null };

export class EffectTracker {
  /** entity -> slot -> buff */
  private readonly buffs = new Map<number, Map<number, BuffState>>();
  /** skill -> learned cooldown (ms) */
  readonly learned: Record<string, number>;
  /** skill -> { cast at, ends at } of your skills */
  private readonly running = new Map<number, { at: number; ends: number }>();
  /** skill -> your recent presses; cut = the game cut or reset its cooldown just before */
  private readonly presses = new Map<number, { at: number; cut: boolean }[]>();
  /** Skills whose running cooldown the game cut or reset: the next press says nothing about it. */
  private readonly cut = new Set<number>();
  private readonly setup: SkillSetup;

  constructor(learned: Record<string, number> = {}, setup: SkillSetup = () => ({ charges: 1, cdMs: null })) {
    this.learned = learned;
    this.setup = setup;
  }

  /** The cooldown of one charge: set by hand, else learned. */
  private cdFor(skill: number): number | undefined {
    return this.setup(skill).cdMs ?? this.learned[String(skill)];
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
    const key = String(skill);
    const list = [...(this.presses.get(skill) ?? []), { at: now, cut: this.cut.delete(skill) }].slice(-(GAPS_KEPT + 6));
    this.presses.set(skill, list);
    const { charges } = this.setup(skill);
    const guess = cooldownFromPresses(list, charges);
    if (guess !== null) {
      // until there are 3 spans a value learned before stays unless a span proves it too long
      const before = this.learned[key];
      const spans = list.length - charges;
      this.learned[key] = spans >= 3 || before === undefined ? guess : Math.min(before, guess);
    }
    const cd = this.cdFor(skill);
    if (charges <= 1 && cd !== undefined && cd >= MIN_COOLDOWN_MS) this.running.set(skill, { at: now, ends: now + cd });
  }

  /** The charges set for a skill changed: what was learned with the old count is wrong now. */
  relearn(skill: number): void {
    const list = this.presses.get(skill) ?? [];
    const guess = cooldownFromPresses(list, this.setup(skill).charges);
    if (guess !== null) this.learned[String(skill)] = guess;
    else delete this.learned[String(skill)];
    this.running.delete(skill);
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
  cooldowns(now: number): { skill: number; leftMs: number; totalMs: number; charges?: number; maxCharges?: number }[] {
    const out: { skill: number; leftMs: number; totalMs: number; charges?: number; maxCharges?: number }[] = [];
    // skills with charges: worked out from the presses (the game sends nothing about them)
    for (const [skill, list] of this.presses) {
      const { charges: max } = this.setup(skill);
      if (max <= 1) continue;
      const cd = this.cdFor(skill);
      if (cd === undefined || cd < MIN_COOLDOWN_MS) continue;
      const st = chargeState(list.map((p) => now - p.at).filter((ago) => ago < cd * max), max, cd);
      if (st.nextMs !== null) out.push({ skill, leftMs: st.nextMs, totalMs: cd, charges: st.charges, maxCharges: max });
    }
    for (const [skill, run] of this.running) {
      if (this.setup(skill).charges > 1) {
        this.running.delete(skill);
        continue;
      }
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
