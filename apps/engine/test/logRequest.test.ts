import { afterEach, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { NO_TOOLS } from '../src/tools';
import { MemoryVault } from '../src/vault';

// An unexpected 500 answers nothing useful to the caller (it could quote a key), so the log has to:
// the method, the route's pattern, the organisation and the error, redacted.

afterEach(() => vi.restoreAllMocks());

const ORG = '10000000-0000-0000-0000-000000000001';
const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789';

it('logs an unexpected 500 as engine.request.failed with its route, org and error, and answers without it', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const app = createApp({
    store: { membership: async () => ({ role: 'owner', displayName: 'Ana' }) } as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async () => 'ana',
    chat: { chat: {} as never, writerFor: async () => async () => {}, toolsFor: async () => NO_TOOLS },
    accounts: {} as never,
    actions: {} as never,
    orgSecrets: {
      membership: async () => ({ role: 'owner', displayName: 'Ana' }),
      find: async () => {
        throw new Error(`database said no to ${KEY}`);
      },
    } as never,
  });
  const res = await app.request(`/orgs/${ORG}/secrets/elevenlabs`, { method: 'DELETE', headers: { Authorization: 'Bearer token-ana' } });
  expect(res.status).toBe(500);
  const body = await res.text();
  expect(body).not.toContain('database');
  const line = JSON.parse(String(error.mock.calls.at(-1)?.[0]));
  expect(line).toMatchObject({
    severity: 'ERROR',
    message: 'engine.request.failed',
    method: 'DELETE',
    route: '/orgs/:orgId/secrets/:name',
    status: 500,
    orgId: ORG,
    error: { name: 'Error' },
  });
  expect(line.error.message).toContain('database said no');
  expect(line.error.stack).toBeTruthy();
  expect(JSON.stringify(line)).not.toContain(KEY);
});
