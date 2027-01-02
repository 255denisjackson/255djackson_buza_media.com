/**
 * Feed.gs — RSS/Atom parsing, image helpers, article-page extraction.
 * Ported from supabase/functions/fetch-trending/feed.ts (same logic, Google Apps Script flavour).
 * No external libraries are needed.
 */

var BUZA_UA = 'Mozilla/5.0 (compatible; BuzaMediaBot/1.0; +https://255denisjackson.github.io/255djackson_buza_media.com/)';

function bzDecodeEntities_(s) {
  return String(s == null ? '' : s)
    .replace(/&#x([0-9a-f]+);/gi, function (_m, h) { return bzSafeChr_(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (_m, d) { return bzSafeChr_(parseInt(d, 10)); })
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
function bzSafeChr_(n) { return (n >= 32 && n <= 1114111) ? String.fromCharCode(n) : ''; }

function bzStripHtml_(s) {
  return bzDecodeEntities_(String(s == null ? '' : s)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]*>/g, ' '))
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function bzEscRe_(n) { return String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function bzTag_(block, name) {
  var m = String(block).match(new RegExp('<' + bzEscRe_(name) + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + bzEscRe_(name) + '>', 'i'));
  if (!m) return '';
  var v = m[1];
  var out = /^\s*<!\[CDATA\[/.test(v) ? v.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1') : bzDecodeEntities_(v);
  return String(out).trim();
}
function bzAttr_(block, name, a) {
  var m = String(block).match(new RegExp('<' + bzEscRe_(name) + '\\s[^>]*?\\b' + bzEscRe_(a) + '\\s*=\\s*["\']([^"\']+)["\']', 'i'));
  return m ? bzDecodeEntities_(m[1]) : '';
}

function bzUnwrapLink_(link) {
  try {
    var u = new URL(link);
    if (/(^|\.)bing\.com$/.test(u.hostname)) {
      var t = u.searchParams.get('url');
      if (t && /^https?:\/\//i.test(t)) return t;
    }
    return link;
  } catch (e) { return link; }
}

function bzNormalizeLink_(link) {
  try {
    var u = new URL(link);
    u.hash = '';
    var kill = [];
    u.searchParams.forEach(function (_v, k) { if (/^(utm_|fbclid|gclid|ocid|cid$)/i.test(k)) kill.push(k); });
    kill.forEach(function (k) { u.searchParams.delete(k); });
    return (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + (u.search || '')).toLowerCase();
  } catch (e) { return String(link).toLowerCase(); }
}

function bzSha1Hex_(s) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_1, String(s), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b < 0 ? b + 256 : b).toString(16)).slice(-2); }).join('');
}

