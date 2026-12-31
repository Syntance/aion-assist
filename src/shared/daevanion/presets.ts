import { z } from 'zod';
import { CLASS_NAMES, type ClassName } from '../types';
import type { DaevanionBoard, DaevanionRegion } from './boards';
import { emptyScope, sharesPool, type DaevanionProfile } from './planner';
import { pickSource, statOrder } from './readyBuilds';

/**
 * Stat orders per class for the player's own optimization: settings, not paths (ready paths are in readyBuilds.ts).
 * A build only says which stats and skills matter most (Korean effect names, as in data.json); the solver works out
 * the path for the player's points and owned glyphs.
 *
 * Global follows what top players take (statOrder). KR / TW follows public community guides (see SOURCES): none gives a
 * separate PvE / PvP order per class, so that split is our reading of the board descriptions; `uncertain` marks builds
 * that rest on a single source.
 */

export const BUILD_KINDS = ['pve', 'pvp'] as const;
export type BuildKind = (typeof BUILD_KINDS)[number];

export const BUILD_KIND_LABELS: Record<BuildKind, string> = { pve: 'PvE', pvp: 'PvP' };

const statKey = z.string().min(1).max(80);
const glyphIds = z.array(z.number().int().positive()).max(225);

export const classBuildSchema = z.object({
  region: z.enum(['global', 'kr']),
  cls: z.enum(CLASS_NAMES),
  kind: z.enum(BUILD_KINDS),
  /** Skill glyphs first, then stats, most important first. */
  priority: z.array(statKey).min(1).max(300),
  disabled: z.array(statKey).max(300),
  counts: z.record(statKey, z.number().int().min(1).max(500)),
  /** Optional per-board glyph marks (board id → glyph ids); "owned" is never set by a build. */
  marks: z.record(z.string().regex(/^\d{1,3}$/), z.object({ require: glyphIds, avoid: glyphIds })),
  sources: z.array(z.string().url()).min(1),
  uncertain: z.boolean(),
});
export type ClassBuild = z.infer<typeof classBuildSchema>;

export const SOURCES = {
  metabotBuilds: 'https://metabot.gg/en/aion-2/builds',
  metabotGuide: 'https://metabot.gg/en/aion-2/guides/daevanion-guide',
  gamesfuze: 'https://gamesfuze.com/guides/aion-2-daevanion-guide-best-node-priority-for-every-class-and-how-to-get-more-daevanion-points/',
  atlas: 'https://aion2atlas.app/guides/aion-2-daevanion-board-priority/',
  inven: 'https://www.inven.co.kr/board/aion2/6444/905',
  cielui: 'https://cielui.com/guide/%EC%B9%98%EC%9C%A0%EC%84%B1',
} as const;

type Role = 'damage' | 'defense';

interface ClassDef {
  role: Role;
  /** Skill glyphs (Korean skill names) the guides tell to take first. */
  skills: string[];
  /** Class stats in priority order (both regions). */
  stats: string[];
  sources: string[];
  uncertain?: boolean;
}

