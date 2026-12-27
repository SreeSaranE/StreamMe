import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();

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
    auth: { signOut: vi.fn(async () => ({})) },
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
