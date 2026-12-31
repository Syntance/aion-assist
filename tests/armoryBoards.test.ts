import { afterEach, describe, expect, it, vi } from 'vitest';
import { Armory } from '../src/main/armory';
import { boardsFor } from '@shared/daevanion/boards';
import { emptyProfile, markOf, spentPoints, withScannedOwned } from '@shared/daevanion/planner';
import { buildPoints } from '@shared/daevanion/readyBuilds';

const reply = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const search = { list: [{ characterId: 'abc%3D', name: '<strong>Tester</strong>', serverId: 1001, race: 1 }] };

describe('reading the Daevanion boards from the character page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('takes the unlocked glyphs of every board and skips the locked boards', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (input: URL) => {
      asked.push(`${input.pathname}?${input.searchParams.get('boardId') ?? ''}`);
      if (input.hostname.startsWith('api-search')) return reply(search);
      if (input.pathname.endsWith('/info')) return reply({ daevanion: { boardList: [{ id: 41, openNodeCount: 2 }, { id: 45, openNodeCount: 0 }] } });
      expect(input.searchParams.get('characterId')).toBe('abc=');
      return reply({ nodeList: [{ nodeId: 410118, open: 1 }, { nodeId: 410117, open: 1 }, { nodeId: 410119, open: 0 }] });
    });
    expect(await new Armory().boards('Tester', 1001, 'eu')).toEqual([
      { id: 41, open: [410118, 410117] },
      { id: 45, open: [] },
    ]);
    expect(asked.filter((u) => u.includes('daevanion'))).toEqual(['/api/character/daevanion/detail?41']);
  });

  it('says so when the character is unknown or the page answers with something else', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async () => reply({ list: [] }));
    expect(await new Armory().boards('Nikt', null, 'eu')).toBe('notfound');
    vi.stubGlobal('fetch', async (input: URL) => (input.hostname.startsWith('api-search') ? reply(search) : reply({ surprise: true })));
    expect(await new Armory().boards('Tester', 1001, 'eu')).toBe('error');
    vi.stubGlobal('fetch', async () => reply({}, 503));
    expect(await new Armory().boards('Tester', 1001, 'eu')).toBe('error');
    quiet.mockRestore();
  });

  it('marks what was read and starts the build at the points already spent', () => {
    const boards = boardsFor('global', 'assassin');
    const first = boards[0];
    if (!first) throw new Error('no board');
    const start = first.nodes.find((n) => n.start);
    const near = first.nodes.filter((n) => start?.neighbors.includes(n.id));
    const profile = withScannedOwned(emptyProfile(), first, [start?.id ?? 0, ...near.map((n) => n.id)]);
    expect(markOf(profile, start?.id ?? 0)).toBeUndefined();
    const cost = near.reduce((s, n) => s + n.cost, 0);
    expect(spentPoints(boards, profile)).toEqual(new Map([[first.currency, cost]]));
    const group = boards.slice(0, 4);
    const owned = new Set(near.map((n) => n.id));
    expect(buildPoints('assassin', group, 0, owned).points).toBe(cost);
    expect(buildPoints('assassin', group, undefined, new Set()).points).toBe(buildPoints('assassin', group, undefined, owned).typical);
    expect(buildPoints('assassin', group, 99_999, owned).points).toBe(570);
  });
});
