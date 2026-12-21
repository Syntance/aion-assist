import { describe, expect, it } from 'vitest';
import { Engine, type EngineStore } from '@core/engine/engine';
import type { GameEvent } from '@core/protocol/events';
import { classFromCode, classFromSkill } from '@shared/types';

const SELF = 1001;
const ALLY = 1002;
const MOB = 50_001;
const T0 = new Date(2026, 11, 8, 19, 0, 0).getTime();

const hit = (actor: number, skill: number): GameEvent => ({ t: 'damage', actor, target: MOB, skill, amount: 1000, crit: false, back: false, dot: false });

function setup() {
  const store: EngineStore = { rivals: {}, daily: {} };
  const engine = new Engine({ store, fightIdleMs: () => 8000 });
  const intro: GameEvent[] = [
    { t: 'self', id: SELF, name: 'SilentDeath', server: 1301, classCode: 17, level: 45 },
    // the records call him a Spirit Master (code 21)
    { t: 'player', id: ALLY, name: 'KamiBae', classCode: 21, server: 1301, legion: null },
    { t: 'party', title: null, leaderId: null, members: [{ name: 'KamiBae', server: 1301, characterId: 1, classCode: 21, level: 45, gearScore: 3108, combatPower: 209_100, ready: false, slot: 1 }] },
  ];
  for (const ev of intro) engine.apply(ev, T0);
  return engine;
}

const classOf = (engine: Engine, name: string) => engine.meterSnapshot(T0 + 1000).rows.find((r) => r.card.name === name)?.card.className;

describe('class from the skills a player uses', () => {
  it('reads the class from the skill id', () => {
    expect(classFromSkill(15_210_340)).toBe('sorcerer');
    expect(classFromSkill(16_140_340)).toBe('spiritmaster');
    expect(classFromSkill(100_123)).toBeNull();
    expect(classFromSkill(19_010_000)).toBe('brawler'); // 19010000 Flurry on the official site
  });

  it('knows the Brawler of season 2 (codes 45-48, as the official site lists Lazfist: 46)', () => {
    expect(classFromCode(45)).toBe('brawler');
    expect(classFromCode(48)).toBe('brawler');
    expect(classFromCode(37)).toBeNull();
    expect(classFromCode(44)).toBeNull();
    expect(classFromCode(49)).toBeNull();
  });

  it('corrects a wrong record after three different skills of one class', () => {
    const engine = setup();
    engine.apply(hit(ALLY, 15_000_000), T0);
    engine.apply(hit(ALLY, 15_030_000), T0 + 100);
    engine.apply(hit(ALLY, 15_030_000), T0 + 200);
    expect(classOf(engine, 'KamiBae')).toBe('spiritmaster'); // two skills are not enough
    engine.apply(hit(ALLY, 15_210_000), T0 + 300);
    expect(classOf(engine, 'KamiBae')).toBe('sorcerer');
    // a later record does not bring the wrong class back
    engine.apply({ t: 'player', id: ALLY, name: 'KamiBae', classCode: 21, server: 1301, legion: null }, T0 + 400);
    expect(classOf(engine, 'KamiBae')).toBe('sorcerer');
  });

  it('keeps your own class as the game names it', () => {
    const engine = setup();
    for (const skill of [15_000_000, 15_030_000, 15_210_000]) engine.apply(hit(SELF, skill), T0);
    expect(classOf(engine, 'SilentDeath')).toBe('assassin');
  });
});
