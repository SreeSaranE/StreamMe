import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();
const upsertMock = vi.fn();
const fromMock = vi.fn(() => ({ upsert: upsertMock }));
const getSessionMock = vi.fn();
const signOutMock = vi.fn(async () => ({}));

vi.mock('@supabase/supabase-js', () => ({
  FunctionsHttpError: class FunctionsHttpError extends Error {
    context: Response;
    constructor(context: Response) {
      super('function error');
      this.context = context;
    }
  },
  createClient: () => ({
    functions: { invoke: invokeMock },
    from: fromMock,
    auth: {
      signOut: signOutMock,
      getSession: getSessionMock,
    },
  }),
}));

describe('getDriveToken', () => {
  beforeEach(() => {
    vi.resetModules();
    invokeMock.mockReset();
  });

  it('caches a valid token across normal calls', async () => {
    const expiresAt = Date.now() + 3.6e6;
    invokeMock.mockResolvedValueOnce({ data: { accessToken: 'tok-1', expiresAt }, error: null });

    const { getDriveToken } = await import('../src/api.ts');
    const t1 = await getDriveToken();
    const t2 = await getDriveToken();

    expect(t1).toEqual({ value: 'tok-1', expiresAt });
    expect(t2).toEqual(t1);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith('media', { body: { action: 'token' } });
  });

  it('bypasses cache on force refresh and passes force: true', async () => {
    const exp1 = Date.now() + 3.6e6;
    const exp2 = Date.now() + 7.2e6;
    invokeMock
      .mockResolvedValueOnce({ data: { accessToken: 'tok-1', expiresAt: exp1 }, error: null })
      .mockResolvedValueOnce({ data: { accessToken: 'tok-2', expiresAt: exp2 }, error: null });

    const { getDriveToken } = await import('../src/api.ts');
    const first = await getDriveToken();
    expect(first.value).toBe('tok-1');

    const refreshed = await getDriveToken(true, 'tok-1');
    expect(refreshed).toEqual({ value: 'tok-2', expiresAt: exp2 });
    expect(invokeMock).toHaveBeenCalledTimes(2);
    expect(invokeMock).toHaveBeenNthCalledWith(2, 'media', {
      body: { action: 'token', force: true },
    });
  });

  it('skips duplicate forced refresh when failedToken is already superseded', async () => {
    const exp1 = Date.now() + 3.6e6;
    const exp2 = Date.now() + 7.2e6;
    invokeMock
      .mockResolvedValueOnce({ data: { accessToken: 'tok-1', expiresAt: exp1 }, error: null })
      .mockResolvedValueOnce({ data: { accessToken: 'tok-2', expiresAt: exp2 }, error: null });

    const { getDriveToken } = await import('../src/api.ts');
    await getDriveToken();
    await getDriveToken(true, 'tok-1');

    // A late 401 retry reporting the old 'tok-1' should reuse 'tok-2'.
    const reused = await getDriveToken(true, 'tok-1');
    expect(reused).toEqual({ value: 'tok-2', expiresAt: exp2 });
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });

  it('coalesces concurrent forced refreshes into one invoke call', async () => {
    const exp1 = Date.now() + 3.6e6;
    const exp2 = Date.now() + 7.2e6;
    let resolveSecond!: (value: unknown) => void;
    invokeMock
      .mockResolvedValueOnce({ data: { accessToken: 'tok-1', expiresAt: exp1 }, error: null })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );

    const { getDriveToken } = await import('../src/api.ts');
    await getDriveToken();

    const p1 = getDriveToken(true, 'tok-1');
    const p2 = getDriveToken(true, 'tok-1');
    resolveSecond({ data: { accessToken: 'tok-2', expiresAt: exp2 }, error: null });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual({ value: 'tok-2', expiresAt: exp2 });
    expect(r2).toEqual({ value: 'tok-2', expiresAt: exp2 });
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });
});

