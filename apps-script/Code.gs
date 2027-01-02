/**
 * Code.gs — Buza Media backend on Google Apps Script (replaces Supabase).
 *
 * Database : the "Buza Media — Database (Excel)" Google Sheet (one tab per old Supabase table).
 * Hosting  : deployed as a Web App. The browser can only do simple GET requests to Apps Script,
 *            so every action is a GET:  ?action=fetchTrending&token=XXXX&callback=fn1  (JSONP).
 *            doPost is also accepted with a JSON body {action, token, ...} for server-to-server calls.
 *
 * Admin actions need  token = ADMIN_TOKEN (Script Property). Triggers / cron calls send
 * token = CRON_SECRET. Public actions (reading published articles, views/likes, search) need no token.
 *
 * Setup steps are in apps-script/README.md. Script Properties needed:
 *   SHEET_ID (preset below), ADMIN_TOKEN, CRON_SECRET,
 *   OPENAI_API_KEY (optional, for translate/AI), META_ACCESS_TOKEN (Social.gs),
 *   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN (YouTube, Social.gs),
 *   TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET (TikTok, Social.gs), YOUTUBE_API_KEY (optional search).
 */

var SHEET_ID_FALLBACK = '1RmkKLhoLsOVyeiyo2hgVT0tjp7DjuKyTDl51dLhUQmA'; // Buza Media — Database (Excel)
var PUBLIC_ACTIONS = {
  health: 1, getArticles: 1, getArticle: 1, getCounts: 1, categories: 1, getSettings: 1,
  searchNews: 1, searchYoutube: 1, liveScores: 1, sportsScores: 1, sportsStandings: 1, sportsStats: 1, sportsBracket: 1, sportsMatch: 1, sportsHighlights: 1, sportsStreams: 1, recordView: 1, toggleLike: 1,
  savePushSubscription: 1, deletePushSubscription: 1, translateEn: 1, makeJoke: 1, share: 1,
  adminChallenge: 1, adminLogin: 1, setupAdmin: 1, adminMe: 1, adminLogout: 1
};
var MAX_NEW_PER_RUN = 80;

/* ---------------- config & secrets ---------------- */
function bzProp_(name) {
  var v = PropertiesService.getScriptProperties().getProperty(name);
  return v == null ? '' : String(v);
}
function bzSheetId_() { return bzProp_('SHEET_ID') || SHEET_ID_FALLBACK; }
function bzAdminToken_() { return bzProp_('ADMIN_TOKEN'); }
function bzIsAdminParam_(p) {
  var t = String((p && (p.token || p.session_token)) || '');
  if (!t) return false;
  if ((bzAdminToken_() && t === bzAdminToken_()) || (bzProp_('CRON_SECRET') && t === bzProp_('CRON_SECRET'))) return true;
  // Signed-in admin session from Admin.gs (hashed-password login, 7-day sessions).
  try { return typeof bzValidSessionToken_ === 'function' && !!bzValidSessionToken_(t); } catch (e) { return false; }
}

/* ---------------- sheet helpers ---------------- */
function bzSS_() { return SpreadsheetApp.openById(bzSheetId_()); }
function bzSheet_(name) {
  var sh = bzSS_().getSheetByName(name);
  if (!sh) throw new Error('Missing tab: ' + name + ' (run setupTabs_ once from the editor, see README)');
  return sh;
}
function bzHeaders_(sheet) {
  var last = Math.max(1, sheet.getLastColumn());
  var vals = sheet.getRange(1, 1, 1, last).getValues()[0];
  var h = [];
  for (var i = 0; i < vals.length; i++) { var s = String(vals[i] || '').trim(); if (s) h.push(s); }
  return h;
}
function bzCellIn_(header, v) {
  if (v == null || v === '') return (header === 'tags') ? [] : (header === 'results' ? null : '');
  if (typeof v === 'boolean') return v; // Sheets may return real booleans: String(true) is 'true', not 'TRUE'
  var s = String(v);
  if (s.toUpperCase() === 'TRUE') return true;
  if (s.toUpperCase() === 'FALSE') return false;
  if (header === 'tags' || header === 'results' || header === 'article_ids') {
    try { return JSON.parse(s); } catch (e) { return s; }
  }
  if (/^-?\d+(\.\d+)?$/.test(s) && /(_count|_id|_width|_height|_bytes|attempts|found|inserted|max_items|rank|priority|sort_order|tokens_in|tokens_out)$/.test(header)) return Number(s);
  return s;
}
function bzIsOn_(v) { return v === true || v === 1 || v === '1' || (typeof v === 'string' && /^(true|yes)$/i.test(v.trim())); }
function bzReadTable_(name) {
  var sh = bzSheet_(name);
  var headers = bzHeaders_(sh);
  var lastRow = sh.getLastRow();
  var rows = [];
  if (lastRow > 1) {
    var vals = sh.getRange(2, 1, lastRow - 1, headers.length).getValues();
    for (var i = 0; i < vals.length; i++) {
      var o = { _row: i + 2 };
      var empty = true;
      for (var j = 0; j < headers.length; j++) {
        if (vals[i][j] !== '' && vals[i][j] != null) empty = false;
        o[headers[j]] = bzCellIn_(headers[j], vals[i][j]);
      }
      if (!empty) rows.push(o);
    }
  }
  return { sheet: sh, headers: headers, rows: rows };
}
function bzRowValues_(headers, obj) {
  return headers.map(function (h) {
    var v = obj[h];
    if (v == null) return '';
    if (v === true) return 'TRUE';
    if (v === false) return 'FALSE';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  });
}
function bzAppendRow_(table, obj) {
  var t = bzReadTable_(table);
  t.sheet.appendRow(bzRowValues_(t.headers, obj));
  return obj;
}
function bzFindRow_(table, keyCol, keyVal) {
  var t = bzReadTable_(table);
  for (var i = 0; i < t.rows.length; i++) if (String(t.rows[i][keyCol]) === String(keyVal)) return { t: t, row: t.rows[i] };
  return { t: t, row: null };
}
function bzUpdateRow_(table, keyCol, keyVal, patch) {
  var f = bzFindRow_(table, keyCol, keyVal);
  if (!f.row) return null;
  var merged = {};
  var headers = f.t.headers;
  headers.forEach(function (h) { merged[h] = f.row[h]; });
  Object.keys(patch).forEach(function (k) { merged[k] = patch[k]; });
  f.t.sheet.getRange(f.row._row, 1, 1, headers.length).setValues([bzRowValues_(headers, merged)]);
  return merged;
}
function bzUpsertRow_(table, keyCol, keyVal, obj) {
  var f = bzFindRow_(table, keyCol, keyVal);
  if (f.row) {
    var merged = {};
    f.t.headers.forEach(function (h) { merged[h] = f.row[h]; });
    Object.keys(obj).forEach(function (k) { merged[k] = obj[k]; });
    f.t.sheet.getRange(f.row._row, 1, 1, f.t.headers.length).setValues([bzRowValues_(f.t.headers, merged)]);
    merged._row = f.row._row;
    return merged;
  }
  obj[keyCol] = keyVal;
  bzAppendRow_(table, obj);
  return obj;
}
function bzDeleteRow_(table, keyCol, keyVal) {
  var f = bzFindRow_(table, keyCol, keyVal);
  if (!f.row) return false;
  f.t.sheet.deleteRow(f.row._row);
  return true;
}
function bzStripInternal_(o) {
  var out = {};
  Object.keys(o).forEach(function (k) { if (k.charAt(0) !== '_') out[k] = o[k]; });
  return out;
}
function bzNewId_() { return Utilities.getUuid(); }
function bzShortCode_() { return bzNewId_().replace(/-/g, '').slice(0, 8); }
function bzNowISO_() { return new Date().toISOString(); }
function bzWithLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
function bzLog_(level, action, message) {
  try {
    bzAppendRow_('logs', { id: bzNewId_(), at: bzNowISO_(), level: level, action: action, message: String(message).slice(0, 900) });
  } catch (e) { /* logging must never break a run */ }
  if (level === 'error') Logger.log('[%s] %s', action, message);
}
function bzSetting_(key) {
  var f = bzFindRow_('site_settings', 'key', key);
  if (!f.row) return null;
  try { return JSON.parse(String(f.row.value)); } catch (e) { return f.row.value; }
}
function bzSetSetting_(key, value, isPublic) {
  return bzUpsertRow_('site_settings', 'key', key, {
    value: (typeof value === 'string' ? value : JSON.stringify(value)),
    is_public: isPublic === true ? true : false, updated_at: bzNowISO_()
  });
}
function bzCategoryName_(categoryId) {
  var t = bzReadTable_('categories');
  for (var i = 0; i < t.rows.length; i++) if (String(t.rows[i].id) === String(categoryId)) return String(t.rows[i].name || '');
  return '';
}
function bzCategoryId_(name) {
  var t = bzReadTable_('categories');
  for (var i = 0; i < t.rows.length; i++) if (String(t.rows[i].name).toLowerCase() === String(name || '').toLowerCase()) return t.rows[i].id;
  return '';
}

