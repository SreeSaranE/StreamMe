import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'mylist' }
  | { name: 'history' }
  | { name: 'history-series'; series: string }
  | { name: 'folder'; folder: string }
  | { name: 'collection'; collection: string }
  | { name: 'series'; series: string }
  | { name: 'search'; query: string }
  | { name: 'watch'; id: string }
  | { name: 'settings' }
  | { name: 'admin' }
  | { name: 'not-found'; path: string };

type NavigableRoute = Exclude<Route, { name: 'not-found' }>;

const NAV_EVENT = 'app:navigate';
let inAppDepth = 0;

function safeDecode(segment: string): string | null {
  if (!segment) return null;
  try {
    const decoded = decodeURIComponent(segment);
    return decoded || null;
  } catch {
    return null;
  }
}

export function parseRoute(pathname: string, search = ''): Route {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname || '/';

  if (normalized === '/') return { name: 'home' };
  if (normalized === '/mylist') return { name: 'mylist' };
  if (normalized === '/history') return { name: 'history' };
  if (normalized === '/settings') return { name: 'settings' };
  if (normalized === '/admin') return { name: 'admin' };
  if (normalized === '/search') {
    const params = new URLSearchParams(search);
    return { name: 'search', query: params.get('q') ?? '' };
  }

  if (normalized.startsWith('/history/')) {
    const raw = normalized.slice('/history/'.length);
    if (raw.includes('/')) return { name: 'not-found', path: pathname };
    const series = safeDecode(raw);
    return series ? { name: 'history-series', series } : { name: 'not-found', path: pathname };
  }

  if (normalized.startsWith('/folder/')) {
    const raw = normalized.slice('/folder/'.length);
    if (raw.includes('/')) return { name: 'not-found', path: pathname };
    const folder = safeDecode(raw);
    return folder ? { name: 'folder', folder } : { name: 'not-found', path: pathname };
  }

  if (normalized.startsWith('/collection/')) {
    const raw = normalized.slice('/collection/'.length);
    if (raw.includes('/')) return { name: 'not-found', path: pathname };
    const collection = safeDecode(raw);
    return collection ? { name: 'collection', collection } : { name: 'not-found', path: pathname };
  }

  if (normalized.startsWith('/series/')) {
    const raw = normalized.slice('/series/'.length);
    if (raw.includes('/')) return { name: 'not-found', path: pathname };
    const series = safeDecode(raw);
    return series ? { name: 'series', series } : { name: 'not-found', path: pathname };
  }

  if (normalized.startsWith('/watch/')) {
    const raw = normalized.slice('/watch/'.length);
    if (raw.includes('/')) return { name: 'not-found', path: pathname };
    const id = safeDecode(raw);
    return id ? { name: 'watch', id } : { name: 'not-found', path: pathname };
  }

  return { name: 'not-found', path: pathname };
}

export function routePath(route: NavigableRoute): string {
  switch (route.name) {
    case 'home':
      return '/';
    case 'mylist':
      return '/mylist';
    case 'history':
      return '/history';
    case 'history-series':
      return `/history/${encodeURIComponent(route.series)}`;
    case 'settings':
      return '/settings';
    case 'admin':
      return '/admin';
    case 'folder':
      return `/folder/${encodeURIComponent(route.folder)}`;
    case 'collection':
      return `/collection/${encodeURIComponent(route.collection)}`;
    case 'series':
      return `/series/${encodeURIComponent(route.series)}`;
    case 'watch':
      return `/watch/${encodeURIComponent(route.id)}`;
    case 'search': {
      const q = route.query;
      return q ? `/search?q=${encodeURIComponent(q)}` : '/search';
    }
  }
}

export function navigate(to: string, opts?: { replace?: boolean }): void {
  if (typeof window === 'undefined') return;
  const prevPath = window.location.pathname;
  const current = prevPath + window.location.search;
  if (to === current) return;

  if (opts?.replace) {
    window.history.replaceState(null, '', to);
  } else {
    window.history.pushState(null, '', to);
    inAppDepth += 1;
  }

  if (window.location.pathname !== prevPath) {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  window.dispatchEvent(new Event(NAV_EVENT));
}

export function goBack(fallback = '/'): void {
  if (typeof window === 'undefined') return;
  if (inAppDepth > 0) {
    window.history.back();
  } else {
    navigate(fallback, { replace: true });
  }
}

function readCurrentRoute(): Route {
  if (typeof window === 'undefined') return { name: 'home' };
  return parseRoute(window.location.pathname, window.location.search);
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(readCurrentRoute);

  useEffect(() => {
    let lastPath = window.location.pathname;
    const sync = () => {
      const nextPath = window.location.pathname;
      if (nextPath !== lastPath) {
        lastPath = nextPath;
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      setRoute(readCurrentRoute());
    };
    const onPopState = () => {
      inAppDepth = Math.max(0, inAppDepth - 1);
      sync();
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener(NAV_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener(NAV_EVENT, sync);
    };
  }, []);

  return route;
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
  replace?: boolean;
}

export function Link({ to, replace, onClick, target, ...rest }: LinkProps) {
  function handleClick(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      (target && target !== '_self')
    ) {
      return;
    }
    e.preventDefault();
    navigate(to, { replace });
  }

  return <a href={to} target={target} onClick={handleClick} {...rest} />;
}
