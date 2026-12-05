// deno-lint-ignore-file no-explicit-any
// video-queue-poster: posts the videos waiting in video_queue when their time comes (run by cron every 5 minutes).
//   platform 'meta'    -> Facebook Page video + Instagram Reel (Reel is finished on a later run)
//   platform 'youtube' -> YouTube upload (needs youtube.html connection)
// Also: {action:'run_one', id} (admin) posts one queued video right now.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const GRAPH = 'https://graph.facebook.com/v23.0';
const BUCKET = 'social-videos';
const errText = (j: any) => JSON.stringify(j?.error ?? j).slice(0, 400);
const msg = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 400);

async function authorized(req: Request, db: any, url: string) {
  const sec = req.headers.get('x-cron-secret');
  if (sec) {
    const { data } = await db.from('app_secrets').select('value').eq('name', 'cron_secret').single();
    return !!data && data.value === sec;
  }
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data } = await asUser.rpc('is_admin');
  return data === true;
}
const secret = async (db: any, n: string) => (await db.from('app_secrets').select('value').eq('name', n).maybeSingle()).data?.value as string | undefined;
async function account(db: any, platform: string) {
  const { data: acc } = await db.from('social_accounts').select('*').eq('platform', platform).maybeSingle();
  const { data: cred } = await db.from('social_credentials').select('access_token').eq('platform', platform).maybeSingle();
  return { acc, token: cred?.access_token as string | undefined };
}
const pubUrl = (db: any, path: string) => db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl as string;

