import type { ClassName, PvpBattle, PvpScore } from '@shared/types';

/** The score list of the battlefield you are on, for the PvP history. */
export class Battlefield {
  private mapId: number | null = null;
  private battle: { startedAt: number; endedAt: number } | null = null;
  private scores: { charId: number; kills: number; deaths: number; assists: number }[] = [];
  private readonly characters = new Map<number, { name: string; className: ClassName | null }>();

  /** Another map: that battlefield is over. */
  map(mapId: number): void {
    if (mapId === this.mapId) return;
    this.mapId = mapId;
    this.battle = null;
    this.scores = [];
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
}
