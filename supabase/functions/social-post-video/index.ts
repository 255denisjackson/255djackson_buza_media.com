// deno-lint-ignore-file no-explicit-any
// social-post-video: powers Video Studio's "Post now" button (admin only).
//   prepare -> hands the browser a one-time upload link into the public "social-videos" bucket
//   start   -> posts the uploaded video: Facebook Page video (published at once) and Instagram Reel (container, "processing")
//   finish  -> the browser asks again until Instagram has processed the Reel, then this publishes it
// Uses the same saved accounts / tokens as social-poster (tables social_accounts, social_credentials).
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
const KEEP_DAYS = 3; // old uploads are deleted so storage does not fill up

async function authorized(req: Request, db: any, url: string) {
  const sec = req.headers.get('x-cron-secret');
  if (sec) {
    const { data } = await db.from('app_secrets').select('value').eq('name', 'cron_secret').single();
    return !!data && data.value === sec;
  }
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data } = await asUser.rpc('is_admin');
  return data === true;
}

const errText = (j: any) => JSON.stringify(j?.error ?? j).slice(0, 400);

async function account(db: any, platform: string) {
  const { data: acc } = await db.from('social_accounts').select('*').eq('platform', platform).maybeSingle();
  const { data: cred } = await db.from('social_credentials').select('access_token').eq('platform', platform).maybeSingle();
  return { acc, token: cred?.access_token as string | undefined };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!;
  const db: any = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  if (!(await authorized(req, db, url))) return json({ error: 'not allowed' }, 403);

  const body = await req.json().catch(() => ({}));
  try {
    // ---------- 1) upload link ----------
    if (body.action === 'prepare') {
      try { // tidy: delete uploads older than KEEP_DAYS
        const { data: old } = await db.storage.from(BUCKET).list('videos', { limit: 200 });
        const cutoff = Date.now() - KEEP_DAYS * 864e5;
        const { data: wait } = await db.from('video_queue').select('path').in('status', ['queued', 'posting', 'processing']);
        const keep = new Set((wait ?? []).map((w: any) => w.path)); // videos still waiting in the schedule are never deleted
        const gone = (old ?? []).filter((o: any) => o.created_at && Date.parse(o.created_at) < cutoff && !keep.has('videos/' + o.name)).map((o: any) => 'videos/' + o.name);
        if (gone.length) await db.storage.from(BUCKET).remove(gone);
      } catch { /* cleanup is best effort */ }
      const path = `videos/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp4`;
      const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error || !data) return json({ error: 'could not make an upload link: ' + (error?.message ?? '') }, 500);
      return json({ path, token: data.token });
    }

    // ---------- 2) post the uploaded video ----------
    if (body.action === 'start') {
      const path = String(body.path ?? '');
      if (!/^videos\/[A-Za-z0-9._-]+\.mp4$/.test(path)) return json({ error: 'bad path' }, 400);
      const caption = String(body.caption ?? '').slice(0, 2200);
      const videoUrl = db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
      const head = await fetch(videoUrl, { method: 'HEAD' }).catch(() => null);
      if (!head || !head.ok) return json({ error: 'the uploaded video is not reachable yet' }, 400);

      const { data: accs } = await db.from('social_accounts').select('platform').eq('enabled', true);
      const on = new Set((accs ?? []).map((a: any) => a.platform));
      const results: any[] = [];

      if (on.has('facebook')) {
        try {
          const { acc, token } = await account(db, 'facebook');
          if (!acc?.account_ref || !token) throw new Error('no Facebook page id / token saved');
          const j = await (await fetch(`${GRAPH}/${acc.account_ref}/videos`, {
            method: 'POST',
            body: new URLSearchParams({ file_url: videoUrl, description: caption, published: 'true', access_token: token }),
          })).json();
          if (!j.id) throw new Error('FB video: ' + errText(j));
          results.push({ platform: 'facebook', status: 'published', id: String(j.id) });
        } catch (e) {
          results.push({ platform: 'facebook', status: 'failed', error: String((e as Error).message ?? e).slice(0, 400) });
        }
      }

      if (on.has('instagram')) {
        try {
          const { acc, token } = await account(db, 'instagram');
          if (!acc?.account_ref || !token) throw new Error('no Instagram account id / token saved');
          const c = await (await fetch(`${GRAPH}/${acc.account_ref}/media`, {
            method: 'POST',
            body: new URLSearchParams({ media_type: 'REELS', video_url: videoUrl, caption, share_to_feed: 'true', access_token: token }),
          })).json();
          if (!c.id) throw new Error('IG container: ' + errText(c));
          results.push({ platform: 'instagram', status: 'processing', container: String(c.id), account: String(acc.account_ref) });
        } catch (e) {
          results.push({ platform: 'instagram', status: 'failed', error: String((e as Error).message ?? e).slice(0, 400) });
        }
      }
      return json({ path, results });
    }

    // ---------- 3) finish an Instagram Reel ----------
    if (body.action === 'finish') {
      const container = String(body.container ?? ''), igId = String(body.account ?? '');
      if (!/^\d+$/.test(container) || !/^\d+$/.test(igId)) return json({ error: 'bad container' }, 400);
      const { token } = await account(db, 'instagram');
      if (!token) return json({ status: 'failed', error: 'no Instagram token saved' });
      const s = await (await fetch(`${GRAPH}/${container}?fields=status_code,status&access_token=${encodeURIComponent(token)}`)).json();
      if (s.error) return json({ status: 'failed', error: errText(s) });
      if (s.status_code === 'PUBLISHED') return json({ status: 'published' });
      if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') return json({ status: 'failed', error: 'Instagram could not process the video (' + (s.status ?? s.status_code) + ')' });
      if (s.status_code !== 'FINISHED') return json({ status: 'processing' });
      const p = await (await fetch(`${GRAPH}/${igId}/media_publish`, {
        method: 'POST', body: new URLSearchParams({ creation_id: container, access_token: token }),
      })).json();
      if (!p.id) return json({ status: 'failed', error: 'IG publish: ' + errText(p) });
      return json({ status: 'published', id: String(p.id) });
    }

    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