function createMockServiceWorker(initialController: object | null = {}) {
  const listeners = new Map<string, Set<{ fn: EventListener; once: boolean }>>();
  const sw = {
    controller: initialController,
    register: vi.fn(async () => ({})),
    startMessages: vi.fn(),
    addEventListener: vi.fn((type: string, fn: EventListener, opts?: { once?: boolean }) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add({ fn, once: Boolean(opts?.once) });
    }),
    removeEventListener: vi.fn((type: string, fn: EventListener) => {
      const set = listeners.get(type);
      if (!set) return;
      for (const entry of set) {
        if (entry.fn === fn) set.delete(entry);
      }
    }),
    emit(type: string, event: unknown) {
      const set = listeners.get(type);
      if (!set) return;
      for (const entry of [...set]) {
        if (entry.once) set.delete(entry);
        entry.fn(event as Event);
      }
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
  return sw;
}

describe('startStreaming', () => {
  const originalNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  beforeEach(() => {
    vi.resetModules();
    invokeMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalNavigatorDesc) {
      Object.defineProperty(globalThis, 'navigator', originalNavigatorDesc);
    } else {
      delete (globalThis as Record<string, unknown>).navigator;
    }
  });

  it('does not cache rejected promise, succeeds on retry, and attaches message listener once', async () => {
    const sw = createMockServiceWorker({});
    sw.register
      .mockRejectedValueOnce(new Error('register failed'))
      .mockResolvedValueOnce({});
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { serviceWorker: sw },
    });

    const exp = Date.now() + 3.6e6;
    invokeMock.mockResolvedValue({ data: { accessToken: 'tok-1', expiresAt: exp }, error: null });

    const { startStreaming } = await import('../src/api.ts');
    await expect(startStreaming()).rejects.toThrow('register failed');
    await expect(startStreaming()).resolves.toBeUndefined();

    expect(sw.register).toHaveBeenCalledTimes(2);
    expect(sw.listenerCount('message')).toBe(1);
    expect(sw.startMessages).toHaveBeenCalledTimes(1);

    const postMessage = vi.fn();
    sw.emit('message', { data: { type: 'need-token' }, ports: [{ postMessage }] });
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
    expect(postMessage).toHaveBeenCalledWith({ value: 'tok-1', expiresAt: exp });
  });

  it('coalesces concurrent startStreaming calls into one register call', async () => {
    const sw = createMockServiceWorker({});
    let resolveRegister!: () => void;
    sw.register.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveRegister = resolve;
        }),
    );
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { serviceWorker: sw },
    });

    const { startStreaming } = await import('../src/api.ts');
    const p1 = startStreaming();
    const p2 = startStreaming();
    resolveRegister();
    await Promise.all([p1, p2]);

    expect(sw.register).toHaveBeenCalledTimes(1);
    expect(sw.listenerCount('message')).toBe(1);
  });

  it('removes controllerchange listener on timeout and succeeds on retry', async () => {
    vi.useFakeTimers();
    const sw = createMockServiceWorker(null);
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { serviceWorker: sw },
    });

    const { startStreaming } = await import('../src/api.ts');
    const first = startStreaming();
    const expectation = expect(first).rejects.toThrow('Streaming did not start');
    await vi.advanceTimersByTimeAsync(8000);
    await expectation;

    expect(sw.removeEventListener).toHaveBeenCalledWith('controllerchange', expect.any(Function));
    expect(sw.listenerCount('controllerchange')).toBe(0);

    const retry = startStreaming();
    await Promise.resolve();
    sw.controller = {};
    sw.emit('controllerchange', {});
    await expect(retry).resolves.toBeUndefined();
    expect(sw.listenerCount('message')).toBe(1);
  });
});