const CLASSES: Record<ClassName, ClassDef> = {
  gladiator: {
    role: 'damage',
    // Ruinous Blow, Rending Blow, Crushing Wave, Attack Preparation, Identify Weakness, Murderous Burst, Destructive Impulse
    skills: ['파멸의 맹타', '절단의 맹타', '분쇄 파동', '공격 준비', '약점 파악', '살기 파열', '파괴 충동'],
    stats: ['추가 공격력', '치명타', '전투 속도', '재시전 시간 감소', '피해 증폭', '추가 명중', '치명타 피해 증폭', '무기 피해 증폭', '다단 히트 적중'],
    sources: [SOURCES.metabotBuilds, SOURCES.metabotGuide, SOURCES.gamesfuze, SOURCES.atlas],
  },
  templar: {
    role: 'defense',
    // Judgment, Shield Smite, Ironclad Defense, Guarding Seal, Insulting Roar, Block Pain
    skills: ['심판', '방패 강타', '철벽 방어', '수호의 인장', '모욕의 포효', '고통 차단'],
    stats: ['막기', '추가 방어력', '생명력', '치명타 저항', '피해 내성', '철벽', '추가 공격력', '생명력 증가'],
    sources: [SOURCES.metabotBuilds, SOURCES.metabotGuide, SOURCES.gamesfuze, SOURCES.atlas],
  },
  ranger: {
    role: 'damage',
    // Deadshot, Marking Shot, Focused Eye, Hunter's Resolve, Hunter's Soul, Melee Fire
    skills: ['조준 화살', '표적 화살', '집중의 눈', '사냥꾼의 결의', '사냥꾼의 혼', '근접 사격'],
    stats: ['추가 공격력', '치명타', '전투 속도', '재시전 시간 감소', '추가 명중', '피해 증폭', '치명타 피해 증폭', '무기 피해 증폭', '다단 히트 적중'],
    sources: [SOURCES.metabotBuilds, SOURCES.metabotGuide, SOURCES.gamesfuze, SOURCES.atlas],
  },
  assassin: {
    role: 'damage',
    // Ambush, Heart Gore, Quick Slice, Assault Stance, Rear Smite, Ambush Stance, Defense Break
    skills: ['기습', '심장 찌르기', '빠른 베기', '강습 자세', '배후 강타', '기습 자세', '방어 균열'],
    stats: ['치명타', '추가 공격력', '전투 속도', '재시전 시간 감소', '치명타 피해 증폭', '추가 명중', '피해 증폭', '무기 피해 증폭', '다단 히트 적중'],
    sources: [SOURCES.metabotBuilds, SOURCES.metabotGuide, SOURCES.gamesfuze, SOURCES.atlas],
  },
  spiritmaster: {
    role: 'damage',
    // Spirit Strike, Spirit's Descent, Element Unification, Consecutive Countercurrent
    skills: ['정령 타격', '정령 강림', '원소 결집', '연속 역류'],
    stats: ['추가 공격력', '치명타', '재시전 시간 감소', '전투 속도', '추가 명중', '피해 증폭', '치명타 피해 증폭', '다단 히트 적중'],
    sources: [SOURCES.metabotBuilds, SOURCES.metabotGuide, SOURCES.gamesfuze, SOURCES.atlas],
  },
  sorcerer: {
    role: 'damage',
    // Firestorm, Blaze, Fire Mark, Robe of Flame, Grace of Enhancement, Vitality Evaporation
    skills: ['불꽃 작살', '불꽃 폭발', '불의 표식', '불꽃의 로브', '강화의 은혜', '생기 증발'],
    stats: ['추가 공격력', '치명타', '치명타 피해 증폭', '재시전 시간 감소', '다단 히트 적중', '정신력', '피해 증폭', '전투 속도', '추가 명중'],
    sources: [SOURCES.metabotBuilds, SOURCES.metabotGuide, SOURCES.gamesfuze, SOURCES.atlas],
  },
  cleric: {
    role: 'defense',
    // Healing Light, Radiant Recovery, Healing Enhancement, Warm Benediction, Radiant Benediction, Prayer of Concentration
    skills: ['치유의 빛', '쾌유의 광휘', '치유력 강화', '따뜻한 가호', '찬란한 가호', '집중의 기도'],
    stats: ['생명력', '추가 방어력', '정신력', '치명타 저항', '전투 속도', '추가 공격력', '재시전 시간 감소', '재생'],
    sources: [SOURCES.metabotBuilds, SOURCES.metabotGuide, SOURCES.atlas, SOURCES.cielui],
  },
  chanter: {
    role: 'defense',
    // Recuperation, Spinning Strike, Attack Preparation, Inspiring Spell, Earth's Promise, Wind's Promise
    skills: ['쾌유의 주문', '회전격', '공격 준비', '고취의 주문', '대지의 약속', '바람의 약속'],
    stats: ['생명력', '추가 공격력', '추가 방어력', '치명타', '추가 명중', '피해 증폭', '전투 속도'],
    sources: [SOURCES.metabotBuilds, SOURCES.metabotGuide, SOURCES.gamesfuze],
  },
  brawler: {
    role: 'damage',
    // Exploding Fist, Chain Fist, Dominance, Rampage Boost, Impact Blow, Massive Rage
    skills: ['폭렬권', '연환권', '위세', '폭주 증폭', '충격타', '거대한 분노'],
    stats: ['추가 공격력', '전투 속도', '치명타', '피해 증폭', '재시전 시간 감소', '치명타 피해 증폭', '다단 히트 적중'],
    sources: [SOURCES.metabotGuide, SOURCES.gamesfuze],
    uncertain: true,
  },
};

