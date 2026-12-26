/**
 * Social.gs — auto-posting on Apps Script (replaces the Supabase edge functions
 * social-poster, social-post-video, social-post-image, video-queue-poster,
 * youtube-api and tiktok-api).
 *
 *   Facebook Page video/photo + Instagram Reel/photo  → Meta Graph API v23.0
 *   YouTube upload                                    → YouTube Data API (resumable)
 *   TikTok upload                                     → TikTok Content Posting API (PULL_FROM_URL)
 *
 * Secrets (Script Properties, never in the Sheet):
 *   META_ACCESS_TOKEN                       Facebook Page / Instagram token
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN   (YouTube OAuth)
 *   TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_ACCESS_TOKEN   (TikTok)
 * Fallback: a token pasted into the social_credentials tab is also read.
 *
 * Storage: Supabase buckets are replaced by the Drive folder "Buza Media/social-videos".
 * Upload a video file there, then queue it with scheduleVideo (+ drive_url or Drive file id).
 * Meta/YouTube/TikTok fetch the public Drive link. Browser "upload from Video Studio"
 * needs a Drive upload UI (see README "Known limits") — queueing by Drive link works today.
 */

var BZ_GRAPH = 'https://graph.facebook.com/v23.0';

function bzSocialToken_(platform) {
  // The social_credentials tab wins: it is what the Admin panel manages, and a stale
  // or malformed META_ACCESS_TOKEN Script Property must not shadow a good tab token.
  var f = bzFindRow_('social_credentials', 'platform', platform);
  if (f.row && f.row.access_token && String(f.row.access_token).trim()) return String(f.row.access_token).trim();
  var byPlatform = {
    facebook: ['META_ACCESS_TOKEN', 'FACEBOOK_ACCESS_TOKEN'],
    instagram: ['META_ACCESS_TOKEN', 'INSTAGRAM_ACCESS_TOKEN'],
    tiktok: ['TIKTOK_ACCESS_TOKEN']
  }[platform] || [];
  for (var i = 0; i < byPlatform.length; i++) { var v = bzProp_(byPlatform[i]); if (v && String(v).trim()) return String(v).trim(); }
  return '';
}
function bzSocialAccount_(platform) {
  var f = bzFindRow_('social_accounts', 'platform', platform);
  return f.row || null;
}
function bzEnabledPlatforms_() {
  return bzReadTable_('social_accounts').rows.filter(function (r) { return bzIsOn_(r.enabled) && r.account_ref; }).map(function (r) { return String(r.platform); });
}
function bzHttpForm_(url, params) {
  var body = Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
  var resp = UrlFetchApp.fetch(url, { method: 'post', muteHttpExceptions: true, contentType: 'application/x-www-form-urlencoded', payload: body });
  try { return JSON.parse(resp.getContentText()); } catch (e) { return { error: { message: resp.getContentText().slice(0, 300) } }; }
}
function bzHttpJsonGet_(url) {
  var resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  try { return JSON.parse(resp.getContentText()); } catch (e) { return { error: { message: resp.getContentText().slice(0, 300) } }; }
}
function bzGraphErr_(j) { return JSON.stringify((j && j.error) || j).slice(0, 400); }
function bzVideoUrlOf_(row) {
  var direct = String(row.drive_url || '');
  if (/^https?:\/\//i.test(direct)) return direct;
  var path = String(row.path || '');
  if (/^https?:\/\//i.test(path)) return path;
  if (path) return 'https://drive.google.com/thumbnail?id=' + path + '&sz=w4096';
  if (direct) return 'https://drive.google.com/thumbnail?id=' + direct + '&sz=w4096';
  return '';
}
function bzDriveFileBytes_(row) {
  var id = String(row.drive_url || row.path || '');
  var m = id.match(/[-\w]{25,}/);
  var fileId = /drive\.google\.com\/file\/d\/([-\w]+)/.test(id) ? id.match(/drive\.google\.com\/file\/d\/([-\w]+)/)[1] : (m ? m[0] : id);
  try { var f = DriveApp.getFileById(fileId); return { blob: f.getBlob(), name: f.getName() }; } catch (e) { return null; }
}

/* ---------------- scheduling (was rpc schedule_video / schedule_youtube) ---------------- */
function bzNextSlot_(table, platform, gapMin) {
  var rows = bzReadTable_(table).rows.filter(function (r) { return r.status === 'queued' && (!platform || String(r.platform || '') === platform); });
  var last = Date.now();
  rows.forEach(function (r) { var t = Date.parse(r.scheduled_at || ''); if (!isNaN(t) && t > last) last = t; });
  var when = rows.length ? last + (gapMin || 60) * 60000 : Date.now();
  return new Date(when).toISOString();
}
function bzScheduleVideo_(p) {
  var gap = parseInt(p.gap_minutes || p.gap || '60', 10) || 60;
  var row = {
    id: bzNewId_(), platform: p.platform || 'meta', path: p.path || '', drive_url: p.drive_url || '',
    caption: String(p.caption || '').slice(0, 2200), yt_title: p.yt_title || p.title || '',
    scheduled_at: p.scheduled_at || bzNextSlot_('video_queue', p.platform || 'meta', gap),
    status: 'queued', results: [], container: '', ig_account: '', created_at: bzNowISO_(), updated_at: bzNowISO_()
  };
  bzAppendRow_('video_queue', row);
  return { queued: row };
}
function bzScheduleYoutube_(p) {
  var gap = parseInt(p.gap_minutes || '60', 10) || 60;
  var row = {
    id: bzNewId_(), path: p.path || '', drive_url: p.drive_url || '', title: p.title || p.yt_title || '',
    description: String(p.description || p.caption || ''), scheduled_at: p.scheduled_at || bzNextSlot_('yt_queue', '', gap),
    status: 'queued', results: [], video_id: '', created_at: bzNowISO_(), updated_at: bzNowISO_()
  };
  bzAppendRow_('yt_queue', row);
  return { queued: row };
}
function bzPrepareVideoUpload_(p) {
  var folder = bzFolder_('social-videos');
  var name = 'videos/' + Date.now() + '-' + bzSha1Hex_(bzNewId_()).slice(0, 6) + '.mp4';
  var file = folder.createFile(name.split('/').pop(), '');
  return {
    id: file.getId(), path: file.getId(), name: name,
    folder: 'Buza Media/social-videos (Drive)',
    tip: 'Upload/replace this Drive file with the video (keep the file id), then call scheduleVideo with drive_url = this id. See README.'
  };
}

/* ---------------- Meta: Facebook + Instagram ---------------- */
function bzPostMetaVideo_(videoUrl, caption) {
  var results = [];
  var on = bzEnabledPlatforms_();
  var fb = bzSocialAccount_('facebook'), ig = bzSocialAccount_('instagram');
  var token = bzSocialToken_('facebook') || bzSocialToken_('instagram');
  if (!token) return { status: 'failed', results: [{ platform: 'facebook', status: 'failed', error: 'No META_ACCESS_TOKEN Script Property.' }] };
  if (fb && on.indexOf('facebook') >= 0) {
    var j = bzHttpForm_(BZ_GRAPH + '/' + fb.account_ref + '/videos', { file_url: videoUrl, description: caption, published: 'true', access_token: token });
    results.push(j.id ? { platform: 'facebook', status: 'published', id: j.id } : { platform: 'facebook', status: 'failed', error: bzGraphErr_(j) });
  }
  var proc = null;
  if (ig && on.indexOf('instagram') >= 0) {
    var c = bzHttpForm_(BZ_GRAPH + '/' + ig.account_ref + '/media', { media_type: 'REELS', video_url: videoUrl, caption: caption, share_to_feed: 'true', access_token: token });
    if (c.id) { proc = { container: c.id, account: ig.account_ref }; results.push({ platform: 'instagram', status: 'processing', container: c.id }); }
    else results.push({ platform: 'instagram', status: 'failed', error: bzGraphErr_(c) });
  }
  var failed = results.length > 0 && results.every(function (r) { return r.status === 'failed'; });
  return { status: failed ? 'failed' : (proc ? 'processing' : 'published'), results: results, container: proc ? proc.container : '', ig_account: proc ? proc.account : '' };
}
function bzFinishInstagram_(container, accountRef) {
  var token = bzSocialToken_('instagram');
  if (!token || !container) return null;
  var s = bzHttpJsonGet_(BZ_GRAPH + '/' + container + '?fields=status_code,status&access_token=' + encodeURIComponent(token));
  if (s.status_code === 'FINISHED') {
    var p = bzHttpForm_(BZ_GRAPH + '/' + accountRef + '/media_publish', { creation_id: container, access_token: token });
    return p.id ? { platform: 'instagram', status: 'published', id: p.id } : { platform: 'instagram', status: 'failed', error: bzGraphErr_(p) };
  }
  if (s.status_code === 'ERROR' || s.status === 'ERROR') return { platform: 'instagram', status: 'failed', error: 'Instagram could not process the video.' };
  return null; // still processing
}
function bzPostMetaImage_(imageUrl, caption) {
  var results = [];
  var on = bzEnabledPlatforms_();
  var fb = bzSocialAccount_('facebook'), ig = bzSocialAccount_('instagram');
  var token = bzSocialToken_('facebook') || bzSocialToken_('instagram');
  if (!token) return { status: 'failed', results: [{ platform: 'facebook', status: 'failed', error: 'No META_ACCESS_TOKEN Script Property.' }] };
  if (fb && on.indexOf('facebook') >= 0) {
    var j = bzHttpForm_(BZ_GRAPH + '/' + fb.account_ref + '/photos', { url: imageUrl, caption: caption, access_token: token });
    results.push(j.id ? { platform: 'facebook', status: 'published', id: j.id } : { platform: 'facebook', status: 'failed', error: bzGraphErr_(j) });
  }
  if (ig && on.indexOf('instagram') >= 0) {
    var c = bzHttpForm_(BZ_GRAPH + '/' + ig.account_ref + '/media', { image_url: imageUrl, caption: caption, access_token: token });
    if (c.id) {
      var p = bzHttpForm_(BZ_GRAPH + '/' + ig.account_ref + '/media_publish', { creation_id: c.id, access_token: token });
      results.push(p.id ? { platform: 'instagram', status: 'published', id: p.id } : { platform: 'instagram', status: 'failed', error: bzGraphErr_(p) });
    } else results.push({ platform: 'instagram', status: 'failed', error: bzGraphErr_(c) });
  }
  var failed = results.length > 0 && results.every(function (r) { return r.status === 'failed'; });
  return { status: failed ? 'failed' : 'published', results: results };
}

function bzMetaStatus_(p) {
  // Safe token check (admin only): proves the token works against the Graph API
  // and that the configured Page / Instagram accounts are reachable - without posting.
  var token = bzSocialToken_('facebook') || bzSocialToken_('instagram');
  var fb = bzSocialAccount_('facebook'), ig = bzSocialAccount_('instagram');
  var out = { configured: !!token, paused: !!bzSetting_('social_auto_paused'), platforms: {} };
  if (!token) { out.error = 'No META_ACCESS_TOKEN Script Property (and no token in the social_credentials tab).'; return out; }
  if (fb && fb.account_ref) {
    var j = bzHttpJsonGet_(BZ_GRAPH + '/' + fb.account_ref + '?fields=id,name,instagram_business_account{id,username}&access_token=' + encodeURIComponent(token));
    out.platforms.facebook = j.error ? { ok: false, error: bzGraphErr_(j) } : { ok: true, id: String(j.id || fb.account_ref), name: j.name || '', instagram_business_account: (j.instagram_business_account && j.instagram_business_account.id) || '' };
  }
  if (ig && ig.account_ref) {
    var g = bzHttpJsonGet_(BZ_GRAPH + '/' + ig.account_ref + '?fields=id,username,name&access_token=' + encodeURIComponent(token));
    out.platforms.instagram = g.error ? { ok: false, error: bzGraphErr_(g) } : { ok: true, id: String(g.id || ig.account_ref), username: g.username || '', name: g.name || '' };
  }
  return out;
}

/* ---------------- YouTube ---------------- */
function bzGoogleAccessToken_() {
  var id = bzProp_('GOOGLE_CLIENT_ID'), secret = bzProp_('GOOGLE_CLIENT_SECRET'), rt = bzProp_('GOOGLE_REFRESH_TOKEN');
  if (!id || !secret || !rt) return '';
  var cell = bzFindRow_('social_credentials', 'platform', 'youtube');
  if (cell.row && cell.row.token_expires_at && String(cell.row.token_expires_at) > bzNowISO_() && cell.row.access_token) return String(cell.row.access_token);
  var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post', muteHttpExceptions: true, contentType: 'application/x-www-form-urlencoded',
    payload: 'client_id=' + encodeURIComponent(id) + '&client_secret=' + encodeURIComponent(secret) + '&refresh_token=' + encodeURIComponent(rt) + '&grant_type=refresh_token'
  });
  try {
    var j = JSON.parse(resp.getContentText());
    if (j.access_token) {
      bzUpsertRow_('social_credentials', 'platform', 'youtube', { access_token: j.access_token, token_expires_at: new Date(Date.now() + ((j.expires_in || 3600) - 120) * 1000).toISOString(), updated_at: bzNowISO_() });
      return j.access_token;
    }
  } catch (e) { /* below */ }
  return '';
}
function bzYouTubeUpload_(row, title, description) {
  var token = bzGoogleAccessToken_();
  if (!token) return { status: 'failed', error: 'YouTube not connected. Set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN (see README).' };
  var bytes = null, name = 'video.mp4';
  var fromDrive = bzDriveFileBytes_(row);
  if (fromDrive) { bytes = fromDrive.blob.getBytes(); name = fromDrive.name; }
  else {
    var url = bzVideoUrlOf_(row);
    if (!url) return { status: 'failed', error: 'No video file (drive_url/path) on this queue row.' };
    var got = bzFetchBytes_(url);
    if (!got) return { status: 'failed', error: 'Could not download the video file.' };
    bytes = got.bytes;
  }
  var isShort = /#Shorts/i.test(description || '');
  var init = UrlFetchApp.fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'post', muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token, 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(bytes.length) },
    payload: JSON.stringify({
      snippet: { title: String(title || name).slice(0, 100), description: String(description || '').slice(0, 4900), categoryId: '24' },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false }
    })
  });
  var uploadUrl = init.getHeaders()['Location'] || init.getHeaders()['location'];
  if (init.getResponseCode() < 200 || init.getResponseCode() >= 300 || !uploadUrl) return { status: 'failed', error: 'YouTube init failed: ' + init.getContentText().slice(0, 300) };
  var put = UrlFetchApp.fetch(uploadUrl, { method: 'put', muteHttpExceptions: true, contentType: 'video/mp4', payload: bytes });
  try {
    var j = JSON.parse(put.getContentText());
    if (j.id) return { status: 'published', video_id: j.id, url: 'https://www.youtube.com/watch?v=' + j.id + (isShort ? '' : '') };
  } catch (e) { /* below */ }
  return { status: 'failed', error: 'YouTube upload failed: ' + put.getContentText().slice(0, 300) };
}
function bzYoutubeApi_(p) {
  var action = p.subaction || p.mode || 'status';
  if (action === 'authUrl') {
    var id = bzProp_('GOOGLE_CLIENT_ID');
    var redirect = bzProp_('GOOGLE_OAUTH_REDIRECT') || 'https://developers.google.com/oauthplayground';
    var url = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=' + encodeURIComponent(id)
      + '&redirect_uri=' + encodeURIComponent(redirect) + '&response_type=code&access_type=offline&prompt=consent'
      + '&scope=' + encodeURIComponent('https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube');
    return { authUrl: url, tip: 'Open it, sign in with the channel account, allow access, then save the code exchange refresh token as GOOGLE_REFRESH_TOKEN. See README.' };
  }
  if (action === 'uploadNow') {
    var yt = bzFindRow_('yt_queue', 'id', p.id);
    if (!yt.row) return { error: 'yt_queue row not found' };
    var res = bzYouTubeUpload_(yt.row, yt.row.title, yt.row.description);
    bzUpdateRow_('yt_queue', 'id', yt.row.id, { status: res.status === 'published' ? 'posted' : 'failed', video_id: res.video_id || '', results: [res], updated_at: bzNowISO_() });
    return res;
  }
  var token = bzGoogleAccessToken_();
  if (!token) return { connected: false, tip: 'Set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN Script Properties.' };
  var me = bzHttpJsonGet_('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&access_token=' + encodeURIComponent(token));
  var ch = me.items && me.items[0];
  return { connected: !!ch, channel: ch ? ch.snippet.title : '', channelId: ch ? ch.id : '' };
}

