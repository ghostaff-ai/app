import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { freshRepoToken, repoPermissions } from '../src/githubApp';

// What each installation token may do with its one repo (githubApp.ts).

const pem = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }).privateKey;
const cfg = async () => ({ appId: '42', privateKey: pem });

describe('the evidence token', () => {
  it('reads the code, its pull requests and its Actions, and nothing else', () => {
    expect(repoPermissions('evidence')).toEqual({ contents: 'read', metadata: 'read', pull_requests: 'read', actions: 'read' });
  });

  it('is what GitHub is asked for', async () => {
    const asked: unknown[] = [];
    const f = (async (_url: string, init?: RequestInit) => {
      asked.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ token: 't', expires_at: '2026-12-24T11:00:00Z' }), { status: 201 });
    }) as typeof fetch;
    await freshRepoToken(cfg, f)(7, 'ghostaff-ai/app', 'evidence');
    expect(asked).toEqual([{ repositories: ['app'], permissions: { contents: 'read', metadata: 'read', pull_requests: 'read', actions: 'read' } }]);
  });
});
