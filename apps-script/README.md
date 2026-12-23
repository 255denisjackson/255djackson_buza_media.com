# Buza Media on Apps Script (Excel database backend)

All Supabase functions are rebuilt here as **Google Apps Script** talking to the
**“Buza Media — Database (Excel)”** Google Sheet (`1RmkKLhoLsOVyeiyo2hgVT0tjp7DjuKyTDl51dLhUQmA`).
Full table/function map: [`../sheets/schema.md`](../sheets/schema.md).

Files: `Code.gs` (router, articles, fetch-trending, downloads, search, translate…),
`Feed.gs` (RSS/image/article-extraction ported from `fetch-trending/feed.ts`),
`Social.gs` (Meta/YouTube/TikTok auto-posting).

## Deploy in ~10 minutes (one time)

1. Open the database Sheet → **Extensions → Apps Script**. Delete any starter code.
2. Paste each file in: create `Code.gs`, `Feed.gs`, `Social.gs` with the repo contents.
   Project Settings → Time zone: `(GMT+03:00) Africa/Dar es Salaam`.
3. **Project Settings → Script properties** — add:
   | Property | Value |
   |---|---|
   | `SHEET_ID` | `1RmkKLhoLsOVyeiyo2hgVT0tjp7DjuKyTDl51dLhUQmA` (already the fallback in Code.gs) |
   | `ADMIN_TOKEN` | a long random password — the website/admin calls send this |
   | `CRON_SECRET` | another long random password (triggers/external cron) |
   | `META_ACCESS_TOKEN` | Facebook Page access token (auto-posting) |
   | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REFRESH_TOKEN` | YouTube OAuth (see below) |
   | `YOUTUBE_API_KEY` | optional, for `searchYoutube` |
   | `OPENAI_API_KEY` | optional; without it translation uses the free MyMemory API |
   | `TIKTOK_ACCESS_TOKEN` (+ `TIKTOK_CLIENT_KEY`/`TIKTOK_CLIENT_SECRET`) | TikTok auto-posting |
4. Run `bzMenuHealth_` once (Run ▶) and accept the permissions (Sheet + Drive + URL fetch).
   Also run `bzSetupTabs_` once if any tab is missing.
5. **Deploy → New deployment → Web app**: Execute as **Me**, Who has access: **Anyone**.
   Copy the `/exec` URL.
6. In the repo, paste that URL into `sheets-config.js` (`BUZA_SHEET_API_URL`) and the token into
   `BUZA_SHEET_ADMIN_TOKEN`, commit. The Admin buttons (fetch trending, search news, social poster)
   now run on Apps Script. Until you do this, the site keeps using Supabase — nothing breaks.
7. In the Script editor run `bzInstallTriggers_` once. This installs:
   - every **3 hours**: auto-research trending topics + fetch RSS sources (`bzCronFetchTrending_`)
   - every **5 minutes**: post due videos (`bzCronVideoQueue_`)
   - every **hour**: download queued articles + post queued articles (`bzCronQueues_`)
   Or use the Sheet menu **Buza Media → Install auto triggers**.

## Doing the jobs by hand in the Sheet

Sheet menu **Buza Media**: Download trending stories now · Auto-research trending topics ·
Download article from URL… · Post due videos/articles now · Health check.

## Calling actions (GET, JSONP-friendly)

`…/exec?action=downloadArticle&url=https://…&token=ADMIN_TOKEN`
`…/exec?action=fetchTrending&token=ADMIN_TOKEN`
`…/exec?action=searchNews&q=Simba+SC` (public, no token)
`…/exec?action=getArticles&status=published&limit=20&callback=myFn` (public)

Public (no token): health, getArticles, getArticle, categories, getSettings (public keys),
searchNews, searchYoutube, liveScores, recordView, toggleLike, push subscribe, translateEn, makeJoke, share.
Everything else needs `token=ADMIN_TOKEN` (or `CRON_SECRET`).

## YouTube connection

1. Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web application).
   Authorized redirect URI: `https://developers.google.com/oauthplayground`.
2. Enable **YouTube Data API v3**.
3. Open `…/exec?action=youtubeApi&subaction=authUrl&token=ADMIN_TOKEN`, sign in, allow.
   In the OAuth playground (step 2, “Exchange authorization code for tokens”) get the
   **refresh token** and save it as `GOOGLE_REFRESH_TOKEN`. Scopes:
   `https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube`

## Auto-posting videos

Upload the mp4 to the Drive folder **Buza Media/social-videos**, then queue it:
`action=scheduleVideo&drive_url=<file id or public link>&caption=…` (or add a row to `video_queue` yourself).
The 5-minute trigger posts it to Facebook + Instagram (Reel finishes on a later run) and YouTube rows via `yt_queue`.
`action=prepareVideoUpload` creates the Drive placeholder and returns its id.

## Known limits (temporary database)

Browser in-page video uploads, per-user logins, and real WebPush sending need extra pieces
(Drive upload UI, a login action, ECDSA signing) — see “Known limits” in `../sheets/schema.md`.
Articles, trending fetch, downloads, queues, settings, views/likes, search and Meta/YouTube/TikTok
posting all work from the Sheet + Apps Script today.
