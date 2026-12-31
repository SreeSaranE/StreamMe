# StreamMe Mobile (Expo Development Build)

Expo SDK 58 + Expo Router mobile app sharing pure types, catalog grouping, playback logic, preferences, and API helpers from `../shared/`.

## Setup

1. Copy `.env.example` to `.env` and fill in your Supabase URL and publishable key:

   ```sh
   cp .env.example .env
   ```

2. In **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**, add:

   ```text
   streamme://auth/callback
   exps://*.on.expo.app/**
   ```

   - Use `streamme://auth/callback` for Development Builds.
   - Use `exps://*.on.expo.app/**` when testing in Expo Go with `--tunnel` (Supabase Auth rejects private LAN IPs such as `exp://192.168.x.x:...` and falls back to the web Site URL).

3. Install dependencies (if not already installed):

   ```sh
   npm install
   ```

4. Build and run a Development Build:

   ```sh
   # Android
   npx expo run:android

   # iOS (macOS only)
   npx expo run:ios
   ```

   Or start the dev server once your dev client is installed:

   ```sh
   npm start
   ```

   For quick testing in Expo Go (requires the `exps://*.on.expo.app/**` redirect URL above):

   ```sh
   npx expo start --go --tunnel
   ```

## Architecture & Player

- **Screens:** Home, Browse, Search, My List, Settings, Folder, Collection, Series (Season/`Extra` tabs), History, and Watch.
- **Native playback (`expo-video` + `expo-audio`):** streams directly from Google Drive with `Authorization: Bearer <token>` headers, proactive 1-hour token refresh (with retry backoff and position restore), sidecar `.srt`/`.vtt` cue overlay, embedded and sidecar `.m4a` audio switching, fullscreen landscape lock with safe-area handling, and minimal bottom-bar controls (`1x` speed, `CC` subtitles, audio, next, fullscreen).
- **Auth & storage:** PKCE Google OAuth with a root deep-link listener and UTF-8 chunked `expo-secure-store`. Private Google Drive sidecar posters use `memory` cache only and all `expo-image` caches are cleared on sign-out.

## Scripts

- `npm run typecheck` — run TypeScript type checking (`tsc --noEmit`)
- `npm start` — start Metro for Expo Dev Client
- `npm run android` / `npm run ios` — prebuild & run native dev build