/** Stats of the PvE board (Ariel) and the PvP board (Azphel), by role: they go right after the class stats in their mode and last in the other. */
const MODE_STATS: Record<BuildKind, Record<Role, string[]>> = {
  pve: {
    damage: ['보스 피해 증폭', 'PVE 피해 증폭', '보스 공격력', 'PVE 공격력', 'PVE 명중'],
    defense: ['PVE 피해 내성', '보스 피해 내성', 'PVE 방어력', '보스 방어력', '보스 피해 증폭', 'PVE 피해 증폭', 'PVE 공격력'],
  },
  pvp: {
    damage: ['PVP 피해 증폭', 'PVP 공격력', 'PVP 치명타', 'PVP 명중', '상태이상 적중', 'PVP 피해 내성'],
    defense: ['PVP 피해 내성', 'PVP 방어력', 'PVP 치명타 저항', '상태이상 저항', 'PVP 공격력', '상태이상 적중'],
  },
};

/** KR / TW-only stats (the Justiel board), placed right after the stat they extend. */
const KR_EXTRA: Record<Role, { after: string; keys: string[] }> = {
  damage: { after: '추가 공격력', keys: ['공격력 증가', '최대 공격력'] },
  defense: { after: '추가 방어력', keys: ['방어력 증가'] },
};

function buildFor(region: DaevanionRegion, cls: ClassName, kind: BuildKind): ClassBuild {
  // Global: the order of what top players really take. KR / TW has no such numbers, so it follows the guides.
  if (region === 'global') return classBuildSchema.parse({ region, cls, kind, priority: statOrder(cls, kind), disabled: [], counts: {}, marks: {}, sources: [pickSource(cls).source], uncertain: false });
  const def = CLASSES[cls];
  const stats = [...def.stats];
  const extra = KR_EXTRA[def.role];
  const at = stats.indexOf(extra.after);
  stats.splice(at < 0 ? stats.length : at + 1, 0, ...extra.keys);
  const other: BuildKind = kind === 'pve' ? 'pvp' : 'pve';
  const priority = [...new Set([...def.skills, ...stats, ...MODE_STATS[kind][def.role], ...MODE_STATS[other][def.role]])];
  return classBuildSchema.parse({ region, cls, kind, priority, disabled: [], counts: {}, marks: {}, sources: def.sources, uncertain: def.uncertain ?? false });
}

export const CLASS_BUILDS: readonly ClassBuild[] = (['global', 'kr'] as const).flatMap((region) =>
  CLASS_NAMES.flatMap((cls) => BUILD_KINDS.map((kind) => buildFor(region, cls, kind))),
);

export const buildsFor = (region: DaevanionRegion, cls: ClassName): ClassBuild[] => CLASS_BUILDS.filter((b) => b.region === region && b.cls === cls);

/**
 * The profile with a build applied to every board and crystal pool of the class: priorities, disabled stats and
 * "at least N" targets are replaced; budgets, "allow connections" and "owned" marks stay; plans are dropped.
 */
export function applyBuild(boards: readonly DaevanionBoard[], profile: DaevanionProfile, build: ClassBuild): DaevanionProfile {
  const keys = new Set<string>();
  for (const b of boards) {
    keys.add(`board${b.id}`);
    if (sharesPool(boards, b)) keys.add(`pool${b.currency}`);
  }
  const scopes = { ...profile.scopes };
  for (const key of keys) {
    const cur = scopes[key] ?? emptyScope();
    scopes[key] = { ...cur, priority: [...build.priority], disabled: [...build.disabled], counts: { ...build.counts }, plan: null };
  }
  const marks = { ...profile.marks };
  const ids = new Set(boards.flatMap((b) => b.nodes.map((n) => n.id)));
  for (const { require, avoid } of Object.values(build.marks)) {
    for (const [list, mark] of [[require, 'require'], [avoid, 'avoid']] as const) {
      for (const id of list) if (ids.has(id) && marks[String(id)] !== 'owned') marks[String(id)] = mark;
    }
  }
  return { ...profile, marks, scopes };
}

/** Whether every board / pool of the class carries exactly the build's priorities (the build is the current choice). */
export function activeBuild(boards: readonly DaevanionBoard[], profile: DaevanionProfile, builds: readonly ClassBuild[]): BuildKind | null {
  for (const build of builds) {
    const same = boards.every((b) => {
      const s = profile.scopes[`board${b.id}`];
      return s !== undefined && s.priority.join('|') === build.priority.join('|');
    });
    if (same) return build.kind;
  }
  return null;
}