/* ---------------- Drive (replaces Supabase Storage buckets) ---------------- */
function bzFolder_(name) {
  var folders = DriveApp.getFoldersByName('Buza Media');
  var base = folders.hasNext() ? folders.next() : DriveApp.createFolder('Buza Media');
  var sub = base.getFoldersByName(name);
  var folder = sub.hasNext() ? sub.next() : base.createFolder(name);
  return folder;
}
function bzDrivePublicUrl_(file) {
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* ignore */ }
  return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1600';
}
/** Copy a picture URL into our Drive "article-images" folder. Same job as Supabase mirrorImage. */
function bzMirrorImage_(src) {
  try {
    var u = new URL(String(src));
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || bzIsPrivateHost_(u.hostname)) return null;
    var got = bzFetchBytes_(src);
    if (!got) return null;
    var ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }[got.contentType];
    if (!ext) return null;
    if (got.bytes.length > 15 * 1024 * 1024 || got.bytes.length < 500) return null;
    var size = bzImageSize_(got.bytes);
    var name = 'mirrored/' + Date.now() + '-' + bzSha1Hex_(src).slice(0, 8) + '.' + ext;
    var folder = bzFolder_('article-images');
    var existing = folder.getFilesByName(name);
    var file = existing.hasNext() ? existing.next() : folder.createFile(name.split('/').pop(), got.bytes, got.contentType);
    return { url: bzDrivePublicUrl_(file), width: size ? size.width : null, height: size ? size.height : null, drive_id: file.getId() };
  } catch (e) { return null; }
}
function bzBestImage_(story) {
  try {
    var u = new URL(story.link);
    if ((u.protocol === 'http:' || u.protocol === 'https:') && !bzIsPrivateHost_(u.hostname)) {
      var page = bzFetchText_(story.link);
      if (page.code >= 200 && page.code < 300) {
        // og:image, twitter:image, JSON-LD image, big <img> — try each until one downloads,
        // so today's stories keep their picture even on sites without og tags.
        var candidates = bzImageCandidates_(page.text, page.finalUrl || story.link);
        if (story.image && candidates.indexOf(story.image) < 0) candidates.push(story.image);
        for (var i = 0; i < candidates.length; i++) {
          var m = bzMirrorImage_(candidates[i]);
          if (m) return m;
        }
        if (story.image) return { url: bzUpgradeImage_(story.image), width: null, height: null }; // largest variant - never the small feed thumb
        if (candidates.length) return { url: bzUpgradeImage_(candidates[0]), width: null, height: null };
      }
    }
  } catch (e) { /* fall back to feed picture */ }
  if (!story.image) return null;
  return bzMirrorImage_(bzUpgradeImage_(story.image)) || bzMirrorImage_(story.image) || { url: bzUpgradeImage_(story.image), width: null, height: null };
}

/* ---------------- articles ---------------- */
function bzArticleByIdOrCode_(t, key) {
  for (var i = 0; i < t.rows.length; i++) {
    if (String(t.rows[i].id) === String(key) || String(t.rows[i].short_code) === String(key)) return t.rows[i];
  }
  return null;
}
function bzGetCounts_(p) {
  // Lightweight live view/like totals for the website (no bodies - keeps page loads fast).
  var rows = bzReadTable_('articles').rows;
  if (p.status === 'all') { /* keep every status */ }
  else if (p.status) rows = rows.filter(function (r) { return String(r.status) === String(p.status); });
  else rows = rows.filter(function (r) { return r.status === 'published'; });
  return { counts: rows.map(function (r) { return { id: r.id, short_code: r.short_code, view_count: Number(r.view_count) || 0, like_count: Number(r.like_count) || 0 }; }) };
}

function bzGetArticles_(p) {
  var t = bzReadTable_('articles');
  var rows = t.rows.map(bzStripInternal_);
  if (p.id) rows = rows.filter(function (r) { return String(r.id) === String(p.id); });
  if (p.short_code) rows = rows.filter(function (r) { return String(r.short_code) === String(p.short_code); });
  if (p.status && p.status !== 'all') rows = rows.filter(function (r) { return String(r.status) === String(p.status); });
  else if (p.status === 'all') { /* admin list: keep every status */ }
  else if (!p.status && !p.id && !p.short_code) rows = rows.filter(function (r) { return r.status === 'published'; });
  if (p.category) rows = rows.filter(function (r) { return String(r.category) === String(p.category) || String(r.category_id) === String(p.category); });
  if (p.q) {
    var q = String(p.q).toLowerCase();
    rows = rows.filter(function (r) { return (String(r.title || '') + ' ' + String(r.body || '')).toLowerCase().indexOf(q) >= 0; });
  }
  rows.sort(function (a, b) { return String(b.published_at || b.created_at || '').localeCompare(String(a.published_at || a.created_at || '')); });
  var limit = Math.min(500, Math.max(1, parseInt(p.limit || '100', 10) || 100));
  var offset = Math.max(0, parseInt(p.offset || '0', 10) || 0);
  return { articles: rows.slice(offset, offset + limit), total: rows.length };
}
function bzCreateArticle_(obj) {
  var now = bzNowISO_();
  var row = {
    id: obj.id || bzNewId_(), short_code: obj.short_code || bzShortCode_(), slug: obj.slug || '',
    title: obj.title || '', subtitle: obj.subtitle || '', body: obj.body || '',
    category: obj.category || bzCategoryName_(obj.category_id), category_id: obj.category_id || bzCategoryId_(obj.category) || 1,
    author: obj.author || 'Buza Media', tags: obj.tags || [], status: obj.status || 'published',
    is_breaking: obj.is_breaking === true, is_featured: obj.is_featured === true,
    orientation: obj.orientation || 'landscape', language: obj.language || 'sw',
    title_en: obj.title_en || '', subtitle_en: obj.subtitle_en || '', body_en: obj.body_en || '',
    image_url: obj.image_url || '', image_width: obj.image_width || '', image_height: obj.image_height || '',
    video_url: obj.video_url || '', source_id: obj.source_id || '', source_name: obj.source_name || '',
    source_url: obj.source_url || '', source_title: obj.source_title || '', source_caption: obj.source_caption || '',
    ai_generated: obj.ai_generated === true, dedupe_key: obj.dedupe_key || (obj.source_url ? bzSha1Hex_(bzNormalizeLink_(obj.source_url)).slice(0, 32) : ''),
    view_count: obj.view_count || 0, like_count: obj.like_count || 0,
    published_at: obj.published_at || now, created_at: obj.created_at || now, updated_at: now, notified_at: obj.notified_at || ''
  };
  return bzWithLock_(function () { return bzAppendRow_('articles', row); });
}
function bzPatchArticle_(key, patch) {
  var t = bzReadTable_('articles');
  var row = bzArticleByIdOrCode_(t, key);
  if (!row) return null;
  patch.updated_at = bzNowISO_();
  return bzWithLock_(function () { return bzUpdateRow_('articles', 'id', row.id, patch); });
}

/* ---------------- fetch-trending (auto-research + auto-post stories) ---------------- */
function bzAcquireJobLock_(name, seconds) {
  var until = new Date(Date.now() + seconds * 1000).toISOString();
  var f = bzFindRow_('job_locks', 'name', name);
  if (f.row && f.row.locked_until && String(f.row.locked_until) > bzNowISO_()) return false;
  bzUpsertRow_('job_locks', 'name', name, { locked_until: until });
  return true;
}
function bzReleaseJobLock_(name) { bzUpsertRow_('job_locks', 'name', name, { locked_until: bzNowISO_() }); }

function bzEnqueueAutoPost_(articleId, platform) {
  try {
    if (bzSetting_('social_auto_paused')) return false;
    var art = bzArticleByIdOrCode_(bzReadTable_('articles'), articleId);
    if (!art || !String(art.image_url || '').trim()) { bzLog_('info', 'autoPost', 'not queued (no picture): ' + articleId); return false; }
    bzAppendRow_('auto_post_queue', { id: bzNewId_(), article_id: articleId, platform: platform || 'facebook,instagram', action: 'post_article', status: 'queued', external_id: '', error: '', scheduled_at: bzNowISO_(), posted_at: '', created_at: bzNowISO_() });
    return true;
  } catch (e) { return false; }
}

