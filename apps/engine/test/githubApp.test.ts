import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cachedRepoToken, freshRepoToken, type FreshRepoToken, repoPermissions } from '../src/githubApp';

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

describe('a cached token', () => {
  /** A token minter counting what it minted, each token good for an hour from the clock's time. */
  function minter(clock: { now: number }) {
    const minted: unknown[] = [];
    const fresh: FreshRepoToken = async (installation, repo, access) => {
      minted.push({ installation, repo, access });
      return { token: `t${minted.length}`, expiresAt: new Date(clock.now + 60 * 60_000).toISOString() };
    };
    return { fresh, minted };
  }

  it('is minted once per installation and repo, and again five minutes before it expires', async () => {
    const clock = { now: Date.parse('2026-12-25T10:00:00Z') };
    const { fresh, minted } = minter(clock);
    const token = cachedRepoToken(fresh, 'evidence', () => clock.now);

    expect((await token(7, 'ghostaff-ai/app')).token).toBe('t1');
    clock.now += 54 * 60_000;
    expect((await token(7, 'ghostaff-ai/app', 'evidence')).token).toBe('t1');
    // Another repo, and the same repo of another installation, are their own.
    expect((await token(7, 'ghostaff-ai/web')).token).toBe('t2');
    expect((await token(8, 'ghostaff-ai/app')).token).toBe('t3');
    clock.now += 60_000;
    expect((await token(7, 'ghostaff-ai/app')).token).toBe('t4');
    expect(minted).toEqual([
      { installation: 7, repo: 'ghostaff-ai/app', access: 'evidence' },
      { installation: 7, repo: 'ghostaff-ai/web', access: 'evidence' },
      { installation: 8, repo: 'ghostaff-ai/app', access: 'evidence' },
      { installation: 7, repo: 'ghostaff-ai/app', access: 'evidence' },
    ]);
  });

  it('refuses to stand for a token of another access', async () => {
    const { fresh, minted } = minter({ now: Date.parse('2026-12-25T10:00:00Z') });
    const token = cachedRepoToken(fresh, 'evidence');
    await expect(token(7, 'ghostaff-ai/app', 'write')).rejects.toThrow(/evidence/);
    expect(minted).toEqual([]);
  });

  it('keeps no token GitHub refused', async () => {
    let refuse = true;
    const fresh: FreshRepoToken = async () => {
      if (refuse) throw new Error('GitHub refused an installation token for ghostaff-ai/app: 404');
      return { token: 't', expiresAt: '2026-12-25T11:00:00Z' };
    };
    const token = cachedRepoToken(fresh, 'evidence', () => Date.parse('2026-12-25T10:00:00Z'));
    await expect(token(7, 'ghostaff-ai/app')).rejects.toThrow('404');
    refuse = false;
    expect((await token(7, 'ghostaff-ai/app')).token).toBe('t');
  });
});
