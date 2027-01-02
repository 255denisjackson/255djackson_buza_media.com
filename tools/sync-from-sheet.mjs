// Keeps the articles in this GitHub repository (data/articles/<year-month>.json) up to date
// from the NEW temporary database: the "Buza Media — Database (Excel)" Google Sheet,
// through its Apps Script Web App (apps-script/).
//
//   SHEET_API_URL=https://script.google.com/macros/s/XXX/exec node tools/sync-from-sheet.mjs
//   SHEET_CSV_URL=https://docs.google.com/spreadsheets/d/<id>/gviz/tq?tqx=out:csv&sheet=articles node tools/sync-from-sheet.mjs
//   node tools/sync-from-sheet.mjs --fixture path/to/articles.json   (offline test)
//
// Same safety rules as tools/sync-articles.mjs: stories are only ADDED or UPDATED, never
// removed just because they left the Sheet. Hide a story with data/removed.json.
// If neither URL is set, this script does nothing (Supabase sync still runs as before).
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';

const DIR = process.env.DATA_DIR || 'data/articles';
const REMOVED = process.env.REMOVED_FILE || 'data/removed.json';
const DEFAULT_SHEET_API = 'https://script.google.com/macros/s/AKfycbyiLSdsBljTj4vo3RuZAR_U10DJtG9ldUj-WMDuOK2DuhAoD8doXpF_mYiJf7VIkT5s7A/exec';
const CSV_URL = process.env.SHEET_CSV_URL || '';
const API = process.env.SHEET_API_URL || process.argv.find((a, i) => process.argv[i - 1] === '--api') || (CSV_URL ? '' : DEFAULT_SHEET_API);
const fixtureIdx = process.argv.indexOf('--fixture');
const FIXTURE = fixtureIdx >= 0 ? process.argv[fixtureIdx + 1] : '';

const COLS = ['id', 'short_code', 'slug', 'title', 'subtitle', 'body', 'category', 'author', 'tags', 'status',
  'is_breaking', 'is_featured', 'orientation', 'language', 'title_en', 'subtitle_en', 'body_en', 'image_url',
  'image_width', 'image_height', 'video_url', 'source_id', 'source_name', 'source_url', 'source_title',
  'source_caption', 'ai_generated', 'dedupe_key', 'view_count', 'like_count', 'published_at', 'created_at', 'updated_at'];
const NOT_CONTENT = new Set(['view_count', 'like_count', 'updated_at']);
const DATES = new Set(['published_at', 'created_at', 'updated_at']);
const NUMBERS = new Set(['view_count', 'like_count', 'source_id', 'image_width', 'image_height']);
const BOOLS = new Set(['is_breaking', 'is_featured', 'ai_generated']);

const say = (msg, level = 'notice') => console.log(process.env.GITHUB_ACTIONS ? `::${level} title=Sheet::${msg}` : `[${level}] ${msg}`);

function parseCsv(text) {
  const rows = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
      else cell += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0];
  return rows.slice(1).filter((r) => r.some((v) => v !== '')).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

async function readApi(base) {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const sep = base.includes('?') ? '&' : '?';
    const r = await fetch(`${base}${sep}action=getArticles&status=published&limit=500&offset=${offset}`);
    if (!r.ok) throw new Error(`Sheet API said HTTP ${r.status} ${(await r.text()).slice(0, 160)}`);
    const j = await r.json();
    if (j.error) throw new Error('Sheet API: ' + j.error);
    rows.push(...(j.articles || []));
    if (!j.articles || j.articles.length < 500) return rows;
  }
}

async function loadRows() {
  if (FIXTURE) {
    const raw = readFileSync(FIXTURE, 'utf8');
    return FIXTURE.endsWith('.csv') ? parseCsv(raw) : JSON.parse(raw);
  }
  if (API) return readApi(API.replace(/\/?$/, ''));
  if (CSV_URL) {
    const r = await fetch(CSV_URL);
    if (!r.ok) throw new Error(`Sheet CSV said HTTP ${r.status}`);
    return parseCsv(await r.text());
  }
  return null;
}

