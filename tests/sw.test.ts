import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SIZE = 100 * 1024 * 1024;
let onFetch: (e: unknown) => void;
const upstream = vi.fn();

beforeEach(() => {
  upstream.mockReset().mockImplementation(async () => new Response('x', { status: 206 }));
  const page = {
    postMessage: (_m: unknown, [port]: MessagePort[]) => port.postMessage({ value: 'tok', expiresAt: Date.now() + 3.6e6 }),
  };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    self: {
      location: { origin: 'https://app.test' },
      clients: { get: async () => page },
      addEventListener: (name: string, fn: typeof onFetch) => { if (name === 'fetch') onFetch = fn; },
    },
    URL, Response, MessageChannel, setTimeout, clearTimeout, fetch: upstream,
  });
});

function request(path: string, range?: string, mode = 'no-cors'): Promise<Response> {
  return new Promise((resolve) => onFetch({
    clientId: 'c',
    request: { url: `https://app.test${path}`, mode, headers: new Headers(range ? { range } : {}) },
    respondWith: resolve,
  }));
}
const movie = `/drive/abc?type=video%2Fmp4&size=${SIZE}`;

describe('service worker streaming', () => {
  it('caps an open range and adds the token', async () => {
    const res = await request(movie, 'bytes=0-');
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 0-8388607/${SIZE}`);
    expect(upstream.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer tok', Range: 'bytes=0-8388607' });
  });
  it('honors the two byte probe Safari sends', async () => {
    const res = await request(movie, 'bytes=0-1');
    expect(res.headers.get('content-length')).toBe('2');
  });
  it('handles suffix ranges', async () => {
    const res = await request(movie, 'bytes=-500');
    expect(res.headers.get('content-range')).toBe(`bytes ${SIZE - 500}-${SIZE - 1}/${SIZE}`);
  });
  it('rejects a range past the end', async () => {
    expect((await request(movie, `bytes=${SIZE}-`)).status).toBe(416);
  });
  it('refuses HTML and navigations', async () => {
    expect((await request('/drive/abc?type=text%2Fhtml')).status).toBe(400);
    expect((await request(movie, undefined, 'navigate')).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });
  it('retries once on an expired token', async () => {
    upstream.mockResolvedValueOnce(new Response('', { status: 401 }));
    expect((await request(movie, 'bytes=0-1')).status).toBe(206);
    expect(upstream).toHaveBeenCalledTimes(2);
  });
  it('streams sidecar audio files with range support', async () => {
    const audio = `/drive/aud1?type=audio%2Fmp4&size=${SIZE}`;
    const res = await request(audio, 'bytes=0-1023');
    expect(res.status).toBe(206);
    expect(res.headers.get('content-type')).toBe('audio/mp4');
    expect(res.headers.get('content-range')).toBe(`bytes 0-1023/${SIZE}`);
    expect(upstream.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer tok', Range: 'bytes=0-1023' });
  });
});
