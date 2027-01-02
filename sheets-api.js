/* sheets-api.js — Buza Media's Google Sheets / Apps Script client.
   Replaces the Supabase calls for the functions that moved to Apps Script:
     fetch-trending  -> BuzaSheets.fetchTrending() / mirrorImage(url)
     search-news     -> BuzaSheets.searchNews(q)
     social-poster   -> BuzaSheets.socialPoster(articleId)
     articles CRUD   -> getArticles / getArticle / createArticle / updateArticle / deleteArticle
     views & likes   -> recordView / toggleLike
   Transport: Apps Script Web Apps cannot send CORS headers, so calls use JSONP
   (<script> tag with a callback) — the standard workaround. Reads that do not need
   a live answer (recordView) are fire-and-forget.
   Config: set window.BUZA_SHEET_API_URL in sheets-config.js. */
(function () {
  'use strict';
  var cbSeq = 0;
  function apiUrl() { return String(window.BUZA_SHEET_API_URL || '').replace(/\/?$/, ''); }
  function enabled() { return !!apiUrl(); }

  function call(action, params, opts) {
    opts = opts || {};
    if (!enabled()) return Promise.reject(new Error('Sheet backend not configured (BUZA_SHEET_API_URL is empty).'));
    var url = apiUrl();
    var qs = '?action=' + encodeURIComponent(action);
    var all = {};
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      if (v == null) return;
      all[k] = (typeof v === 'object') ? JSON.stringify(v) : String(v);
    });
    if (opts.admin) { var tok = sessionToken() || window.BUZA_SHEET_ADMIN_TOKEN; if (tok) all.token = tok; }
    Object.keys(all).forEach(function (k) { qs += '&' + encodeURIComponent(k) + '=' + encodeURIComponent(all[k]); });

    // Try plain fetch first (works if the Web App is behind a CORS-friendly proxy).
    if (opts.withFetch !== false) {
      return fetch(url + qs, { credentials: 'omit' })
        .then(function (r) { return r.json(); })
        .catch(function () { return jsonp(url, qs, opts.timeoutMs); });
    }
    return jsonp(url, qs, opts.timeoutMs);
  }
  function jsonp(url, qs, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var cb = '__buzaSheetCb' + (++cbSeq) + '_' + Date.now().toString(36);
      var s = document.createElement('script');
      var timer = setTimeout(function () { cleanup(); reject(new Error('Sheet backend timed out.')); }, timeoutMs || 60000);
      function cleanup() { clearTimeout(timer); try { s.remove(); } catch (e) {} delete window[cb]; }
      window[cb] = function (data) { cleanup(); resolve(data); };
      s.onerror = function () { cleanup(); reject(new Error('Could not reach the Apps Script backend.')); };
      s.src = url + qs + '&callback=' + cb;
      document.head.appendChild(s);
    });
  }

  function sessionToken() { try { return localStorage.getItem('buza_sheet_session') || ''; } catch (e) { return ''; } }
  function saveSession(token, admin) {
    try {
      if (token) localStorage.setItem('buza_sheet_session', token); else localStorage.removeItem('buza_sheet_session');
      if (admin) localStorage.setItem('buza_sheet_admin', JSON.stringify(admin));
    } catch (e) {}
  }
  function sha256Hex(text) {
    var buf = new TextEncoder().encode(text);
    return crypto.subtle.digest('SHA-256', buf).then(function (d) {
      return Array.from(new Uint8Array(d)).map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }

  var BuzaSheets = {
    enabled: enabled,
    sessionToken: sessionToken,
    adminChallenge: function (email) { return call('adminChallenge', { email: email }, {}); },
    /* Password never leaves the browser in plain text: challenge -> proof = SHA256(nonce:SHA256(salt:password)). */
    adminLogin: function (email, password) {
      var self = this;
      return self.adminChallenge(email).then(function (ch) {
        if (ch && ch.salt && ch.nonce && window.crypto && crypto.subtle) {
          return sha256Hex(ch.salt + ':' + password).then(function (h) {
            return sha256Hex(ch.nonce + ':' + h).then(function (proof) {
              return call('adminLogin', { email: email, proof: proof, nonce: ch.nonce }, {});
            });
          });
        }
        return call('adminLogin', { email: email, password: password }, {});
      }).then(function (r) {
        if (r && r.session_token) saveSession(r.session_token, r.admin);
        return r;
      });
    },
    adminMe: function () {
      if (!sessionToken()) return Promise.resolve({ error: 'Not signed in.' });
      return call('adminMe', { session_token: sessionToken() }, {}).then(function (r) {
        if (r && r.admin) saveSession(sessionToken(), r.admin);
        if (r && r.error) saveSession('', null);
        return r;
      });
    },
    adminLogout: function () {
      var tok = sessionToken();
      saveSession('', null);
      return tok ? call('adminLogout', { session_token: tok }, {}) : Promise.resolve({ ok: true });
    },
    setupAdmin: function (email, password, label, token) {
      var p = { email: email, password: password, label: label || '' };
      if (token) p.token = token;
      return call('setupAdmin', p, {}).then(function (r) { if (r && r.session_token) saveSession(r.session_token, r.created); return r; });
    },
    listAdmins: function () { return call('listAdmins', {}, { admin: true }); },
    createAdmin: function (email, password, label, role) { return call('createAdmin', { email: email, password: password, label: label || '', role: role || 'admin' }, { admin: true }); },
    updateAdmin: function (o) { return call('updateAdmin', o || {}, { admin: true }); },
    deleteAdmin: function (o) { return call('deleteAdmin', o || {}, { admin: true }); },
    fetchTodaysNews: function () { return call('fetchTodaysNews', {}, { admin: true, timeoutMs: 300000 }); },
    getSettingsAll: function () { return call('getSettings', { all: '1' }, { admin: true }); },
    setSetting: function (key, value, isPublic) { return call('setSetting', { key: key, value: (typeof value === 'string' ? value : JSON.stringify(value)), is_public: isPublic ? '1' : '0' }, { admin: true }); },
    listRows: function (table) { return call('listRows', { table: table }, { admin: true }); },
    upsertRow: function (table, keyCol, key, row) { return call('upsertRow', { table: table, key_col: keyCol, key: key, row: row }, { admin: true }); },
    deleteRow: function (table, keyCol, key) { return call('deleteRow', { table: table, key_col: keyCol, key: key }, { admin: true }); },
    call: call,
    health: function () { return call('health', {}, {}); },
    getArticles: function (o) { return call('getArticles', o || {}, {}); },
    getCounts: function () { return call('getCounts', {}, {}); },
    getArticle: function (key) { return call('getArticle', { id: key, short_code: key }, {}); },
    categories: function () { return call('categories', {}, {}); },
    getSettings: function (all) { return call('getSettings', { all: all ? '1' : '0' }, {}); },
    createArticle: function (article) { return call('createArticle', { article: article }, { admin: true }); },
    updateArticle: function (id, article) { return call('updateArticle', { id: id, article: article }, { admin: true }); },
    deleteArticle: function (id) { return call('deleteArticle', { id: id }, { admin: true }); },
    recordView: function (id) { return call('recordView', { id: id }, { timeoutMs: 15000 }).catch(function () { return {}; }); },
    toggleLike: function (id, visitorId) { return call('toggleLike', { id: id, visitor_id: visitorId }, {}); },
    fetchTrending: function () { return call('fetchTrending', {}, { admin: true, timeoutMs: 300000 }); },
    mirrorImage: function (src) { return call('mirrorImage', { mirror_url: src }, { admin: true, timeoutMs: 120000 }); },
    searchNews: function (q) { return call('searchNews', { q: q }, { timeoutMs: 120000 }); },
    searchYoutube: function (q) { return call('searchYoutube', { q: q }, { timeoutMs: 120000 }); },
    downloadArticle: function (url, o) {
      o = o || {};
      return call('downloadArticle', { url: url, status: o.status || 'published', category_id: o.category_id || '', category: o.category || '', auto_post: o.auto_post ? '1' : '0' }, { admin: true, timeoutMs: 180000 });
    },
    autoResearchTrending: function () { return call('autoResearchTrending', {}, { admin: true, timeoutMs: 300000 }); },
    translateEn: function (texts) { return call('translateEn', { texts: texts }, { timeoutMs: 180000 }); },
    makeJoke: function () { return call('makeJoke', {}, {}); },
    liveScores: function () { return call('liveScores', {}, { timeoutMs: 90000 }); },
    sportsScores: function (date, league) { return call('sportsScores', { date: date || '', league: league || '' }, { timeoutMs: 120000 }); },
    sportsStandings: function (league) { return call('sportsStandings', { league: league }, { timeoutMs: 120000 }); },
    sportsStats: function (league) { return call('sportsStats', { league: league }, { timeoutMs: 240000 }); },
    sportsBracket: function (league) { return call('sportsBracket', { league: league }, { timeoutMs: 240000 }); },
    sportsMatch: function (league, id) { return call('sportsMatch', { league: league, id: id }, { timeoutMs: 120000 }); },
    sportsHighlights: function (list) { return call('sportsHighlights', { q: JSON.stringify(list || []) }, { timeoutMs: 120000 }); },
    sportsStreams: function () { return call('sportsStreams', {}, {}); },
    sportsStreamSet: function (matchId, league, url, remove) { return call('sportsStreamSet', { match_id: matchId, league: league || '', url: url || '', remove: remove ? '1' : '' }, { admin: true }); },
    socialPoster: function (articleId) { return call('socialPoster', { article_id: articleId }, { admin: true, timeoutMs: 180000 }); },
    socialStatus: function () { return call('socialStatus', {}, { admin: true, timeoutMs: 60000 }); },
    socialPostImage: function (imageUrl, caption) { return call('socialPostImage', { image_url: imageUrl, caption: caption }, { admin: true, timeoutMs: 180000 }); },
    socialPostVideo: function (sub, o) { o = o || {}; o.subaction = sub; return call('socialPostVideo', o, { admin: true, timeoutMs: 180000 }); },
    videoQueuePoster: function (o) { return call('videoQueuePoster', o || {}, { admin: true, timeoutMs: 300000 }); },
    scheduleVideo: function (o) { return call('scheduleVideo', o || {}, { admin: true }); },
    scheduleYoutube: function (o) { return call('scheduleYoutube', o || {}, { admin: true }); },
    youtubeApi: function (o) { return call('youtubeApi', o || {}, { admin: true, timeoutMs: 300000 }); },
    tiktokApi: function (o) { return call('tiktokApi', o || {}, { admin: true, timeoutMs: 180000 }); },
    autoPostDue: function () { return call('autoPostDue', {}, { admin: true, timeoutMs: 300000 }); },
    installTriggers: function () { return call('installTriggers', {}, { admin: true }); },
    savePushSubscription: function (sub) { return call('savePushSubscription', { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth }, {}); }
  };
  window.BuzaSheets = BuzaSheets;

  /* Drop-in bridge for the existing website code:
     sheetInvoke('fetch-trending', {...}) behaves like sb.functions.invoke(...) ({data, error})
     and automatically falls back to Supabase while BUZA_SHEET_API_URL is empty. */
  window.sheetInvoke = function (name, body) {
    var map = {
      'fetch-trending': function (b) {
        if (b && b.mirror_url) return BuzaSheets.mirrorImage(b.mirror_url).then(function (r) { return { data: r.result || r, error: null }; });
        return BuzaSheets.fetchTrending().then(function (r) { return { data: r, error: null }; });
      },
      'search-news': function (b) {
        if (b && b.translate) return BuzaSheets.translateEn(b.translate).then(function (r) { return { data: r, error: null }; });
        return BuzaSheets.searchNews(b && b.q).then(function (r) { return { data: r, error: null }; });
      },
      'social-poster': function (b) { return BuzaSheets.socialPoster(b && b.article_id).then(function (r) { return { data: r, error: null }; }); },
      'social-post-image': function (b) { return BuzaSheets.socialPostImage(b && b.image_url, b && b.caption).then(function (r) { return { data: r, error: null }; }); },
      'live-scores': function () { return BuzaSheets.liveScores().then(function (r) { return { data: r, error: null }; }); },
      'fetch-todays-news': function () { return BuzaSheets.fetchTodaysNews().then(function (r) { return { data: r, error: null }; }); },
      'record_view': function (b) { return BuzaSheets.recordView(b && b.p_article_id).then(function (r) { return { data: r, error: (r && r.error) || null }; }); },
      'toggle_like': function (b) { return BuzaSheets.toggleLike(b && b.p_article_id, b && b.p_visitor_id).then(function (r) { return { data: [{ liked: r && r.liked, like_count: r && r.like_count }], error: (r && r.error) || null }; }); }
    };
    if (enabled() && map[name]) {
      return map[name](body || {}).catch(function (e) { return { data: null, error: e }; });
    }
    if (window.sb && sb.functions) return sb.functions.invoke(name, { body: body || {} });
    return Promise.resolve({ data: null, error: new Error('No backend configured.') });
  };
})();
