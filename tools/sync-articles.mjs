// Keeps the articles in this GitHub repository (data/articles/<year-month>.json, one article per line).
// The website is built from these files, so stories stay online whatever happens to the databases.
//
//   node tools/sync-articles.mjs
//
// Every database that answers is read, and new or edited stories are ADDED to the files. A story is never removed
// just because it is gone from a database (that is the point: the databases can be emptied).
// To take a story off the website, put its short code in data/removed.json, for example ["3cabdde1"].
//
// Only public (publishable) keys are used, so only published stories can ever be read here.
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';

const DIR = 'data/articles', REMOVED = 'data/removed.json';
const SOURCES = [
  { name: 'Supabase (new)', kind: 'rest', url: 'https://liingyivheqmuosuxwvd.supabase.co', key: 'sb_publishable_jtLwjUFd9GeUInx7c9CkDg_B53KYB4-' },
  { name: 'Supabase (original)', kind: 'rest', url: 'https://gxfwjicztemfpxfjbdqq.supabase.co', key: 'sb_publishable_zz-T8b1gItOWTM2R43t-jQ_--qts2s8' },
  { name: 'Neon', kind: 'neon', url: 'https://br-raspy-field-bgzj5dy6-buzaapi.compute.c-9.eu-central-1.aws.neon.tech' },
];
const COLS = ['id', 'short_code', 'slug', 'title', 'subtitle', 'body', 'category', 'author', 'tags', 'status', 'is_breaking', 'is_featured',
  'orientation', 'language', 'title_en', 'subtitle_en', 'body_en', 'image_url', 'image_width', 'image_height', 'video_url',
  'source_id', 'source_name', 'source_url', 'source_title', 'source_caption', 'ai_generated', 'dedupe_key',
  'view_count', 'like_count', 'published_at', 'created_at', 'updated_at'];
const NOT_CONTENT = new Set(['view_count', 'like_count', 'updated_at']); // changes to these alone are not worth a new commit
const DATES = new Set(['published_at', 'created_at', 'updated_at']);
const NUMBERS = new Set(['view_count', 'like_count', 'source_id', 'image_width', 'image_height']);
const SELECT = COLS.filter((c) => c !== 'category').join(',') + ',categories(name)';

// In GitHub Actions these lines also show up on the run's summary page.
const say = (msg, level = 'notice') => console.log(process.env.GITHUB_ACTIONS ? `::${level} title=Articles::${msg}` : `[${level}] ${msg}`);