function clean(r) {
  const out = {};
  for (const c of COLS) {
    let v = r[c];
    if (v === '' || v === undefined) v = null;
    if (v !== null && BOOLS.has(c)) v = (v === true || v === 'TRUE' || v === 'true');
    if (v !== null && NUMBERS.has(c)) v = Number(v);
    if (v !== null && c === 'tags' && typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } }
    if (v !== null && DATES.has(c)) { const d = new Date(v); v = isNaN(d) ? null : d.toISOString(); }
    out[c] = v;
  }
  if (!out.category && r.category_id) out.category = { 1: 'General', 2: 'Politics', 3: 'Tech', 4: 'Business', 5: 'Sports', 6: 'World News', 7: 'Entertainment', 8: 'Miss Grand' }[String(r.category_id)] || 'General';
  if (!out.created_at) out.created_at = out.published_at || new Date().toISOString();
  if (!out.id) return null;
  return out;
}
const contentOf = (a) => JSON.stringify(COLS.filter((c) => !NOT_CONTENT.has(c)).map((c) => a[c]));

// ---------- what is already in the repository ----------
mkdirSync(DIR, { recursive: true });
const store = new Map();
for (const f of readdirSync(DIR).filter((f) => f.endsWith('.json')))
  for (const a of JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'))) store.set(a.id, a);
const removed = new Set(existsSync(REMOVED) ? JSON.parse(readFileSync(REMOVED, 'utf8')) : []);
const before = store.size;
for (const a of [...store.values()]) if (removed.has(a.short_code)) store.delete(a.id);

// ---------- merge in the Sheet ----------
let sheetRows;
try { sheetRows = await loadRows(); }
catch (e) { say(`Sheet was skipped: ${String(e.message || e).replace(/\s+/g, ' ')}`, 'warning'); sheetRows = []; }
if (sheetRows === null) {
  say('No SHEET_API_URL / SHEET_CSV_URL set — Google Sheet sync skipped (Supabase sync still runs).');
  sheetRows = null;
}
let answered = 0, added = 0, changed = 0;
if (sheetRows) {
  answered++;
  const linkOf = (a) => String(a.source_url || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#]at_medium=.*$/, '').replace(/\/$/, '');
  const links = new Set([...store.values()].map(linkOf).filter(Boolean));
  for (const raw of sheetRows) {
    const next0 = clean(raw);
    if (!next0 || !next0.short_code || !next0.title || !next0.image_url || (next0.status && next0.status !== 'published') || removed.has(next0.short_code)) continue; // never post pictureless stories from the Sheet
    const next = next0, have = store.get(next.id);
    if (!have) {
      const link = linkOf(next);
      if (link && links.has(link)) continue;
      if (link) links.add(link);
      store.set(next.id, next); added++;
    } else if ((next.updated_at || '') > (have.updated_at || '') && contentOf(next) !== contentOf(have)) {
      store.set(next.id, next); changed++;
    }
  }
  say(`Google Sheet: ${sheetRows.length} stories read, ${added} new, ${changed} edited`);
}
if (!answered && sheetRows) say('No database answered; the stories already saved in GitHub are used.', 'warning');

// ---------- write one file per month ----------
const months = new Map();
for (const a of store.values()) {
  const m = String(a.created_at || '').slice(0, 7) || 'unknown';
  if (!months.has(m)) months.set(m, []);
  months.get(m).push(a);
}
let total = 0;
for (const f of readdirSync(DIR).filter((f) => f.endsWith('.json') && !months.has(f.slice(0, -5)))) writeFileSync(`${DIR}/${f}`, '[]\n');
for (const [m, list] of months) {
  list.sort((x, y) => (x.created_at < y.created_at ? -1 : x.created_at > y.created_at ? 1 : x.id < y.id ? -1 : 1));
  writeFileSync(`${DIR}/${m}.json`, '[\n' + list.map((a) => JSON.stringify(a)).join(',\n') + '\n]\n');
  total += list.length;
}
say(`GitHub now holds ${total} stories (before: ${before}, new: ${added}, edited: ${changed})`);
