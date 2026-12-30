// Posts new Buza Media stories to YouTube as vertical Shorts: story picture + music + headline + logo.
// Runs on GitHub Actions (see .github/workflows/yt-shorts.yml). No betting stories. Max DAILY_MAX per day.
// Needs the secret BUZA_ADMIN_PASSWORD (the admin password) and the YouTube channel connected on youtube.html.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const NEON = (process.env.NEON_API || 'https://br-raspy-field-bgzj5dy6-buzaadmin.compute.c-9.eu-central-1.aws.neon.tech').replace(/\/+$/, '');
const EMAIL = process.env.BUZA_ADMIN_EMAIL || 'admin@buzamedia.com';
const PASS = process.env.BUZA_ADMIN_PASSWORD || '';
const YT_UPLOAD = process.env.YT_UPLOAD_URL || 'https://www.googleapis.com/upload/youtube/v3/videos';
const SITE = 'https://255denisjackson.github.io/255djackson_buza_media.com/';
const PER_RUN = Math.max(1, +(process.env.PER_RUN || 1));
const DAILY_MAX = Math.max(1, +(process.env.DAILY_MAX || 6)); // YouTube's free quota allows about 6 uploads a day
const SECS = Math.max(8, Math.min(55, +(process.env.SHORT_SECS || 22)));
const DRY = process.env.DRY_RUN === '1';
const ROOT = resolve(process.env.ROOT || '.');

// betting / gambling stories are never posted
const BET = /\bbet(s|ting|ika|pawa|way|9ja)?\b|\bodds\b|sportpesa|sportybet|betway|1xbet|22bet|melbet|meridian ?bet|premier ?bet|\bmkeka\b|kubashiri|ubashiri|gambl|casino|kasino|jackpot|parimatch|betika|\bpredictions?\b|\bslots?\b|aviator/i;

const log = (...a) => console.log(...a);
async function api(path, { method = 'GET', token, body } = {}) {
  const r = await fetch(NEON + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: ${j.error || r.status}`);
  return j;
}
const eatDay = (d) => new Date(new Date(d).getTime() + 3 * 3600e3).toISOString().slice(0, 10);

function wrap(text, width = 22, maxLines = 6) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' '), lines = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > width && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
  return lines.join('\n');
}

function findFont() {
  for (const f of ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf']) if (existsSync(f)) return f;
  try { return execFileSync('fc-match', ['-f', '%{file}', 'sans:bold']).toString(); } catch { return ''; }
}

export function makeShort({ imgPath, title, audioPath, out, secs = SECS }) {
  const dir = mkdtempSync(join(tmpdir(), 'sh-')), tf = join(dir, 't.txt'), font = findFont();
  writeFileSync(tf, wrap(title));
  const logo = join(ROOT, 'logo-white.png'), hasLogo = existsSync(logo);
  const esc = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:');
  const fade = `afade=t=in:st=0:d=0.6,afade=t=out:st=${secs - 1.2}:d=1.2`;
  const fc = [
    `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=40:6,eq=brightness=-0.18[bg]`,
    `[0:v]scale=1080:720:force_original_aspect_ratio=increase,crop=1080:720,zoompan=z='min(1+0.0009*on,1.22)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x720:fps=30[fg]`,
    `[bg][fg]overlay=0:380[a]`,
    `[a]drawbox=x=0:y=1130:w=1080:h=640:color=black@0.55:t=fill[b]`,
    `[b]drawtext=fontfile='${esc(font)}':textfile='${esc(tf)}':expansion=none:fontcolor=white:fontsize=62:line_spacing=14:x=60:y=1180:borderw=3:bordercolor=black@0.6[c]`,
    hasLogo ? `[1:v]scale=240:-2[lg];[c][lg]overlay=40:60[d]` : `[c]null[d]`,
    `[d]drawtext=fontfile='${esc(font)}':text='buzamedia  ·  Habari za Tanzania':fontcolor=white@0.9:fontsize=40:x=60:y=1780:borderw=2:bordercolor=black@0.6[v]`,
  ].join(';');
  const args = ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', '30', '-t', String(secs), '-i', imgPath];
  if (hasLogo) args.push('-i', logo); else args.push('-f', 'lavfi', '-i', 'color=c=black:s=2x2:d=1');
  args.push('-stream_loop', '-1', '-i', audioPath, '-filter_complex', fc, '-map', '[v]', '-map', '2:a', '-af', fade, '-t', String(secs),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out);
  execFileSync('ffmpeg', args, { stdio: ['ignore', 'inherit', 'inherit'] });
  return out;
}

