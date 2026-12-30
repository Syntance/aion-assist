import type { ClassName, PvpBattle, PvpScore, PvpSessionView } from '@shared/types';

/**
 * One PvP outing: what you dealt and took, kills, deaths, assists and Abyss Points. It starts with the first trade of
 * blows with a player and lasts until you go to another map; it stays on screen until the next one starts.
 */

/** Pauses longer than this do not count as fighting time. */
const FIGHT_GAP_MS = 10_000;

interface Session {
  startedAt: number;
  lastAt: number;
  /** Time spent trading blows, for the DPS. */
  activeMs: number;
  dealt: number;
  taken: number;
  kills: number;
  deaths: number;
  assists: number;
  streak: number;
  lastKiller: string | null;
}

export class PvpSession {
  private current: Session | null = null;
  /** The map changed: the next trade starts a new session. */
  private ended = false;
  private mapId: number | null = null;
  private points: number | null = null;
  private gained = 0;
  private battle: { startedAt: number; endedAt: number } | null = null;
  private scores: { charId: number; kills: number; deaths: number; assists: number }[] = [];
  private readonly characters = new Map<number, { name: string; className: ClassName | null }>();

  private open(now: number): Session {
    if (this.current === null || this.ended) {
      this.current = { startedAt: now, lastAt: now, activeMs: 0, dealt: 0, taken: 0, kills: 0, deaths: 0, assists: 0, streak: 0, lastKiller: null };
      this.ended = false;
    }
    return this.current;
  }

  trade(dealt: number, taken: number, now: number): void {
    const s = this.open(now);
    s.activeMs += Math.min(Math.max(0, now - s.lastAt), FIGHT_GAP_MS);
    s.lastAt = now;
    s.dealt += dealt;
    s.taken += taken;
  }

  kill(now: number): void {
    const s = this.open(now);
    s.kills++;
    s.streak++;
  }

  assist(now: number): void {
    this.open(now).assists++;
  }

  death(killer: string | null, now: number): void {
    const s = this.open(now);
    s.deaths++;
    s.streak = 0;
    s.lastKiller = killer;
  }

  map(mapId: number): void {
    if (mapId === this.mapId) return;
    this.mapId = mapId;
    this.ended = true;
    this.gained = 0;
    this.battle = null;
    this.scores = [];
  }

  /** The weekly Abyss Points counter; it goes back to 0 once a week. */
  abyssPoints(points: number): void {
    if (this.points !== null && points > this.points) this.gained += points - this.points;
    this.points = points;
  }

  /** New scores of the battlefield you are on; whether anything changed. */
  score(scores: readonly { charId: number; kills: number; deaths: number; assists: number }[], now: number): boolean {
    const byId = new Map(this.scores.map((s) => [s.charId, s]));
    const same = scores.every((s) => {
      const old = byId.get(s.charId);
      return old !== undefined && old.kills === s.kills && old.deaths === s.deaths && old.assists === s.assists;
    });
    if (same) return false;
    for (const s of scores) byId.set(s.charId, s);
    this.scores = [...byId.values()];
    this.battle ??= { startedAt: now, endedAt: now };
    this.battle.endedAt = now;
    return true;
  }

  /** The battlefield's score list for the history; null until somebody scored. */
  battleRecord(selfCharId: number | null): PvpBattle | null {
    if (!this.battle || !this.scores.some((s) => s.kills + s.deaths + s.assists > 0)) return null;
    const scores: PvpScore[] = this.scores
      .map(({ charId, ...score }) => {
        const who = this.characters.get(charId);
        return { id: charId, name: who?.name ?? null, className: who?.className ?? null, isSelf: charId === selfCharId, ...score };
      })
      .sort((a, b) => b.kills - a.kills || b.assists - a.assists || a.deaths - b.deaths);
    return { id: `${this.battle.startedAt}-battle`, ...this.battle, mapId: this.mapId, scores };
  }

  /** Who a character id belongs to (score lists carry only the id). */
  character(charId: number, name: string, className: ClassName | null): void {
    this.characters.delete(charId);
    this.characters.set(charId, { name, className });
    if (this.characters.size > 1000) this.characters.delete(this.characters.keys().next().value as number);
  }

  reset(): void {
    this.current = null;
    this.gained = 0;
  }

  view(now: number): PvpSessionView | null {
    const s = this.current;
    if (!s && this.gained === 0) return null;
    return {
      durationMs: s ? (this.ended ? s.lastAt : now) - s.startedAt : 0,
      dealt: s?.dealt ?? 0,
      taken: s?.taken ?? 0,
      dps: s ? Math.round((s.dealt * 1000) / Math.max(1000, s.activeMs)) : 0,
      kills: s?.kills ?? 0,
      deaths: s?.deaths ?? 0,
      assists: s?.assists ?? 0,
      streak: s?.streak ?? 0,
      lastKiller: s?.lastKiller ?? null,
      apGained: this.gained,
    };
  }
}