/* ---------------- TikTok ---------------- */
function bzTikTokUpload_(row, title) {
  var token = bzSocialToken_('tiktok');
  if (!token) return { status: 'failed', error: 'No TikTok access token (TIKTOK_ACCESS_TOKEN Script Property).' };
  var videoUrl = bzVideoUrlOf_(row);
  if (!videoUrl) return { status: 'failed', error: 'No public video URL on this row.' };
  var resp = UrlFetchApp.fetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
    method: 'post', muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8' },
    payload: JSON.stringify({
      post_info: { title: String(title || '').slice(0, 2200), privacy_level: 'PUBLIC_TO_EVERYONE', disable_duet: false, disable_comment: false, disable_stitch: false, video_cover_timestamp_ms: 1000 },
      source_info: { source: 'PULL_FROM_URL', video_url: videoUrl }
    })
  });
  try {
    var j = JSON.parse(resp.getContentText());
    if (j.data && j.data.publish_id) return { status: 'processing', publish_id: j.data.publish_id };
    return { status: 'failed', error: JSON.stringify(j).slice(0, 400) };
  } catch (e) { return { status: 'failed', error: resp.getContentText().slice(0, 300) }; }
}
function bzTikTokApi_(p) {
  var action = p.subaction || 'status';
  if (action === 'uploadNow') {
    var res = bzTikTokUpload_(p, p.title || p.caption || '');
    if (p.video_url || p.drive_url) return res;
    return res;
  }
  var token = bzSocialToken_('tiktok');
  var acc = bzSocialAccount_('tiktok');
  return {
    connected: !!token, handle: acc ? String(acc.display_handle || '') : '',
    enabled: acc ? bzIsOn_(acc.enabled) : false,
    tip: token ? '' : 'Set TIKTOK_ACCESS_TOKEN (and TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET) Script Properties.'
  };
}

