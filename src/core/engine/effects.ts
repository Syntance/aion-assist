/**
 * Buffs and cooldowns, from passive packets only.
 *
 * Buffs: the game announces each effect put on an entity (who cast it, how long it lasts) and takes it off
 * by its slot. Cooldowns: only what the game says, nothing guessed. Every press of your skill carries its cooldown
 * (already with the cuts of gear and buffs) or, for a skill with charges, the charges left and the time to the next
 * one; the game also says when a charge comes back (0x2238) and when something cuts or resets a cooldown (0x4738).
 */

export interface BuffState {
  id: number;
  caster: number;
  start: number;
  /** null = no end (a passive or a stance). */
  durationMs: number | null;
  /** Its end on the server clock, when the game gave one: a renewal moves the end by as much as this moves. */
  expiresAt?: number | null;
  /** What is left of it, for effects with an amount (a shield's HP, healing over time). */
  left?: number;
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
 * (13220131 12.9 s, 15061253 27.9 s, 17150001 54.9 s in the debug captures; how a press is told, 2026-12-22).
 * Under 1 s is a follow-up hit's step (17150342 0.6 s), not a cooldown. Items (7-digit ids) are not skills.
 */
export function isPressRecord(skill: number, timer: { cdMs?: number; nextMs?: number }): boolean {
  if (isSkillPress(skill)) return true;
  if (skill < 10_000_000 || Math.floor(skill / 10_000) % 100 >= 70) return false;
  return (timer.cdMs ?? 0) >= 1000 || (timer.nextMs ?? 0) >= 1000;
}

/** Cooldowns shorter than this are not worth a timer (fillers). */
export const MIN_COOLDOWN_MS = 3000;

export class EffectTracker {
  /** entity -> slot -> buff */
  private readonly buffs = new Map<number, Map<number, BuffState>>();
  /** skill -> its cooldown at the last press, as the game gave it (ms); saved, so the settings can list your skills */
  readonly learned: Record<string, number>;
  /** skill -> { cast at, ends at } of your skills */
  private readonly running = new Map<number, { at: number; ends: number }>();
  /** skill -> charges of a skill with charges: how many now and when the next comes back */
  private readonly charges = new Map<number, { now: number; refillAt: number | null }>();
  /** Charges a skill has at most, as the game showed them. */
  private readonly maxSeen = new Map<number, number>();
  /** The longest wait for one charge the game showed (= the cooldown of one charge). */
  private readonly chargeCd = new Map<number, number>();

  constructor(learned: Record<string, number> = {}) {
    this.learned = learned;
  }

  private maxFor(skill: number): number {
    return Math.max(1, this.maxSeen.get(skill) ?? 1);
  }

  /** Charges as the game says them now, with the time to the next one. */
  private setCharges(skill: number, charges: number, nextMs: number | null, now: number): void {
    // one still coming back: it has at least one more than now
    this.maxSeen.set(skill, Math.max(this.maxSeen.get(skill) ?? 1, nextMs !== null && nextMs > 0 ? charges + 1 : charges));
    if (nextMs !== null && nextMs > 0) this.chargeCd.set(skill, Math.max(this.chargeCd.get(skill) ?? 0, nextMs));
    this.charges.set(skill, { now: charges, refillAt: nextMs !== null && nextMs > 0 ? now + nextMs : null });
    this.running.delete(skill);
  }

  /**
   * The game's charge packet for your skill: how many now (null = not sent) and when the next one comes. A skill
   * without charges gets it too: Swift Contract, whose cooldown the game sends again when its buff ends ("40 s left",
   * no count). So only a skill seen with more than one charge (or one ready while another comes back) is counted as
   * one with charges; for the others it is the time left of a plain cooldown.
   */
  chargesChanged(skill: number, charges: number | null, nextMs: number | null, now: number): void {
    const hasCharges = (this.maxSeen.get(skill) ?? 1) > 1 || (charges !== null && charges >= 1 && nextMs !== null && nextMs > 0) || (charges ?? 0) > 1;
    if (hasCharges) {
      this.setCharges(skill, charges ?? this.chargesAt(skill, now).now, nextMs, now);
      return;
    }
    this.charges.delete(skill);
    if (nextMs !== null && nextMs > 0 && (charges ?? 0) === 0) {
      const run = this.running.get(skill);
      this.running.set(skill, { at: run?.at ?? now, ends: now + nextMs });
    } else this.running.delete(skill); // ready again
  }

