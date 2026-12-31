/** Field bosses: the id the world map uses, the monster behind it, its region and its name. Ids missing here (also a few of Reshanta that the
 * known lists disagree about) are shown by number. */
export const BOSS_REGIONS = {
  verteron: 'Verteron',
  eltnen: 'Eltnen',
  altgard: 'Altgard',
  morheim: 'Morheim',
  lowerReshanta: 'Dolna Reshanta',
  middleReshanta: 'Środkowa Reshanta',
} as const;
export type BossRegion = keyof typeof BOSS_REGIONS;

export interface FieldBoss {
  id: number;
  npc: number;
  region: BossRegion;
  name: string;
}

const ROWS: readonly [id: number, npc: number, region: BossRegion, name: string][] = [
  [101002, 2100040, 'verteron', 'Rotten Kutar'],
  [101004, 2100076, 'verteron', 'Kusan the Mad Gladiator'],
  [101001, 2100003, 'verteron', 'Neikel of the East'],
  [101003, 2100050, 'verteron', 'Kernon of the West'],
  [101005, 2100077, 'verteron', 'Ritualist Garshim'],
  [101006, 2100079, 'verteron', 'Bodyguard Teegant'],
  [101007, 2100141, 'verteron', 'Blooming Korin'],
  [101008, 2100177, 'verteron', 'Furious Saursus'],
  [101009, 2100178, 'verteron', 'Bloodfang Pnyn'],
  [101010, 2100582, 'verteron', 'Heretic Layla'],
  [101011, 2100617, 'verteron', 'Black Tentacle Lawa'],
  [101012, 2100661, 'verteron', 'Phantasm Kasia'],
  [101013, 2100708, 'verteron', 'Centurion Demiros'],
  [101014, 2100718, 'verteron', 'Divine Ansas'],
  [101015, 2100876, 'verteron', 'Harvest Manager Moshav'],
  [101016, 2100877, 'verteron', "Sentinel K'nash"],
  [101017, 2100988, 'verteron', 'Scholar Aulla'],
  [101018, 2100989, 'verteron', 'Forest Warrior Aullamu'],
  [101019, 2100991, 'verteron', 'Chaser Taulo'],
  [101020, 2101016, 'verteron', 'Researcher Setram'],
  [101021, 2101074, 'verteron', 'Eternal Gartua'],
  [101022, 2101120, 'verteron', 'Silent Dartan'],
  [101023, 2101122, 'verteron', 'Soul Ruler Kashapa'],
  [101024, 2101131, 'verteron', 'High Commander Lagta'],
  [101101, 2101217, 'eltnen', 'Agglomerated Verenom'],
  [101102, 2101218, 'eltnen', 'Old Boss Vigor'],
  [101103, 2101257, 'eltnen', 'Severed Wings Zvein'],
  [101107, 2101278, 'eltnen', 'Gluttonous Egetis'],
  [101106, 2101279, 'eltnen', 'Superbia, Sacred Beast of Life'],
  [101108, 2101306, 'eltnen', 'Rotten Root Meltlim'],
  [101109, 2101349, 'eltnen', 'Rabid Nihogg'],
  [101110, 2101350, 'eltnen', "First Test Subject K'tima"],
  [101104, 2101415, 'eltnen', 'Three-Horned Mino'],
  [101105, 2101416, 'eltnen', 'Lamphus of Agony'],
  [101115, 2101600, 'eltnen', 'Third Unit Captain Karkoti'],
  [101116, 2101601, 'eltnen', 'Deputy Commander Vivajra'],
  [101117, 2101602, 'eltnen', 'High Commander Taruna'],
  [111001, 2400017, 'altgard', 'Melted Danar'],
  [111002, 2400074, 'altgard', 'Black Warrior Aed'],
  [111003, 2400140, 'altgard', 'Faithful Rajit'],
  [111004, 2400141, 'altgard', 'Berserker Vargor'],
  [111005, 2400212, 'altgard', 'Predator Garsan'],
  [111006, 2400223, 'altgard', 'Blood Warrior Lannar'],
  [111007, 2400274, 'altgard', 'Deceiver Trid'],
  [111008, 2400335, 'altgard', 'Blue Wave Kelpina'],
  [111009, 2400353, 'altgard', 'High Overseer Nutah'],
  [111010, 2400358, 'altgard', 'Advisor Resana'],
  [111011, 2400419, 'altgard', 'Special Operations Leader Linx'],
  [111012, 2400424, 'altgard', 'Desecrator Newbold'],
  [111013, 2400425, 'altgard', 'Specter Archon Axios'],
  [111014, 2400474, 'altgard', 'Addicted Hardirun'],
  [111015, 2400504, 'altgard', 'Executioner Barthien'],
  [111016, 2400593, 'altgard', 'Drakan Battalion Weapon Guruta'],
  [111017, 2400607, 'altgard', 'Veteran Shujakan'],
  [111018, 2400608, 'altgard', 'Visionary Karuka'],
  [111019, 2400659, 'altgard', 'Dark Shadow Vishwada'],
  [111020, 2400709, 'altgard', 'Sharp Shylak'],
  [111021, 2400800, 'altgard', 'Immortal Gartua'],
  [111022, 2400853, 'altgard', 'High Commander Lagta'],
  [111023, 2400854, 'altgard', 'Soul Ruler Kashapa'],
  [111024, 2400855, 'altgard', 'Silent Dartan'],
  [111101, 2406034, 'morheim', 'Edgewalker Pargon'],
  [111102, 2406035, 'morheim', 'Predator Colossus Balakh'],
  [111103, 2406071, 'morheim', 'Crimson Blizzard Renulf'],
  [111104, 2406093, 'morheim', 'Frostarmor Harkhan'],
  [111105, 2406094, 'morheim', 'Azure Tear Glacia'],
  [111106, 2406129, 'morheim', 'Wings of Hellfire Fios'],
  [111107, 2406131, 'morheim', 'Lava Heart Batu'],
  [111108, 2406132, 'morheim', 'Elite Inquisitor Verant'],
  [111109, 2406181, 'morheim', 'Mad Watcher Bulagan'],
  [111110, 2406182, 'morheim', 'Vulcanarch Grymnir'],
  [111115, 2406990, 'morheim', 'Third Unit Captain Minasara'],
  [111116, 2406991, 'morheim', 'Deputy Commander Sarvakha'],
  [111117, 2406992, 'morheim', 'High Commander Taytra'],
  [2001, 2600068, 'lowerReshanta', 'Argo, the Spirit King'],
  [2002, 2600089, 'lowerReshanta', 'Watcher Kaira'],
  [2007, 2600097, 'lowerReshanta', 'Executor Argo'],
  [2008, 2600098, 'lowerReshanta', 'Executor Kaira'],
  [2201, 2600150, 'middleReshanta', 'Enraged Guardian Lord Nahma'],
  [2203, 2600521, 'middleReshanta', 'Turncoat Ducal'],
  [2205, 2600522, 'middleReshanta', 'Ravager Marakha'],
];

