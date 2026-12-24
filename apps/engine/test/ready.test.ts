import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { MemoryVault } from '../src/vault';

// /ready is what a deploy checks on the new revision before it gets traffic (scripts/deploy-engine.sh):
// unlike /health, it reaches the database and the vault.
const appWith = (store: { membership: () => Promise<unknown> }, vault: { get: (name: string) => Promise<string | null> }) =>
  createApp({
    store: store as never,
    vault: vault as never,
    checks: {} as never,
    userFromToken: async () => null,
    chat: {} as never,
    accounts: { publicUrl: 'https://engine' } as never,
    actions: {} as never,
  });

const fine = { membership: async () => null };

describe('/ready', () => {
  it('answers 200 when the database and the vault answer', async () => {
    const membership = vi.fn(async () => null);
    const vault = new MemoryVault();
    const get = vi.spyOn(vault, 'get');
    const res = await appWith({ membership }, vault).request('/ready');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(membership).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledOnce();
  });

  it('answers 503 naming the database when it fails, without the error', async () => {
    const res = await appWith({ membership: async () => Promise.reject(new Error('Invalid API key sk-secret')) }, new MemoryVault()).request('/ready');
    expect(res.status).toBe(503);
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ ok: false, failed: ['database'] });
    expect(body).not.toContain('sk-secret');
  });

  it('answers 503 naming the vault when it fails', async () => {
    const res = await appWith(fine, { get: async () => Promise.reject(new Error('403')) }).request('/ready');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, failed: ['vault'] });
  });

  it('a check that hangs fails after its timeout instead of holding the deploy', async () => {
    vi.useFakeTimers();
    try {
      const pending = appWith(fine, { get: () => new Promise(() => {}) }).request('/ready');
      await vi.advanceTimersByTimeAsync(10_000);
      const res = await pending;
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ ok: false, failed: ['vault'] });
    } finally {
      vi.useRealTimers();
    }
  });

  it('/health stays a liveness check that touches neither', async () => {
    const membership = vi.fn(async () => null);
    const get = vi.fn(async () => null);
    const res = await appWith({ membership }, { get }).request('/health');
    expect(res.status).toBe(200);
    expect(membership).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});

describe('a browser’s permission to call the engine', () => {
  it('is kept two hours, so repeated calls don’t ask again', async () => {
    const res = await appWith(fine, new MemoryVault()).request('/threads/x/reply', {
      method: 'OPTIONS',
      headers: { Origin: 'https://app.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Max-Age')).toBe('7200');
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
  });
});
