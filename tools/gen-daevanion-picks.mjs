// Builds src/shared/daevanion/topPicks.json: how often top players take each Daevanion glyph.
// Source: MetaBot.GG class pages (https://metabot.gg/en/aion-2/classes/<class>/build), whose terms allow reuse with a
// visible link to the page the data came from; the optimizer window shows that link.
// Usage: save the nine pages as <class>.html in one folder, then
//   node tools/gen-daevanion-picks.mjs <folder> <date the pages show, YYYY-MM-DD>
// Every glyph is checked against data.json (place and effect name), so a changed board stops the script.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';

const [dir, date] = process.argv.slice(2);
if (!dir || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) throw new Error('usage: gen-daevanion-picks.mjs <folder> <YYYY-MM-DD>');

const CLASSES = ['gladiator', 'templar', 'ranger', 'assassin', 'spiritmaster', 'sorcerer', 'cleric', 'chanter', 'brawler'];
const BOARDS = ['Nezekan', 'Zikel', 'Vaizel', 'Triniel', 'Ariel', 'Azphel', 'Marchutan'];
const GRID = 15;
const data = JSON.parse(readFileSync(new URL('../src/shared/daevanion/data.json', import.meta.url), 'utf8'));
const nameOf = (e) => (e.skill > 0 ? data.names.skills[String(e.skill)] : (data.names.statsGlobal[e.name] ?? data.names.stats[e.name]));
const decode = (s) => s.replaceAll('&#x27;', "'").replaceAll('&amp;', '&');

const classes = {};
for (const [ci, cls] of CLASSES.entries()) {
  const html = readFileSync(join(dir, `${cls}.html`), 'utf8');
  const sample = Number(/picked across ([\d,]+) top/.exec(html)?.[1]?.replaceAll(',', ''));
  if (!sample) throw new Error(`${cls}: no sample size`);
  const from = html.indexOf('How often each node is picked');
  const boards = {};
  for (const fig of html.slice(from, html.indexOf('</section', from)).split('<figure').slice(1)) {
    const board = BOARDS.indexOf(/<strong>([^<]+)/.exec(fig)?.[1] ?? '');
    if (board < 0) throw new Error(`${cls}: unknown board`);
    const id = (ci + 1) * 10 + board + 1;
    const layout = data.layouts[data.boards.global.find((b) => b.id === id).layout];
    const cells = layout.flatMap((v, i) => (v >= 0 ? [i] : []));
    const top = Math.min(...cells.map((i) => Math.floor(i / GRID)));
    const left = Math.min(...cells.map((i) => i % GRID));
    const seen = new Map(
      [...fig.matchAll(/grid-row:(\d+);grid-column:(\d+);--p:([\d.]+)%[^>]*title="([^"]*)"/g)].map((m) => [(Number(m[1]) - 1 + top) * GRID + Number(m[2]) - 1 + left, { rate: Number(m[3]), title: decode(m[4]) }]),
    );
    boards[id] = cells
      .filter((i) => data.cells[layout[i]].grade !== 'Start')
      .map((i) => {
        const hit = seen.get(i);
        const name = nameOf(data.cells[layout[i]].effects[0]);
        if (!hit || !hit.title.startsWith(`${name} `)) throw new Error(`${cls} board ${id} cell ${i}: expected ${name}, page has ${hit?.title}`);
        return hit.rate;
      });
  }
  if (Object.keys(boards).length !== BOARDS.length) throw new Error(`${cls}: ${Object.keys(boards).length} boards`);
  classes[cls] = { sample, source: `https://metabot.gg/en/aion-2/classes/${cls}/build`, boards };
}
writeFileSync(new URL('../src/shared/daevanion/topPicks.json', import.meta.url), JSON.stringify({ date, classes }));
process.stdout.write(`${CLASSES.map((c) => `${c} ${classes[c].sample}`).join(', ')}\n`);
