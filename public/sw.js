// Streams private Drive files to <video>/<img>. Those elements cannot send an
// Authorization header, so this worker intercepts /drive/<fileId> and adds it.
const CHUNK = 8 * 1024 * 1024;
const SAFE_TYPE = /^(video\/[\w.+-]+|audio\/[\w.+-]+|image\/(jpeg|png|webp)|text\/(vtt|plain))$/;
let token = null; // { value, expiresAt }. Memory only, never written to disk.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  if (e.data?.type === 'forget-token') token = null;
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/drive/')) return;
  event.respondWith(stream(event, url));
});

// Returns null when the header is absent, false when it cannot be satisfied.
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (!m[1] && !m[2])) return null;
  let start = m[1] ? Number(m[1]) : Math.max(size - Number(m[2]), 0);
  let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) return false;
  // Short chunks mean each request picks up a fresh token and the worker stays alive.
  return { start, end: Math.min(end, start + CHUNK - 1) };
}

async function askPage(clientId) {
  const client =
    (clientId && (await self.clients.get(clientId))) ||
    (await self.clients.matchAll({ type: 'window' }))[0];
  if (!client) return null;
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 10000);
    channel.port1.onmessage = (e) => {
      clearTimeout(timer);
      resolve(e.data);
    };
    client.postMessage({ type: 'need-token' }, [channel.port2]);
  });
}

async function getToken(clientId) {
  if (!token || token.expiresAt - Date.now() < 60000) token = await askPage(clientId);
  return token?.value;
}

async function stream(event, url) {
  const { request } = event;
  const id = url.pathname.slice('/drive/'.length);
  const type = url.searchParams.get('type') || '';
  const size = Number(url.searchParams.get('size')) || 0;
  // Refuse anything that could render as a page on this origin.
  if (request.mode === 'navigate' || !/^[\w-]+$/.test(id) || !SAFE_TYPE.test(type))
    return new Response('Bad request', { status: 400 });

  const range = size ? parseRange(request.headers.get('range'), size) : null;
  if (range === false)
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });

  const call = async () => {
    const value = await getToken(event.clientId);
    if (!value) return new Response('Not signed in', { status: 401 });
    const headers = { Authorization: `Bearer ${value}` };
    if (range) headers.Range = `bytes=${range.start}-${range.end}`;
    return fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, {
      headers,
      signal: request.signal,
    });
  };

  let res = await call();
  if (res.status === 401) {
    token = null;
    res = await call();
  }
  if (!res.ok) return new Response(res.body, { status: res.status });
  if (range && res.status !== 206) return new Response('Range ignored', { status: 502 });

  // Content-Range is rebuilt here because CORS may hide Drive's copy of it.
  const headers = {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };
  if (size) headers['Accept-Ranges'] = 'bytes';
  if (range) {
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`;
    headers['Content-Length'] = String(range.end - range.start + 1);
  } else if (size) headers['Content-Length'] = String(size);
  return new Response(res.body, { status: range ? 206 : 200, headers });
}
