// deno-lint-ignore-file no-explicit-any
// youtube-api: backend for youtube.html (admin only). Connects the YouTube channel with Google sign-in.
// Secrets live in app_secrets: google_client_id, google_client_secret, youtube_refresh_token.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const REDIRECT = 'https://255denisjackson.github.io/255djackson_buza_media.com/youtube.html';
const SCOPES = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly';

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

async function google(db: any, params: Record<string, string>) {
  const client_id = await getSecret(db, 'google_client_id'), client_secret = await getSecret(db, 'google_client_secret');
  if (!client_id || !client_secret) throw new Error('Google client ID / secret are not saved yet');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id, client_secret, ...params }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('Google sign-in failed: ' + (j.error_description || j.error || JSON.stringify(j)).toString().slice(0, 300));
  return j;
}
async function channel(token: string) {
  const r = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json();
  const c = j?.items?.[0];
  return c ? { id: c.id, title: c.snippet?.title, avatar: c.snippet?.thumbnails?.default?.url } : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!;
  const db: any = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  if (!(await authorized(req, url))) return json({ error: 'not allowed' }, 403);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === 'status') {
      const configured = !!(await getSecret(db, 'google_client_id')) && !!(await getSecret(db, 'google_client_secret'));
      let account: any = null, error: string | null = null;
      const rt = await getSecret(db, 'youtube_refresh_token');
      if (rt) {
        try { const t = await google(db, { grant_type: 'refresh_token', refresh_token: rt }); account = await channel(t.access_token); }
        catch (e) { error = String((e as Error).message); }
      }
      return json({ configured, connected: !!account, has_token: !!rt, account, error, redirect_uri: REDIRECT });
    }
    if (body.action === 'save_client') {
      const id = String(body.client_id ?? '').trim(), sec = String(body.client_secret ?? '').trim();
      if (!id.includes('.apps.googleusercontent.com') || sec.length < 10) return json({ error: 'That does not look like a Google client ID and secret' }, 400);
      await setSecret(db, 'google_client_id', id); await setSecret(db, 'google_client_secret', sec);
      return json({ saved: true });
    }
    if (body.action === 'auth_url') {
      const id = await getSecret(db, 'google_client_id');
      if (!id) return json({ error: 'Save the Google client ID first' }, 400);
      const p = new URLSearchParams({ client_id: id, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPES, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: String(body.state ?? '').slice(0, 100) });
      return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${p}` });
    }
    if (body.action === 'exchange') {
      const t = await google(db, { grant_type: 'authorization_code', code: String(body.code ?? ''), redirect_uri: REDIRECT });
      if (!t.refresh_token) return json({ error: 'Google did not give a permanent connection. Remove Buza Media at myaccount.google.com/permissions and connect again.' }, 400);
      await setSecret(db, 'youtube_refresh_token', t.refresh_token);
      return json({ connected: true, account: await channel(t.access_token) });
    }
    if (body.action === 'disconnect') {
      const rt = await getSecret(db, 'youtube_refresh_token');
      if (rt) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: rt }) }).catch(() => {});
      await db.from('app_secrets').delete().eq('name', 'youtube_refresh_token');
      return json({ connected: false });
    }
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