function bzFetchTrending_(opts) {
  opts = opts || {};
  if (!bzAcquireJobLock_('fetch-trending', 200)) return { found: 0, inserted: 0, errors: 0, skipped: 'already running' };
  var started = Date.now();
  var deadline = started + 4 * 60 * 1000; // Apps Script runs max ~6 minutes
  var runId = bzNewId_();
  bzAppendRow_('trending_runs', { id: runId, started_at: bzNowISO_(), finished_at: '', status: 'running', found: 0, inserted: 0, error: '' });
  var found = 0, inserted = 0, errors = 0, skippedNoImage = 0, errMsgs = [], newArticles = [];
  try {
    var sources = bzReadTable_('news_sources').rows.filter(function (s) { return bzIsOn_(s.enabled) && !/google\.com\/rss|bing\.com\/news/i.test(String(s.feed_url || '')); }); // Google News / Bing search feeds are never article sources
    if (!sources.length) { errMsgs.push('no enabled news sources (check news_sources.enabled)'); bzLog_('error', 'fetchTrending', 'no enabled news sources - 0 feeds fetched'); }
    // Today only (Tanzania time, UTC+3) — same rule as the Supabase function.
    var eat = new Date(Date.now() + 3 * 3600e3);
    var cutoff = Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth(), eat.getUTCDate()) - 3 * 3600e3;
    var seen = {};
    bzReadTable_('articles').rows.forEach(function (r) { if (r.dedupe_key) seen[String(r.dedupe_key)] = 1; });
    for (var si = 0; si < sources.length; si++) {
      if (Date.now() > deadline || inserted >= MAX_NEW_PER_RUN) break;
      var src = sources[si];
      try {
        var feed = bzFetchText_(String(src.feed_url));
        if (feed.code < 200 || feed.code >= 300) throw new Error(src.name + ': feed said ' + feed.code);
        var stories = bzParseFeed_(feed.text).filter(function (s) {
          var tms = Date.parse(s.published);
          return !isNaN(tms) && tms >= cutoff;
        }).slice(0, Math.max((parseInt(src.max_items, 10) || 3) * 4, 8));
        found += stories.length;
        for (var i = 0; i < stories.length && inserted < MAX_NEW_PER_RUN; i++) {
          if (Date.now() > deadline) break;
          var s = stories[i];
          var key = bzSha1Hex_(bzNormalizeLink_(s.link)).slice(0, 32);
          if (seen[key]) continue;
          seen[key] = 1;
          var name = s.source || src.name;
          var snippet = (s.text || s.title).slice(0, 1500);
          var img = opts.skipImages ? null : bzBestImage_(s);
          if (!opts.skipImages && (!img || !img.url)) { skippedNoImage++; continue; } // never post a story without a picture
          var w = img ? img.width : null, h = img ? img.height : null;
          var pub = Date.parse(s.published);
          var created = bzCreateArticle_({
            title: s.title.slice(0, 300), subtitle: snippet.slice(0, 300),
            body: snippet + '\n\nChanzo: ' + name + ' — ' + s.link,
            category_id: src.category_id, category: bzCategoryName_(src.category_id),
            author: 'Buza Media', status: 'published',
            image_url: img ? bzUpgradeImage_(img.url) : '', image_width: w || '', image_height: h || '',
            orientation: (w && h && h > w * 1.1) ? 'portrait' : 'landscape',
            source_id: src.id, source_name: name, source_url: s.link, source_title: s.title,
            language: src.language || 'en', dedupe_key: key, ai_generated: false,
            published_at: new Date(isNaN(pub) || pub > Date.now() ? Date.now() : pub).toISOString()
          });
          inserted++;
          bzEnqueueAutoPost_(created.id || created.short_code);
          newArticles.push({ short_code: created.short_code, title: created.title, image_url: created.image_url || '', source_name: created.source_name || name, published_at: created.published_at });
        }
        bzUpdateRow_('news_sources', 'id', src.id, { last_fetched_at: bzNowISO_() });
      } catch (e) { errors++; errMsgs.push(String(e && e.message || e).slice(0, 200)); }
    }
  } catch (e) { errors++; errMsgs.push(String(e && e.message || e).slice(0, 200)); }
  var status = errors === 0 ? 'success' : (inserted > 0 ? 'partial' : 'failed');
  bzUpdateRow_('trending_runs', 'id', runId, { finished_at: bzNowISO_(), status: status, found: found, inserted: inserted, error: errMsgs.slice(0, 5).join(' | ') });
  bzReleaseJobLock_('fetch-trending');
  bzLog_(errors ? 'warn' : 'info', 'fetchTrending', 'found=' + found + ' inserted=' + inserted + ' errors=' + errors + ' no_picture_skipped=' + skippedNoImage);
  return { found: found, inserted: inserted, errors: errors, skipped_no_image: skippedNoImage, status: status, with_pictures: newArticles.filter(function (a) { return !!a.image_url; }).length, articles: newArticles };
}

/* ---------------- search news / YouTube ---------------- */
function bzSearchNews_(q) {
  // Search ONLY the configured direct news sources (news_sources RSS feeds).
  // Google News / Bing search feeds are never used as article sources.
  var query = String(q || '').trim();
  if (!query) return { results: [] };
  var terms = query.toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length > 1; });
  if (!terms.length) terms = [query.toLowerCase()];
  var out = [], seen = {};
  var deadline = Date.now() + 100000; // stay well inside the ~6 minute limit
  function add(list, sourceName) {
    (list || []).forEach(function (s) {
      if (!s || !s.link || !s.title || out.length >= 30) return;
      var hay = (s.title + ' ' + (s.text || '')).toLowerCase();
      for (var ti = 0; ti < terms.length; ti++) if (hay.indexOf(terms[ti]) < 0) return;
      var k = bzNormalizeLink_(s.link);
      if (seen[k]) return; seen[k] = 1;
      var bi = null;
      try { bi = bzBestImage_(s); } catch (e) { /* use the feed picture if any */ }
      out.push({ title: s.title, url: bzUnwrapLink_(s.link), source: sourceName || s.source || '', date: s.published || '', snippet: bzStripHtml_(s.text || '').slice(0, 400), image: (bi && bi.url) || s.image || '' });
    });
  }
  var sources = bzReadTable_('news_sources').rows.filter(function (s) {
    return bzIsOn_(s.enabled) && !/google\.com\/rss|bing\.com\/news/i.test(String(s.feed_url || ''));
  });
  for (var si = 0; si < sources.length && out.length < 30 && Date.now() < deadline; si++) {
    try {
      var feed = bzFetchText_(String(sources[si].feed_url));
      if (feed.code >= 200 && feed.code < 300) add(bzParseFeed_(feed.text), sources[si].name);
    } catch (e) { /* try next source */ }
  }
  out.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
  if (!out.length) {
    // DuckDuckGo lite HTML fallback (direct publisher links only)
    var browserUA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36' };
    try {
      var enc = encodeURIComponent(query);
      var html = bzFetchText_('https://lite.duckduckgo.com/lite/?q=' + enc, 20000, browserUA);
      if (html.code >= 200 && html.code < 300) {
        var snips = [], sre = /result-snippet["'][^>]*>([\s\S]*?)<\/td>/gi, sm;
        while ((sm = sre.exec(html.text)) !== null) snips.push(bzStripHtml_(sm[1]));
        var are = /<a\s[^>]*>([\s\S]*?)<\/a>/gi, am, idx = 0;
        while ((am = are.exec(html.text)) !== null && out.length < 30) {
          if (!/result-link/.test(am[0])) continue;
          var hm = am[0].match(/href=["']([^"']+)["']/i);
          if (!hm) continue;
          var href = bzDecodeEntities_(hm[1]), url2 = href;
          var um = href.match(/[?&]uddg=([^&]+)/);
          if (um) { try { url2 = decodeURIComponent(um[1]); } catch (e2) { url2 = href; } }
          if (url2.indexOf('//') === 0) url2 = 'https:' + url2;
          add([{ title: bzStripHtml_(am[1]), link: url2, text: snips[idx] || '', source: '', published: '', image: '' }]);
          idx++;
        }
      }
    } catch (e) { /* no fallback left */ }
  }
  if (!out.length) return { results: [], error: 'No matching stories in the configured news sources right now. Try other words, or paste an article URL to download it directly.' };
  return { results: out.slice(0, 30) };
}

function bzSearchYoutube_(q) {
  var key = bzProp_('YOUTUBE_API_KEY') || bzProp_('GOOGLE_API_KEY');
  var query = encodeURIComponent(String(q || ''));
  if (key) {
    var resp = UrlFetchApp.fetch('https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=20&q=' + query + '&key=' + key, { muteHttpExceptions: true });
    if (resp.getResponseCode() === 200) {
      var j = JSON.parse(resp.getContentText());
      return { results: (j.items || []).map(function (v) {
        return { title: v.snippet.title, url: 'https://www.youtube.com/watch?v=' + v.id.videoId, videoId: v.id.videoId, channel: v.snippet.channelTitle, image: (v.snippet.thumbnails && v.snippet.thumbnails.high || {}).url || '' };
      }) };
    }
  }
  // No key: fall back to the public search RSS of YouTube.
  try {
    var feed = bzFetchText_('https://www.youtube.com/feeds/videos.xml?search_query=' + query);
    return { results: bzParseFeed_(feed.text).slice(0, 20).map(function (s) { return { title: s.title, url: s.link, date: s.published, image: s.image }; }) };
  } catch (e) { return { results: [], error: 'Set YOUTUBE_API_KEY Script Property for full YouTube search.' }; }
}

