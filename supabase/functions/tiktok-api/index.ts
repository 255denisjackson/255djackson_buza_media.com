// deno-lint-ignore-file no-explicit-any
// tiktok-api: backend for the editors' TikTok page (tiktok.html). Admin only.
// TikTok products used: Login Kit (user.info.basic) and Content Posting API: video.upload (send to the TikTok inbox as a draft) and/or video.publish (Direct Post). FILE_UPLOAD only.
// Needs two rows in app_secrets: tiktok_client_key, tiktok_client_secret. Tokens are stored server side only.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const API = 'https://open.tiktokapis.com';
const REDIRECT = 'https://255denisjackson.github.io/255djackson_buza_media.com/tiktok.html';
const ALLOWED = ['video.upload', 'video.publish'];
const DEFAULT_SCOPES = 'user.info.basic,video.publish';
const BUCKET = 'social-videos';
const MAX_BYTES = 64 * 1024 * 1024; // one chunk (TikTok allows single-chunk uploads up to 64 MB)

async function authorized(req: Request, url: string) {
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data } = await asUser.rpc('is_admin');
  return data === true;
}

const getSecret = async (db: any, name: string) =>
  (await db.from('app_secrets').select('value').eq('name', name).maybeSingle()).data?.value as string | undefined;
const setSecret = (db: any, name: string, value: string) => db.from('app_secrets').upsert({ name, value });

// connections made before scopes were recorded only ever asked for video.publish
const grantedScopes = (v?: string) => { const l = (v ?? '').split(/[ ,]+/).filter(Boolean); return l.length ? l : ['user.info.basic', 'video.publish']; };

