# Supabase → Google Sheets (Excel) → Apps Script map

New temporary database: **Buza Media — Database (Excel)**
https://docs.google.com/spreadsheets/d/1RmkKLhoLsOVyeiyo2hgVT0tjp7DjuKyTDl51dLhUQmA/edit
(ID `1RmkKLhoLsOVyeiyo2hgVT0tjp7DjuKyTDl51dLhUQmA`, timezone Africa/Dar_es_Salaam)

Backend: the Apps Script project in [`../apps-script/`](../apps-script/README.md) (`Code.gs` + `Feed.gs` + `Social.gs`), deployed as a Web App.
Browser client: [`../sheets-api.js`](../sheets-api.js) + [`../sheets-config.js`](../sheets-config.js).
GitHub sync: [`../tools/sync-from-sheet.mjs`](../tools/sync-from-sheet.mjs) Sheet → `data/articles/*.json` → `build-seo.mjs` → website.

## Tables → tabs (same columns, same order)

| Supabase table | Sheet tab | Notes |
|---|---|---|
| `articles` (34 cols) | `articles` | + `category` name column (the GitHub JSON already stores the name). `tags`/`results` are JSON text. Booleans `TRUE`/`FALSE`. Dates ISO 8601. |
| `categories` (8 rows) | `categories` | Seeded from Supabase. |
| `news_sources` (36 rows) | `news_sources` | Seeded from Supabase, `enabled`/`priority` as TRUE/FALSE. |
| `site_settings` | `site_settings` | `value` is JSON text (same as jsonb). Seeded: ai_config, site_base_url, social_mentions, max_story_age_hours, vapid_public_key, social_links + `social_auto_paused`/`social_rest_until` used by index.html. |
| `trending_runs`, `job_locks` | same names | Job lock = a row + `locked_until` timestamp. |
| `admins` | `admins` | Sheet version also has `email`/`label` for humans. Actual web-app auth = `ADMIN_TOKEN` Script Property. |
| `app_secrets` | `app_secrets` | **Names only.** Real values live in Apps Script Script Properties. Never share this Sheet. |
| `social_accounts`, `social_credentials` | same names | Accounts seeded (facebook 425149840678607, instagram 17841475476934587). Tokens blank — put them in Script Properties (`META_ACCESS_TOKEN`…) or this tab, privately. |
| `social_posts`, `tiktok_posts`, `video_queue` | same names | Queues drive auto-posting. `video_queue` gains `drive_url` (Drive file id/link replaces the Supabase `social-videos` bucket path). |
| `push_subscriptions`, `article_likes`, `daily_reports`, `ai_generations` | same names | `article_likes` backs the `toggle_like` RPC. |
| `yt_queue` (frontend-only table) | `yt_queue` | YouTube schedule tab. |
| `match_streams`, `live_goal_posts` (frontend) | same names | Live football pages. A `match_streams` row with empty `url` = match listed on Buza only (no stream); a filled `url` must be a licensed link the admin saved. |
| `creators`, `creator_dbs`, `creator_plans`, `creator_contacts`, `creator_banners`, `creator_credentials`, `central_access` (creator.html, other DB) | same names | Covered by the generic `listRows`/`upsertRow`/`deleteRow` actions. |
| — | `download_queue` | **New.** URLs waiting to be downloaded as articles (`autoResearchTrending` fills it). |
| — | `auto_post_queue` | **New.** Articles waiting to be posted to social platforms. |
| — | `logs` | **New.** Every background run logs here. |
| — | `README` | How the workbook works + the spreadsheet ID. |

Storage buckets → Drive folders under `Buza Media/`:
`article-images` → `article-images` (mirrored pictures), `social-videos` → `social-videos`, `creator-media`/`creator-banners` → same-named folders if the creator pages are ported.

## RPCs → Apps Script actions

| Supabase RPC | Apps Script action |
|---|---|
| `is_admin` | token check (`ADMIN_TOKEN` / `CRON_SECRET`) in `bzIsAdminParam_` |
| `acquire_job_lock` | `bzAcquireJobLock_` (job_locks tab) |
| `record_view`, `toggle_like` | `recordView`, `toggleLike` |
| `save_push_subscription`, `delete_push_subscription` | `savePushSubscription`, `deletePushSubscription` |
| `schedule_video`, `schedule_youtube` | `scheduleVideo`, `scheduleYoutube` |
| `touch_creator` | `upsertRow` on `creators` (generic) |

## Edge Functions → Apps Script actions