// ---------- Facebook + Instagram ----------
async function postMeta(db: any, row: any) {
  const videoUrl = pubUrl(db, row.path), caption = String(row.caption ?? '').slice(0, 2200);
  const head = await fetch(videoUrl, { method: 'HEAD' }).catch(() => null);
  if (!head || !head.ok) return { status: 'failed', results: [{ platform: 'facebook', status: 'failed', error: 'the video file is missing' }] };
  const { data: accs } = await db.from('social_accounts').select('platform').eq('enabled', true);
  const on = new Set((accs ?? []).map((a: any) => a.platform));
  const results: any[] = []; let proc: any = null;
  if (on.has('facebook')) {
    try {
      const { acc, token } = await account(db, 'facebook');
      if (!acc?.account_ref || !token) throw new Error('no Facebook page id / token saved');
      const j = await (await fetch(`${GRAPH}/${acc.account_ref}/videos`, { method: 'POST', body: new URLSearchParams({ file_url: videoUrl, description: caption, published: 'true', access_token: token }) })).json();
      if (!j.id) throw new Error('FB video: ' + errText(j));
      results.push({ platform: 'facebook', status: 'published', id: String(j.id) });
    } catch (e) { results.push({ platform: 'facebook', status: 'failed', error: msg(e) }); }
  }
  if (on.has('instagram')) {
    try {
      const { acc, token } = await account(db, 'instagram');
      if (!acc?.account_ref || !token) throw new Error('no Instagram account id / token saved');
      const c = await (await fetch(`${GRAPH}/${acc.account_ref}/media`, { method: 'POST', body: new URLSearchParams({ media_type: 'REELS', video_url: videoUrl, caption, share_to_feed: 'true', access_token: token }) })).json();
      if (!c.id) throw new Error('IG container: ' + errText(c));
      proc = { container: String(c.id), account: String(acc.account_ref) };
    } catch (e) { results.push({ platform: 'instagram', status: 'failed', error: msg(e) }); }
  }
  const anyOk = !!proc || results.some((r) => r.status === 'published');
  if (proc) return { status: 'processing', container: proc.container, ig_account: proc.account, results };
  return { status: anyOk ? 'done' : 'failed', results };
}
async function finishInstagram(db: any, row: any) {
  const { token } = await account(db, 'instagram');
  const results = (row.results ?? []).slice();
  const end = (status: string, r: any) => ({ status, results: [...results, r] });
  if (!token) return end('failed', { platform: 'instagram', status: 'failed', error: 'no Instagram token saved' });
  const s = await (await fetch(`${GRAPH}/${row.container}?fields=status_code,status&access_token=${encodeURIComponent(token)}`)).json();
  if (s.error) return end('failed', { platform: 'instagram', status: 'failed', error: errText(s) });
  if (s.status_code === 'PUBLISHED') return end('done', { platform: 'instagram', status: 'published' });
  if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') return end('failed', { platform: 'instagram', status: 'failed', error: 'Instagram could not process the video (' + (s.status ?? s.status_code) + ')' });
  if (s.status_code !== 'FINISHED') {
    if (Date.now() - Date.parse(row.scheduled_at) > 90 * 60_000) return end('failed', { platform: 'instagram', status: 'failed', error: 'Instagram took too long to process the video' });
    return null; // still processing
  }
  const p = await (await fetch(`${GRAPH}/${row.ig_account}/media_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: row.container, access_token: token }) })).json();
  if (!p.id) return end('failed', { platform: 'instagram', status: 'failed', error: 'IG publish: ' + errText(p) });
  return end('done', { platform: 'instagram', status: 'published', id: String(p.id) });
}

// ---------- YouTube ----------
async function postYouTube(db: any, row: any) {
  const id = await secret(db, 'google_client_id'), sec = await secret(db, 'google_client_secret'), rt = await secret(db, 'youtube_refresh_token');
  if (!id || !sec || !rt) throw new Error('YouTube is not connected. Open youtube.html and connect.');
  const tr = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: id, client_secret: sec, refresh_token: rt, grant_type: 'refresh_token' }) })).json();
  if (!tr.access_token) throw new Error('YouTube sign-in expired, connect again: ' + String(tr.error_description || tr.error).slice(0, 120));
  const url = pubUrl(db, row.path);
  const head = await fetch(url, { method: 'HEAD' });
  const size = Number(head.headers.get('content-length') ?? 0);
  if (!head.ok || !size) throw new Error('the video file is missing');
  const title = String(row.yt_title || String(row.caption ?? '').split('\n')[0] || 'Buza Media').replace(/[<>]/g, '').slice(0, 100);
  const description = String(row.caption ?? '').replace(/[<>]/g, '').slice(0, 4900);
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tr.access_token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': 'video/mp4' },
    body: JSON.stringify({ snippet: { title, description, categoryId: '25' }, status: { privacyStatus: 'public', selfDeclaredMadeForKids: false } }),
  });
  const loc = init.headers.get('location');
  if (!loc) throw new Error('YouTube refused the upload: ' + (await init.text()).slice(0, 250));
  const v = await fetch(url);
  const up = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(size) }, body: v.body, // @ts-ignore streaming upload
    duplex: 'half' });
  const j = await up.json().catch(() => ({}));
  if (!j.id) throw new Error('YouTube upload failed: ' + errText(j));
  return { status: 'done', results: [{ platform: 'youtube', status: 'published', id: String(j.id), privacy: j.status?.privacyStatus ?? null }] };
}

async function runRow(db: any, row: any) {
  let out: any;
  try { out = row.platform === 'youtube' ? await postYouTube(db, row) : await postMeta(db, row); }
  catch (e) { out = { status: 'failed', results: [{ platform: row.platform === 'youtube' ? 'youtube' : 'facebook', status: 'failed', error: msg(e) }] }; }
  await db.from('video_queue').update(out).eq('id', row.id);
  return out.status;
}
const claim = async (db: any, id: string) => {
  const { data } = await db.from('video_queue').update({ status: 'posting' }).eq('id', id).eq('status', 'queued').select('*');
  return data?.[0] ?? null;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!;
  const db: any = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  if (!(await authorized(req, db, url))) return json({ error: 'not allowed' }, 403);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === 'run_one') {
      const row = await claim(db, String(body.id ?? ''));
      if (!row) return json({ error: 'This video is already being posted.' }, 409);
      return json({ status: await runRow(db, row) });
    }
    const done: any[] = [];
    // 1) finish Instagram reels that were processing
    const { data: proc } = await db.from('video_queue').select('*').eq('status', 'processing').eq('platform', 'meta').limit(10);
    for (const r of proc ?? []) {
      try { const f = await finishInstagram(db, r); if (f) { await db.from('video_queue').update(f).eq('id', r.id); done.push({ id: r.id, status: f.status }); } }
      catch (e) { done.push({ id: r.id, error: msg(e) }); }
    }
    // 2) post what is due (a few Facebook/Instagram videos, one YouTube upload per run)
    const now = new Date().toISOString();
    const { data: meta } = await db.from('video_queue').select('id').eq('status', 'queued').eq('platform', 'meta').lte('scheduled_at', now).order('scheduled_at').limit(3);
    const { data: yt } = await db.from('video_queue').select('id').eq('status', 'queued').eq('platform', 'youtube').lte('scheduled_at', now).order('scheduled_at').limit(1);
    for (const x of [...(meta ?? []), ...(yt ?? [])]) {
      const row = await claim(db, x.id);
      if (row) done.push({ id: row.id, platform: row.platform, status: await runRow(db, row) });
    }
    // 3) a row stuck in "posting" for 30+ minutes was interrupted: mark it failed so it can be retried (never re-posted blindly)
    await db.from('video_queue').update({ status: 'failed', results: [{ platform: 'facebook', status: 'failed', error: 'Interrupted. Press Retry.' }] }).eq('status', 'posting').lt('scheduled_at', new Date(Date.now() - 30 * 60e3).toISOString());
    return json({ done });
  } catch (e) {
    return json({ error: msg(e) }, 500);
  }
});