/* ---------------- download articles (any URL / feed / queue) ---------------- */
function bzDownloadArticle_(url, opts) {
  opts = opts || {};
  var target = bzUnwrapLink_(String(url || ''));
  if (!/^https?:\/\//i.test(target)) throw new Error('Give a full article URL, e.g. https://…');
  var key = bzSha1Hex_(bzNormalizeLink_(target)).slice(0, 32);
  var existing = bzFindRow_('articles', 'dedupe_key', key);
  if (existing.row) return { skipped: 'already downloaded', article: bzStripInternal_(existing.row) };
  var page = bzFetchText_(target);
  if (page.code < 200 || page.code >= 300) throw new Error('Page said HTTP ' + page.code);
  var ex = bzExtractArticle_(page.text, page.finalUrl || target);
  if (!ex.title) throw new Error('Could not read a title from that page.');
  var img = null;
  if (!opts.skipImages) {
    // High quality: try up to 6 picture candidates (largest-size variants first)
    // and keep the widest one that downloads; stop early once we have >=1024w.
    var cands = (ex.images && ex.images.length) ? ex.images : (ex.image ? [ex.image] : []);
    var bestW = -1;
    for (var ci = 0; ci < cands.length && ci < 6; ci++) {
      var m = bzMirrorImage_(cands[ci]);
      if (!m) continue;
      var w = m.width || 0;
      if (w > bestW) { bestW = w; img = m; }
      if (w >= 1024) break;
    }
    if (!img && ex.image) img = { url: bzUpgradeImage_(ex.image), width: null, height: null };
  }
  var host = '';
  try { host = new URL(target).hostname.replace(/^www\./, ''); } catch (e) { /* ignore */ }
  var finalImage = img ? img.url : (ex.image ? bzUpgradeImage_(ex.image) : '');
  var finalStatus = opts.status || 'published';
  if (!opts.skipImages && !finalImage && finalStatus === 'published') finalStatus = 'draft'; // no picture -> never posted live
  var row = bzCreateArticle_({
    title: ex.title.slice(0, 300), subtitle: (ex.subtitle || '').slice(0, 300),
    body: (ex.body || '').slice(0, 45000) + '\n\nChanzo: ' + host + ' — ' + target,
    category_id: opts.category_id || bzCategoryId_(opts.category) || 1,
    category: opts.category || bzCategoryName_(opts.category_id || bzCategoryId_(opts.category) || 1),
    author: opts.author || 'Buza Media', status: finalStatus, language: opts.language || 'sw',
    image_url: finalImage, image_width: img && img.width ? img.width : '',
    image_height: img && img.height ? img.height : '',
    source_name: opts.source_name || host, source_url: target, source_title: ex.title,
    dedupe_key: key, published_at: ex.published && !isNaN(Date.parse(ex.published)) ? new Date(Date.parse(ex.published)).toISOString() : bzNowISO_()
  });
  bzLog_('info', 'downloadArticle', target + ' -> ' + row.short_code);
  if (opts.auto_post) bzEnqueueAutoPost_(row.id, opts.platform); // gated: paused-safe + picture required
  return { article: row };
}
function bzProcessDownloadQueue_() {
  var t = bzReadTable_('download_queue');
  var done = 0, failed = 0;
  for (var i = 0; i < t.rows.length; i++) {
    var r = t.rows[i];
    if (r.status !== 'queued') continue;
    try {
      var res = bzDownloadArticle_(r.url, { category_id: r.category_id, status: 'published', auto_post: !bzSetting_('social_auto_paused') });
      bzUpdateRow_('download_queue', 'id', r.id, { status: 'done', article_id: res.article ? res.article.id : '', updated_at: bzNowISO_(), error: res.skipped || '' });
      done++;
    } catch (e) {
      bzUpdateRow_('download_queue', 'id', r.id, { status: 'failed', error: String(e && e.message || e).slice(0, 300), updated_at: bzNowISO_() });
      failed++;
    }
    if (done + failed >= 10) break; // stay inside the time limit; next run continues
  }
  return { done: done, failed: failed };
}
/** Auto-research: search the trending queries, queue anything new, download it. */
function bzAutoResearchTrending_(opts) {
  opts = opts || {};
  var queries = bzSetting_('trending_queries');
  if (!Array.isArray(queries) || !queries.length) queries = ['Tanzania habari', 'Simba SC', 'Yanga SC', 'Taifa Stars', 'Diamond Platnumz', 'NBC Premier League Tanzania', 'Bongo Fleva', 'Habari za leo Tanzania'];
  var seen = {};
  bzReadTable_('articles').rows.forEach(function (r) { if (r.dedupe_key) seen[String(r.dedupe_key)] = 1; });
  var queued = 0;
  for (var i = 0; i < queries.length && queued < 30; i++) {
    var res = bzSearchNews_(queries[i]);
    for (var j = 0; j < res.results.length && queued < 30; j++) {
      var s = res.results[j];
      var key = bzSha1Hex_(bzNormalizeLink_(s.url)).slice(0, 32);
      if (seen[key]) continue;
      seen[key] = 1;
      bzAppendRow_('download_queue', { id: bzNewId_(), url: s.url, title: s.title, category_id: '', status: 'queued', article_id: '', error: '', created_at: bzNowISO_(), updated_at: bzNowISO_() });
      queued++;
    }
  }
  var processed = opts.download === false ? { done: 0, failed: 0 } : bzProcessDownloadQueue_();
  bzLog_('info', 'autoResearchTrending', 'queries=' + queries.length + ' queued=' + queued + ' downloaded=' + processed.done);
  return { queries: queries, queued: queued, downloaded: processed.done, failed: processed.failed };
}

/* ---------------- translate / joke / share / live scores / push ---------------- */
function bzTranslateEn_(texts) {
  var list = Array.isArray(texts) ? texts : [String(texts || '')];
  var key = bzProp_('OPENAI_API_KEY') || bzProp_('AI_API_KEY');
  if (key) {
    var resp = UrlFetchApp.fetch('https://api.openai.com/v1/chat/completions', {
      method: 'post', muteHttpExceptions: true, contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + key },
      payload: JSON.stringify({
        model: bzProp_('TEXT_MODEL') || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: 'You translate Swahili news text to English. Reply with a JSON array of strings, same length and order as the input array. No commentary.' },
          { role: 'user', content: JSON.stringify(list) }
        ]
      })
    });
    if (resp.getResponseCode() === 200) {
      var j = JSON.parse(resp.getContentText());
      var content = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || '[]';
      try { var arr = JSON.parse(content); if (Array.isArray(arr)) return { translated: arr }; } catch (e) { /* fall through */ }
    }
  }
  // Free fallback: MyMemory (chunked, ~500 chars per call).
  var out = [];
  list.forEach(function (txt) {
    var s = String(txt || '');
    var parts = [];
    for (var i = 0; i < s.length; i += 450) parts.push(s.slice(i, i + 450));
    var joined = '';
    parts.forEach(function (chunk) {
      try {
        var r = UrlFetchApp.fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(chunk) + '&langpair=sw|en', { muteHttpExceptions: true });
        var jj = JSON.parse(r.getContentText());
        joined += (jj.responseData && jj.responseData.translatedString || chunk) + (chunk.length === 450 ? ' ' : '');
      } catch (e) { joined += chunk; }
    });
    out.push(joined.trim());
  });
  return { translated: out };
}
var BZ_JOKES = [
  'Mwalimu: "Mtoto, nyumba yetu ina vyumba vingapi?" Mtoto: "Kulingana na mwenye nyumba, ni moja tu!"',
  'Simba na Yanga zikikutana, hata majaji wa Ligi Kuu huvaa miwani ya jua — mipira inaangaza mno uwanjani!',
  'Mtu aliulizwa kwa nini anabeba simu mbili. Akajibu: "Moja ya WhatsApp, nyingine ya kulipia kodi ya mtandaoni!"',
  'Daktari: "Unahitaji kupumzika." Mgonjwa: "Sawa daktari, naomba ruhusa ya wiki tatu — kwenda kutazama mechi!"',
  'Kijana alimuuliza mpenzi wake: "Unajua kwa nini tunafanana na nyota?" Akajibu: "Kwa sababu…?" — "Kwa sababu umeanguka kutoka mbinguni moyoni mwangu!"'
];
function bzMakeJoke_() { return { joke: BZ_JOKES[Math.floor(Math.random() * BZ_JOKES.length)] }; }
function bzShare_(article) {
  var code = article.short_code || '';
  var url = 'https://buzamedia.com/?a=' + code;
  var text = (article.title || '') + ' — Buza Media';
  return {
    url: url, text: text,
    links: {
      facebook: 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url),
      twitter: 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(url),
      whatsapp: 'https://wa.me/?text=' + encodeURIComponent(text + ' ' + url),
      telegram: 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text)
    }
  };
}
function bzLiveScores_() { return bzSportsScores_({}); } // legacy alias (was TheSportsDB)

/* ---------------- sports centre (ESPN public data, no key needed) ----------------
   The website sports section used to call Supabase edge functions
   (live-scores/live-stats/live-match/live-highlights) which no longer exist.
   These actions return exactly the shapes the sports UI expects.            */
