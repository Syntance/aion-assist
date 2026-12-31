import { describe, expect, it } from 'vitest';
import { CLASS_NAMES } from '@shared/types';
import { boardsFor } from '@shared/daevanion/boards';
import { emptyProfile, emptyScope, priorityOf, scopeOf } from '@shared/daevanion/planner';
import { activeBuild, applyBuild, buildsFor, CLASS_BUILDS, classBuildSchema } from '@shared/daevanion/presets';

describe('Daevanion class builds', () => {
  it('has a PvE and a PvP build for every class in both regions', () => {
    for (const region of ['global', 'kr'] as const)
      for (const cls of CLASS_NAMES) expect(buildsFor(region, cls).map((b) => b.kind).sort()).toEqual(['pve', 'pvp']);
    for (const b of CLASS_BUILDS) expect(classBuildSchema.safeParse(b).success).toBe(true);
  });

  it('uses only stat and skill keys that exist on the boards of that class and region', () => {
    for (const build of CLASS_BUILDS) {
      const boards = boardsFor(build.region, build.cls);
      const keys = new Set(boards.flatMap((b) => b.nodes.flatMap((n) => n.effects.map((e) => e.name))));
      const ids = new Set(boards.flatMap((b) => b.nodes.map((n) => n.id)));
      const missing = [...build.priority, ...build.disabled, ...Object.keys(build.counts)].filter((k) => !keys.has(k));
      expect(missing, `${build.region}:${build.cls}:${build.kind}`).toEqual([]);
      for (const [board, m] of Object.entries(build.marks)) {
        expect(boards.some((b) => String(b.id) === board)).toBe(true);
        for (const id of [...m.require, ...m.avoid]) expect(ids.has(id)).toBe(true);
      }
      expect(new Set(build.priority).size).toBe(build.priority.length);
    }
  });

  it('puts the PvE board stats ahead of the PvP ones in PvE and the other way round in PvP', () => {
    const [pve, pvp] = (['pve', 'pvp'] as const).map((k) => buildsFor('global', 'gladiator').find((b) => b.kind === k));
    if (!pve || !pvp) throw new Error('missing builds');
    expect(pve.priority.indexOf('보스 피해 증폭')).toBeLessThan(pve.priority.indexOf('PVP 피해 증폭'));
    expect(pvp.priority.indexOf('PVP 피해 증폭')).toBeLessThan(pvp.priority.indexOf('보스 피해 증폭'));
  });

  it('replaces priorities on every board but keeps budgets, owned glyphs and other marks', () => {
    const boards = boardsFor('global', 'ranger');
    const first = boards[0];
    const node = first?.nodes.find((n) => !n.start);
    const other = first?.nodes.filter((n) => !n.start)[1];
    if (!first || !node || !other) throw new Error('no board');
    const profile = {
      ...emptyProfile(),
      marks: { [String(node.id)]: 'owned' as const, [String(other.id)]: 'avoid' as const },
      scopes: { [`board${first.id}`]: { ...emptyScope(), budget: 42, priority: ['치명타'] } },
    };
    const build = buildsFor('global', 'ranger').find((b) => b.kind === 'pvp');
    if (!build) throw new Error('no build');
    const next = applyBuild(boards, profile, build);
    expect(next.marks).toEqual(profile.marks);
    expect(next.scopes[`board${first.id}`]?.budget).toBe(42);
    for (const b of boards) {
      const scope = scopeOf(boards, b, next);
      const settings = next.scopes[scope.key];
      expect(settings?.plan).toBeNull();
      // the first build key found on the boards that share points leads the priority list
      const lead = build.priority.find((k) => scope.boards.some((x) => x.nodes.some((n) => n.effects.some((e) => e.name === k))));
      expect(priorityOf(scope, settings ?? emptyScope())[0]).toBe(lead);
    }
    expect(activeBuild(boards, next, buildsFor('global', 'ranger'))).toBe('pvp');
    expect(activeBuild(boards, profile, buildsFor('global', 'ranger'))).toBeNull();
  });
});