| Supabase function | Apps Script action(s) | File |
|---|---|---|
| `fetch-trending` (+ `mirror_url`) | `fetchTrending`, `mirrorImage` | Code.gs + Feed.gs |
| `social-poster` | `socialPoster` | Social.gs |
| `social-post-video` (prepare/start/finish) | `prepareVideoUpload`, `socialPostVideo` (subaction=start/finish) | Social.gs |
| `social-post-image` | `socialPostImage` | Social.gs |
| `video-queue-poster` | `videoQueuePoster` (+ cron trigger every 5 min) | Social.gs |
| `youtube-api` | `youtubeApi` | Social.gs |
| `tiktok-api` | `tiktokApi` | Social.gs |
| `search-news` | `searchNews` (Google News + Bing News RSS) | Code.gs |
| `search-youtube` | `searchYoutube` (YouTube API if `YOUTUBE_API_KEY`, else search RSS) | Code.gs |
| `translate-en` | `translateEn` (OpenAI if key set, else MyMemory free) | Code.gs |
| `make-joke` | `makeJoke` | Code.gs |
| `share` | `share` | Code.gs |
| `live-scores` / `football-live` | `liveScores` (TheSportsDB free) | Code.gs |
| `send-push` | `sendPush` (queues + logs; see Known limits) | Code.gs |
| `social-match-queue`, `creator-connect`, `creator-post-now`, `creator-db` | generic `listRows`/`upsertRow`/`deleteRow` + queues above | Code.gs |
| `debug-net`, `tt-probe` | — (diagnostics, not needed) | — |

## New functions you asked for

- **Download articles**: `downloadArticle?url=…` turns any article URL into a Sheet row (title, body, picture copied to Drive, source credit, dedupe). `downloadArticle` also accepts a feed via `processDownloadQueue`. Sheet menu: **Buza Media → Download article from URL…**
- **Auto-search trending stories**: `autoResearchTrending` searches the `trending_queries` setting (defaults: Tanzania habari, Simba, Yanga, Taifa Stars, Diamond Platnumz, NBC Premier League, Bongo Fleva…) on Google/Bing News, queues new links in `download_queue`, and downloads them. Runs inside the 3-hour trigger.
- **Auto-post**: `fetchTrending` publishes to the website; set `auto_post=1` on a download (or add rows to `auto_post_queue`) to also post the article photo+caption to Facebook/Instagram. Due videos in `video_queue`/`yt_queue` post automatically every 5 minutes. `site_settings.social_auto_paused=true` pauses article auto-posting (same key the website already uses).
- **Auto-search**: `searchNews` / `searchYoutube` actions, used by the Admin “add by search” buttons.

## Known limits of the temporary Sheet database (honest list)

1. **Size/speed**: a Sheet tab is fine to ~10k rows; reads scan the tab. The GitHub JSON copy (`data/articles/`) remains the website’s fast path and the archive — the Sheet is the working database. Full 1,634-story import: `node tools/articles-to-csv.mjs` then File → Import.
2. **Browser uploads**: Video Studio’s in-browser recording upload used Supabase signed URLs. Apps Script/Drive has no equivalent one-liner; upload the file to the Drive `social-videos` folder and queue it by file id/link (`prepareVideoUpload` creates the placeholder and returns the id). A Drive-picker UI is the follow-up.
3. **WebPush sending**: subscriptions are stored and `sendPush` queues/logs them, but real VAPID signing (ECDSA P-256) is not available in vanilla Apps Script. Sending stays on the old Supabase `send-push` (or a tiny worker) until a signing library is added.
4. **Auth**: Supabase Auth users (admins/creators login) are replaced for now by `ADMIN_TOKEN`; the Sheet `admins`/`creators` tabs record who people are. Restoring per-user logins means adding a small login action later.
5. **Apps Script quota**: 6-minute runs, ~90 min/day URL-fetch time on free accounts. `fetchTrending` caps at 80 new stories/run and 4 minutes, same idea as the Supabase version.

## Admin login (added 2026-12-23)

| Supabase Auth | Excel backend |
|---|---|
| Auth users + `admins` check | `admins` tab: `email, password_hash=SHA256(salt:password), salt, role (superadmin/admin), active, last_login_at, failed_logins, locked_until` |
| Session JWT | `admin_sessions` tab (random token, 7 days); `adminLogin` (challenge–proof, plain password never sent), `adminMe`, `adminLogout` |
| First admin / password reset | Sheet menu **Buza Media → Create / reset admin…**, `admin.html` first-time form, or `setupAdmin` (bootstrap while empty, then ADMIN_TOKEN) |

Admin panel: **`admin.html`** (login + today's-news fetch with pictures, compose/publish/edit/feature/
delete, search & download news, auto-post toggle & queues, social links, trending topics, live scores,
match streams, admins, logs). The main-hall login in `index.html` also accepts Excel admins when
`BUZA_SHEET_API_URL` is set (tried first, Supabase fallback kept).