export const FIELD_BOSSES: readonly FieldBoss[] = ROWS.map(([id, npc, region, name]) => ({ id, npc, region, name }));
const BY_ID = new Map(FIELD_BOSSES.map((b) => [b.id, b]));
const BY_NPC = new Map(FIELD_BOSSES.map((b) => [b.npc, b.id]));

/** The map id of the field boss this monster is; undefined = not one. */
export const fieldBossOfNpc = (code: number): number | undefined => BY_NPC.get(code);

/** The region an id belongs to, by its range; null = no field boss of a known map. */
export function bossRegion(id: number): BossRegion | null {
  if (id >= 101_000 && id < 101_100) return 'verteron';
  if (id >= 101_100 && id < 101_200) return 'eltnen';
  if (id >= 111_000 && id < 111_100) return 'altgard';
  if (id >= 111_100 && id < 111_200) return 'morheim';
  if (id >= 2000 && id < 2100) return 'lowerReshanta';
  if (id >= 2200 && id < 2300) return 'middleReshanta';
  return null;
}

/** The region of a boss as the settings and hints call it. */
export const bossRegionName = (id: number): string => {
  const region = bossRegion(id);
  return region ? BOSS_REGIONS[region] : 'świat';
};

export const bossName = (id: number): string => BY_ID.get(id)?.name ?? `Boss #${id}`;

/** What the world map said about one boss. Times are on this computer's clock. */
export interface FieldBossState {
  id: number;
  alive: boolean;
  /** When it comes back (or came, while alive); null = not given. */
  at: number | null;
  /** When you last opened the map with it, or saw it die. */
  readAt: number;
  /** It died next to you and the map was not opened since (it knows the time). */
  killed?: boolean | undefined;
}

export type BossStatus = { kind: 'unknown' } | { kind: 'dead'; killed: boolean } | { kind: 'alive' } | { kind: 'waiting'; leftMs: number } | { kind: 'due' };

export const deadText = (killed: boolean): string => (killed ? 'zabity, czas jest na mapie' : 'zabity, gra nie podaje czasu');

/** unknown = its map was not read; dead = the map gave no time for it, or was not opened since it died next to you (killed); alive = it stood there when the map was read; due = its time came since then, nobody looked yet. */
export function bossStatus(state: FieldBossState | undefined, now: number): BossStatus {
  if (!state) return { kind: 'unknown' };
  if (state.alive) return { kind: 'alive' };
  if (state.at === null) return { kind: 'dead', killed: state.killed === true };
  return state.at > now ? { kind: 'waiting', leftMs: state.at - now } : { kind: 'due' };
}
