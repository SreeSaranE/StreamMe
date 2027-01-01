import { describe, expect, it } from 'vitest';
import { parseRoute, routePath } from '../src/router.tsx';

describe('parseRoute', () => {
  it('parses static routes and trailing slashes', () => {
    expect(parseRoute('/')).toEqual({ name: 'home' });
    expect(parseRoute('/mylist')).toEqual({ name: 'mylist' });
    expect(parseRoute('/mylist/')).toEqual({ name: 'mylist' });
    expect(parseRoute('/history')).toEqual({ name: 'history' });
    expect(parseRoute('/settings')).toEqual({ name: 'settings' });
    expect(parseRoute('/admin')).toEqual({ name: 'admin' });
    expect(parseRoute('/admin/')).toEqual({ name: 'admin' });
  });

  it('parses search queries', () => {
    expect(parseRoute('/search')).toEqual({ name: 'search', query: '' });
    expect(parseRoute('/search', '?q=elf')).toEqual({ name: 'search', query: 'elf' });
    expect(parseRoute('/search', '?q=one+day')).toEqual({ name: 'search', query: 'one day' });
  });

  it('parses encoded folder and watch params', () => {
    expect(parseRoute('/folder/Movies')).toEqual({ name: 'folder', folder: 'Movies' });
    expect(parseRoute('/folder/Action%20%2F%202024')).toEqual({
      name: 'folder',
      folder: 'Action / 2024',
    });
    expect(parseRoute('/collection/How%20to%20Train%20Your%20Dragon')).toEqual({
      name: 'collection',
      collection: 'How to Train Your Dragon',
    });
    expect(parseRoute('/series/Dark')).toEqual({
      name: 'series',
      series: 'Dark',
    });
    expect(parseRoute('/watch/abc123')).toEqual({ name: 'watch', id: 'abc123' });
  });

  it('returns not-found for unknown paths and malformed encoding', () => {
    expect(parseRoute('/nope')).toEqual({ name: 'not-found', path: '/nope' });
    expect(parseRoute('/folder/%E0%A4%A')).toEqual({ name: 'not-found', path: '/folder/%E0%A4%A' });
    expect(parseRoute('/watch/a/b')).toEqual({ name: 'not-found', path: '/watch/a/b' });
    expect(parseRoute('/folder/')).toEqual({ name: 'not-found', path: '/folder/' });
    expect(parseRoute('/watch/')).toEqual({ name: 'not-found', path: '/watch/' });
  });
});

describe('routePath', () => {
  it('generates canonical paths and round-trips through parseRoute', () => {
    const cases = [
      { name: 'home' as const },
      { name: 'mylist' as const },
      { name: 'history' as const },
      { name: 'settings' as const },
      { name: 'admin' as const },
      { name: 'folder' as const, folder: 'Action / 2024' },
      { name: 'collection' as const, collection: 'How to Train Your Dragon' },
      { name: 'series' as const, series: 'Dark' },
      { name: 'watch' as const, id: 'file_123' },
      { name: 'search' as const, query: 'the sixth sense' },
      { name: 'search' as const, query: '' },
    ];

    for (const r of cases) {
      const full = routePath(r);
      const [pathname, rawSearch] = full.split('?');
      expect(parseRoute(pathname, rawSearch ? `?${rawSearch}` : '')).toEqual(r);
    }

    expect(routePath({ name: 'home' })).toBe('/');
    expect(routePath({ name: 'mylist' })).toBe('/mylist');
    expect(routePath({ name: 'history' })).toBe('/history');
    expect(routePath({ name: 'settings' })).toBe('/settings');
    expect(routePath({ name: 'admin' })).toBe('/admin');
    expect(routePath({ name: 'search', query: '' })).toBe('/search');
    expect(routePath({ name: 'folder', folder: 'Action / 2024' })).toBe('/folder/Action%20%2F%202024');
    expect(routePath({ name: 'collection', collection: 'How to Train Your Dragon' })).toBe('/collection/How%20to%20Train%20Your%20Dragon');
    expect(routePath({ name: 'series', series: 'Dark' })).toBe('/series/Dark');
    expect(routePath({ name: 'watch', id: 'abc123' })).toBe('/watch/abc123');
  });
});
