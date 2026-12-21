import data from './data/effects.json';

/**
 * Names, kinds and icon files of game effects (buffs, debuffs, passives) and skills, by the ids the packets carry.
 * Taken from the data tables NotMeter ships (English names; generated once into data/effects.json). Icon values are
 * file names on the game's official asset server without the `ICON_` prefix and `.png` (see ICON_BASE in shared/types).
 */
type Effects = Record<string, [string, string, string]>;
type Skills = Record<string, [string, string]>;
const effects = data.effects as unknown as Effects;
const skills = data.skills as unknown as Skills;
const owners = data.owner as Record<string, number>;

export interface GameInfo {
  name: string | null;
  icon: string | null;
  kind: 'buff' | 'debuff' | 'passive' | null;
}

const KIND: Record<string, GameInfo['kind']> = { b: 'buff', d: 'debuff', p: 'passive' };
const NONE: GameInfo = { name: null, icon: null, kind: null };

/** A skill by any of its variant ids (the packets add a level/variant in the last four digits). */
export function skillInfo(skill: number): GameInfo {
  const hit = skills[String(Math.floor(skill / 10_000) * 10_000)];
  return hit ? { name: hit[0] || null, icon: hit[1] || null, kind: null } : NONE;
}

/** An effect: its own entry, else a shorter id of the same family, else the skill it comes from. */
export function effectInfo(id: number, skill: number | null): GameInfo {
  for (const key of [id, Math.floor(id / 100), Math.floor(id / 1000)]) {
    const hit = effects[String(key)];
    if (hit) {
      const fromSkill = !hit[2] && skill !== null ? skillInfo(skill).icon : null;
      return { name: hit[0] || null, icon: hit[2] || fromSkill, kind: KIND[hit[1]] ?? null };
    }
    if (key < 1000) break;
  }
  const owner = owners[String(id)] ?? skill;
  return owner ? skillInfo(owner) : NONE;
}
