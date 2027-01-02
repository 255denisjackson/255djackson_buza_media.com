// Buza Media -> TikTok drafts. Makes a picture post (designed card, 1080x1920) for the most popular unposted story,
// publishes the picture on the site (TikTok only accepts pictures from our verified web address) and sends it to the
// creator's TikTok DRAFTS, so the owner reviews and posts it inside the TikTok app. No betting stories.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { api, download, makeShort, BET, CATS, dateSw } from './yt-shorts.mjs';

const EMAIL = process.env.BUZA_ADMIN_EMAIL || 'admin@buzamedia.com';
const PASS = process.env.BUZA_ADMIN_PASSWORD || '';
const SITE = process.env.SITE_URL || 'https://255denisjackson.github.io/255djackson_buza_media.com/';
const ROOT = resolve(process.env.ROOT || '.');
const PER_RUN = Math.max(1, +(process.env.PER_RUN || 1));
const ACCOUNT = process.env.TT_ACCOUNT || ''; // TikTok open_id; empty = the first connected account
const KEEP_MS = 3 * 86400e3;
const log = (...a) => console.log(...a);
const git = (...a) => execFileSync('git', a, { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] }).toString();

async function waitLive(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url + '?t=' + Date.now(), { cache: 'no-store' }); if (r.ok && (r.headers.get('content-type') || '').startsWith('image/')) return true; } catch {}
    await new Promise((r) => setTimeout(r, 8000));
  }
  return false;
}

async function main() {
  if (!PASS) throw new Error('BUZA_ADMIN_PASSWORD secret is missing.');
  const { token } = await api('/login', { method: 'POST', body: { email: EMAIL, password: PASS } });
  const tt = (action, extra = {}) => api('/tiktok', { method: 'POST', token, body: { action, account: ACCOUNT || undefined, ...extra } });
  const st = await tt('status');
  if (!st.connected) throw new Error('TikTok is not connected (open tiktok.html on the site and connect).');
  const acc = (st.accounts || []).find((a) => !ACCOUNT || a.open_id === ACCOUNT) || st.accounts[0];
  if (!(acc.granted || []).includes('video.upload')) throw new Error('The TikTok connection lacks the video.upload permission (drafts). On tiktok.html tick video.upload and connect again.');
  const done = new Set((await tt('photo_done')).ids || []);
  const arts = await api('/read?table=articles&select=id,title,subtitle,image_url,published_at,view_count,category_id&eq=status:published&order=published_at.desc&limit=80', { token });
  const todo = arts.filter((a) => !done.has(a.id) && a.image_url && /^https?:/i.test(a.image_url) && !BET.test(`${a.title} ${a.subtitle || ''}`));
  const recent = Date.now() - 72 * 3600e3, score = (a) => (+a.view_count || 0) * 1000 + (Date.parse(a.published_at) > recent ? 500 : 0) + (Date.parse(a.published_at) || 0) / 1e11;
  todo.sort((x, y) => score(y) - score(x));
  log(`stories waiting for TikTok drafts: ${todo.length}`);
  let ok = 0; const manifestPath = join(ROOT, 'tt', 'manifest.json');
  for (const a of todo) {
    if (ok >= PER_RUN) break;
    try {
      mkdirSync(join(ROOT, 'tt'), { recursive: true });
      const dir = mkdtempSync(join(tmpdir(), 'tt-')), img = await download(a.image_url, join(dir, 'p.jpg'));
      const card = makeShort({ imgPath: img, title: a.title, subtitle: a.subtitle || '', catName: CATS[a.category_id] || 'HABARI', dateStr: dateSw(a.published_at), out: join(dir, 'card.jpg'), still: true });
      const rel = `tt/${a.id}.jpg`; copyFileSync(card, join(ROOT, rel));
      let man = []; try { man = JSON.parse(readFileSync(manifestPath, 'utf8')); } catch {}
      for (const old of man.filter((m) => Date.now() - m.at >= KEEP_MS)) { try { rmSync(join(ROOT, `tt/${old.id}.jpg`)); } catch {} } // keep the folder small
      man = man.filter((m) => Date.now() - m.at < KEEP_MS && m.id !== a.id); man.push({ id: a.id, at: Date.now() }); writeFileSync(manifestPath, JSON.stringify(man));
      git('config', 'user.name', 'Buza Media Bot'); git('config', 'user.email', 'bot@buzamedia.local');
      git('add', '-A', 'tt'); git('commit', '-m', `TikTok picture for ${a.id}`);
      for (let i = 0; i < 4; i++) { try { git('pull', '--rebase', 'origin', 'main'); git('push', 'origin', 'HEAD:main'); break; } catch (e) { if (i === 3) throw e; } }
      const url = SITE + rel; log('waiting for the picture to go live:', url);
      if (!(await waitLive(url))) throw new Error('the picture did not appear on the site in time');
      const r = await tt('photo_draft', { images: [url], title: a.title.slice(0, 90), description: `${a.subtitle ? a.subtitle + '\n\n' : ''}Soma habari kamili: ${SITE}?a=${a.id}\n\n#Tanzania #BuzaMedia #Habari #Trending`, article_id: a.id });
      log('sent to TikTok drafts:', a.title.slice(0, 60), r.publish_id); ok++;
    } catch (e) { log('skip:', a.title.slice(0, 50), '-', String(e.message).slice(0, 200)); }
  }
  if (!ok) throw new Error('nothing was sent to TikTok drafts');
}
main().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
