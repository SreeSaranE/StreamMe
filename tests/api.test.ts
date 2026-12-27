import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();
const upsertMock = vi.fn();
const fromMock = vi.fn(() => ({ upsert: upsertMock }));
const getSessionMock = vi.fn();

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
      signOut: vi.fn(async () => ({})),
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