async function download(url, to) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BuzaMediaBot/1.0)', Accept: 'image/*' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('image ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer()); if (buf.length < 4000) throw new Error('image too small');
  writeFileSync(to, buf); return to;
}

async function upload(accessToken, file, title, description) {
  const size = statSync(file).size;
  const meta = { snippet: { title: title.slice(0, 100), description: description.slice(0, 4900), categoryId: '25', tags: ['Tanzania', 'Habari', 'Buza Media', 'Shorts'] }, status: { privacyStatus: 'public', selfDeclaredMadeForKids: false } };
  const init = await fetch(YT_UPLOAD + '?uploadType=resumable&part=snippet,status', { method: 'POST', headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(size) }, body: JSON.stringify(meta) });
  if (!init.ok) throw new Error(`YouTube refused (${init.status}) ${(await init.text()).slice(0, 200)}`);
  const loc = init.headers.get('location'); if (!loc) throw new Error('no upload address');
  const put = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(size) }, body: readFileSync(file) });
  const j = await put.json().catch(() => ({}));
  if (!put.ok || !j.id) throw new Error(`upload failed (${put.status}) ${JSON.stringify(j).slice(0, 200)}`);
  return j.id;
}

async function main() {
  if (!PASS) throw new Error('BUZA_ADMIN_PASSWORD secret is missing (GitHub repo → Settings → Secrets → Actions).');
  const { token } = await api('/login', { method: 'POST', body: { email: EMAIL, password: PASS } });
  const posted = await api('/read?table=yt_posts&select=article_id,video_id,posted_at&order=posted_at.desc&limit=400', { token });
  const done = new Set(posted.map((p) => p.article_id)), today = eatDay(Date.now());
  const todayN = posted.filter((p) => p.video_id !== 'skipped' && eatDay(p.posted_at) === today).length;
  log(`posted today: ${todayN}/${DAILY_MAX}`);
  const room = Math.min(PER_RUN, DAILY_MAX - todayN);
  if (room <= 0) { log('Daily limit reached.'); return; }
  const arts = await api('/read?table=articles&select=id,title,subtitle,image_url,video_url,published_at&eq=status:published&order=published_at.desc&limit=80', { token });
  const todo = arts.filter((a) => !done.has(a.id) && a.image_url && /^https?:/i.test(a.image_url) && !BET.test(`${a.title} ${a.subtitle || ''}`));
  log(`stories waiting for YouTube: ${todo.length}`);
  if (!todo.length) return;
  const audioDir = join(ROOT, 'audio'), tracks = readdirSync(audioDir).filter((f) => /\.(aac|mp3|m4a)$/i.test(f)).sort();
  let ok = 0;
  for (const a of todo) {
    if (ok >= room) break;
    try {
      const dir = mkdtempSync(join(tmpdir(), 'yt-')), img = await download(a.image_url, join(dir, 'p.jpg'));
      const audio = join(audioDir, tracks[parseInt(createHash('md5').update(a.id).digest('hex').slice(0, 6), 16) % tracks.length]);
      const out = makeShort({ imgPath: img, title: a.title, audioPath: audio, out: join(dir, 'short.mp4') });
      log(`made short for: ${a.title}`);
      if (DRY) { log('DRY RUN, not uploading:', out); ok++; continue; }
      const yt = await api('/youtube', { method: 'POST', token, body: { action: 'token' } });
      if (!yt.access_token) throw new Error('YouTube is not connected (open youtube.html and connect).');
      const desc = `${a.subtitle ? a.subtitle + '\n\n' : ''}Soma habari kamili: ${SITE}?a=${a.id}\n\n#Shorts #Tanzania #BuzaMedia #Habari`;
      let vid; try { vid = await upload(yt.access_token, out, `${a.title.slice(0, 88)} #Shorts`, desc); } catch (e1) { if (!/fetch failed|ECONN|timeout/i.test(String(e1.message))) throw e1; log('retrying upload…'); vid = await upload(yt.access_token, out, `${a.title.slice(0, 88)} #Shorts`, desc); }
      await api('/write', { method: 'POST', token, body: { table: 'yt_posts', op: 'upsert', values: { article_id: a.id, video_id: vid, title: a.title } } });
      log(`POSTED https://youtube.com/shorts/${vid}`);
      ok++;
    } catch (e) {
      log('skipped:', a.title, '→', e.message);
      // mark pictures that cannot be used so the same bad story does not block the queue forever
      if (/image/.test(e.message) && !DRY) { try { await api('/write', { method: 'POST', token, body: { table: 'yt_posts', op: 'upsert', values: { article_id: a.id, video_id: 'skipped', title: a.title } } }); } catch {} }
    }
  }
  log(`done: ${ok} posted`);
  if (!ok && todo.length) process.exitCode = 1;
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
