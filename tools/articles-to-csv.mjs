// One-time full import: exports every story in data/articles/*.json to
// sheets/articles-import.csv with exactly the columns of the Google Sheet
// "Buza Media — Database (Excel)" articles tab.
//
//   node tools/articles-to-csv.mjs
//   -> open the Sheet -> File -> Import -> Upload sheets/articles-import.csv
//      -> "Append to current sheet" -> choose the articles tab -> REPLACE data at A1? No:
//         choose "Insert new sheet(s)" first run if your articles tab is empty below row 1,
//         or delete existing rows then Append. (Headers in the CSV match row 1 of the tab.)
//
// Safe to re-run: dedupe in the Sheet/Apps Script is by dedupe_key / source_url.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';

const COLS = ['id', 'short_code', 'slug', 'title', 'subtitle', 'body', 'category', 'category_id', 'author', 'tags', 'status',
  'is_breaking', 'is_featured', 'orientation', 'language', 'title_en', 'subtitle_en', 'body_en', 'image_url',
  'image_width', 'image_height', 'video_url', 'source_id', 'source_name', 'source_url', 'source_title',
  'source_caption', 'ai_generated', 'dedupe_key', 'view_count', 'like_count', 'published_at', 'created_at', 'updated_at', 'notified_at'];
const CATID = { General: 1, Politics: 2, Tech: 3, Business: 4, Sports: 5, 'World News': 6, Entertainment: 7, 'Miss Grand': 8 };

const rows = readdirSync('data/articles').filter((f) => f.endsWith('.json'))
  .flatMap((f) => JSON.parse(readFileSync(`data/articles/${f}`, 'utf8')))
  .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));

const esc = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const cell = (a, c) => {
  if (c === 'category_id') return a.category_id ?? CATID[a.category] ?? 1;
  const v = a[c];
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (Array.isArray(v)) return JSON.stringify(v);
  return v;
};

mkdirSync('sheets', { recursive: true });
const csv = [COLS.join(',')].concat(rows.map((a) => COLS.map((c) => esc(cell(a, c))).join(','))).join('\n') + '\n';
writeFileSync('sheets/articles-import.csv', csv);
console.log(`Wrote sheets/articles-import.csv (${rows.length} articles, ${(csv.length / 1024 / 1024).toFixed(1)} MB)`);
console.log('In Google Sheets: File > Import > Upload this CSV > Append to articles tab (keep header row matching row 1).');