describe('saveProgress', () => {
  const originalFetch = globalThis.fetch;
  const sampleRow = {
    drive_file_id: 'file-1',
    position_seconds: 42.5,
    duration_seconds: 120,
    completed: false,
    updated_at: '2026-12-27T00:00:00.000Z',
  };

  beforeEach(() => {
    vi.resetModules();
    upsertMock.mockReset();
    fromMock.mockClear();
    getSessionMock.mockReset();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co/');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'pub-key-123');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    globalThis.fetch = originalFetch;
  });

  it('upserts via Supabase client on normal saves and throws on error', async () => {
    upsertMock.mockResolvedValueOnce({ error: null });
    const { saveProgress } = await import('../src/api.ts');
    await saveProgress(sampleRow);

    expect(fromMock).toHaveBeenCalledWith('watch_progress');
    expect(upsertMock).toHaveBeenCalledWith(sampleRow, { onConflict: 'user_id,drive_file_id' });

    upsertMock.mockResolvedValueOnce({ error: { message: 'rls denied' } });
    await expect(saveProgress(sampleRow)).rejects.toThrow('rls denied');
  });

  it('uses fetch with keepalive synchronously when auth token is cached', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 201 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const { saveProgress, setAuthToken } = await import('../src/api.ts');
    setAuthToken('jwt-abc');
    const promise = saveProgress(sampleRow, { keepalive: true });

    // Called synchronously without waiting for getSession().
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.supabase.co/rest/v1/watch_progress?on_conflict=user_id,drive_file_id',
      {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          apikey: 'pub-key-123',
          Authorization: 'Bearer jwt-abc',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(sampleRow),
      },
    );
    await promise;
  });

  it('throws ApiError when keepalive fetch returns a non-OK response', async () => {
    const fetchMock = vi.fn(async () => new Response('forbidden', { status: 403 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const { ApiError, saveProgress, setAuthToken } = await import('../src/api.ts');
    setAuthToken('jwt-abc');

    await expect(saveProgress(sampleRow, { keepalive: true })).rejects.toBeInstanceOf(ApiError);
  });
});

describe('syncLibrary', () => {
  beforeEach(() => {
    vi.resetModules();
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ data: { count: 5 }, error: null });
  });

  it('sends standard sync payload by default and refreshMetadata when requested', async () => {
    const { syncLibrary } = await import('../src/api.ts');

    await syncLibrary();
    expect(invokeMock).toHaveBeenNthCalledWith(1, 'media', { body: { action: 'sync' } });

    await syncLibrary({ refreshMetadata: true });
    expect(invokeMock).toHaveBeenNthCalledWith(2, 'media', {
      body: { action: 'sync', refreshMetadata: true },
    });
  });
});

describe('runStartup', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  it('starts all three startup steps concurrently and returns library data', async () => {
    const { runStartup } = await import('../src/api.ts');
    const tok = deferred<{ value: string }>();
    const stream = deferred<void>();
    const lib = deferred<{ count: number }>();

    const getDriveToken = vi.fn(() => tok.promise);
    const startStreaming = vi.fn(() => stream.promise);
    const fetchLibrary = vi.fn(() => lib.promise);

    const pending = runStartup({ getDriveToken, startStreaming, fetchLibrary });

    expect(getDriveToken).toHaveBeenCalledTimes(1);
    expect(startStreaming).toHaveBeenCalledTimes(1);
    expect(fetchLibrary).toHaveBeenCalledTimes(1);

    lib.resolve({ count: 42 });
    stream.resolve();
    tok.resolve({ value: 'tok' });

    await expect(pending).resolves.toEqual({ count: 42 });
  });

  it('fast-fails immediately when getDriveToken rejects with 403 while other steps are pending', async () => {
    const { ApiError, runStartup } = await import('../src/api.ts');
    const tok = deferred<unknown>();
    const stream = deferred<void>();
    const lib = deferred<string>();
    const denied = new ApiError('Not authorized', 403);

    const pending = runStartup({
      getDriveToken: () => tok.promise,
      startStreaming: () => stream.promise,
      fetchLibrary: () => lib.promise,
    });

    tok.reject(denied);
    await expect(pending).rejects.toBe(denied);

    // Settling remaining promises later must not cause unhandled rejections.
    stream.reject(new Error('stream failed'));
    lib.reject(new Error('lib failed'));
    await Promise.resolve();
  });

  it('preserves auth -> streaming -> library error priority even if later steps fail earlier', async () => {
    const { ApiError, runStartup } = await import('../src/api.ts');

    // Case 1: stream fails first, then auth fails with 403 -> surfaces 403.
    const tok1 = deferred<unknown>();
    const stream1 = deferred<void>();
    const lib1 = deferred<string>();
    const denied = new ApiError('Not authorized', 403);
    const p1 = runStartup({
      getDriveToken: () => tok1.promise,
      startStreaming: () => stream1.promise,
      fetchLibrary: () => lib1.promise,
    });
    stream1.reject(new Error('stream failed'));
    lib1.reject(new Error('lib failed'));
    await Promise.resolve();
    tok1.reject(denied);
    await expect(p1).rejects.toBe(denied);

    // Case 2: library fails first, stream fails second, auth succeeds -> surfaces stream error.
    const tok2 = deferred<unknown>();
    const stream2 = deferred<void>();
    const lib2 = deferred<string>();
    const streamErr = new Error('sw failed');
    const p2 = runStartup({
      getDriveToken: () => tok2.promise,
      startStreaming: () => stream2.promise,
      fetchLibrary: () => lib2.promise,
    });
    lib2.reject(new Error('lib failed'));
    stream2.reject(streamErr);
    await Promise.resolve();
    tok2.resolve({ value: 'tok' });
    await expect(p2).rejects.toBe(streamErr);
  });
});

