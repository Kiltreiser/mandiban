// Validates deck files the same way the app's importer does.
// Usage: node tools/check-decks.mjs [file ...]   (defaults to every deck in decks/index.json)
import fs from 'node:fs';
import path from 'node:path';
import { parseDeckText } from '../js/deckio.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
let files = process.argv.slice(2);
if (!files.length) {
  const index = JSON.parse(fs.readFileSync(path.join(root, 'decks/index.json'), 'utf8'));
  files = index.decks.map(d => path.join(root, 'decks', d.file));
}
let problems = 0, total = 0;
for (const f of files) {
  const { meta, cards, warnings } = parseDeckText(fs.readFileSync(f, 'utf8'));
  total += cards.length;
  const dupes = cards.map(c => c.hanzi).filter((h, i, a) => a.indexOf(h) !== i);
  console.log(`${path.basename(f)}: ${meta.name || '(no name)'} · ${cards.length} cards`);
  for (const w of warnings) { console.log('  ⚠', w); problems++; }
  for (const d of dupes) { console.log('  ⚠ duplicate:', d); problems++; }
}
console.log(`${total} cards, ${problems} problem${problems === 1 ? '' : 's'}`);
process.exit(problems ? 1 : 0);
