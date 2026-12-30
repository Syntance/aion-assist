import { EFFECT_MARKS, SKILL_CLASS, type ClassName, type EffectGroup, type EffectMark, type GameCatalog } from '@shared/types';
import data from './data/effects.json';
import groups from './data/effectGroups.json';
import marks from './data/effectMarks.json';

/**
 * Names, kinds and icon files of game effects (buffs, debuffs, passives) and skills, by the ids the packets carry.
 * Taken from community game data tables (English names; generated once into data/effects.json). Icon values are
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

const KIND: Record<string, 'buff' | 'debuff' | 'passive'> = { b: 'buff', d: 'debuff', p: 'passive' };
const NONE: GameInfo = { name: null, icon: null, kind: null };
const skillBase = (skill: number): number => Math.floor(skill / 10_000) * 10_000;

/** A skill by any of its variant ids (the packets add a level/variant in the last four digits). */
export function skillInfo(skill: number): GameInfo {
  const hit = skills[String(skillBase(skill))];
  return hit ? { name: hit[0] || null, icon: hit[1] || null, kind: null } : NONE;
}

/**
 * The game-data key an effect id belongs to: its own id, or a shorter id of the same family (only skill effects, 9-10
 * digits, have one: cutting a short id gave strangers' names, 10002 became 100 "Stun").
 */
function dataKey(id: number): number | null {
  if (effects[String(id)]) return id;
  if (id < 100_000_000) return null;
  for (const key of [Math.floor(id / 100), Math.floor(id / 1000)]) if (effects[String(key)]) return key;
  return null;
}

/** The skill an effect entry comes from (by the shape of its id, or the game's own table), or null. */
function skillOfKey(key: number): number | null {
  const owner = owners[String(key)];
  if (owner) return skillBase(owner);
  const digits = String(key).length;
  if (digits === 7) return Math.floor(key / 1000) * 10_000;
  if (digits === 9) return Math.floor(key / 100_000) * 10_000;
  if (digits === 10) return Math.floor(key / 1_000_000) * 10_000;
  return null;
}
const classOf = (skill: number | null): ClassName | null => (skill === null ? null : (SKILL_CLASS[String(skill).slice(0, 2)] ?? null));

/** Entries with the same name, kind and class are one effect at different levels: they share the smallest key. */
const rep = new Map<number, number>();
let catalog: GameCatalog | null = null;
function build(): GameCatalog {
  if (catalog) return catalog;
  const first = new Map<string, number>();
  const list: GameCatalog['effects'] = [];
  for (const k of Object.keys(effects).map(Number).sort((a, b) => a - b)) {
    const [name, kind, icon] = effects[String(k)];
    const cls = classOf(skillOfKey(k));
    const group = `${cls}|${kind}|${name}`;
    const seen = first.get(group);
    if (seen !== undefined) {
      rep.set(k, seen);
      continue;
    }
    first.set(group, k);
    rep.set(k, k);
    if (name) list.push({ key: k, name, icon: icon || null, kind: KIND[kind] ?? 'buff', cls });
  }
  const skillList: GameCatalog['skills'] = [];
  for (const [k, [name, icon]] of Object.entries(skills)) {
    const cls = classOf(Number(k));
    if (cls && name) skillList.push({ skill: Number(k), name, icon: icon || null, cls, passive: /Passive/i.test(icon) });
  }
  catalog = { skills: skillList.sort((a, b) => Number(a.passive) - Number(b.passive) || a.name.localeCompare(b.name)), effects: list.sort((a, b) => a.name.localeCompare(b.name)) };
  return catalog;
}

export const gameCatalog = (): GameCatalog => build();

/** An effect: its own entry, else a shorter id of the same family, else the skill it comes from. `key` = what the settings lists hold. */
export function effectInfo(id: number, skill: number | null): GameInfo & { key: number } {
  build();
  const k = dataKey(id);
  if (k !== null) {
    const [name, kind, icon] = effects[String(k)];
    const fromSkill = !icon && skill !== null ? skillInfo(skill).icon : null;
    return { name: name || null, icon: icon || fromSkill, kind: KIND[kind] ?? null, key: rep.get(k) ?? k };
  }
  const owner = owners[String(id)] ?? skill;
  return { ...(owner ? skillInfo(owner) : NONE), key: owner ? skillBase(owner) : id };
}

const GROUPS: [EffectGroup, Set<number>][] = [
  ['immune', new Set(groups.immune)],
  ['control', new Set(groups.control)],
  ['item', new Set(groups.item)],
  ['aura', new Set(groups.aura)],
  ['debuff', new Set(groups.debuff)],
  ['buff', new Set(groups.buff)],
];

const markOf = new Map<number, EffectMark>();
const skillMarkOf = new Map<number, EffectMark>();
for (const mark of EFFECT_MARKS) {
  for (const id of (marks.effects as Partial<Record<EffectMark, number[]>>)[mark] ?? []) markOf.set(id, mark);
  for (const id of (marks.skills as Partial<Record<EffectMark, number[]>>)[mark] ?? []) skillMarkOf.set(id, mark);
}

/** What an effect does (shield, invulnerability, more attack...), by the game's own description of it; null = nothing worth a mark. */
export function effectMark(id: number, group: EffectGroup): EffectMark | null {
  if (group === 'control') return 'control';
  if (group === 'debuff') return null;
  const own = markOf.get(id) ?? (id >= 100_000_000 ? markOf.get(Math.floor(id / 10)) : undefined);
  return own ?? (group === 'immune' ? 'invincible' : null);
}

/** What using this skill gives its owner, for the skills that protect; null for the rest. */
export const skillMark = (skill: number): EffectMark | null => skillMarkOf.get(skillBase(skill)) ?? null;

/** What an effect on an opponent means. Effects neither table knows: a debuff when your side put it there, else a buff. */
export function effectGroup(id: number, kind: GameInfo['kind'], ours: boolean): EffectGroup {
  const short = id >= 100_000_000 ? Math.floor(id / 10) : id; // the last digit is the level
  for (const [group, ids] of GROUPS) if (ids.has(id) || ids.has(short)) return group;
  if (kind !== null) return kind === 'debuff' ? 'debuff' : 'buff';
  return ours ? 'debuff' : 'buff';
}
