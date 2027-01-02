// TEMPORARY probe (not part of the site): checks which ESPN soccer leagues
// answer, and whether scoreboard events carry broadcast (TV channel) names.
import { writeFileSync } from 'node:fs';

const out = [];
const log = (s) => { out.push(s); console.log(s); };
const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
const today = new Date();
const from = ymd(new Date(today - 2 * 864e5)), to = ymd(today);

async function getJson(url) {
  try {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 20000);
    let r, text;
    try { r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 BuzaMediaProbe' }, signal: c.signal }); text = await r.text(); }
    finally { clearTimeout(t); }
    let j = null; try { j = JSON.parse(text); } catch { /* ignore */ }
    return { status: r.status, j, text };
  } catch (e) { return { status: 0, j: null, text: String(e && e.message || e) }; }
}

const slugs = ['tan.1', 'sco.1', 'esp.2', 'eng.3', 'eng.4', 'eng.2', 'cyp.1', 'ita.1', 'eng.1', 'uefa.champions'];
for (const slug of slugs) {
  const { status, j } = await getJson(`${BASE}${slug}/scoreboard?dates=${to}`);
  const lg = (j && j.leagues && j.leagues[0]) || {};
  try{log(`${slug}: http=${status} leagueName=${lg.name || ''} leagueSlug=${lg.slug || ''} events=${j && j.events ? j.events.length : 'n/a'} err=${j && j.message ? String(j.message).slice(0, 120) : ''}`);}catch(e){log(slug+' logerr '+e.message);}
}

for (const [label,qs] of [['range+limit',`scoreboard?limit=300&dates=${from}-${to}`],['range-nolimit',`scoreboard?dates=${from}-${to}`],['single+limit',`scoreboard?limit=300&dates=${to}`],['single-nolimit',`scoreboard?dates=${to}`]]) {
  const { status, j } = await getJson(`${BASE}eng.1/${qs}`);
  log(`eng.1 params ${label}: http=${status} events=${j && j.events ? j.events.length : 'n/a'}`);
}

// Broadcast / TV info: look at eng.1 + Champions League events over the last 10 days.
function hunt(obj, path, depth, hits) {
  if (!obj || typeof obj !== 'object' || depth > 5) return;
  for (const [k, v] of Object.entries(obj)) {
    if (/broad|tv|network|channel/i.test(k)) hits.push(path + '.' + k + ' = ' + String(JSON.stringify(v) || v).slice(0, 300));
    else if (v && typeof v === 'object') hunt(v, path + '.' + k, depth + 1, hits);
  }
}
for (const slug of ['eng.1', 'uefa.champions', 'esp.1']) {
  let shown = 0;
  for (let back = 0; back < 10 && shown < 2; back++) {
    const d = ymd(new Date(today - back * 864e5));
    const { j } = await getJson(`${BASE}${slug}/scoreboard?dates=${d}`);
    for (const ev of (j && j.events) || []) {
      const hits = [];
      hunt(ev.competitions && ev.competitions[0], 'comp', 0, hits);
      hunt({ broadcasts: ev.broadcasts, notes: ev.notes }, 'ev', 0, hits);
      const comp = (ev.competitions || [])[0] || {};
      log(`${slug} ${d} event ${ev.id}: compKeys=${Object.keys(comp).join(',')}`);
      log(`  broadcastHits=${hits.length ? hits.join(' ; ') : 'NONE'}`);
      shown++;
      if (shown >= 2) break;
    }
    if (shown >= 2) break;
  }
  if (!shown) log(`${slug}: no events in last 10 days`);
}

writeFileSync('espn-probe.txt', out.join('\n') + '\n');