var BZ_SPORTS_LEAGUES_ = {
  'eng.1': 'Premier League', 'esp.1': 'LaLiga', 'ger.1': 'Bundesliga', 'fra.1': 'Ligue 1', 'ita.1': 'Serie A',
  'uefa.champions': 'Champions League', 'uefa.europa': 'Europa League',
  'caf.champions': 'CAF CL', 'caf.confed': 'CAF Confed',
  'eng.league_cup': 'Carabao Cup', 'eng.fa': 'FA Cup',
  'eng.2': 'Championship', 'eng.3': 'League One', 'eng.4': 'League Two',
  'sco.1': 'Scottish Premiership', 'esp.2': 'LaLiga 2', 'cyp.1': 'Cyprus League',
  'uefa.nations': 'Nations League', 'caf.nations_qual': 'AFCON Qualifiers', 'fifa.friendly': 'Friendlies'
};
function bzSpCacheGet_(k) { try { return CacheService.getScriptCache().get(k); } catch (e) { return null; } }
function bzSpCacheSet_(k, v, ttl) { try { CacheService.getScriptCache().put(k, v, ttl); } catch (e) { /* ignore */ } }
function bzTodayYmd_() { var e = new Date(Date.now() + 3 * 3600e3); return '' + e.getUTCFullYear() + ('0' + (e.getUTCMonth() + 1)).slice(-2) + ('0' + e.getUTCDate()).slice(-2); }
function bzEspnGet_(url) {
  try {
    var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36' } });
    if (r.getResponseCode() < 200 || r.getResponseCode() >= 300) return null;
    return JSON.parse(r.getContentText());
  } catch (e) { return null; }
}
function bzSportsMapEvent_(ev, slug, lname) {
  var comp = (ev.competitions || [])[0] || {};
  var home = null, away = null;
  (comp.competitors || []).forEach(function (c) { if (c.homeAway === 'home') home = c; else if (c.homeAway === 'away') away = c; });
  if (!home) home = (comp.competitors || [])[0] || {};
  if (!away) away = (comp.competitors || [])[1] || {};
  function tm(c) {
    var tt = c.team || {};
    return { name: tt.displayName || tt.name || tt.shortDisplayName || '?', full: tt.name || tt.displayName || '',
      abbr: tt.abbreviation || '', logo: tt.logo || '', id: String(tt.id || c.id || ''),
      score: (c.score == null || c.score === '' || c.score === 'null') ? null : (parseInt(c.score, 10) || 0), winner: !!c.winner,
      pens: (c.shootoutScore == null ? null : (parseInt(c.shootoutScore, 10) || 0)) };
  }
  var st = (comp.status && comp.status.type) || (ev.status && ev.status.type) || {};
  var homeId = String((home.team || {}).id || home.id || '');
  var goals = [];
  (comp.details || []).forEach(function (dl) {
    if (!dl.scoringPlay) return;
    var txt = String((dl.type && dl.type.text) || '');
    if (!/goal|penal/i.test(txt)) return;
    var ath = (dl.athletesInvolved || [])[0] || {};
    goals.push({ team: String((dl.team || {}).id) === homeId ? 'home' : 'away',
      player: ath.displayName || ath.shortName || 'Goal', min: (dl.clock && dl.clock.displayValue) || '',
      og: !!dl.ownGoal, pen: !!dl.penaltyKick });
  });
  return { id: String(ev.id), league: slug, leagueName: lname || slug,
    state: st.state || 'pre', date: ev.date || comp.date || '',
    home: tm(home), away: tm(away),
    detail: st.detail || '', clock: (comp.status && comp.status.displayClock) || st.shortDetail || '',
    venue: (comp.venue && comp.venue.fullName) || '', goals: goals };
}
function bzSportsScores_(p) {
  p = p || {};
  var date = String(p.date || '').replace(/[^0-9]/g, '');
  if (date.length !== 8) date = bzTodayYmd_();
  var slugs = p.league ? [String(p.league)] : Object.keys(BZ_SPORTS_LEAGUES_);
  var out = [];
  slugs.forEach(function (slug) {
    var ck = 'spSc_' + slug + '_' + date;
    var hit = bzSpCacheGet_(ck);
    if (hit) { try { out = out.concat(JSON.parse(hit)); return; } catch (e) { hit = null; } }
    var j = bzEspnGet_('https://site.api.espn.com/apis/site/v2/sports/soccer/' + slug + '/scoreboard?dates=' + date);
    var ms = [];
    if (j && j.events) j.events.forEach(function (ev) { ms.push(bzSportsMapEvent_(ev, slug, BZ_SPORTS_LEAGUES_[slug])); });
    if (ms.length) bzSpCacheSet_(ck, JSON.stringify(ms), 45); // live polls every 30s share one fetch
    out = out.concat(ms);
  });
  out.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
  return { matches: out, updated: bzNowISO_() };
}
function bzSportsStandings_(p) {
  var slug = String((p && p.league) || 'eng.1');
  var ck = 'spSt_' + slug;
  var hit = bzSpCacheGet_(ck);
  if (hit) { try { return JSON.parse(hit); } catch (e) { hit = null; } }
  var now = new Date(Date.now() + 3 * 3600e3);
  var season = now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  var root = bzEspnGet_('https://site.web.api.espn.com/apis/v2/sports/soccer/' + slug + '/standings?season=' + season)
    || bzEspnGet_('https://site.api.espn.com/apis/site/v2/sports/soccer/' + slug + '/standings?season=' + season);
  var rows = [];
  function entriesOf(node) { if (!node) return null; if (node.standings && node.standings.entries) return node.standings.entries; if (node.entries) return node.entries; return null; }
  var groups = [];
  if (root && root.children) root.children.forEach(function (ch) { var e = entriesOf(ch); if (e) groups.push({ name: ch.name || ch.abbreviation || '', entries: e }); });
  if (!groups.length) { var e0 = entriesOf(root); if (e0) groups.push({ name: (root && root.name) || '', entries: e0 }); }
  groups.forEach(function (g) {
    g.entries.forEach(function (en) {
      var s = {};
      (en.stats || []).forEach(function (x) { s[x.name] = (typeof x.value === 'number') ? x.value : (parseFloat(x.displayValue != null ? x.displayValue : x.value) || 0); });
      var tt = en.team || {};
      rows.push({ rank: Math.round(s.rank || 0), group: g.name,
        team: tt.displayName || tt.name || '?', logo: (tt.logos && tt.logos[0] && tt.logos[0].href) || tt.logo || '',
        p: Math.round(s.gamesPlayed || 0), w: Math.round(s.wins || 0), d: Math.round(s.ties || 0), l: Math.round(s.losses || 0),
        gf: Math.round(s.pointsFor || 0), ga: Math.round(s.pointsAgainst || 0), gd: Math.round(s.pointDifferential || 0), pts: Math.round(s.points || 0) });
    });
  });
  rows.sort(function (a, b) { return String(a.group).localeCompare(String(b.group)) || (a.rank - b.rank); });
  rows.forEach(function (r, idx) { if (!r.rank) r.rank = idx + 1; });
  var res = { name: (root && root.name) || BZ_SPORTS_LEAGUES_[slug] || slug, rows: rows };
  if (rows.length) bzSpCacheSet_(ck, JSON.stringify(res), 600);
  return res;
}
function bzSportsStats_(p) {
  // Top scorers / assists / cards computed from ESPN scoreboard details.
  // Scans backwards day-by-day from today (max 45 days / 160 matches, cached 30 min).
  var slug = String((p && p.league) || 'eng.1');
  var ck = 'spStats_' + slug;
  var hit = bzSpCacheGet_(ck);
  if (hit) { try { return JSON.parse(hit); } catch (e) { hit = null; } }
  var res = { goals: [], assists: [], yellow: [], red: [] };
  var T = {}, G = {}, A = {}, Y = {}, R = {};
  function bump(map, name, tid) { var k = name + '|' + tid; if (!map[k]) map[k] = { name: name, tid: tid, value: 0 }; map[k].value++; }
  var deadline = Date.now() + 180000, collected = 0, dayMs = 86400000;
  var todayMs = Date.parse(bzTodayYmd_().replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3T12:00:00Z'));
  if (isNaN(todayMs)) todayMs = Date.now();
  for (var back = 0; back < 45 && Date.now() < deadline && collected < 160; back++) {
    var ds = new Date(todayMs - back * dayMs).toISOString().slice(0, 10).replace(/-/g, '');
    var j = bzEspnGet_('https://site.api.espn.com/apis/site/v2/sports/soccer/' + slug + '/scoreboard?dates=' + ds);
    if (!j || !j.events || !j.events.length) continue;
    collected += j.events.length;
    j.events.forEach(function (ev) {
      var comp = (ev.competitions || [])[0] || {};
      (comp.competitors || []).forEach(function (c) { if (c.team && c.team.id) T[String(c.team.id)] = { name: c.team.displayName || c.team.name || '', logo: c.team.logo || '' }; });
      (comp.details || []).forEach(function (dt) {
        var ath = (dt.athletesInvolved || [])[0] || {};
        if (!ath.displayName) return;
        var tid = String((dt.team || {}).id || '');
        var txt = String((dt.type && dt.type.text) || '');
        if (dt.scoringPlay && /goal|penal/i.test(txt) && !dt.ownGoal) {
          bump(G, ath.displayName, tid);
          var a2 = (dt.athletesInvolved || [])[1];
          if (a2 && a2.displayName) bump(A, a2.displayName, tid);
        }
        if (dt.yellowCard) bump(Y, ath.displayName, tid);
        if (dt.redCard) bump(R, ath.displayName, tid);
      });
    });
  }
  function top(map) {
    return Object.keys(map).map(function (k) { var v = map[k]; var t = T[v.tid] || { name: '', logo: '' }; return { name: v.name, team: t.name, logo: t.logo, value: v.value }; })
      .sort(function (a, b) { return b.value - a.value; }).slice(0, 20);
  }
  res = { goals: top(G), assists: top(A), yellow: top(Y), red: top(R) };
  if (res.goals.length) bzSpCacheSet_(ck, JSON.stringify(res), 1800);
  return res;
}
function bzSportsBracket_(p) {
  // FA Cup / Carabao Cup road-to-the-final. Fetches the season so far in 14-day
  // scoreboard ranges and files each match into its round (ESPN altGameNote /
  // season type label, with the calendar windows as fallback).
  var slug = String((p && p.league) || 'eng.fa');
  var ck = 'spBk_' + slug;
  var hit = bzSpCacheGet_(ck);
  if (hit) { try { return JSON.parse(hit); } catch (e) { hit = null; } }
  var probe = bzEspnGet_('https://site.api.espn.com/apis/site/v2/sports/soccer/' + slug + '/scoreboard?dates=' + bzTodayYmd_());
  if (!probe) return { rounds: [], currentKey: '' };
  var lg = (probe.leagues || [])[0] || {};
  var entries = [];
  (lg.calendar || []).forEach(function (c) {
    if (c && c.entries) c.entries.forEach(function (e) { entries.push(e); });
    else if (c && (c.label || c.value)) entries.push(c);
  });
  var EXPECTED = { 'First Round': 40, 'Second Round': 20, 'Third Round': 32, 'Fourth Round': 16, 'Fifth Round': 8, 'Quarterfinals': 4, 'Quarterfinal': 4, 'Semifinals': 2, 'Final': 1, 'Finals': 2, 'First Preliminary Round': 16, 'Second Preliminary Round': 16, 'Group': 48, 'Round of 16': 8, 'Playoff Round': 8 };
  var rounds = entries.map(function (en, i) {
    return { key: String(en.value != null ? en.value : (i + 1)), label: en.label || '', detail: en.detail || '', expected: EXPECTED[en.label] || 0, matches: [], _s: String(en.startDate || '').slice(0, 10), _e: String(en.endDate || '').slice(0, 10) };
  });
  function roundOf(ev) {
    var comp = (ev.competitions || [])[0] || {};
    var note = String(comp.altGameNote || '');
    var label = note.indexOf(',') >= 0 ? note.split(',').pop().trim() : '';
    if (!label && ev.season && ev.season.type) label = String((ev.season.type || {}).name || '');
    if (label) for (var i = 0; i < rounds.length; i++) if (String(rounds[i].label).toLowerCase() === label.toLowerCase()) return rounds[i];
    var d = String(ev.date || '').slice(0, 10);
    if (d) for (var i2 = 0; i2 < rounds.length; i2++) { if (rounds[i2]._s && rounds[i2]._e && d >= rounds[i2]._s && d <= rounds[i2]._e) return rounds[i2]; }
    return null;
  }
  var seen = {};
  function pushEv(ev) {
    if (!ev || seen[ev.id]) return; seen[ev.id] = 1;
    var r = roundOf(ev); if (!r) return;
    r.matches.push(bzSportsMapEvent_(ev, slug, BZ_SPORTS_LEAGUES_[slug]));
  }
  var dayMs = 86400000, deadline = Date.now() + 240000;
  var startMs = Date.now() - 220 * dayMs, endMs = Date.now() + 14 * dayMs;
  if (entries.length && entries[0].startDate) {
    var s0 = Date.parse(String(entries[0].startDate).slice(0, 10) + 'T12:00:00Z');
    if (!isNaN(s0) && s0 > startMs) startMs = s0;
  }
  function fmt(ms) { return new Date(ms).toISOString().slice(0, 10).replace(/-/g, ''); }
  for (var t0 = startMs; t0 <= endMs && Date.now() < deadline; t0 += 14 * dayMs) {
    var chunkEnd = Math.min(t0 + 13 * dayMs, endMs);
    var j = bzEspnGet_('https://site.api.espn.com/apis/site/v2/sports/soccer/' + slug + '/scoreboard?dates=' + fmt(t0) + '-' + fmt(chunkEnd));
    var evs = (j && j.events) || [];
    if (evs.length) evs.forEach(pushEv);
    else for (var dd = t0; dd <= chunkEnd && Date.now() < deadline; dd += dayMs) {
      var jd = bzEspnGet_('https://site.api.espn.com/apis/site/v2/sports/soccer/' + slug + '/scoreboard?dates=' + fmt(dd));
      ((jd && jd.events) || []).forEach(pushEv);
    }
  }
  rounds.forEach(function (r) {
    r.matches.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    if (!r.expected) r.expected = r.matches.length;
    delete r._s; delete r._e;
  });
  var cur = '';
  rounds.forEach(function (r) { if (!cur && r.matches.some(function (m) { return m.state === 'in'; })) cur = r.key; });
  if (!cur) for (var i3 = rounds.length - 1; i3 >= 0; i3--) { if (rounds[i3].matches.some(function (m) { return m.state === 'post'; })) { cur = rounds[i3].key; break; } }
  if (!cur) for (var i4 = 0; i4 < rounds.length; i4++) { if (rounds[i4].matches.length) { cur = rounds[i4].key; break; } }
  var res = { rounds: rounds, currentKey: cur };
  if (rounds.some(function (r) { return r.matches.length; })) bzSpCacheSet_(ck, JSON.stringify(res), 600);
  return res;
}
function bzSportsMatch_(p) {
  // Line-ups + team statistics for one match (ESPN summary endpoint).
  var slug = String((p && p.league) || 'eng.1'), id = String((p && p.id) || '');
  if (!id) return { error: 'id required' };
  var ck = 'spMd_' + slug + '_' + id;
  var hit = bzSpCacheGet_(ck);
  if (hit) { try { return JSON.parse(hit); } catch (e) { hit = null; } }
  var j = bzEspnGet_('https://site.api.espn.com/apis/site/v2/sports/soccer/' + slug + '/summary?event=' + encodeURIComponent(id));
  if (!j) return { error: 'details are not available yet' };
  var teams = {};
  ((j.boxscore || {}).teams || []).forEach(function (t) {
    var tm = t.team || {}, sm = {};
    (t.statistics || []).forEach(function (s) { sm[s.name] = s.displayValue; });
    teams[String(tm.id)] = { name: tm.displayName || tm.name || '', color: tm.color || '', logo: (tm.logos && tm.logos[0] && tm.logos[0].href) || tm.logo || '', statsMap: sm };
  });
  var goalsByAth = {}, goalsByName = {};
  function scanDetails(list) {
    (list || []).forEach(function (dl) {
      if (!dl.scoringPlay || dl.ownGoal) return;
      if (!/goal|penal/i.test(String((dl.type || {}).text || ''))) return;
      var a0 = (dl.athletesInvolved || [])[0];
      if (a0 && a0.id) goalsByAth[String(a0.id)] = (goalsByAth[String(a0.id)] || 0) + 1;
      else if (a0 && a0.displayName) goalsByName[a0.displayName] = (goalsByName[a0.displayName] || 0) + 1;
    });
  }
  scanDetails(j.details);
  (((j.header || {}).competitions || [])).forEach(function (c) { scanDetails(c.details); });
  function side(rs) {
    rs = rs || {};
    var tm = rs.team || {};
    var base = teams[String(tm.id)] || { name: tm.displayName || tm.name || '', color: tm.color || '', logo: '', statsMap: {} };
    var starters = [], subs = [];
    (rs.roster || []).forEach(function (r, idx) {
      var ath = r.athlete || {};
      var entry = { n: parseInt(ath.jersey, 10) || '', name: ath.shortName || ath.displayName || '', full: ath.displayName || ath.shortName || '',
        pos: (ath.position && ath.position.abbreviation) || '', place: idx,
        g: goalsByAth[String(ath.id)] != null ? goalsByAth[String(ath.id)] : (goalsByName[ath.displayName] || goalsByName[ath.shortName] || 0), yc: r.yellowCard ? 1 : 0, rc: r.redCard ? 1 : 0,
        out: !!r.subbedOut, in: !!r.subbedIn };
      if (r.starter) starters.push(entry); else subs.push(entry);
    });
    return { name: base.name, color: base.color, logo: base.logo, formation: String(rs.formation || ''), starters: starters, subs: subs, _stats: base.statsMap || {} };
  }
  var rosters = j.rosters || [];
  var H = side(rosters.filter(function (r) { return r.homeAway === 'home'; })[0] || rosters[0] || {});
  var A = side(rosters.filter(function (r) { return r.homeAway === 'away'; })[0] || rosters[1] || {});
  var DEF = [['possessionPct', 'Possession', '%'], ['totalShots', 'Shots', ''], ['shotsOnTarget', 'Shots on Target', ''], ['wonCorners', 'Corners', ''], ['foulsCommitted', 'Fouls', ''], ['offsides', 'Offsides', ''], ['saves', 'Saves', '']];
  var stats = [];
  DEF.forEach(function (d) {
    var hv = parseFloat(H._stats[d[0]]), av = parseFloat(A._stats[d[0]]);
    if (!isNaN(hv) && !isNaN(av)) stats.push({ label: d[1], home: hv, away: av, unit: d[2] });
  });
  var score = { home: 0, away: 0 };
  var comp0 = ((j.header || {}).competitions || [])[0] || {};
  (comp0.competitors || []).forEach(function (c) {
    var v = parseInt(c.score, 10) || 0;
    if (c.homeAway === 'home') score.home = v; else if (c.homeAway === 'away') score.away = v;
  });
  var res = { home: { name: H.name, color: H.color, logo: H.logo, formation: H.formation, starters: H.starters, subs: H.subs },
    away: { name: A.name, color: A.color, logo: A.logo, formation: A.formation, starters: A.starters, subs: A.subs },
    score: score, stats: stats, venue: (j.gameInfo && j.gameInfo.venue && j.gameInfo.venue.fullName) || '' };
  bzSpCacheSet_(ck, JSON.stringify(res), 30);
  return res;
}
function bzSportsHighlights_(p) {
  // Official highlights search (YouTube). Needs GOOGLE OAuth props or YOUTUBE_API_KEY; otherwise returns {} and the site simply hides the buttons.
  var list = [];
  try { list = JSON.parse(String((p && p.q) || '[]')); } catch (e) { list = []; }
  var out = {};
  var token = '';
  try { token = bzGoogleAccessToken_() || ''; } catch (e) { token = ''; }
  var apiKey = bzProp_('YOUTUBE_API_KEY');
  if (!token && !apiKey) return out;
  (Array.isArray(list) ? list : []).slice(0, 8).forEach(function (it) {
    var id = String(it[0] || ''), home = String(it[2] || ''), away = String(it[3] || '');
    if (!id) return;
    var ck = 'spHl_' + id;
    var hit = bzSpCacheGet_(ck);
    if (hit) { out[id] = { v: hit }; return; }
    var url = 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=6&q=' + encodeURIComponent(home + ' vs ' + away + ' highlights')
      + (token ? ('&access_token=' + encodeURIComponent(token)) : ('&key=' + encodeURIComponent(apiKey)));
    var j = bzEspnGet_(url);
    var items = (j && j.items) || [], pick = '';
    var h1 = home.toLowerCase().split(' ')[0], a1 = away.toLowerCase().split(' ')[0];
    for (var i = 0; i < items.length && !pick; i++) {
      if (!items[i].id || !items[i].id.videoId) continue;
      var hay = (((items[i].snippet || {}).title || '') + ' ' + ((items[i].snippet || {}).channelTitle || '')).toLowerCase();
      if (hay.indexOf(h1) >= 0 || hay.indexOf(a1) >= 0) pick = items[i].id.videoId;
    }
    if (!pick && items.length && items[0].id && items[0].id.videoId) pick = items[0].id.videoId;
    if (pick) { out[id] = { v: pick }; bzSpCacheSet_(ck, pick, 86400); }
  });
  return out;
}
function bzSportsStreams_(p) {
  try {
    return { streams: bzReadTable_('match_streams').rows.map(function (r) { return { match_id: String(r.match_id || ''), url: String(r.url || ''), note: String(r.note || '') }; }) };
  } catch (e) { return { streams: [] }; }
}
// Empty url = the match is listed on Buza (shown by the site's Listed filter) with no stream link.
function bzSportsStreamSet_(p) {
  var mid = String((p && p.match_id) || '');
  if (!mid) return { error: 'match_id required' };
  if (p.remove === '1' || p.remove === true) { bzDeleteRow_('match_streams', 'match_id', mid); return { ok: true, removed: mid }; }
  var row = bzUpsertRow_('match_streams', 'match_id', mid, { match_id: mid, league: String(p.league || ''), url: String(p.url || ''), note: String(p.note || ''), updated_at: bzNowISO_() });
  return { ok: true, stream: row };
}
function bzSavePush_(p) {
  var t = bzFindRow_('push_subscriptions', 'endpoint', p.endpoint);
  if (t.row) return { saved: true };
  bzAppendRow_('push_subscriptions', { id: bzNewId_(), endpoint: p.endpoint, p256dh: p.p256dh, auth: p.auth, created_at: bzNowISO_() });
  return { saved: true };
}
function bzDeletePush_(endpoint) { return { deleted: bzDeleteRow_('push_subscriptions', 'endpoint', endpoint) }; }
function bzSendPush_(p) {
  // Stored now, delivered by the sendPush job. Real WebPush needs VAPID signing (ECDSA),
  // which Apps Script cannot do natively — keep subscriptions here and send from Supabase
  // send-push / a small worker until a signing library is added. See README "Known limits".
  var subs = bzReadTable_('push_subscriptions').rows.length;
  bzLog_('info', 'sendPush', 'queued: ' + String(p.title || '') + ' for ' + subs + ' subscriptions');
  return { queued: true, subscriptions: subs, title: p.title || '', body: p.body || '', url: p.url || '/' };
}

/* ---------------- router ---------------- */
function bzJsonOut_(obj, callback) {
  var json = JSON.stringify(obj);
  var out = callback ? ContentService.createTextOutput(String(callback) + '(' + json + ')') : ContentService.createTextOutput(json);
  out.setMimeType(callback ? ContentService.MimeType.JAVASCRIPT : ContentService.MimeType.JSON);
  return out;
}
function bzParsePost_(e) {
  var p = {};
  if (e && e.parameter) Object.keys(e.parameter).forEach(function (k) { p[k] = e.parameter[k]; });
  try {
    if (e && e.postData && e.postData.contents) {
      var j = JSON.parse(e.postData.contents);
      Object.keys(j).forEach(function (k) { p[k] = j[k]; });
    }
  } catch (err) { /* form params are fine */ }
  return p;
}
function bzDispatch_(p) {
  var action = String(p.action || 'health');
  if (!PUBLIC_ACTIONS[action] && !bzIsAdminParam_(p)) return { error: 'Not allowed. Send the admin token (see README).', status: 401 };
  switch (action) {
    case 'health':
      return {
        ok: true, backend: 'apps-script', sheet: bzSS_().getName(), at: bzNowISO_(),
        counts: {
          articles: bzReadTable_('articles').rows.length,
          published: bzReadTable_('articles').rows.filter(function (r) { return r.status === 'published'; }).length,
          news_sources: bzReadTable_('news_sources').rows.length,
          video_queue: bzReadTable_('video_queue').rows.length,
          download_queue: bzReadTable_('download_queue').rows.length
        }
      };
    case 'getArticles': return bzGetArticles_(p);
    case 'getCounts': return bzGetCounts_(p);
    case 'getArticle': {
      var t = bzReadTable_('articles');
      var row = bzArticleByIdOrCode_(t, p.id || p.short_code || p.code);
      return row ? { article: bzStripInternal_(row) } : { error: 'Article not found' };
    }
    case 'categories': return { categories: bzReadTable_('categories').rows.map(bzStripInternal_) };
    case 'getSettings': {
      var all = bzReadTable_('site_settings').rows;
      var onlyPublic = !(p.all === '1' && bzIsAdminParam_(p));
      var o = {};
      all.forEach(function (r) { if (!onlyPublic || r.is_public === true) { try { o[r.key] = JSON.parse(String(r.value)); } catch (e) { o[r.key] = r.value; } } });
      return { settings: o };
    }
    case 'setSetting': return { setting: bzStripInternal_(bzSetSetting_(p.key, p.value, p.is_public === '1' || p.is_public === true)) };
    case 'createArticle': return { article: bzStripInternal_(bzCreateArticle_(typeof p.article === 'object' ? p.article : JSON.parse(p.article || '{}'))) };
    case 'updateArticle': return { article: bzStripInternal_(bzPatchArticle_(p.id || p.short_code, typeof p.article === 'object' ? p.article : JSON.parse(p.article || '{}'))) };
    case 'deleteArticle': return { deleted: bzDeleteRow_('articles', 'id', p.id) || bzDeleteRow_('articles', 'short_code', p.short_code) };
    case 'recordView': {
      var vt = bzReadTable_('articles');
      var vr = bzArticleByIdOrCode_(vt, p.id || p.short_code);
      if (!vr) return { error: 'Article not found' };
      var nv = (parseInt(vr.view_count, 10) || 0) + 1;
      bzUpdateRow_('articles', 'id', vr.id, { view_count: nv });
      return { ok: true, view_count: nv };
    }
    case 'toggleLike': {
      var lt = bzReadTable_('articles');
      var lr = bzArticleByIdOrCode_(lt, p.id || p.short_code);
      if (!lr) return { error: 'Article not found' };
      var visitor = String(p.visitor_id || p.visitorId || 'anon');
      var likes = bzReadTable_('article_likes');
      var found = null;
      likes.rows.forEach(function (x) { if (String(x.article_id) === String(lr.id) && String(x.visitor_id) === visitor) found = x; });
      var liked;
      if (found) { bzDeleteRow_('article_likes', 'article_id', lr.id); liked = false; }
      else { bzAppendRow_('article_likes', { article_id: lr.id, visitor_id: visitor, created_at: bzNowISO_() }); liked = true; }
      var count = bzReadTable_('article_likes').rows.filter(function (x) { return String(x.article_id) === String(lr.id); }).length;
      bzUpdateRow_('articles', 'id', lr.id, { like_count: count });
      return { ok: true, liked: liked, like_count: count };
    }
    case 'fetchTrending':
    case 'fetchTodaysNews': return bzFetchTrending_({});
    case 'adminChallenge': return bzAdminChallenge_(p);
    case 'adminLogin': return bzAdminLogin_(p);
    case 'setupAdmin': return bzSetupAdmin_(p);
    case 'adminMe': { var me = bzValidSessionToken_(p.session_token || p.token); return me ? { ok: true, admin: bzPublicAdmin_(me) } : { error: 'Not signed in.' }; }
    case 'adminLogout': return { ok: true, logged_out: bzRevokeSession_(p.session_token || p.token) };
    case 'listAdmins': return bzListAdmins_();
    case 'createAdmin': return bzCreateAdmin_(p);
    case 'updateAdmin': return bzUpdateAdmin_(p);
    case 'deleteAdmin': return bzDeleteAdmin_(p);
    case 'mirrorImage': return { result: bzMirrorImage_(p.mirror_url || p.url) };
    case 'searchNews': return bzSearchNews_(p.q || p.query);
    case 'searchYoutube': return bzSearchYoutube_(p.q || p.query);
    case 'downloadArticle': return bzDownloadArticle_(p.url, { status: p.status || 'published', category_id: p.category_id, category: p.category, auto_post: p.auto_post === '1', language: p.language });
    case 'processDownloadQueue': return bzProcessDownloadQueue_();
    case 'autoResearchTrending': return bzAutoResearchTrending_({ download: p.download !== '0' });
    case 'translateEn': return bzTranslateEn_(p.texts || p.text || p.q);
    case 'makeJoke': return bzMakeJoke_();
    case 'liveScores': return bzLiveScores_();
    case 'sportsScores': return bzSportsScores_(p);
    case 'sportsStandings': return bzSportsStandings_(p);
    case 'sportsStats': return bzSportsStats_(p);
    case 'sportsBracket': return bzSportsBracket_(p);
    case 'sportsMatch': return bzSportsMatch_(p);
    case 'sportsHighlights': return bzSportsHighlights_(p);
    case 'sportsStreams': return bzSportsStreams_(p);
    case 'sportsStreamSet': return bzSportsStreamSet_(p);
    case 'share': {
      var st = bzReadTable_('articles');
      var sr = bzArticleByIdOrCode_(st, p.id || p.short_code);
      return sr ? bzShare_(sr) : { error: 'Article not found' };
    }
    case 'savePushSubscription': return bzSavePush_(p);
    case 'deletePushSubscription': return bzDeletePush_(p.endpoint);
    case 'sendPush': return bzSendPush_(p);
    case 'scheduleVideo': return bzScheduleVideo_(p);
    case 'scheduleYoutube': return bzScheduleYoutube_(p);
    case 'prepareVideoUpload': return bzPrepareVideoUpload_(p);
    case 'socialPoster': return bzSocialPostArticle_(p);
    case 'socialStatus': return bzMetaStatus_(p);
    case 'socialPostImage': return bzSocialPostImage_(p);
    case 'socialPostVideo': return bzSocialPostVideo_(p);
    case 'videoQueuePoster': return bzVideoQueuePoster_(p);
    case 'youtubeApi': return bzYoutubeApi_(p);
    case 'tiktokApi': return bzTikTokApi_(p);
    case 'autoPostDue': return bzAutoPostDue_();
    case 'installTriggers': return bzInstallTriggers_();
    case 'setupTabs': return bzSetupTabs_();
    case 'listRows': return { rows: bzReadTable_(p.table).rows.map(bzStripInternal_) };
    case 'upsertRow': return { row: bzStripInternal_(bzUpsertRow_(p.table, p.key_col || 'id', p.key || (p.row && p.row.id) || bzNewId_(), (p.row && typeof p.row === 'object') ? p.row : JSON.parse(p.row || '{}'))) };
    case 'deleteRow': return { deleted: bzDeleteRow_(p.table, p.key_col || 'id', p.key) };
    default: return { error: 'Unknown action: ' + action };
  }
}
function doGet(e) {
  var p = bzParsePost_(e);
  try { return bzJsonOut_(bzDispatch_(p), p.callback); }
  catch (err) { bzLog_('error', 'doGet:' + (p.action || ''), String(err && err.message || err)); return bzJsonOut_({ error: String(err && err.message || err) }, p.callback); }
}
function doPost(e) {
  var p = bzParsePost_(e);
  try { return bzJsonOut_(bzDispatch_(p), p.callback); }
  catch (err) { bzLog_('error', 'doPost:' + (p.action || ''), String(err && err.message || err)); return bzJsonOut_({ error: String(err && err.message || err) }); }
}

/* ---------------- triggers + menu ---------------- */
function bzInstallTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  // Every 3 hours: auto-search trending + download new stories (was fetch-trending-3h on Supabase).
  ScriptApp.newTrigger('bzCronFetchTrending_').timeBased().everyHours(3).create();
  // Every 5 minutes: post due videos (was video-queue-poster cron).
  ScriptApp.newTrigger('bzCronVideoQueue_').timeBased().everyMinutes(5).create();
  // Hourly: drain download_queue + auto_post_queue.
  ScriptApp.newTrigger('bzCronQueues_').timeBased().everyHours(1).create();
  return { installed: true, triggers: ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }) };
}
function bzCronFetchTrending_() { try { bzAutoResearchTrending_({ download: true }); bzFetchTrending_({}); } catch (e) { bzLog_('error', 'cronFetchTrending', String(e)); } }
function bzCronVideoQueue_() { try { bzVideoQueuePoster_({}); } catch (e) { bzLog_('error', 'cronVideoQueue', String(e)); } }
function bzCronQueues_() { try { bzProcessDownloadQueue_(); bzAutoPostDue_(); bzFinishInstagramDue_(); } catch (e) { bzLog_('error', 'cronQueues', String(e)); } }

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Buza Media')
    .addItem('Download trending stories now', 'bzMenuFetchTrending_')
    .addItem('Auto-research trending topics', 'bzMenuAutoResearch_')
    .addItem('Download article from URL…', 'bzMenuDownloadUrl_')
    .addItem('Post due videos/articles now', 'bzMenuAutoPost_')
    .addItem('Health check', 'bzMenuHealth_')
    .addSeparator()
    .addItem('Create / reset admin…', 'bzMenuCreateAdmin_')
    .addItem('Install auto triggers (3h / 5min)', 'bzMenuTriggers_')
    .addItem('Create missing tabs', 'bzMenuSetupTabs_')
    .addToUi();
}
function bzMenuFetchTrending_() { var r = bzFetchTrending_({}); SpreadsheetApp.getUi().alert('Fetch trending\nFound: ' + r.found + '\nInserted: ' + r.inserted + '\nErrors: ' + r.errors); }
function bzMenuAutoResearch_() { var r = bzAutoResearchTrending_({ download: true }); SpreadsheetApp.getUi().alert('Auto-research\nQueued: ' + r.queued + '\nDownloaded: ' + r.downloaded); }
function bzMenuDownloadUrl_() {
  var url = SpreadsheetApp.getUi().prompt('Download article', 'Paste the article URL:', SpreadsheetApp.getUi().ButtonSet.OK_CANCEL);
  if (url.getSelectedButton() !== SpreadsheetApp.getUi().Button.OK) return;
  var r = bzDownloadArticle_(url.getResponseText(), {});
  SpreadsheetApp.getUi().alert('Downloaded: ' + (r.article ? r.article.title : r.skipped));
}
function bzMenuAutoPost_() { var r = bzAutoPostDue_(); SpreadsheetApp.getUi().alert('Auto-post done: ' + JSON.stringify(r)); }
function bzMenuHealth_() { var r = bzDispatch_({ action: 'health' }); SpreadsheetApp.getUi().alert('Health\n' + JSON.stringify(r, null, 2)); }
function bzMenuTriggers_() { var r = bzInstallTriggers_(); SpreadsheetApp.getUi().alert('Triggers installed:\n' + r.triggers.join('\n')); }
function bzMenuSetupTabs_() { var r = bzSetupTabs_(); SpreadsheetApp.getUi().alert('Tabs ready. Missing were created: ' + (r.created.join(', ') || 'none')); }

