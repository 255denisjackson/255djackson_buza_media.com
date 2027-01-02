// TEMPORARY probe (not part of the site): asks the Neon read function the same
// questions the website's Neon article loader asks, and writes a short summary.
import { writeFileSync } from 'node:fs';

const API = 'https://br-raspy-field-bgzj5dy6-buzaapi.compute.c-9.eu-central-1.aws.neon.tech';
const out = [];
const log = (s) => { out.push(s); console.log(s); };

async function q(params) {
  const u = new URL(API + '/read');
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u.toString());
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch { /* keep text */ }
  return { status: r.status, ok: r.ok && Array.isArray(j), rows: Array.isArray(j) ? j : null, err: (!Array.isArray(j) ? String((j && j.error) || text).slice(0, 300) : null), url: u.toString() };
}

const ARTICLE_SELECT = 'id,short_code,title,subtitle,body,author,tags,status,is_breaking,is_featured,orientation,language,title_en,subtitle_en,image_url,image_width,image_height,video_url,view_count,like_count,published_at,created_at,source_name,source_url,categories(name)';
let cols = ARTICLE_SELECT.split(',').filter((c) => c !== 'categories(name)');
cols.push('category_id', 'status');

const cats = await q({ table: 'categories', select: 'id,name' });
log(`categories: http=${cats.status} ok=${cats.ok} n=${cats.rows?.length} ${cats.err || ''}`);

const settings = await q({ table: 'site_settings', select: 'key,value', eq: 'key:social_links' });
log(`settings eq: http=${settings.status} ok=${settings.ok} n=${settings.rows?.length} ${settings.err || ''}`);

// Simulate the site loader: drop refused columns one by one.
const dropped = [];
let list = null, usedCols = [...cols];
for (let i = 0; i < 16; i++) {
  list = await q({ table: 'articles', select: usedCols.join(','), order: 'published_at.desc', limit: 5 });
  if (list.ok) break;
  const bad = (String(list.err).match(/bad column ([\w()]+)/) || [])[1];
  if (!bad || !usedCols.includes(bad)) break;
  dropped.push(bad); usedCols = usedCols.filter((c) => c !== bad);
}
log(`articles limit5: http=${list.status} ok=${list.ok} n=${list.rows?.length} dropped=[${dropped.join(',')}]`);
if (list.rows?.[0]) {
  const r = list.rows[0];
  log(`first row keys: ${Object.keys(r).join(',')}`);
  log(`first row: code=${r.short_code} status=${r.status} category_id=${r.category_id} title=${String(r.title || '').slice(0, 60)}`);
}
if (list.err) log(`articles err: ${list.err}`);

const withJoin = await q({ table: 'articles', select: ARTICLE_SELECT, limit: 1 });
log(`with categories(name) join: http=${withJoin.status} ok=${withJoin.ok} err=${withJoin.err || ''}`);

const nullsOrder = await q({ table: 'articles', select: 'id,view_count,like_count', order: 'published_at.desc.nullslast', limit: 3 });
log(`order published_at.desc.nullslast: http=${nullsOrder.status} ok=${nullsOrder.ok} n=${nullsOrder.rows?.length} err=${nullsOrder.err || ''}`);

const big = await q({ table: 'articles', select: usedCols.join(','), order: 'published_at.desc', limit: 500 });
log(`articles limit500: http=${big.status} ok=${big.ok} n=${big.rows?.length} statuses=${[...new Set((big.rows || []).map((r) => r.status))].join('|')} err=${big.err || ''}`);

const first = list.rows?.[0];
if (first) {
  const byCode = await q({ table: 'articles', select: usedCols.join(','), eq: `short_code:${first.short_code}` });
  log(`eq short_code: http=${byCode.status} ok=${byCode.ok} n=${byCode.rows?.length} err=${byCode.err || ''}`);
  const body = await q({ table: 'articles', select: 'body_en', eq: `id:${first.id}` });
  log(`select body_en eq id: http=${body.status} ok=${body.ok} n=${body.rows?.length} hasBodyEn=${body.rows?.[0] ? ('body_en' in body.rows[0]) : 'n/a'} len=${body.rows?.[0]?.body_en?.length} err=${body.err || ''}`);
  const byStatus = await q({ table: 'articles', select: 'id,status', eq: 'status:published', limit: 3 });
  log(`eq status:published: http=${byStatus.status} ok=${byStatus.ok} n=${byStatus.rows?.length} err=${byStatus.err || ''}`);
}

writeFileSync('neon-probe.txt', out.join('\n') + '\n');