describe('query column projections', () => {
  it('selects only frontend-used columns and omits unused or server-only fields', async () => {
    const { MOVIE_SELECT_COLUMNS, PROGRESS_SELECT_COLUMNS, SERIES_SELECT_COLUMNS } =
      await import('../src/api.ts');
    const movieCols = MOVIE_SELECT_COLUMNS.split(',').map((c) => c.trim());
    const progressCols = PROGRESS_SELECT_COLUMNS.split(',').map((c) => c.trim());
    const seriesCols = SERIES_SELECT_COLUMNS.split(',').map((c) => c.trim());

    for (const omitted of [
      'name',
      'modified_time',
      'available',
      'tmdb_checked',
      'subtitle_file_id',
      'series_poster_url',
      'series_overview',
    ]) {
      expect(movieCols).not.toContain(omitted);
    }
    for (const required of [
      'drive_file_id',
      'title',
      'subtitles',
      'audio_tracks',
      'synced_at',
    ]) {
      expect(movieCols).toContain(required);
    }

    expect(progressCols).not.toContain('user_id');
    expect(progressCols).toEqual([
      'drive_file_id',
      'position_seconds',
      'duration_seconds',
      'completed',
      'updated_at',
    ]);

    expect(seriesCols).toEqual(['series_key', 'poster_url', 'overview']);
    for (const omitted of ['name', 'synced_at', 'tmdb_checked']) {
      expect(seriesCols).not.toContain(omitted);
    }
  });
});

describe('signOut', () => {
  const originalNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalLocationDesc = Object.getOwnPropertyDescriptor(globalThis, 'location');

  beforeEach(() => {
    vi.resetModules();
    signOutMock.mockClear();
  });

  afterEach(() => {
    if (originalNavigatorDesc) {
      Object.defineProperty(globalThis, 'navigator', originalNavigatorDesc);
    } else {
      delete (globalThis as Record<string, unknown>).navigator;
    }
    if (originalLocationDesc) {
      Object.defineProperty(globalThis, 'location', originalLocationDesc);
    } else {
      delete (globalThis as Record<string, unknown>).location;
    }
  });

  it('forgets the SW token, signs out, and navigates to a fresh root document', async () => {
    const postMessage = vi.fn();
    const replace = vi.fn();
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { serviceWorker: { controller: { postMessage } } },
    });
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { origin: 'https://stream.test', replace },
    });

    const { signOut } = await import('../src/api.ts');
    await signOut();

    expect(postMessage).toHaveBeenCalledWith({ type: 'forget-token' });
    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('https://stream.test/');
  });
});

