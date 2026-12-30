import { baseSkill, isPressRecord, MIN_COOLDOWN_MS } from './effects';

/**
 * Skills other players use, from their cast records. Every press carries its real cooldown (gear and buffs included)
 * or, for a skill with charges, the charges left and the time to the next one: checked on the debug captures, where all
 * 3291 presses of other players had the timer. Cuts and resets after the press (0x4738) are sent only for your own skills,
 * and they are common (about a third of the re-uses in the captures came before the full time): the time left is
 * therefore the latest moment the skill is back, and the window says so.
 */

export interface FoeCooldown {
  skill: number;
  leftMs: number;
  totalMs: number;
  /** Charges left after the press, for a skill with charges. */
  charges?: number;
}

interface FoePlayer {
  seen: number;
  running: Map<number, { at: number; ends: number; charges?: number }>;
  uses: { id: number; skill: number; at: number }[];
}

const MAX_PLAYERS = 300;
const MAX_USES = 12;
/** One click can send its record twice. */
const SAME_PRESS_MS = 250;

/** Class skills are 8-digit ids starting with the class (11-19); monsters, items and mounts use others. */
const isClassSkill = (skill: number): boolean => skill >= 11_000_000 && skill < 20_000_000;

export class FoeSkills {
  private readonly players = new Map<number, FoePlayer>();
  private seq = 0;

  press(actor: number, skill: number, now: number, timer: { cdMs?: number; charges?: number; nextMs?: number }): void {
    if (!isClassSkill(skill) || !isPressRecord(skill, timer)) return;
    let p = this.players.get(actor);
    if (!p) {
      p = { seen: now, running: new Map(), uses: [] };
      this.players.set(actor, p);
      if (this.players.size > MAX_PLAYERS) this.dropOldest();
    }
    p.seen = now;
    const base = baseSkill(skill);
    const before = p.uses.findLast((u) => u.skill === base);
    if (!before || now - before.at >= SAME_PRESS_MS) {
      p.uses.push({ id: ++this.seq, skill: base, at: now });
      if (p.uses.length > MAX_USES) p.uses.shift();
    }
    if (timer.nextMs !== undefined) {
      if (timer.nextMs > 0) p.running.set(base, { at: now, ends: now + timer.nextMs, charges: timer.charges ?? 0 });
      else p.running.delete(base);
    } else if (timer.cdMs !== undefined) {
      if (timer.cdMs >= MIN_COOLDOWN_MS) p.running.set(base, { at: now, ends: now + timer.cdMs });
      else p.running.delete(base);
    }
  }

  private dropOldest(): void {
    let id: number | null = null;
    let seen = Infinity;
    for (const [k, p] of this.players) {
      if (p.seen < seen) {
        seen = p.seen;
        id = k;
      }
    }
    if (id !== null) this.players.delete(id);
  }

  /** What this player still has on cooldown, the soonest ready first. */
  cooldowns(actor: number, now: number): FoeCooldown[] {
    const p = this.players.get(actor);
    if (!p) return [];
    const out: FoeCooldown[] = [];
    for (const [skill, r] of p.running) {
      if (r.ends <= now) p.running.delete(skill);
      else out.push({ skill, leftMs: r.ends - now, totalMs: r.ends - r.at, ...(r.charges !== undefined ? { charges: r.charges } : {}) });
    }
    return out.sort((a, b) => a.leftMs - b.leftMs);
  }

  /** Any class skill of theirs, null = none seen. */
  anySkill(actor: number): number | null {
    return this.players.get(actor)?.uses.at(-1)?.skill ?? null;
  }

  /** Their last skill uses, newest first. */
  uses(actor: number, now: number, withinMs: number): { id: number; skill: number; at: number }[] {
    return (this.players.get(actor)?.uses ?? []).filter((u) => now - u.at <= withinMs).reverse();
  }

  /** Entity ids belong to one zone. */
  clear(): void {
    this.players.clear();
  }
}
