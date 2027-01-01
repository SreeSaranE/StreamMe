import * as AuthSession from 'expo-auth-session';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { isSupabaseConfigured, supabase } from './supabase';

WebBrowser.maybeCompleteAuthSession();

const handledAuthCallbacks = new Map<string, Promise<boolean>>();

function getParamFromUrl(url: string, key: string): string | null {
  try {
    const parsed = new URL(url);
    const queryVal = parsed.searchParams.get(key);
    if (queryVal) return queryVal;
    const hash = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
    if (!hash) return null;
    const hashParams = new URLSearchParams(hash);
    return hashParams.get(key);
  } catch {
    return null;
  }
}

async function resolveRedirectUri(): Promise<string> {
  const isExpoGo =
    Constants.appOwnership === 'expo' ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    Boolean(Constants.expoVersion);
  const host = Constants.expoGoConfig?.debuggerHost ?? Constants.expoConfig?.hostUri ?? '';
  const linkingUri = Constants.linkingUri ?? '';
  const initialUrl = await Linking.getInitialURL().catch(() => null);

  const buildExpoGoRedirectUri = (): string => {
    const useExps =
      linkingUri.startsWith('exps://') ||
      Boolean(initialUrl?.startsWith('exps://')) ||
      /(^|\.)on\.expo\.app$/i.test(host);
    const scheme = useExps ? 'exps' : 'exp';

    if (host) {
      return `${scheme}://${host}/--/auth/callback`;
    }
    if (linkingUri.startsWith('exp://') || linkingUri.startsWith('exps://')) {
      const base = linkingUri.replace(/\/--(?:\/.*)?$/, '').replace(/\/+$/, '');
      return `${base}/--/auth/callback`;
    }
    return Linking.createURL('auth/callback', { scheme });
  };

  if (isExpoGo) {
    return buildExpoGoRedirectUri();
  }

  const custom = AuthSession.makeRedirectUri({
    scheme: 'streamme',
    path: 'auth/callback',
  });

  if (custom.startsWith('streamme://')) {
    const canHandleCustom = await Linking.canOpenURL(custom).catch(() => false);
    if (!canHandleCustom) {
      return buildExpoGoRedirectUri();
    }
  }

  return custom;
}

export async function completeAuthFromUrl(url: string): Promise<boolean> {
  const errorDesc =
    getParamFromUrl(url, 'error_description') ?? getParamFromUrl(url, 'error');
  if (errorDesc) {
    throw new Error(errorDesc);
  }

  const code = getParamFromUrl(url, 'code');
  const accessToken = getParamFromUrl(url, 'access_token');
  const refreshToken = getParamFromUrl(url, 'refresh_token');

  if (!code && !(accessToken && refreshToken)) {
    return false;
  }

  const key = code ? `code:${code}` : `token:${accessToken}`;
  const existing = handledAuthCallbacks.get(key);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<boolean> => {
    if (code) {
      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
      if (exchangeError) throw exchangeError;
      return true;
    }

    if (accessToken && refreshToken) {
      const { error: sessionError } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (sessionError) throw sessionError;
      return true;
    }

    return false;
  })().catch((err) => {
    handledAuthCallbacks.delete(key);
    throw err;
  });

  handledAuthCallbacks.set(key, task);
  return task;
}

export async function signInWithGoogle(): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in mobile/.env.',
    );
  }

  const redirectTo = await resolveRedirectUri();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: true,
    },
  });

  if (error) throw error;
  if (!data?.url) throw new Error('Could not start Google sign-in.');

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);

  if (result.type === 'cancel' || result.type === 'dismiss') {
    return;
  }
  if (result.type !== 'success' || !result.url) {
    throw new Error('Google sign-in did not complete.');
  }

  const completed = await completeAuthFromUrl(result.url);
  if (!completed) {
    throw new Error('No authorization code returned from Google sign-in.');
  }
}