/** Parse an RSS 2.0 / RDF / Atom feed (incl. Bing News + Google News) into story objects. */
function bzParseFeed_(xml) {
  var out = [];
  var blocks = String(xml).match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || [];
  for (var i = 0; i < blocks.length; i++) {
    var it = blocks[i];
    var link = bzTag_(it, 'link').trim();
    if (!link) {
      var links = it.match(/<link\s[^>]*>/gi) || [];
      var pick = '';
      for (var j = 0; j < links.length; j++) { if (!/rel=/i.test(links[j]) || /rel=["']alternate["']/i.test(links[j])) { pick = links[j]; break; } }
      if (!pick) pick = links[0] || '';
      var h = pick.match(/href=["']([^"']+)["']/i);
      link = h ? bzDecodeEntities_(h[1]) : '';
    }
    if (!link && /^https?:\/\//.test(bzTag_(it, 'guid'))) link = bzTag_(it, 'guid');
    link = bzUnwrapLink_(link.trim());
    var rawDesc = bzTag_(it, 'content:encoded') || bzTag_(it, 'description') || bzTag_(it, 'summary') || bzTag_(it, 'content');
    var image = bzAttr_(it, 'media:content', 'url') || bzAttr_(it, 'media:thumbnail', 'url')
      || (/<enclosure\s[^>]*type=["']image\//i.test(it) || !/<enclosure\s[^>]*type=/i.test(it) ? bzAttr_(it, 'enclosure', 'url') : '')
      || bzTag_(it, 'News:Image');
    if (!image) {
      var m = bzDecodeEntities_(rawDesc).match(/<img[^>]+src=["']([^"']+)["']/i) || rawDesc.match(/<img[^>]+src=["']([^"']+)["']/i);
      if (m) image = bzDecodeEntities_(m[1]);
    }
    if (image.indexOf('//') === 0) image = 'https:' + image;
    var source = bzStripHtml_(bzTag_(it, 'News:Source') || bzTag_(it, 'source'));
    var title = bzStripHtml_(bzTag_(it, 'title'));
    if (source && title.length > source.length + 3 && title.slice(-(source.length + 3)) === ' - ' + source) title = title.slice(0, -(source.length + 3)).trim();
    if (!title || !/^https?:\/\//i.test(link)) continue;
    out.push({
      title: title, link: link, text: bzStripHtml_(rawDesc),
      image: /^https?:\/\//i.test(image) ? image : '',
      published: bzTag_(it, 'pubDate') || bzTag_(it, 'published') || bzTag_(it, 'updated') || bzTag_(it, 'dc:date'),
      source: source
    });
  }
  return out;
}

function bzIsPrivateHost_(host) {
  var h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || /\.localhost$/.test(h) || /\.local$/.test(h) || /\.internal$/.test(h) || h === '::1') return true;
  if (h.indexOf(':') >= 0 && (/^fe80:/.test(h) || /^fc/.test(h) || /^fd/.test(h))) return true;
  var m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  var a = Number(m[1]), b = Number(m[2]);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** Publisher's full-size picture: og:image / twitter:image from the story page. */
function bzOgImage_(html, base) {
  var head = String(html).slice(0, 300000);
  var metas = head.match(/<meta\s[^>]*>/gi) || [];
  for (var i = 0; i < metas.length; i++) {
    var m = metas[i];
    if (!/(?:property|name)\s*=\s*["'](?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)["']/i.test(m)) continue;
    var c = m.match(/content\s*=\s*["']([^"']+)["']/i);
    if (!c) continue;
    try { var u = new URL(bzDecodeEntities_(c[1]).trim(), base); if (u.protocol === 'http:' || u.protocol === 'https:') return u.href; } catch (e) { /* next */ }
  }
  return '';
}

/**
 * Every likely hero-picture URL on a page, best first:
 * og:image, twitter:image, JSON-LD "image", then the first big <img> in the article.
 * bzBestImage_/downloadArticle try them in order until one downloads — so stories
 * keep their pictures even when a site has no og:image.
 */
function bzUpgradeImage_(href) {
  var u = String(href);
  // BBC iChef sizes: /news/1024/, /ace/ws/480/, /ace/standard/480/ -> 1600w
  var bbc = u.replace(/(ichef\.bbci\.co\.uk\/(?:[a-z]+\/)?(?:news|ws|standard)\/)\d+/, '$11600');
  if (bbc !== u) return bbc;
  // WordPress sized file (photo-300x200.jpg) -> original full-size file (photo.jpg)
  var wp = u.replace(/-\d{2,4}x\d{2,4}(\.(?:jpe?g|png|webp))(?=\?|$)/i, '$1');
  if (wp !== u) return wp;
  // Common CDN width query params -> 1600
  var q = u.replace(/([?&](?:w|width|wid|maxwidth|max_width|size)=)(\d+)/i, function (m, p1, p2) { return parseInt(p2, 10) >= 1600 ? m : p1 + '1600'; });
  if (q !== u) return q;
  return u;
}

function bzSrcsetBest_(tag) {
  var sm = String(tag).match(/srcset\s*=\s*["']([^"']+)["']/i);
  if (!sm) return '';
  var best = '', bestW = -1;
  sm[1].split(',').forEach(function (part) {
    var bits = part.trim().split(/\s+/);
    if (!bits[0]) return;
    var w = parseInt(String(bits[1] || '').replace(/w$/, ''), 10) || 0;
    if (w > bestW) { bestW = w; best = bits[0]; }
  });
  return best;
}

function bzImageCandidates_(html, base) {
  var out = [], seen = {};
  function push(u) {
    try {
      var abs = new URL(bzDecodeEntities_(String(u || '')).trim(), base);
      if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return;
      // High quality first: upgraded largest-size variant, then the original as fallback.
      [bzUpgradeImage_(String(abs.href)), String(abs.href)].forEach(function (key) {
        if (!seen[key] && !/logo|icon|sprite|avatar|\.svg(\?|$)/i.test(key)) { seen[key] = 1; out.push(key); }
      });
    } catch (e) { /* skip bad URL */ }
  }
  ['og:image', 'og:image:secure_url', 'twitter:image', 'twitter:image:src'].forEach(function (n) { push(bzMetaContent_(html, [n])); });
  var head = String(html).slice(0, 500000);
  var ld = head.match(/"image"\s*:\s*\[\s*"([^"]+)"/i) || head.match(/"image"\s*:\s*"([^"]+)"/i);
  if (ld) push(ld[1]);
  var imgs = String(html).match(/<img\s[^>]*>/gi) || [];
  for (var i = 0; i < imgs.length && out.length < 8; i++) {
    var best = bzSrcsetBest_(imgs[i]);
    if (best) push(best);
    var m = imgs[i].match(/(?:data-src|src)\s*=\s*["']([^"']+)["']/i);
    if (m) push(m[1]);
  }
  return out;
}

function bzMetaContent_(html, names) {
  var head = String(html).slice(0, 400000);
  var metas = head.match(/<meta\s[^>]*>/gi) || [];
  for (var i = 0; i < names.length; i++) {
    for (var j = 0; j < metas.length; j++) {
      var re = new RegExp('(?:property|name|itemprop)\\s*=\\s*["\']' + bzEscRe_(names[i]) + '["\']', 'i');
      if (!re.test(metas[j])) continue;
      var c = metas[j].match(/content\s*=\s*["']([^"']+)["']/i);
      if (c) return bzDecodeEntities_(c[1]).trim();
    }
  }
  return '';
}

/** Width/height of a PNG, JPEG, GIF or WebP from its first bytes (GAS byte array). */
function bzImageSize_(b) {
  function u8(o) { return b[o] < 0 ? b[o] + 256 : b[o]; }
  function u16(o) { return (u8(o) << 8) | u8(o + 1); }
  function l16(o) { return u8(o) | (u8(o + 1) << 8); }
  if (b.length > 24 && u8(0) === 0x89 && u8(1) === 0x50 && u8(2) === 0x4e && u8(3) === 0x47)
    return { width: ((u8(16) << 24) | (u8(17) << 16) | (u8(18) << 8) | u8(19)), height: ((u8(20) << 24) | (u8(21) << 16) | (u8(22) << 8) | u8(23)) };
  if (b.length > 10 && u8(0) === 0x47 && u8(1) === 0x49 && u8(2) === 0x46) return { width: l16(6), height: l16(8) };
  if (b.length > 4 && u8(0) === 0xff && u8(1) === 0xd8) {
    var o = 2;
    while (o + 9 < b.length) {
      if (u8(o) !== 0xff) { o++; continue; }
      var mk = u8(o + 1);
      if (mk === 0xd8 || mk === 0x01 || (mk >= 0xd0 && mk <= 0xd7) || mk === 0xff) { o += mk === 0xff ? 1 : 2; continue; }
      var len = u16(o + 2);
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return { height: u16(o + 5), width: u16(o + 7) };
      o += 2 + len;
    }
    return null;
  }
  if (b.length > 30 && u8(0) === 0x52 && u8(1) === 0x49 && u8(2) === 0x42 && u8(3) === 0x50) {
    var kind = String.fromCharCode(u8(12), u8(13), u8(14), u8(15));
    if (kind === 'VP8 ') return { width: l16(26) & 0x3fff, height: l16(28) & 0x3fff };
    if (kind === 'VP8L') { var v = u8(21) | (u8(22) << 8) | (u8(23) << 16) | (u8(24) << 24); return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
    if (kind === 'VP8X') return { width: (u8(24) | (u8(25) << 8) | (u8(26) << 16)) + 1, height: (u8(27) | (u8(28) << 8) | (u8(29) << 16)) + 1 };
  }
  return null;
}

/**
 * Download one article page and extract {title, body, image, author, published}.
 * Lightweight readability: meta description + the longest run of <p> text.
 */
function bzExtractArticle_(html, finalUrl) {
  var title = bzMetaContent_(html, ['og:title', 'twitter:title'])
    || bzStripHtml_((String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  var desc = bzMetaContent_(html, ['og:description', 'twitter:description', 'description']);
  var clean = String(html)
    .replace(/<(script|style|noscript|svg|header|footer|nav|form)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  var paras = [];
  var re = /<p[^>]*>([\s\S]*?)<\/p>/gi, pm;
  while ((pm = re.exec(clean)) !== null) {
    var t = bzStripHtml_(pm[1]);
    if (t.length >= 40) paras.push(t);
  }
  var body = paras.join('\n\n');
  if (body.length < 80 && desc) body = desc;
  if (desc && body.indexOf(desc) !== 0 && body.length < 400) body = desc + '\n\n' + body;
  var author = bzMetaContent_(html, ['article:author', 'author', 'og:site_name']);
  var published = bzMetaContent_(html, ['article:published_time', 'date', 'publish_date']);
  var pickedImages = bzImageCandidates_(html, finalUrl);
  return {
    title: title, body: body.trim(), subtitle: desc || body.slice(0, 300),
    image: pickedImages[0] || '', images: pickedImages, author: author, published: published
  };
}

function bzFetchText_(url, timeoutMs, extraHeaders) {
  var headers = { 'User-Agent': BUZA_UA, 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8' };
  if (extraHeaders) { for (var k in extraHeaders) headers[k] = extraHeaders[k]; }
  var resp = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true, followRedirects: true,
    headers: headers
  });
  return { code: resp.getResponseCode(), text: resp.getContentText(), finalUrl: url, headers: resp.getAllHeaders() }; // UrlFetchApp has no getFinalUrl() - redirects are followed transparently
}

function bzFetchBytes_(url) {
  var resp = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true, followRedirects: true,
    headers: { 'User-Agent': BUZA_UA, 'Accept': 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8' }
  });
  if (resp.getResponseCode() < 200 || resp.getResponseCode() >= 300) return null;
  return { bytes: resp.getBytes(), contentType: String(resp.getHeaders()['Content-Type'] || '').split(';')[0].trim().toLowerCase() };
}