/**
 * Creates any missing tabs with headers. The shipped Sheet already has them;
 * this is a safety net if a tab is ever deleted. Headers must match sheets/schema.md.
 */
function bzSetupTabs_() {
  var ss = bzSS_();
  var wanted = {
    articles: ['id', 'short_code', 'slug', 'title', 'subtitle', 'body', 'category', 'category_id', 'author', 'tags', 'status', 'is_breaking', 'is_featured', 'orientation', 'language', 'title_en', 'subtitle_en', 'body_en', 'image_url', 'image_width', 'image_height', 'video_url', 'source_id', 'source_name', 'source_url', 'source_title', 'source_caption', 'ai_generated', 'dedupe_key', 'view_count', 'like_count', 'published_at', 'created_at', 'updated_at', 'notified_at'],
    categories: ['id', 'slug', 'name', 'sort_order'],
    news_sources: ['id', 'name', 'feed_url', 'category_id', 'max_items', 'enabled', 'last_fetched_at', 'created_at', 'priority', 'language'],
    site_settings: ['key', 'value', 'is_public', 'updated_at'],
    trending_runs: ['id', 'started_at', 'finished_at', 'status', 'found', 'inserted', 'error'],
    job_locks: ['name', 'locked_until'],
    admins: ['user_id', 'email', 'label', 'created_at', 'password_hash', 'salt', 'role', 'active', 'last_login_at', 'failed_logins', 'locked_until'],
    admin_sessions: ['token', 'admin_user_id', 'email', 'created_at', 'expires_at', 'last_seen_at'],
    app_secrets: ['name', 'note'],
    match_streams: ['match_id', 'url', 'note', 'updated_at'],
    social_accounts: ['platform', 'account_ref', 'display_handle', 'collaborator_username', 'enabled', 'updated_at'],
    social_credentials: ['platform', 'access_token', 'token_expires_at', 'updated_at'],
    social_posts: ['id', 'article_id', 'platform', 'status', 'caption', 'image_url', 'image_width', 'image_height', 'external_post_id', 'attempts', 'next_retry_at', 'error', 'posted_at', 'created_at', 'updated_at'],
    video_queue: ['id', 'platform', 'path', 'drive_url', 'caption', 'yt_title', 'scheduled_at', 'status', 'results', 'container', 'ig_account', 'created_at', 'updated_at'],
    yt_queue: ['id', 'path', 'drive_url', 'title', 'description', 'scheduled_at', 'status', 'results', 'video_id', 'created_at', 'updated_at'],
    tiktok_posts: ['id', 'created_at', 'updated_at', 'mode', 'title', 'privacy_level', 'video_path', 'video_bytes', 'publish_id', 'status', 'fail_reason', 'attempts'],
    push_subscriptions: ['id', 'endpoint', 'p256dh', 'auth', 'created_at'],
    article_likes: ['article_id', 'visitor_id', 'created_at'],
    daily_reports: ['id', 'report_date', 'title', 'summary', 'article_ids', 'cover_image_url', 'created_at'],
    ai_generations: ['id', 'article_id', 'purpose', 'model', 'prompt', 'output', 'tokens_in', 'tokens_out', 'created_at'],
    match_streams: ['match_id', 'url', 'note', 'updated_at'],
    live_goal_posts: ['key', 'created_at'],
    creators: ['id', 'brand', 'email', 'created_at', 'updated_at'],
    creator_dbs: ['id', 'user_id', 'url', 'label', 'created_at'],
    creator_plans: ['id', 'user_id', 'title', 'note', 'status', 'scheduled_at', 'media_path', 'media_url', 'platforms', 'results', 'created_at', 'updated_at'],
    creator_contacts: ['user_id', 'name', 'phone'],
    creator_banners: ['user_id', 'path', 'url', 'updated_at'],
    creator_credentials: ['user_id', 'platform', 'account_ref', 'account_name', 'collab_username', 'wa_template', 'wa_lang', 'updated_at'],
    central_access: ['user_id', 'email', 'created_at'],
    download_queue: ['id', 'url', 'title', 'category_id', 'status', 'article_id', 'error', 'created_at', 'updated_at'],
    auto_post_queue: ['id', 'article_id', 'platform', 'action', 'status', 'external_id', 'error', 'scheduled_at', 'posted_at', 'created_at'],
    logs: ['id', 'at', 'level', 'action', 'message']
  };
  var created = [];
  Object.keys(wanted).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, wanted[name].length).setValues([wanted[name]]); created.push(name); }
    else if (sh.getLastRow() === 0) { sh.getRange(1, 1, 1, wanted[name].length).setValues([wanted[name]]); created.push(name + ' (headers)'); }
  });
  return { created: created };
}
