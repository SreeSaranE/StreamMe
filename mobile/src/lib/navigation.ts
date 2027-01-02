import { router, useNavigation, type Href } from 'expo-router';
import { useCallback } from 'react';

export function encodeParam(value: string): string {
  return encodeURIComponent(value);
}

export function decodeParam(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const BACK_LOCK_TIMEOUT_MS = 400;

let backInFlight = false;
let backResetTimer: ReturnType<typeof setTimeout> | null = null;

export function isBackInFlight(): boolean {
  return backInFlight;
}

export function clearBackInFlight(): void {
  backInFlight = false;
  if (backResetTimer !== null) {
    clearTimeout(backResetTimer);
    backResetTimer = null;
  }
}

export function markBackInFlight(): void {
  clearBackInFlight();
  backInFlight = true;
  backResetTimer = setTimeout(() => {
    backInFlight = false;
    backResetTimer = null;
  }, BACK_LOCK_TIMEOUT_MS);
}

export function useSafeBack(fallback: Href): () => void {
  const navigation = useNavigation();

  return useCallback(() => {
    if (isBackInFlight()) return;
    if (typeof navigation.isFocused === 'function' && !navigation.isFocused()) return;

    markBackInFlight();
    const canGoBack =
      typeof navigation.canGoBack === 'function' ? navigation.canGoBack() : router.canGoBack();
    if (canGoBack) {
      router.back();
    } else {
      router.replace(fallback);
    }
  }, [navigation, fallback]);
}
