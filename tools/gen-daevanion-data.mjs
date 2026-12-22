// Builds src/shared/daevanion/data.json (Daevanion boards: layouts, glyph costs, effects, English names)
// from two game-data tables: a boards file and a names catalog.
// Usage: node tools/gen-daevanion-data.mjs <boards.json> <catalog.json>
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [boardsPath, catalogPath] = process.argv.slice(2);
if (!boardsPath || !catalogPath) {
  process.stderr.write('usage: node tools/gen-daevanion-data.mjs <boards.json> <catalog.json>\n');
  process.exit(1);
}
const boards = JSON.parse(readFileSync(boardsPath, 'utf8'));
const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
const EN = 1;

// term lookup: any of the Korean / English / Chinese spellings -> the term's key
const termKey = new Map();
for (const [key, names] of Object.entries(catalog.Terms)) for (const n of names.slice(0, 3)) if (!termKey.has(n.toLowerCase())) termKey.set(n.toLowerCase(), key);
const termEn = (ko) => {
  const key = termKey.get(ko.toLowerCase());
  return key ? catalog.Terms[key][EN] : ko;
};
// the Global client renames a few stats
const GLOBAL_RENAMES = {
  '다단 히트 적중': 'Multi-Hit Chance',
  '다단 히트 저항': 'Multi-Hit Resist',
  철벽: 'Endurance',
  재생: 'Restoration',
  '재생 관통': 'Restoration Penetration',
  '공격력 증가': 'Increases Attack',
  '방어력 증가': 'Increases Defense',
};

const statNames = new Set();
const skillIds = new Set();
for (const cell of boards.Cells) {
  for (const e of cell.Effects) {
    if (e.SkillId) skillIds.add(e.SkillId);
    else statNames.add(e.Name);
  }
}

const stats = {};
const statsGlobal = {};
for (const ko of [...statNames].sort()) {
  stats[ko] = termEn(ko);
  const g = GLOBAL_RENAMES[ko];
  statsGlobal[ko] = g ? (catalog.Global[g]?.[EN] ?? g) : stats[ko];
}
const skills = {};
for (const id of [...skillIds].sort((a, b) => a - b)) skills[id] = catalog.Skills[String(id)]?.Names[EN] ?? String(id);
const boardNames = {};
for (const names of catalog.Boards) boardNames[names[0]] = names[EN];

const board = (b) => ({ id: b.Id, name: b.Name, level: b.Level, currency: b.Currency, layout: b.Layout });
const out = {
  boards: { kr: boards.KoreaTaiwan.map(board), global: boards.Global.map(board) },
  cells: boards.Cells.map((c) => ({ grade: c.Grade, cost: c.Cost, effects: c.Effects.map((e) => ({ name: e.Name, value: e.Value, percent: e.Percent, skill: e.SkillId })) })),
  layouts: boards.Layouts,
  names: { boards: boardNames, stats, statsGlobal, skills },
};
const target = resolve(dirname(fileURLToPath(import.meta.url)), '../src/shared/daevanion/data.json');
writeFileSync(target, JSON.stringify(out));
process.stdout.write(`wrote ${target}: ${out.boards.kr.length} KR/TW boards, ${out.boards.global.length} Global boards, ${out.cells.length} glyph kinds, ${out.layouts.length} layouts\n`);
