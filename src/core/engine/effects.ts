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
  /** Its end on the server clock, when the game gave one: a renewal moves the end by as much as this moves. */
  expiresAt?: number | null;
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

/**
 * A press, also of a skill variant whose id does not end in 0: the game gives its cooldown in the cast record
 * (13220131 12.9 s, 15061253 27.9 s, 17150001 54.9 s in the debug captures; the way NotMeter tells a press, 2026-12-22).
 * Under 1 s is a follow-up hit's step (17150342 0.6 s), not a cooldown. Items (7-digit ids) are not skills.
 */
export function isPressRecord(skill: number, timer: { cdMs?: number; nextMs?: number }): boolean {
  if (isSkillPress(skill)) return true;
  if (skill < 10_000_000 || Math.floor(skill / 10_000) % 100 >= 70) return false;
  return (timer.cdMs ?? 0) >= 1000 || (timer.nextMs ?? 0) >= 1000;
}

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
 * The cooldown per charge your presses point to. With 1 charge: the gap between two presses (second shortest with 3+,
 * so one reset does not count). With N charges, k presses in a row need at least k-N charges back, so their span is at
 * least (k-N) cooldowns: the smallest span/(k-N) over every run is the guess. A run through a cut or reset is skipped.
 */
export function cooldownFromPresses(presses: { at: number; cut: boolean }[], charges: number): number | null {
  if (charges <= 1) {
    const gaps: number[] = [];
    for (let i = 1; i < presses.length; i++) {
      const a = presses[i - 1];
      const b = presses[i];
      if (!a || !b || b.cut) continue;
      const gap = b.at - a.at;
      if (gap >= MIN_COOLDOWN_MS && gap <= MAX_COOLDOWN_MS) gaps.push(gap);
    }
    return cooldownFromGaps(gaps.slice(-GAPS_KEPT));
  }
  let best: number | null = null;
  for (let i = 0; i < presses.length; i++) {
    for (let j = i + charges; j < presses.length; j++) {
      if (presses[j]?.cut) break; // runs from i on through this cut say nothing
      const span = (presses[j]?.at ?? 0) - (presses[i]?.at ?? 0);
      const per = span / (j - i + 1 - charges);
      if (per >= MIN_COOLDOWN_MS && per <= MAX_COOLDOWN_MS && (best === null || per < best)) best = per;
    }
  }
  return best === null ? null : Math.round(best);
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
  /** skill -> charges of a skill with more than one: how many now and when the next comes back */
  private readonly charges = new Map<number, { now: number; refillAt: number | null }>();
  /** skill -> your recent presses; cut = the game cut or reset its cooldown just before */
  private readonly presses = new Map<number, { at: number; cut: boolean }[]>();
  /** Skills whose running cooldown the game cut or reset: the next press says nothing about it. */
  private readonly cut = new Set<number>();
  private readonly setup: SkillSetup;

  constructor(learned: Record<string, number> = {}, setup: SkillSetup = () => ({ charges: 1, cdMs: null })) {
    this.learned = learned;
    this.setup = setup;
  }

  /** Skills whose cooldown or charges the game told us: nothing to guess for them. */
  private readonly exact = new Set<number>();
  /** Charges a skill has at most, as the game showed them. */
  private readonly maxSeen = new Map<number, number>();
  /** The longest wait for one charge the game showed (= the cooldown of one charge). */
  private readonly chargeCd = new Map<number, number>();

  /** The cooldown of one charge: set by hand, else what the game said, else learned. */
  private cdFor(skill: number): number | undefined {
    return this.setup(skill).cdMs ?? this.chargeCd.get(skill) ?? this.learned[String(skill)];
  }

  /** How many charges a skill has: set by hand, else as many as the game showed. */
  private maxFor(skill: number): number {
    const set = this.setup(skill).charges;
    return set > 1 ? set : Math.max(1, this.maxSeen.get(skill) ?? 1);
  }

  /** Charges as the game says them now, with the time to the next one. */
  private setCharges(skill: number, charges: number, nextMs: number | null, now: number): void {
    this.exact.add(skill);
    this.maxSeen.set(skill, Math.max(this.maxSeen.get(skill) ?? 1, charges));
    if (nextMs !== null && nextMs > 0) this.chargeCd.set(skill, Math.max(this.chargeCd.get(skill) ?? 0, nextMs));
    this.charges.set(skill, { now: charges, refillAt: nextMs !== null && nextMs > 0 ? now + nextMs : null });
    this.running.delete(skill);
  }

  /** A charge of your skill came back (the game says how many now and when the next one comes). */
  /** charges null: only the time to the next one came, the count stays as it is now. */
  chargesChanged(skill: number, charges: number | null, nextMs: number | null, now: number): void {
    this.setCharges(skill, charges ?? this.chargesAt(skill, this.maxFor(skill), now).now, nextMs, now);
  }

  add(target: number, slot: number, id: number, durationMs: number | null, caster: number, now: number, expiresAt: number | null = null): void {
    let slots = this.buffs.get(target);
    if (!slots) this.buffs.set(target, (slots = new Map()));
    slots.set(slot, { id, caster, start: now, durationMs, expiresAt });
  }

  /**
   * A running effect was renewed. With both server end times its end moves by their difference (no clock sync needed);
   * without them durationMs counts from its first start.
   */
  refresh(target: number, slot: number, id: number, durationMs: number, expiresAt: number | null): void {
    const b = this.buffs.get(target)?.get(slot);
    if (!b || b.id !== id) return;
    if (b.expiresAt && expiresAt && b.durationMs !== null) b.durationMs = Math.max(0, b.durationMs + (expiresAt - b.expiresAt));
    else b.durationMs = durationMs;
    b.expiresAt = expiresAt;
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

  /**
   * One of your presses. With the game's timer (cdMs, or charges and nextMs for a skill with charges) that is used as it
   * is; without one the cooldown is learned from the gaps between presses.
   */
  cast(skill: number, now: number, timer: { cdMs?: number; charges?: number; nextMs?: number } = {}): void {
    const key = String(skill);
    const list = [...(this.presses.get(skill) ?? []), { at: now, cut: this.cut.delete(skill) }].slice(-24);
    this.presses.set(skill, list);
    if (timer.nextMs !== undefined) {
      // one used, so it had at least one more than is left
      this.maxSeen.set(skill, Math.max(this.maxSeen.get(skill) ?? 1, (timer.charges ?? 0) + 1));
      this.setCharges(skill, timer.charges ?? 0, timer.nextMs, now);
      return;
    }
    if (timer.cdMs !== undefined) {
      this.exact.add(skill);
      this.charges.delete(skill);
      if (timer.cdMs >= MIN_COOLDOWN_MS) {
        this.learned[key] = timer.cdMs;
        this.running.set(skill, { at: now, ends: now + (this.setup(skill).cdMs ?? timer.cdMs) });
      } else this.running.delete(skill); // no cooldown worth a timer
      return;
    }
    if (this.exact.has(skill)) return; // the game's timers are better than any guess
    const charges = this.maxFor(skill);
    const guess = cooldownFromPresses(list, charges);
    if (guess !== null) {
      // until there are 3 spans a value learned before stays unless a span proves it too long
      const before = this.learned[key];
      const spans = list.length - charges;
      this.learned[key] = charges > 1 || spans >= 3 || before === undefined ? guess : Math.min(before, guess);
    }
    const cd = this.cdFor(skill);
    if (charges > 1) {
      // one charge used: it starts coming back now unless one is already on its way
      const st = this.chargesAt(skill, charges, now);
      st.now = Math.max(0, st.now - 1);
      if (st.refillAt === null && cd !== undefined) st.refillAt = now + cd;
      return;
    }
    if (cd !== undefined && cd >= MIN_COOLDOWN_MS) this.running.set(skill, { at: now, ends: now + cd });
  }

  /** Charges of a skill brought up to now: they come back one at a time, each after the cooldown. */
  private chargesAt(skill: number, max: number, now: number): { now: number; refillAt: number | null } {
    let st = this.charges.get(skill);
    if (!st) this.charges.set(skill, (st = { now: max, refillAt: null }));
    st.now = Math.min(st.now, max);
    const cd = this.cdFor(skill);
    if (cd === undefined || cd < 1000) {
      // no cooldown known: only what the game said (one charge back at refillAt), nothing after it
      if (st.refillAt !== null && st.refillAt <= now) {
        st.now = Math.min(max, st.now + 1);
        st.refillAt = null;
      }
      if (!this.exact.has(skill)) st.refillAt = null;
      return st;
    }
    if (st.now < max && st.refillAt === null) st.refillAt = now + cd; // the cooldown just became known
    while (st.refillAt !== null && st.refillAt <= now) {
      st.now += 1;
      st.refillAt = st.now < max ? st.refillAt + cd : null;
    }
    return st;
  }

  /** The charges set for a skill changed: what was learned with the old count is wrong now. */
  relearn(skill: number): void {
    const list = this.presses.get(skill) ?? [];
    if (this.exact.has(skill)) return;
    const guess = cooldownFromPresses(list, this.maxFor(skill));
    if (guess !== null) this.learned[String(skill)] = guess;
    else delete this.learned[String(skill)];
    this.running.delete(skill);
    this.charges.delete(skill);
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
    for (const skill of this.charges.keys()) {
      const max = this.maxFor(skill);
      if (max <= 1 && !this.exact.has(skill)) {
        this.charges.delete(skill);
        continue;
      }
      const cd = this.cdFor(skill);
      const st = this.chargesAt(skill, max, now);
      if (st.now < max) out.push({ skill, leftMs: st.refillAt === null ? 0 : st.refillAt - now, totalMs: cd ?? 0, charges: st.now, maxCharges: max });
    }
    for (const [skill, run] of this.running) {
      if (this.charges.has(skill)) {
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
    const all = new Map<number, number>();
    for (const [skill, ms] of Object.entries(this.learned)) if (ms >= MIN_COOLDOWN_MS) all.set(Number(skill), ms);
    // skills with charges count too, also while full (no timer then): their cooldown is that of one charge
    for (const [skill, ms] of this.chargeCd) all.set(skill, ms);
    return [...all].map(([skill, cooldownMs]) => ({ skill, cooldownMs })).sort((a, b) => a.skill - b.skill);
  }
}