  add(target: number, slot: number, id: number, durationMs: number | null, caster: number, now: number, expiresAt: number | null = null): void {
    let slots = this.buffs.get(target);
    if (!slots) this.buffs.set(target, (slots = new Map()));
    slots.set(slot, { id, caster, start: now, durationMs, expiresAt });
  }

  /**
   * Every effect an entity has right now (the list in a player's record): replaces what was known of it. A timed effect
   * started earlier, so its time left comes from its end on the server clock; `clockOffset` = server clock minus ours.
   */
  replace(target: number, list: { slot: number; id: number; durationMs: number | null; caster: number; expiresAt: number | null }[], now: number, clockOffset: number | null): void {
    this.buffs.delete(target);
    for (const e of list) {
      let start = now;
      if (e.durationMs !== null) {
        if (clockOffset === null || e.expiresAt === null) continue; // its time left is unknown
        const left = Math.min(e.durationMs, e.expiresAt - (now + clockOffset));
        if (left <= 0) continue;
        start = now - (e.durationMs - left);
      }
      this.add(target, e.slot, e.id, e.durationMs, e.caster, start, e.expiresAt);
    }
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

  /** The game's count of what an effect still has (a shield after a hit). */
  amountLeft(target: number, slot: number, left: number): void {
    const b = this.buffs.get(target)?.get(slot);
    if (b) b.left = left;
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

  /** One of your presses, with the game's timer: its cooldown, or for a skill with charges those left and the next. */
  cast(skill: number, now: number, timer: { cdMs?: number; charges?: number; nextMs?: number } = {}): void {
    if (timer.nextMs !== undefined) {
      // one used, so it had at least one more than is left
      this.maxSeen.set(skill, Math.max(this.maxSeen.get(skill) ?? 1, (timer.charges ?? 0) + 1));
      this.setCharges(skill, timer.charges ?? 0, timer.nextMs, now);
      return;
    }
    if (timer.cdMs === undefined) return; // no timer: nothing to show
    this.charges.delete(skill);
    if (timer.cdMs >= MIN_COOLDOWN_MS) {
      this.learned[String(skill)] = timer.cdMs;
      this.running.set(skill, { at: now, ends: now + timer.cdMs });
    } else this.running.delete(skill); // no cooldown worth a timer
  }

  /**
   * Charges brought up to now. The game says when the next one comes back; after that each further one takes the
   * cooldown of one charge it showed (and its own packet for that charge corrects it).
   */
  private chargesAt(skill: number, now: number): { now: number; refillAt: number | null } {
    const max = this.maxFor(skill);
    let st = this.charges.get(skill);
    if (!st) this.charges.set(skill, (st = { now: max, refillAt: null }));
    st.now = Math.min(st.now, max);
    const cd = this.chargeCd.get(skill);
    while (st.refillAt !== null && st.refillAt <= now) {
      st.now = Math.min(max, st.now + 1);
      st.refillAt = st.now < max && cd !== undefined ? st.refillAt + cd : null;
    }
    return st;
  }

  /** The game cut or reset a cooldown: what is left of it now. */
  cooldownLeft(skill: number, leftMs: number, now: number): void {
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
    for (const skill of this.charges.keys()) {
      const max = this.maxFor(skill);
      const st = this.chargesAt(skill, now);
      if (st.now < max) out.push({ skill, leftMs: st.refillAt === null ? 0 : st.refillAt - now, totalMs: this.chargeCd.get(skill) ?? 0, charges: st.now, maxCharges: max });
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

  /** Skills with a cooldown from the game (for the settings: which ones to track). */
  known(): { skill: number; cooldownMs: number }[] {
    const all = new Map<number, number>();
    for (const [skill, ms] of Object.entries(this.learned)) if (ms >= MIN_COOLDOWN_MS) all.set(Number(skill), ms);
    // skills with charges count too, also while full (no timer then): their cooldown is that of one charge
    for (const [skill, ms] of this.chargeCd) all.set(skill, ms);
    return [...all].map(([skill, cooldownMs]) => ({ skill, cooldownMs })).sort((a, b) => a.skill - b.skill);
  }
}
