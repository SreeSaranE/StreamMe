# StreamMe

A small streaming web app (plus companion Expo mobile app in `mobile/`) for the videos in a Google Drive folder named `media`.
React front end on static hosting, Supabase for sign-in and data, no server of your own.

## Feasibility and limitations

**Verdict: feasible for direct play. It is not a Jellyfin replacement if your files need transcoding.**

### Streaming from Drive

| Topic | Reality |
| --- | --- |
| Seeking | Works. The Drive API accepts HTTP `Range` requests. |
| Authentication | `<video>` / `<audio>` cannot send an `Authorization` header. A service worker (`public/sw.js`) adds it. |
| Transcoding | None. Drive sends the original file, so your connection must keep up with its bitrate. |
| Quotas | Drive can temporarily refuse downloads of a file that was fetched very heavily. This is unlikely with 5 users. |
| Google AI Pro | Gives you storage. It does not change what the browser can play. |

### Browser playback

| File | Result |
| --- | --- |
| MP4 with H.264 video and AAC audio | Plays everywhere. Recommended. |
| MKV | Unreliable, especially on iPhone. Convert to MP4. |
| HEVC / H.265 | Depends on the device's hardware. |
| AC3, DTS, TrueHD audio | Often silent or fails. Convert to AAC. |
| Subtitles inside the file | Not shown. Use a `.srt` or `.vtt` file next to the movie. |
| Multiple audio tracks inside the file | Selectable natively in Safari only. For all browsers, use sidecar `.m4a` files (auto-extracted by `prepare-media.sh`). |

To repackage an MKV that already has H.264 video, without re-encoding the picture:

```sh
ffmpeg -i in.mkv -map 0:v:0 -map 0:a:0 -c:v copy -c:a aac -ac 2 -b:a 192k -movflags +faststart out.mp4
```

