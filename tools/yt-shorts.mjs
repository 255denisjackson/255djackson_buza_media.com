// Posts new Buza Media stories to YouTube as vertical Shorts: story picture + music + headline + logo.
// Runs on GitHub Actions (see .github/workflows/yt-shorts.yml). No betting stories. Max DAILY_MAX per day.
// Needs the secret BUZA_ADMIN_PASSWORD (the admin password) and the YouTube channel connected on youtube.html.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, statSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';

const NEON = (process.env.NEON_API || 'https://br-raspy-field-bgzj5dy6-buzaadmin.compute.c-9.eu-central-1.aws.neon.tech').replace(/\/+$/, '');
const EMAIL = process.env.BUZA_ADMIN_EMAIL || 'admin@buzamedia.com';
const PASS = process.env.BUZA_ADMIN_PASSWORD || '';
const YT_UPLOAD = process.env.YT_UPLOAD_URL || 'https://www.googleapis.com/upload/youtube/v3/videos';
const SITE = 'https://buzamedia.com/';
const PER_RUN = Math.max(1, +(process.env.PER_RUN || 1));
const DAILY_MAX = Math.max(1, +(process.env.DAILY_MAX || 6)); // YouTube's free quota allows about 6 uploads a day
const SECS = Math.max(8, Math.min(55, +(process.env.SHORT_SECS || 22)));
const DRY = process.env.DRY_RUN === '1';
const ROOT = resolve(process.env.ROOT || '.');

// betting / gambling stories are never posted
export const BET = /\bbet(s|ting|ika|pawa|way|9ja)?\b|\bodds\b|sportpesa|sportybet|betway|1xbet|22bet|melbet|meridian ?bet|premier ?bet|\bmkeka\b|kubashiri|ubashiri|gambl|casino|kasino|jackpot|parimatch|betika|\bpredictions?\b|\bslots?\b|aviator/i;