async function oauth(db: any, params: Record<string, string>) {
  const client_key = await getSecret(db, 'tiktok_client_key'), client_secret = await getSecret(db, 'tiktok_client_secret');
  if (!client_key || !client_secret) throw new Error('TikTok client key / secret are not saved yet');
  const r = await fetch(`${API}/v2/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
    body: new URLSearchParams({ client_key, client_secret, ...params }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('TikTok sign-in failed: ' + (j.error_description || j.error || JSON.stringify(j)).toString().slice(0, 300));
  return j;
}
async function saveTokens(db: any, t: any) {
  await db.from('social_credentials').upsert({
    platform: 'tiktok', access_token: t.access_token,
    token_expires_at: new Date(Date.now() + (t.expires_in ?? 86400) * 1000).toISOString(), updated_at: new Date().toISOString(),
  });
  if (t.refresh_token) await setSecret(db, 'tiktok_refresh_token', t.refresh_token);
  if (t.scope) await setSecret(db, 'tiktok_granted_scopes', String(t.scope));
}
async function accessToken(db: any) {
  const { data } = await db.from('social_credentials').select('access_token,token_expires_at').eq('platform', 'tiktok').maybeSingle();
  if (!data?.access_token) throw new Error('TikTok is not connected');
  if (data.token_expires_at && Date.parse(data.token_expires_at) > Date.now() + 60_000) return data.access_token as string;
  const rt = await getSecret(db, 'tiktok_refresh_token');
  if (!rt) throw new Error('TikTok session expired, please connect again');
  const t = await oauth(db, { grant_type: 'refresh_token', refresh_token: rt });
  await saveTokens(db, t);
  return t.access_token as string;
}
async function tt(path: string, token: string, body?: unknown, get = false) {
  const r = await fetch(API + path, {
    method: get ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: get ? undefined : JSON.stringify(body ?? {}),
  });
  const j = await r.json().catch(() => ({}));
  if (j?.error?.code && j.error.code !== 'ok') throw new Error(`${j.error.code}: ${j.error.message ?? ''}`.slice(0, 300));
  return j.data ?? {};
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!;
  const db: any = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  if (!(await authorized(req, url))) return json({ error: 'not allowed' }, 403);
  const body = await req.json().catch(() => ({}));

  try {
    if (body.action === 'status') {
      const configured = !!(await getSecret(db, 'tiktok_client_key')) && !!(await getSecret(db, 'tiktok_client_secret'));
      let account: any = null;
      try {
        const token = await accessToken(db);
        const r = await fetch(`${API}/v2/user/info/?fields=open_id,avatar_url,display_name`, { headers: { Authorization: `Bearer ${token}` } });
        const j = await r.json(); account = j?.data?.user ?? null;
      } catch { /* not connected */ }
      const granted = grantedScopes(await getSecret(db, 'tiktok_granted_scopes'));
      const { data: cr } = await db.from('social_credentials').select('token_expires_at').eq('platform', 'tiktok').maybeSingle();
      return json({ configured, connected: !!account, account, redirect_uri: REDIRECT, granted, token_expires_at: cr?.token_expires_at ?? null });
    }

    if (body.action === 'auth_url') {
      const key = await getSecret(db, 'tiktok_client_key');
      if (!key) return json({ error: 'TikTok client key is not saved yet' }, 400);
      const want = Array.isArray(body.scopes) ? body.scopes.filter((x: string) => ALLOWED.includes(x)) : [];
      const scope = want.length ? ['user.info.basic', ...want].join(',') : DEFAULT_SCOPES;
      const p = new URLSearchParams({ client_key: key, scope, response_type: 'code', redirect_uri: REDIRECT, state: String(body.state ?? '').slice(0, 100) });
      return json({ url: `https://www.tiktok.com/v2/auth/authorize/?${p}` });
    }

    if (body.action === 'exchange') {
      const t = await oauth(db, { grant_type: 'authorization_code', code: String(body.code ?? ''), redirect_uri: REDIRECT });
      await saveTokens(db, t);
      const r = await fetch(`${API}/v2/user/info/?fields=open_id,avatar_url,display_name`, { headers: { Authorization: `Bearer ${t.access_token}` } });
      const u = (await r.json())?.data?.user ?? {};
      await db.from('social_accounts').upsert({ platform: 'tiktok', account_ref: u.open_id ?? t.open_id ?? null, display_handle: u.display_name ?? null, updated_at: new Date().toISOString() });
      return json({ connected: true, account: u, scope: t.scope });
    }

    if (body.action === 'creator_info') return json(await tt('/v2/post/publish/creator_info/query/', await accessToken(db)));

    if (body.action === 'post') {
      const token = await accessToken(db);
      const mode = body.mode === 'inbox' ? 'inbox' : 'direct';
      const granted = grantedScopes(await getSecret(db, 'tiktok_granted_scopes'));
      if (mode === 'inbox' && !granted.includes('video.upload'))
        return json({ error: 'The video.upload permission is not approved for this TikTok app or account, so sending to the TikTok inbox is not available. Reconnect with video.upload ticked once TikTok approves it.' }, 400);
      if (mode === 'direct' && !granted.includes('video.publish'))
        return json({ error: 'The video.publish permission is not approved for this account.' }, 400);
      const path = String(body.path ?? '');
      if (!/^videos\/[A-Za-z0-9._-]+\.mp4$/.test(path)) return json({ error: 'bad video path' }, 400);
      const title = String(body.title ?? '').slice(0, 2200);
      let privacy = '';
      let info: any = {};
      if (mode === 'direct') {
        info = await tt('/v2/post/publish/creator_info/query/', token);
        privacy = String(body.privacy_level ?? '');
        if (!(info.privacy_level_options ?? []).includes(privacy)) return json({ error: 'choose who can view the video' }, 400);
        if (body.brand_content_toggle === true && privacy === 'SELF_ONLY') return json({ error: 'branded content cannot be private' }, 400);
      }
      const v = await fetch(db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl);
      if (!v.ok) return json({ error: 'the uploaded video was not found' }, 400);
      const bytes = new Uint8Array(await v.arrayBuffer());
      if (bytes.length < 1024 || bytes.length > MAX_BYTES) return json({ error: 'video must be between 1 KB and 64 MB' }, 400);

      let rowId: string | undefined = body.retry_id ? String(body.retry_id) : undefined;
      if (rowId) {
        const { data: old } = await db.from('tiktok_posts').select('attempts').eq('id', rowId).maybeSingle();
        await db.from('tiktok_posts').update({ status: 'uploading', fail_reason: null, attempts: (old?.attempts ?? 0) + 1, updated_at: new Date().toISOString() }).eq('id', rowId);
      } else {
        const ins = await db.from('tiktok_posts').insert({ mode, title, privacy_level: privacy || null, video_path: path, video_bytes: bytes.length, status: 'uploading', attempts: 1 }).select('id').single();
        rowId = ins.data?.id;
      }
      const mark = (patch: Record<string, unknown>) => db.from('tiktok_posts').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', rowId);
      try {
        const source_info = { source: 'FILE_UPLOAD', video_size: bytes.length, chunk_size: bytes.length, total_chunk_count: 1 };
        const init = mode === 'inbox'
          ? await tt('/v2/post/publish/inbox/video/init/', token, { source_info })
          : await tt('/v2/post/publish/video/init/', token, {
              post_info: {
                title, privacy_level: privacy,
                disable_comment: body.disable_comment !== false || info.comment_disabled === true,
                disable_duet: body.disable_duet !== false || info.duet_disabled === true,
                disable_stitch: body.disable_stitch !== false || info.stitch_disabled === true,
                brand_content_toggle: body.brand_content_toggle === true, brand_organic_toggle: body.brand_organic_toggle === true,
              },
              source_info,
            });
        if (!init.upload_url || !init.publish_id) throw new Error('TikTok did not return an upload address');
        let up: Response | null = null;
        for (let a = 0; a < 3; a++) { // retry the upload itself on temporary errors
          up = await fetch(init.upload_url, {
            method: 'PUT',
            headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length), 'Content-Range': `bytes 0-${bytes.length - 1}/${bytes.length}` },
            body: bytes,
          });
          if (up.ok || up.status < 500) break;
          await new Promise((r) => setTimeout(r, 1500 * (a + 1)));
        }
        if (!up || !up.ok) throw new Error(`TikTok upload failed (${up?.status})`);
        await mark({ publish_id: init.publish_id, status: 'processing' });
        return json({ publish_id: init.publish_id, id: rowId, mode });
      } catch (e) {
        await mark({ status: 'failed', fail_reason: String((e as Error).message).slice(0, 300) });
        throw e;
      }
    }

    if (body.action === 'history') {
      const { data } = await db.from('tiktok_posts').select('*').order('created_at', { ascending: false }).limit(15);
      return json({ posts: data ?? [] });
    }

    if (body.action === 'poll') {
      const d = await tt('/v2/post/publish/status/fetch/', await accessToken(db), { publish_id: String(body.publish_id ?? '') });
      const pid = String(body.publish_id ?? '');
      const map: Record<string, string> = { PROCESSING_UPLOAD: 'uploading', PROCESSING_DOWNLOAD: 'processing', SEND_TO_USER_INBOX: 'waiting', PUBLISH_COMPLETE: 'published', FAILED: 'failed' };
      if (pid && map[d.status]) await db.from('tiktok_posts').update({ status: map[d.status], fail_reason: d.fail_reason ?? null, updated_at: new Date().toISOString() }).eq('publish_id', pid);
      return json({ status: d.status, fail_reason: d.fail_reason ?? null });
    }

    if (body.action === 'disconnect') {
      try {
        const { data } = await db.from('social_credentials').select('access_token').eq('platform', 'tiktok').maybeSingle();
        const client_key = await getSecret(db, 'tiktok_client_key'), client_secret = await getSecret(db, 'tiktok_client_secret');
        if (data?.access_token && client_key && client_secret)
          await fetch(`${API}/v2/oauth/revoke/`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_key, client_secret, token: data.access_token }) });
      } catch { /* best effort */ }
      await db.from('social_credentials').delete().eq('platform', 'tiktok');
      await db.from('app_secrets').delete().in('name', ['tiktok_refresh_token', 'tiktok_granted_scopes']);
      await db.from('social_accounts').update({ account_ref: null, display_handle: null, enabled: false }).eq('platform', 'tiktok');
      return json({ connected: false });
    }

    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