describe('cached subtitle helpers', () => {
  it('formats and parses online subtitle IDs and rows', async () => {
    const {
      cachedRowToSubtitleTrack,
      extractCachedSubtitleId,
      isOnlineSubtitleId,
    } = await import('../shared/api-core.ts');

    expect(isOnlineSubtitleId('online:uuid-1')).toBe(true);
    expect(isOnlineSubtitleId('drive-id')).toBe(false);
    expect(extractCachedSubtitleId('online:uuid-1')).toBe('uuid-1');
    expect(extractCachedSubtitleId('online:   ')).toBeNull();
    expect(extractCachedSubtitleId('drive-id')).toBeNull();

    expect(
      cachedRowToSubtitleTrack({
        id: 'uuid-1',
        drive_file_id: 'file-1',
        lang: 'en',
        label: 'English',
        provider: 'subdl',
        provider_sub_id: '100/f1',
        release_name: 'Arrival.2016.WEB-DL',
      }),
    ).toEqual({
      id: 'online:uuid-1',
      cacheId: 'uuid-1',
      lang: 'en',
      label: 'English',
      source: 'online',
      provider: 'subdl',
      releaseName: 'Arrival.2016.WEB-DL',
    });
  });

  it('fetches cached subtitle metadata, content, deletes rows, and handles missing table', async () => {
    const {
      deleteCachedSubtitleById,
      fetchCachedSubtitleContent,
      fetchCachedSubtitlesForMovie,
    } = await import('../shared/api-core.ts');

    const orderMock = vi.fn().mockResolvedValueOnce({
      data: [
        {
          id: 'uuid-1',
          drive_file_id: 'file-1',
          lang: 'en',
          label: 'English',
          provider: 'subdl',
          provider_sub_id: '100/f1',
          release_name: 'Arrival.WEB-DL',
        },
      ],
      error: null,
    });
    const maybeSingleMock = vi.fn().mockResolvedValueOnce({
      data: { content: '1\n00:00:01,000 --> 00:00:02,000\nHi' },
      error: null,
    });
    const deleteEqMock = vi.fn().mockResolvedValueOnce({ error: null });

    const client = {
      from: vi.fn((table: string) => {
        expect(table).toBe('cached_subtitles');
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: orderMock,
              maybeSingle: maybeSingleMock,
            })),
          })),
          delete: vi.fn(() => ({ eq: deleteEqMock })),
        };
      }),
    };

    const tracks = await fetchCachedSubtitlesForMovie(client, 'file-1');
    expect(tracks).toHaveLength(1);
    expect(tracks[0].id).toBe('online:uuid-1');

    expect(await fetchCachedSubtitleContent(client, 'uuid-1')).toContain('Hi');

    await deleteCachedSubtitleById(client, 'uuid-1');
    expect(deleteEqMock).toHaveBeenCalledWith('id', 'uuid-1');

    // Missing table before migration should gracefully return [].
    const missingClient = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            order: vi.fn().mockResolvedValueOnce({ data: null, error: { code: 'PGRST205' } }),
          })),
        })),
        delete: vi.fn(),
      })),
    };
    expect(await fetchCachedSubtitlesForMovie(missingClient, 'file-1')).toEqual([]);
  });

  it('preserves isAdmin on getDriveToken only when returned as a boolean', async () => {
    vi.resetModules();
    invokeMock.mockReset();
    const expiresAt = Date.now() + 3.6e6;
    invokeMock
      .mockResolvedValueOnce({ data: { accessToken: 'tok-a', expiresAt, isAdmin: true }, error: null })
      .mockResolvedValueOnce({ data: { accessToken: 'tok-b', expiresAt, isAdmin: false }, error: null });

    const { getDriveToken } = await import('../src/api.ts');
    expect(await getDriveToken()).toEqual({ value: 'tok-a', expiresAt, isAdmin: true });
    expect(await getDriveToken(true, 'tok-a')).toEqual({ value: 'tok-b', expiresAt, isAdmin: false });
  });

  it('fetchAllCachedSubtitlesMeta paginates, groups by movie, and handles missing table', async () => {
    const { fetchAllCachedSubtitlesMeta } = await import('../shared/api-core.ts');

    const page1 = Array.from({ length: 1000 }, (_, i) => ({
      id: `id-${i}`,
      drive_file_id: i % 2 === 0 ? 'm1' : 'm2',
      lang: 'en',
      label: 'English',
      provider: 'subdl' as const,
      provider_sub_id: `sub-${i}`,
      release_name: null,
    }));
    const page2 = [
      {
        id: 'id-1000',
        drive_file_id: 'm3',
        lang: 'hi',
        label: 'Hindi',
        provider: 'opensubtitles' as const,
        provider_sub_id: 'sub-1000',
        release_name: 'Rel',
      },
    ];

    const rangeMock = vi
      .fn()
      .mockResolvedValueOnce({ data: page1, error: null })
      .mockResolvedValueOnce({ data: page2, error: null });

    const client = {
      from: vi.fn((table: string) => {
        expect(table).toBe('cached_subtitles');
        return {
          select: vi.fn((cols: string) => {
            expect(cols).not.toContain('content');
            return {
              order: vi.fn(() => ({
                order: vi.fn(() => ({ range: rangeMock })),
              })),
            };
          }),
        };
      }),
    };

    const grouped = await fetchAllCachedSubtitlesMeta(client);
    expect(rangeMock).toHaveBeenCalledTimes(2);
    expect(grouped.m1).toHaveLength(500);
    expect(grouped.m2).toHaveLength(500);
    expect(grouped.m3).toHaveLength(1);
    expect(grouped.m3[0].id).toBe('online:id-1000');

    const missingClient = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          order: vi.fn(() => ({
            order: vi.fn(() => ({
              range: vi.fn().mockResolvedValueOnce({ data: null, error: { code: '42P01' } }),
            })),
          })),
        })),
      })),
    };
    expect(await fetchAllCachedSubtitlesMeta(missingClient)).toEqual({});
  });
});
