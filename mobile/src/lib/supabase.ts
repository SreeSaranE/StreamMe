import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';

const MAX_CHUNK_BYTES = 1800;

function utf8ByteLengthOfCodePoint(cp: number): number {
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  if (cp <= 0xffff) return 3;
  return 4;
}

function splitIntoUtf8Chunks(value: string, maxBytes: number): string[] {
  if (!value) return [''];
  const chunks: string[] = [];
  let start = 0;
  let byteCount = 0;
  let i = 0;

  while (i < value.length) {
    const cp = value.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const charBytes = utf8ByteLengthOfCodePoint(cp);

    if (byteCount + charBytes > maxBytes && i > start) {
      chunks.push(value.slice(start, i));
      start = i;
      byteCount = 0;
    }

    byteCount += charBytes;
    i += step;
  }

  if (start < value.length) {
    chunks.push(value.slice(start));
  }
  return chunks;
}

async function readChunkCount(key: string): Promise<number> {
  const raw = await SecureStore.getItemAsync(`${key}.count`);
  const parsed = raw ? Number(raw) : 0;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}

async function deleteChunks(key: string, startIndex: number, totalCount: number): Promise<void> {
  const tasks: Promise<void>[] = [];
  for (let i = startIndex; i < totalCount; i++) {
    tasks.push(SecureStore.deleteItemAsync(`${key}.chunk.${i}`));
  }
  await Promise.all(tasks);
}

// SecureStore enforces a 2048-byte limit per key, so large Supabase session JSON
// is split across numbered chunks with stale-chunk cleanup on overwrite/remove.
const chunkedSecureStore = {
  async getItem(key: string): Promise<string | null> {
    const count = await readChunkCount(key);
    if (count === 0) {
      return SecureStore.getItemAsync(key);
    }
    const chunks = await Promise.all(
      Array.from({ length: count }, (_, i) => SecureStore.getItemAsync(`${key}.chunk.${i}`)),
    );
    if (chunks.some((c) => c === null)) return null;
    return chunks.join('');
  },

  async setItem(key: string, value: string): Promise<void> {
    const prevCount = await readChunkCount(key);
    const nextChunks = splitIntoUtf8Chunks(value, MAX_CHUNK_BYTES);

    if (nextChunks.length <= 1) {
      await SecureStore.setItemAsync(key, value);
      if (prevCount > 0) {
        await Promise.all([
          SecureStore.deleteItemAsync(`${key}.count`),
          deleteChunks(key, 0, prevCount),
        ]);
      }
      return;
    }

    await Promise.all(
      nextChunks.map((chunk, i) => SecureStore.setItemAsync(`${key}.chunk.${i}`, chunk)),
    );
    await SecureStore.setItemAsync(`${key}.count`, String(nextChunks.length));
    await SecureStore.deleteItemAsync(key);
    if (prevCount > nextChunks.length) {
      await deleteChunks(key, nextChunks.length, prevCount);
    }
  },

  async removeItem(key: string): Promise<void> {
    const prevCount = await readChunkCount(key);
    await Promise.all([
      SecureStore.deleteItemAsync(key),
      SecureStore.deleteItemAsync(`${key}.count`),
      prevCount > 0 ? deleteChunks(key, 0, prevCount) : Promise.resolve(),
    ]);
  },
};

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabasePublishableKey || 'placeholder-key',
  {
    auth: {
      storage: chunkedSecureStore,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  },
);

let appStateListenerRegistered = false;

export function registerSupabaseAppStateListener(): void {
  if (appStateListenerRegistered) return;
  appStateListenerRegistered = true;
  if (AppState.currentState === 'active') {
    supabase.auth.startAutoRefresh();
  }
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