/* ---------------- queue poster (was video-queue-poster) ---------------- */
function bzFinishInstagramDue_() {
  var rows = bzReadTable_('video_queue').rows.filter(function (r) { return r.status === 'processing' && r.container; });
  var done = [];
  rows.slice(0, 10).forEach(function (r) {
    var f = bzFinishInstagram_(r.container, r.ig_account);
    if (f) {
      var results = (Array.isArray(r.results) ? r.results : []).map(function (x) { return x.platform === 'instagram' ? f : x; });
      var status = results.every(function (x) { return x.status === 'published' || x.status === 'failed'; }) ? 'posted' : r.status;
      if (results.some(function (x) { return x.status === 'failed'; }) && !results.some(function (x) { return x.status === 'published'; })) status = 'failed';
      bzUpdateRow_('video_queue', 'id', r.id, { status: status === 'posted' ? 'posted' : status, results: results, updated_at: bzNowISO_() });
      done.push({ id: r.id, status: status });
    }
  });
  return { finished: done };
}
function bzPostVideoQueueRow_(row) {
  bzUpdateRow_('video_queue', 'id', row.id, { status: 'posting', updated_at: bzNowISO_() });
  var platform = String(row.platform || 'meta');
  if (platform === 'youtube') {
    var res = bzYouTubeUpload_(row, row.yt_title || row.caption, row.caption);
    bzUpdateRow_('video_queue', 'id', row.id, { status: res.status === 'published' ? 'posted' : 'failed', results: [res], updated_at: bzNowISO_() });
    return res;
  }
  var videoUrl = bzVideoUrlOf_(row);
  if (!videoUrl) {
    var fail = { status: 'failed', results: [{ platform: 'facebook', status: 'failed', error: 'the video file is missing' }] };
    bzUpdateRow_('video_queue', 'id', row.id, { status: 'failed', results: fail.results, updated_at: bzNowISO_() });
    return fail;
  }
  var out = bzPostMetaVideo_(videoUrl, String(row.caption || '').slice(0, 2200));
  bzUpdateRow_('video_queue', 'id', row.id, { status: out.status, results: out.results, container: out.container || '', ig_account: out.ig_account || '', updated_at: bzNowISO_() });
  return out;
}
function bzVideoQueuePoster_(p) {
  if (p.action === 'run_one' || (p.subaction === 'run_one' && p.id)) {
    var one = bzFindRow_('video_queue', 'id', p.id);
    if (!one.row || one.row.status !== 'queued') return { error: 'Video not found or not queued' };
    return bzPostVideoQueueRow_(one.row);
  }
  var out = bzFinishInstagramDue_();
  var now = bzNowISO_();
  var due = bzReadTable_('video_queue').rows.filter(function (r) {
    return r.status === 'queued' && String(r.scheduled_at || '') <= now;
  }).sort(function (a, b) { return String(a.scheduled_at).localeCompare(String(b.scheduled_at)); });
  var posted = [];
  due.slice(0, 3).forEach(function (r) { posted.push({ id: r.id, result: bzPostVideoQueueRow_(r) }); });
  // YouTube queue (yt_queue tab used by youtube-schedule.js)
  var ytDue = bzReadTable_('yt_queue').rows.filter(function (r) { return r.status === 'queued' && String(r.scheduled_at || '') <= now; }).slice(0, 1);
  ytDue.forEach(function (r) {
    var res = bzYouTubeUpload_(r, r.title, r.description);
    bzUpdateRow_('yt_queue', 'id', r.id, { status: res.status === 'published' ? 'posted' : 'failed', video_id: res.video_id || '', results: [res], updated_at: bzNowISO_() });
    posted.push({ id: r.id, platform: 'youtube', result: res });
  });
  // Recover rows stuck in "posting" for over 30 minutes (same rescue as the Supabase job).
  bzReadTable_('video_queue').rows.forEach(function (r) {
    if (r.status === 'posting' && String(r.updated_at || '') < new Date(Date.now() - 30 * 60000).toISOString()) {
      bzUpdateRow_('video_queue', 'id', r.id, { status: 'failed', results: [{ platform: 'facebook', status: 'failed', error: 'Interrupted. Press Retry.' }], updated_at: bzNowISO_() });
    }
  });
  return { finishedInstagram: out.finished, posted: posted };
}