async function getJson(url, headers = {}) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 60000);
  try {
    const r = await fetch(url, { headers, signal: c.signal });
    const text = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status} ${text.slice(0, 160)}`);
    const j = JSON.parse(text);
    if (!Array.isArray(j)) throw new Error('unexpected answer: ' + text.slice(0, 160));
    return j;
  } finally { clearTimeout(t); }
}

async function readRest(src) {
  const rows = [], size = 500;
  for (let from = 0; ; from += size) {
    const page = await getJson(`${src.url}/rest/v1/articles?select=${encodeURIComponent(SELECT)}&status=eq.published&order=created_at.asc,id.asc&limit=${size}&offset=${from}`,
      { apikey: src.key, Authorization: 'Bearer ' + src.key });
    rows.push(...page);
    if (page.length < size) return rows;
  }
}

// The Neon read function has no paging and only allows some columns, so: drop the columns it refuses,
// and read each category from both ends, keeping one of each story.
async function readNeon(src) {
  const q = (o) => { const u = new URL(src.url + '/read'); for (const [k, v] of Object.entries(o)) u.searchParams.set(k, v); return getJson(u.toString()); };
  const LIMIT = 500, byId = new Map(), truncated = [], refused = [];
  let cols = SELECT.split(',');
  for (;;) {
    try { (await q({ table: 'articles', select: cols.join(','), order: 'created_at.desc', limit: LIMIT })).forEach((r) => byId.set(r.id, r)); break; }
    catch (e) {
      const bad = (String(e.message).match(/bad column ([\w()]+)/) || [])[1];
      if (!bad || !cols.includes(bad)) throw e;
      cols = cols.filter((c) => c !== bad); refused.push(bad);
    }
  }
  if (refused.length) say('Neon does not share: ' + refused.join(', '));
  for (const c of await q({ table: 'categories', select: 'id,name' })) {
    const base = { table: 'articles', select: cols.join(','), eq: 'category_id:' + c.id, limit: LIMIT };
    const newest = await q({ ...base, order: 'created_at.desc' });
    newest.forEach((r) => byId.set(r.id, r));
    if (newest.length >= LIMIT) {
      const seen = new Set(newest.map((r) => r.id)), oldest = await q({ ...base, order: 'created_at.asc' });
      oldest.forEach((r) => byId.set(r.id, r));
      if (!oldest.some((r) => seen.has(r.id))) truncated.push(c.name); // the two ends never met
    }
  }
  if (truncated.length) say(`Neon: there may be more stories than could be read in ${truncated.join(', ')}`, 'warning');
  return [...byId.values()];
}

function clean(r) {
  const out = {};
  for (const c of COLS) {
    let v = c === 'category' ? (r.categories?.name ?? r.category ?? null) : r[c];
    if (v === undefined) v = null;
    if (v !== null && DATES.has(c)) v = new Date(v).toISOString();
    if (v !== null && NUMBERS.has(c)) v = Number(v);
    out[c] = v;
  }
  return out;
}
const contentOf = (a) => JSON.stringify(COLS.filter((c) => !NOT_CONTENT.has(c)).map((c) => a[c]));

// ---------- what is already in the repository ----------
mkdirSync(DIR, { recursive: true });
const store = new Map();
for (const f of readdirSync(DIR).filter((f) => f.endsWith('.json'))) for (const a of JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'))) store.set(a.id, a);
const removed = new Set(existsSync(REMOVED) ? JSON.parse(readFileSync(REMOVED, 'utf8')) : []);
const before = store.size;
for (const a of [...store.values()]) if (removed.has(a.short_code)) store.delete(a.id);

// ---------- merge in whatever each database has ----------
// Once a database has been emptied, the news fetcher no longer remembers old stories and could add one again with a
// new id. A story whose source link is already saved is therefore not added a second time.
const linkOf = (a) => String(a.source_url || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#]at_medium=.*$/, '').replace(/\/$/, '');
const links = new Set([...store.values()].map(linkOf).filter(Boolean));
let answered = 0, added = 0, changed = 0;
for (const src of SOURCES) {
  try {
    const rows = await (src.kind === 'neon' ? readNeon(src) : readRest(src));
    answered++;
    let a = 0, c = 0, repeats = 0;
    for (const raw of rows) {
      if (!raw.id || !raw.short_code || !raw.title || (raw.status && raw.status !== 'published') || removed.has(raw.short_code)) continue;
      const next = clean(raw), have = store.get(next.id);
      if (!have) {
        const link = linkOf(next);
        if (link && links.has(link)) { repeats++; continue; }
        if (link) links.add(link);
        store.set(next.id, next); a++;
      }
      else if ((next.updated_at || '') > (have.updated_at || '') && contentOf(next) !== contentOf(have)) { store.set(next.id, next); c++; }
    }
    added += a; changed += c;
    say(`${src.name}: ${rows.length} stories read, ${a} new, ${c} edited${repeats ? `, ${repeats} already saved under another code` : ''}`);
  } catch (e) { say(`${src.name} was skipped: ${String(e.message || e).replace(/\s+/g, ' ')}`, 'warning'); }
}
if (!answered) say('No database answered; the stories already saved in GitHub are used.', 'warning');

// ---------- write one file per month ----------
const months = new Map();
for (const a of store.values()) {
  const m = a.created_at.slice(0, 7);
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