For recursive batch auditing and conversion (parallelized, auto-skips already compatible files, extracts embedded text `.srt` subtitles and secondary `.m4a` audio tracks unless `--no-subs` / `--no-extra-audio` is passed, and uses NVENC/VAAPI hardware encoding only when video isn't H.264):

```sh
./scripts/prepare-media.sh --audit /path/to/Movies
./scripts/prepare-media.sh /path/to/Movies
```

### Authentication design

Reading your Drive with your own Google login would need the restricted `drive.readonly`
scope. That brings an "unverified app" warning, refresh tokens that expire weekly while the
app is in testing mode, and tokens that can read your **entire** Drive.

This app uses a **service account** instead:

1. You share only the `media` folder with it, as Viewer.
2. A Supabase Edge Function holds its key and gives authorized users a one-hour, read-only token.
3. Users sign in with Google using only basic profile and email.

```
Browser ── Google sign-in ──> Supabase Auth
Browser ── "token" / "sync" ──> Edge Function "media" ──> Google
Browser ── video bytes (Range) ─────────────────────────> Google Drive
```

Video never passes through Supabase or your web host.

### Security notes

- An authorized user could copy the one-hour token from their browser and download anything
  in `media`. Put only content they may have in that folder.
- Removing someone stops new tokens. A token they already hold lasts up to one hour.
- The 5-user limit is enforced in the database. Every table has row level security.

### Other limits

- A free Supabase project pauses after about a week without activity. Restore it from the dashboard.

## Setup

You need Node 22 or newer, and free Google Cloud, Supabase and Cloudflare accounts.

### 1. Google Cloud

1. Create a project at <https://console.cloud.google.com> and enable the **Google Drive API**.
2. Go to **IAM & Admin → Service Accounts**, create one (no roles needed), then
   **Keys → Add key → JSON**. Keep this file outside this folder. It is a password.
3. In Google Drive, share the `media` folder with the service account's email address as **Viewer**.
4. Go to **Google Auth Platform**, set the audience to **External**, and publish the app.
   Add no Drive scopes.
5. Under **Clients**, create an **OAuth client ID** of type **Web application** with this
   redirect URI: `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`
   (the project reference comes from step 2 below).

### 2. Supabase

1. Create a project at <https://supabase.com>.
2. **Authentication → Sign In / Providers**: enable **Google** with the client ID and secret
   from step 1.5. **Disable the Email provider.**
3. **SQL Editor**: run `supabase/migrations/20261224000000_init.sql`, `supabase/migrations/20261226000000_tmdb_metadata.sql`, `supabase/migrations/20261226000001_user_limit_5.sql`, `supabase/migrations/20261226000002_multi_tracks.sql`, `supabase/migrations/20261226000003_franchises_and_series.sql`, `supabase/migrations/20261230000000_normalize_series.sql`, `supabase/migrations/20261230000001_movies_available_index.sql`, `supabase/migrations/20261230000002_drop_subtitle_file_id.sql`, `supabase/migrations/20270101000000_online_subtitles.sql`, then `supabase/migrations/20270101000001_admin_users.sql`.
4. In the SQL editor, add up to 5 people (lowercase Google addresses). New users default to `is_admin = false`; promote admins directly in the DB:

   ```sql
   insert into public.allowed_users (email) values
     ('you@gmail.com'),
     ('family@gmail.com');

   update public.allowed_users
     set is_admin = true
     where email = 'you@gmail.com';
   ```

5. Deploy the function:

   ```sh
   npx supabase login
   npx supabase functions deploy media --project-ref YOUR-PROJECT-REF --no-verify-jwt
   ```

6. **Edge Functions → Secrets**, add:

   | Name | Value |
   | --- | --- |
   | `GOOGLE_SERVICE_ACCOUNT` | the whole contents of the JSON key file |
   | `ALLOWED_ORIGIN` | your site URL(s), comma separated, no trailing slash |
   | `DRIVE_FOLDER_ID` | optional: the last part of the folder's URL. Needed only if several folders are named `media`. |
   | `TMDB_TOKEN` | optional: TMDB Read Access Token (or API key) to auto-fetch movie posters, descriptions, and TMDB IDs during sync. |
   | `SUBDL_API_KEY` | optional: SubDL API key (free tier: 2,000 searches/day, 50 downloads/day) for auto-fetching and searching online subtitles. |
   | `OPENSUBTITLES_API_KEY` | optional: OpenSubtitles REST API v1 key used as a fallback subtitle provider. |
   | `OPENSUBTITLES_USERNAME` / `OPENSUBTITLES_PASSWORD` | optional: OpenSubtitles free account credentials to increase the fallback daily limit from 10 to 20 downloads/day. |

### 3. Run locally

Copy `.env.example` to `.env` and fill in the project URL and **publishable** key
(**Project Settings → API Keys**). Add `http://localhost:5173` to `ALLOWED_ORIGIN` and to
**Authentication → URL Configuration → Redirect URLs**.

```sh
npm install
npm run dev
```

### 4. Deploy to Cloudflare Pages

**Option A — Git-connected (Dashboard):**

1. Go to **Workers & Pages → Create → Pages → Connect to Git** and select your repo.
2. Configure the build:
   - **Production branch:** `main`
   - **Framework preset:** `None` (or Vite)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Add environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `NODE_VERSION=22`.

**Option B — CLI quick deploy:**

```sh
npm run build
npx wrangler pages deploy dist --project-name streamme
```

The CLI build reads `.env`, so no hosting variables are needed.

Then take the `https://<project>.pages.dev` URL it prints and:

1. Set it as **Site URL** and add it to **Redirect URLs** in Supabase.
2. Add it to the `ALLOWED_ORIGIN` secret.

On your phone, open the URL and choose **Add to Home Screen**.

### 5. Mobile app (Expo)

An isolated Expo SDK 58 app lives in `mobile/` and shares pure TypeScript types, catalog grouping, playback helpers, preferences, and API core logic from `shared/`. The root web build and Cloudflare Pages deployment are untouched.

- Copy `mobile/.env.example` to `mobile/.env` and set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- Add `streamme://auth/callback` (Development Build) and `exps://*.on.expo.app/**` (Expo Go `--tunnel`) to **Authentication → URL Configuration → Redirect URLs** in Supabase.
- Native playback streams directly from Google Drive using `Authorization: Bearer <token>` headers (no Service Worker needed). See [`mobile/README.md`](mobile/README.md) for setup and run commands.

## Using it

- Add videos to `media` (top-level subfolders become sidebar links and Home rows). The library rescans when opened based on your auto-sync setting (`10m` / `30m` / `Off`, default `10m`), or when you tap **Refresh**.
- Franchises (collections): group 2+ sequels inside a subfolder, e.g. `media/Movies/How to Train Your Dragon/HTTYD (2010).mp4` → collapses into one collection card sorted by year (single-movie subfolders stay standalone).
- Web series: put episodes inside `media/Series/<Show Name>/Season 1/<Show> S01E01.mp4` (works with or without a `Season` subfolder if filenames use `S01E01`/`1x01`). TMDB fetches show poster & overview once per series.
- Pages & routes: `/` (Home), `/mylist`, `/history`, `/history/:name` (grouped series watch history), `/folder/:name`, `/collection/:name`, `/series/:name`, `/search?q=...` (press `/` or `Cmd/Ctrl+K` to focus search), `/watch/:id` (player), `/settings` (account row at the bottom of the sidebar), and `/admin` (**Administration**, shown between Refresh and your email only for `is_admin` users).
- Settings (`/settings`) controls theme (`Light` / `Dark` / `System`), playback defaults (resume, auto-play next, auto-subtitles, subtitle size, skip interval, default speed), and **Sign out**.
- Administration (`/admin`, admin users only) shows media counts (movies, series, episodes), library maintenance (Google Drive sync, TMDB metadata refresh, auto-sync interval), and a subtitle audit where you can filter missing/cached items or by series, batch-download missing subtitles, run a manual per-item search, download cached online subtitles locally with Drive-matching sidecar filenames, delete cached rows, or run **Clean up redundant cache** to remove cached online subtitles already present in Drive.
- Player shortcuts: `Space`/`K` (play/pause), `←`/`→` or `J`/`L` (skip by your configured interval), `0–9` (jump 0%–90%), `↑`/`↓` (volume), `<`/`>` (speed), `M` (mute), `C` (subtitles), `F` (fullscreen), `Shift+N` (next), `?` (shortcuts), and `Esc` (close menu / back). Series episodes also have an in-player **Episodes** drawer, and subtitle size (`S`/`M`/`L`) is adjustable directly from the **CC** menu.
- Poster: auto-fetched from TMDB when `TMDB_TOKEN` is set (and descriptions too). A sidecar image with the same name, such as `Arrival (2016).jpg` beside `Arrival (2016).mp4`, overrides TMDB.
- Subtitles: add one or more sidecar files next to the video, such as `Arrival (2016).en.srt`, `Arrival (2016).en.sdh.srt`, or `Arrival (2016).hi.srt` (`.vtt` also works). When no sidecar exists and `SUBDL_API_KEY` (or `OPENSUBTITLES_API_KEY`) is configured, the player auto-fetches English subtitles on play (cached in Supabase Postgres for all users) and lets you search, download, save locally (named to match Drive sidecar conventions), or remove cached subtitles from the **CC** menu.
- Audio tracks: put alternate language audio sidecars next to the video, such as `Arrival (2016).hi.m4a` (`.aac`, `.mp3`, `.ogg`, `.opus` also work). Works across Chrome, Firefox, Edge, and Safari; embedded multi-audio inside an MP4 is also selectable natively in Safari.
- Your position is saved every 10 seconds and when you pause, seek or leave.
- Font & weights are configured in one file: `src/typography.ts` (automatically injected into `index.html` and CSS variables).

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `No "media" folder found` | Share the folder with the service account email. |
| "This Google account is not authorized" | Add the address to `allowed_users`. |
| Request blocked by CORS | `ALLOWED_ORIGIN` must match the site URL exactly. |
| "Streaming did not start" | Reload normally. A forced reload bypasses service workers. |
| File will not play | Check codecs with `ffprobe file`, then convert as above. |
| Cannot create a service account key | Your Google organization blocks it. Use a project under a personal account. |

## Development

```sh
npm test                        # title parsing, TMDB matching, subtitle cue parsing, multi-track audio/subtitles, pagination, resume logic, routing, preferences, typography, service worker ranges
npm run build                   # web type check and production build
cd mobile && npm run typecheck  # mobile TypeScript type check
```
