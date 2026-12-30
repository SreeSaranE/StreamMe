import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SIZE = 100 * 1024 * 1024;
let onFetch: (e: unknown) => void;
const upstream = vi.fn();
const messages: Array<{ type: string; force: boolean; failedToken?: string }> = [];
let tokenHandler: (msg: { type: string; force: boolean; failedToken?: string }) => Promise<{ value: string; expiresAt: number }>;

beforeEach(() => {
  upstream.mockReset().mockImplementation(async () => new Response('x', { status: 206 }));
  messages.length = 0;
  tokenHandler = async () => ({ value: 'tok', expiresAt: Date.now() + 3.6e6 });
  const page = {
    postMessage: (m: { type: string; force: boolean; failedToken?: string }, [port]: MessagePort[]) => {
      messages.push(m);
      tokenHandler(m).then((t) => port.postMessage(t));
    },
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
  it('requests a forced refresh with failedToken on 401 and retries with the new token', async () => {
    tokenHandler = async (msg) => ({
      value: msg.force ? 'tok-2' : 'tok-1',
      expiresAt: Date.now() + 3.6e6,
    });
    upstream.mockImplementation(async (_url: string, init: { headers: Record<string, string> }) =>
      init.headers.Authorization === 'Bearer tok-1'
        ? new Response('', { status: 401 })
        : new Response('ok', { status: 206 }),
    );

    const res = await request(movie, 'bytes=0-1');
    expect(res.status).toBe(206);
    expect(messages).toEqual([
      { type: 'need-token', force: false },
      { type: 'need-token', force: true, failedToken: 'tok-1' },
    ]);
    expect(upstream.mock.calls[0][1].headers.Authorization).toBe('Bearer tok-1');
    expect(upstream.mock.calls[1][1].headers.Authorization).toBe('Bearer tok-2');
  });
  it('coalesces concurrent 401 forced refreshes into a single page request', async () => {
    let releaseRefresh: (() => void) | undefined;
    tokenHandler = async (msg) => {
      if (!msg.force) return { value: 'tok-1', expiresAt: Date.now() + 3.6e6 };
      await new Promise<void>((resolve) => {
        releaseRefresh = resolve;
      });
      return { value: 'tok-2', expiresAt: Date.now() + 3.6e6 };
    };
    upstream.mockImplementation(async (_url: string, init: { headers: Record<string, string> }) =>
      init.headers.Authorization === 'Bearer tok-1'
        ? new Response('', { status: 401 })
        : new Response('ok', { status: 206 }),
    );

    const p1 = request(movie, 'bytes=0-1');
    const p2 = request(movie, 'bytes=2-3');
    await new Promise((r) => setTimeout(r, 20));
    releaseRefresh?.();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.status).toBe(206);
    expect(r2.status).toBe(206);
    expect(messages.filter((m) => m.force)).toHaveLength(1);
    expect(messages.filter((m) => !m.force)).toHaveLength(1);
  });
  it('returns 401 without looping if the retried token also returns 401', async () => {
    upstream.mockImplementation(async () => new Response('', { status: 401 }));
    const res = await request(movie, 'bytes=0-1');
    expect(res.status).toBe(401);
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
  it('allows private caching for sidecar images while keeping media and subtitles no-store', async () => {
    upstream.mockImplementation(async () => new Response('ok', { status: 200 }));

    const jpg = await request('/drive/img1?type=image%2Fjpeg');
    expect(jpg.headers.get('cache-control')).toBe('private, max-age=3600');
    expect(jpg.headers.get('x-content-type-options')).toBe('nosniff');

    const webp = await request('/drive/img2?type=image%2Fwebp');
    expect(webp.headers.get('cache-control')).toBe('private, max-age=3600');

    const vid = await request('/drive/vid1?type=video%2Fmp4');
    expect(vid.headers.get('cache-control')).toBe('no-store');

    const aud = await request('/drive/aud1?type=audio%2Fmp4');
    expect(aud.headers.get('cache-control')).toBe('no-store');

    const sub = await request('/drive/sub1?type=text%2Fplain');
    expect(sub.headers.get('cache-control')).toBe('no-store');
  });
});