/* ---------------- social-poster / image / post-now (was social-poster etc.) ---------------- */
function bzSocialPostArticle_(p) {
  var t = bzReadTable_('articles');
  var row = bzArticleByIdOrCode_(t, p.article_id || p.id);
  if (!row) return { error: 'Article not found' };
  if (bzSetting_('social_auto_paused')) return { paused: true, note: 'social_auto_paused is on in site_settings.' };
  var caption = ((row.title || '') + '\n\n' + (bzSetting_('social_mentions') || '')).trim().slice(0, 2200);
  var site = bzSetting_('site_base_url') || 'https://255denisjackson.github.io/255djackson_buza_media.com/';
  caption += '\n\n' + String(site).replace(/\/?$/, '/') + '?a=' + (row.short_code || '');
  var out = row.image_url ? bzPostMetaImage_(String(row.image_url), caption) : { status: 'failed', results: [{ platform: 'facebook', status: 'failed', error: 'Article has no image.' }] };
  (out.results || []).forEach(function (r) {
    bzAppendRow_('social_posts', {
      id: bzNewId_(), article_id: row.id, platform: r.platform, status: r.status, caption: caption,
      image_url: row.image_url || '', image_width: row.image_width || '', image_height: row.image_height || '',
      external_post_id: r.id || '', attempts: 1, next_retry_at: '', error: r.error || '',
      posted_at: r.status === 'published' ? bzNowISO_() : '', created_at: bzNowISO_(), updated_at: bzNowISO_()
    });
  });
  bzLog_('info', 'socialPoster', row.short_code + ' -> ' + out.status);
  return out;
}
function bzSocialPostImage_(p) {
  var imageUrl = p.image_url || p.url || '';
  var caption = String(p.caption || '').slice(0, 2200);
  if (p.image_b64) {
    var bytes = Utilities.base64Decode(String(p.image_b64).replace(/^data:image\/\w+;base64,/, ''));
    var file = bzFolder_('article-images').createFile('post-' + Date.now() + '.jpg', bytes, 'image/jpeg');
    imageUrl = bzDrivePublicUrl_(file);
  }
  if (!imageUrl) return { error: 'Send image_url or image_b64.' };
  return bzPostMetaImage_(imageUrl, caption);
}
function bzSocialPostVideo_(p) {
  var sub = p.subaction || p.mode || '';
  if (p.action === 'prepare') return bzPrepareVideoUpload_(p);
  if (p.action === 'start') {
    var row = { path: p.path || '', drive_url: p.drive_url || p.id || '', caption: p.caption || '' };
    var url = bzVideoUrlOf_(row);
    if (!url) return { error: 'No video file. Upload to Drive Buza Media/social-videos, then pass drive_url.' };
    var out = bzPostMetaVideo_(url, String(p.caption || '').slice(0, 2200));
    return out;
  }
  if (p.action === 'finish') {
    var f = bzFinishInstagram_(p.container, p.account);
    return f || { status: 'processing' };
  }
  return { error: 'Use action prepare|start|finish (social-post-video).' };
}
function bzAutoPostDue_() {
  var done = [];
  var rows = bzReadTable_('auto_post_queue').rows.filter(function (r) { return r.status === 'queued' && String(r.scheduled_at || '') <= bzNowISO_(); });
  rows.slice(0, 10).forEach(function (r) {
    try {
      if (r.action === 'post_article') {
        var out = bzSocialPostArticle_({ article_id: r.article_id });
        if (out.paused) { done.push({ id: r.id, status: 'paused' }); return; }
        bzUpdateRow_('auto_post_queue', 'id', r.id, { status: out.status === 'failed' ? 'failed' : 'posted', external_id: JSON.stringify(out.results || []).slice(0, 200), error: out.status === 'failed' ? JSON.stringify(out.results || []).slice(0, 400) : '', posted_at: bzNowISO_() });
        done.push({ id: r.id, status: out.status });
      }
    } catch (e) {
      bzUpdateRow_('auto_post_queue', 'id', r.id, { status: 'failed', error: String(e && e.message || e).slice(0, 400) });
      done.push({ id: r.id, status: 'failed' });
    }
  });
  return { processed: done };
}