const log = (...a) => console.log(...a);
export async function api(path, { method = 'GET', token, body } = {}) {
  const r = await fetch(NEON + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: ${j.error || r.status}`);
  return j;
}
export const eatDay = (d) => new Date(new Date(d).getTime() + 3 * 3600e3).toISOString().slice(0, 10);

function wrap(text, width = 22, maxLines = 6) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' '), lines = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > width && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
  return lines;
}

function findFont(bold = true) {
  const list = bold
    ? ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf']
    : ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf', '/usr/share/fonts/dejavu/DejaVuSans.ttf'];
  for (const f of list) if (existsSync(f)) return f;
  try { return execFileSync('fc-match', ['-f', '%{file}', bold ? 'sans:bold' : 'sans']).toString(); } catch { return ''; }
}

export const CATS = { 1: 'HABARI', 2: 'SIASA', 3: 'TEKNOLOJIA', 4: 'BIASHARA', 5: 'MICHEZO', 6: 'ULIMWENGU', 7: 'BURUDANI', 8: 'MISS GRAND' };
const MONTHS = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ago', 'Sep', 'Okt', 'Nov', 'Des'];
export const dateSw = (iso) => { const d = new Date(new Date(iso).getTime() + 3 * 3600e3); return isNaN(d) ? '' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };

// Music comes only from our own site tracks (audio/ folder). Team tracks only for their own teams; mood by category.
export function pickTrack(a, tracks) {
  const has = (n) => tracks.find((t) => t.startsWith(n));
  const t = `${a.title} ${a.subtitle || ''}`.toLowerCase();
  if (/simba/.test(t) && /yanga/.test(t) && has('simba_vs_yanga')) return has('simba_vs_yanga');
  if (/simba/.test(t) && has('simba_only')) return has('simba_only');
  if (/yanga/.test(t) && has('yanga_only')) return has('yanga_only');
  const groups = { 5: ['rise_of_legends', 'building_the_future', 'true_patriot'], 7: ['spark_of_inspiration', 'perfection'], 8: ['perfection', 'spark_of_inspiration'] };
  const pool = (groups[a.category_id] || ['habari_ndio_hio', 'main_street']).map(has).filter(Boolean);
  const list = pool.length ? pool : tracks;
  return list[parseInt(createHash('md5').update(String(a.id)).digest('hex').slice(0, 6), 16) % list.length];
}

// Music = songs by the artists in the site's quick-search list (shuffled). Order: full songs you put in audio/songs/, then
// the artists' iTunes clips (30 s), then our own site tracks. MUSIC_SOURCE=site forces the site tracks only.
const ARTISTS = ['Diamond Platnumz', 'Harmonize', 'Zuchu', 'Alikiba', 'Rayvanny', 'Marioo', 'Nandy', 'Mbosso', 'Jux', 'Billnass'];
const ITUNES = process.env.ITUNES_API || 'https://itunes.apple.com/search';
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
async function artistClip(dir) {
  for (const artist of shuffle(ARTISTS).slice(0, 5)) {
    for (const country of ['TZ', '']) {
      try {
        const r = await fetch(`${ITUNES}?media=music&entity=song&limit=30&term=${encodeURIComponent(artist)}${country ? '&country=' + country : ''}`, { signal: AbortSignal.timeout(20000) });
        if (!r.ok) continue;
        const first = artist.split(' ')[0].toLowerCase();
        const hits = ((await r.json()).results || []).filter((x) => x.previewUrl && String(x.artistName || '').toLowerCase().includes(first));
        if (!hits.length) continue;
        const pick = hits[Math.floor(Math.random() * hits.length)];
        const a = await fetch(pick.previewUrl, { signal: AbortSignal.timeout(30000) });
        if (!a.ok) continue;
        const buf = Buffer.from(await a.arrayBuffer()); if (buf.length < 20000) continue;
        const path = join(dir, 'clip.m4a'); writeFileSync(path, buf);
        return { path, start: 0, label: `${pick.trackName} - ${pick.artistName}` };
      } catch { /* try the next one */ }
    }
  }
  return null;
}
function ownSong(audioDir) { // full songs the owner put in audio/songs/ (rights held by the owner): random song, random part
  const d = join(audioDir, 'songs'); if (!existsSync(d)) return null;
  const files = readdirSync(d).filter((f) => /\.(mp3|m4a|aac|wav|ogg)$/i.test(f)); if (!files.length) return null;
  const f = shuffle(files)[0], path = join(d, f);
  let dur = 0; try { dur = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).toString()) || 0; } catch {}
  return { path, start: dur > 60 ? Math.floor(Math.random() * Math.max(1, Math.min(dur - 40, dur * 0.5))) : 0, label: f.replace(/\.[^.]+$/, '') };
}
// Original, copyright-free music made on the spot (bongo-style beat + bass + plucked melody). YouTube can never mute it.
export function synthMusic(a, dir, secs) {
  const SR = 44100, n = Math.floor(SR * (secs + 2)), L = new Float32Array(n);
  const seed = parseInt(createHash('md5').update(String(a.id || a.title)).digest('hex').slice(0, 6), 16);
  const rnd = (() => { let x = seed || 7; return () => (x = (x * 1664525 + 1013904223) >>> 0) / 4294967296; })();
  const bpm = 98 + Math.floor(rnd() * 16), beat = 60 / bpm, root = 45 + Math.floor(rnd() * 5); // A2..C#3
  const pent = [0, 3, 5, 7, 10, 12, 15, 17], hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const add = (t, f) => { const i0 = Math.floor(t * SR); for (let i = 0; i < 4 * SR && i0 + i < n; i++) { const v = f(i / SR); if (v === null) break; L[i0 + i] += v; } };
  let noise = 1; const nz = () => (noise = (noise * 1103515245 + 12345) >>> 0) / 2147483648 - 1;
  const steps = Math.floor((secs + 2) / (beat / 2));
  const mel = Array.from({ length: 8 }, () => (rnd() < 0.25 ? -1 : pent[Math.floor(rnd() * pent.length)]));
  for (let k = 0; k < steps; k++) {
    const t = k * beat / 2, st = k % 8, bar = Math.floor(k / 8);
    if (st % 4 === 0 || st === 6) add(t, (x) => (x > 0.35 ? null : Math.sin(2 * Math.PI * (48 + 90 * Math.exp(-x * 30)) * x) * Math.exp(-x * 9) * 0.95)); // kick
    if (st === 2 || st === 6) add(t, (x) => (x > 0.18 ? null : nz() * Math.exp(-x * 28) * 0.38)); // clap
    add(t, (x) => (x > 0.06 ? null : nz() * Math.exp(-x * 90) * (st % 2 ? 0.16 : 0.24))); // hat
    const bn = [0, 0, 5, 7][bar % 4] + (st === 3 || st === 7 ? 12 : 0);
    if (st % 2 === 0 || st === 5) add(t, (x) => (x > 0.5 ? null : Math.sin(2 * Math.PI * hz(root + bn) * x) * Math.exp(-x * 5) * 0.5)); // bass
    const m = mel[st]; if (m >= 0 && bar % 2 === 0 || (m >= 0 && st % 2 === 1)) add(t, (x) => (x > 1 ? null : (Math.sin(2 * Math.PI * hz(root + 24 + m) * x) + 0.3 * Math.sin(4 * Math.PI * hz(root + 24 + m) * x)) * Math.exp(-x * 5) * 0.26)); // pluck
  }
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]));
  const buf = Buffer.alloc(44 + n * 2); buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, (L[i] / (peak || 1)) * 0.9)) * 32767), 44 + i * 2);
  const path = join(dir, 'synth.wav'); writeFileSync(path, buf);
  return { path, start: 0, label: 'Original Buza Media beat (no copyright)' };
}
async function chooseMusic(a, audioDir, tracks, dir) {
  const src = process.env.MUSIC_SOURCE || 'artists'; // a different song by a different artist on each post
  if (src === 'synth') return synthMusic(a, dir, SECS);
  if (src !== 'site') {
    const mine = ownSong(audioDir); if (mine) return mine;
    const clip = await artistClip(dir); if (clip) return clip;
    log('artist clips not available, using the original Buza Media beat');
    return synthMusic(a, dir, SECS);
  }
  const t = pickTrack(a, tracks); return { path: join(audioDir, t), start: 0, label: t.replace(/\.[^.]+$/, '').replace(/_/g, ' ') };
}

// --- tiny PNG writer (no dependencies) for the gradient overlay ---
const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function pngChunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function overlayPng(path, W = 1080, H = 1920) {
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    let a = 0, r = 6, g = 10, b = 20;
    if (y < 420) a = 0.62 * (1 - y / 420);                       // dark top so the logo pops
    if (y > 960) a = Math.max(a, Math.min(0.94, 0.3 + 0.64 * ((y - 960) / 300))); // dark bottom panel
    if (y > 1500) { r = 8; g = 14; b = 34; }
    const row = y * (W * 4 + 1); raw[row] = 0;
    for (let x = 0; x < W; x++) { const o = row + 1 + x * 4; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = Math.round(a * 255); }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })), pngChunk('IEND', Buffer.alloc(0))]));
}

export function makeShort({ imgPath, title, subtitle = '', catName = 'HABARI', dateStr = '', audioPath, audioStart = 0, out, secs = SECS, still = false }) {
  if (still) secs = 100000; // a picture, not a video: the progress bar stays out of view
  const dir = mkdtempSync(join(tmpdir(), 'sh-')), bold = findFont(true), reg = findFont(false);
  const esc = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:');
  const hl = wrap(title, 23, 4), sl = wrap(subtitle, 38, 3).filter(Boolean);
  const fHead = join(dir, 'h.txt'), fSub = join(dir, 's.txt'), fCat = join(dir, 'c.txt');
  const fMeta = join(dir, 'm.txt'); writeFileSync(fMeta, `${dateStr ? dateStr + '   •   ' : ''}Soma habari kamili: buzamedia.com`);
  writeFileSync(fHead, hl.join('\n')); writeFileSync(fSub, sl.join('\n')); writeFileSync(fCat, ' ' + catName + ' ');
  const ov = join(dir, 'ov.png'); overlayPng(ov);
  const logo = join(ROOT, 'logo-white.png'), hasLogo = existsSync(logo);
  const headY = 1085, subY = headY + hl.length * 92 + 22;
  const fadeIn = (t0) => `alpha='min(1,max(0,(t-${t0})/0.5))'`;
  const slide = (y, t0) => `y='${y}+34*(1-min(1,max(0,(t-${t0})/0.5)))'`;
  const fade = `aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-13:TP=-1.5:LRA=9,aresample=48000,afade=t=in:st=0:d=0.5,afade=t=out:st=${secs - 1.2}:d=1.2`; // loudnorm = loud and clear on a phone
  const dt = (extra) => `drawtext=expansion=none:${extra}`;
  const f = [
    `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=40:6,eq=brightness=-0.12:saturation=1.25[bg]`,
    `[bg][1:v]overlay=0:0[b1]`,
    `[0:v]scale=980:720:force_original_aspect_ratio=increase,crop=980:720,zoompan=z='min(1+0.0009*on,1.22)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=980x720:fps=30[fg]`,
    `[b1][fg]overlay=50:250[b2]`,
    `[b2]drawbox=x=44:y=244:w=992:h=732:color=0x16d8e6:t=6[b3]`,
    // TRENDING badge
    `[b3]drawbox=x=770:y=86:w=262:h=66:color=0xff3b30:t=fill[b4]`,
    `[b4]` + dt(`fontfile='${esc(bold)}':text='TRENDING':fontcolor=white:fontsize=36:x=770+(262-text_w)/2:y=86+(66-text_h)/2:${fadeIn(0.2)}`) + `[b5]`,
    // category chip over the picture
    `[b5]` + dt(`fontfile='${esc(bold)}':textfile='${esc(fCat)}':fontcolor=0x06222a:fontsize=38:box=1:boxcolor=0x16d8e6:boxborderw=16:x=84:y=900:${fadeIn(0.4)}`) + `[b6]`,
    // accent bar + headline
    `[b6]drawbox=x=60:y=1040:w=150:h=10:color=0x16d8e6:t=fill[b7]`,
    `[b7]` + dt(`fontfile='${esc(bold)}':textfile='${esc(fHead)}':fontcolor=white:fontsize=66:line_spacing=14:x=60:${slide(headY, 0.5)}:borderw=3:bordercolor=black@0.55:${fadeIn(0.5)}`) + `[b8]`,
    // details
    sl.length ? `[b8]` + dt(`fontfile='${esc(reg)}':textfile='${esc(fSub)}':fontcolor=0xd4d9e3:fontsize=40:line_spacing=14:x=60:${slide(subY, 1.0)}:${fadeIn(1.0)}`) + `[b9]` : `[b8]null[b9]`,
    // date + read more
    `[b9]` + dt(`fontfile='${esc(reg)}':textfile='${esc(fMeta)}':fontcolor=0x9aa4b8:fontsize=34:x=60:y=1690:${fadeIn(1.4)}`) + `[b10]`,
    // powered by
    `[b10]drawbox=x=60:y=1752:w=960:h=3:color=0x2a3350:t=fill[b11]`,
    `[b11]` + dt(`fontfile='${esc(bold)}':text='Powered by Denis Jackson':fontcolor=0x16d8e6:fontsize=46:x=(w-text_w)/2:y=1790:${fadeIn(1.6)}`) + `[b12]`,
    hasLogo ? `[2:v]scale=250:-2[lg];[b12][lg]overlay=40:56[b13]` : `[b12]null[b13]`,
    // moving progress bar
    `[b13][3:v]overlay=x='-1080+1080*t/${secs}':y=1896:shortest=1,setsar=1,format=yuv420p[v]`,
  ].join(';');
  const args = ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', '30', '-t', String(secs), '-i', imgPath, '-i', ov];
  if (hasLogo) args.push('-i', logo); else args.push('-f', 'lavfi', '-i', 'color=c=black:s=2x2:d=1');
  args.push('-f', 'lavfi', '-i', `color=c=0xff3b30:s=1080x14:r=30:d=${secs}`);
  if (still) { // one finished frame as a JPEG picture (TikTok picture posts)
    args.push('-filter_complex', f, '-map', '[v]', '-ss', '2.6', '-frames:v', '1', '-q:v', '2', '-pix_fmt', 'yuvj420p', out);
    execFileSync('ffmpeg', args, { stdio: ['ignore', 'inherit', 'inherit'] });
    return out;
  }
  args.push('-stream_loop', '-1', ...(audioStart ? ['-ss', String(audioStart)] : []), '-i', audioPath, '-filter_complex', f, '-map', '[v]', '-map', '4:a', '-af', fade, '-t', String(secs),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-aspect', '9:16', '-movflags', '+faststart', out);
  execFileSync('ffmpeg', args, { stdio: ['ignore', 'inherit', 'inherit'] });
  return out;
}

export async function download(url, to) {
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
  // stories the admin asked for with the site's "Post to YouTube" button: yt-queue/<id>.json files
  const QDIR = join(ROOT, 'yt-queue'), qfiles = existsSync(QDIR) ? readdirSync(QDIR).filter((f) => /\.json$/.test(f)) : [];
  const qids = qfiles.map((f) => f.replace(/\.json$/, '')).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const QUEUE_ONLY = process.env.QUEUE_ONLY === '1';
  if (qids.length) log('asked for by the admin:', qids.join(', '));
  const todayN = posted.filter((p) => p.video_id !== 'skipped' && eatDay(p.posted_at) === today).length;
  log(`posted today: ${todayN}/${DAILY_MAX}`);
  const room = QUEUE_ONLY ? 0 : Math.min(PER_RUN, DAILY_MAX - todayN);
  if (room <= 0 && !qids.length) { log(QUEUE_ONLY ? 'Nothing in the queue.' : 'Daily limit reached.'); return; }
  const arts = await api('/read?table=articles&select=id,title,subtitle,image_url,video_url,published_at,view_count,category_id&eq=status:published&order=published_at.desc&limit=80', { token });
  const todo = arts.filter((a) => !done.has(a.id) && a.image_url && /^https?:/i.test(a.image_url) && !BET.test(`${a.title} ${a.subtitle || ''}`));
  // the story getting the most attention goes first: most views among the last 3 days, then the newest
  const recent = Date.now() - 72 * 3600e3, score = (a) => (+a.view_count || 0) * 1000 + (Date.parse(a.published_at) > recent ? 500 : 0) + (Date.parse(a.published_at) || 0) / 1e11;
  todo.sort((x, y) => score(y) - score(x));
  const queued = [];
  for (const id of qids) {
    if (done.has(id)) { log('already on YouTube:', id); continue; }
    try { const r = await api('/read?table=articles&select=id,title,subtitle,image_url,video_url,published_at,view_count,category_id&eq=id:' + id, { token }); const q = r[0];
      if (q && q.image_url && /^https?:/i.test(q.image_url) && !BET.test(`${q.title} ${q.subtitle || ''}`)) queued.push(q); else log('cannot use queued story:', id); } catch (e) { log('queue read failed:', e.message); }
  }
  const list = [...queued, ...todo.filter((x) => !qids.includes(x.id))];
  log(`stories waiting for YouTube: ${list.length} (${queued.length} asked for)`);
  if (!list.length) { for (const f of qfiles) try { rmSync(join(QDIR, f)); } catch {} return; }
  const audioDir = join(ROOT, 'audio'), tracks = readdirSync(audioDir).filter((f) => /\.(aac|mp3|m4a)$/i.test(f)).sort();
  let ok = 0;
  for (const a of list) {
    if (ok >= room + queued.length) break;
    try {
      const dir = mkdtempSync(join(tmpdir(), 'yt-')), img = await download(a.image_url, join(dir, 'p.jpg'));
      const music = await chooseMusic(a, audioDir, tracks, dir); log('music:', music.label);
      const out = makeShort({ imgPath: img, title: a.title, subtitle: a.subtitle || '', catName: CATS[a.category_id] || 'HABARI', dateStr: dateSw(a.published_at), audioPath: music.path, audioStart: music.start, out: join(dir, 'short.mp4') });
      { // never upload a silent video
        const r = spawnSync('ffmpeg', ['-i', out, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
        const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(r.stderr || '');
        log('audio mean volume:', m ? m[1] + ' dB' : 'NO AUDIO STREAM');
        if (!m || parseFloat(m[1]) < -40) throw new Error('rendered video has no audible sound - not uploading');
      }
      log(`made short for: ${a.title}`);
      if (DRY) { log('DRY RUN, not uploading:', out); ok++; continue; }
      const yt = await api('/youtube', { method: 'POST', token, body: { action: 'token' } });
      if (!yt.access_token) throw new Error('YouTube is not connected (open youtube.html and connect).');
      const desc = `#Shorts\n${a.subtitle ? a.subtitle + '\n\n' : ''}Soma habari kamili: ${SITE}?a=${a.id}\n\nMuziki: ${music.label}\nPowered by Denis Jackson\n\n#Shorts #Tanzania #BuzaMedia #Habari`;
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
  for (const f of qfiles) try { rmSync(join(QDIR, f)); } catch {} // the requests are handled
  log(`done: ${ok} posted`);
  if (!ok && list.length) process.exitCode = 1;
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
