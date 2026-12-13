// The record connector's GitHub side (docs/plans/ongoing/ordago-agents-in-ghostaff.md):
// our GitHub App «Ghostaff Registro», installed by an organisation on its record
// repo. The engine signs a ten-minute JWT with the App's key (Secret Manager,
// never in the database) and swaps it for a one-hour installation token limited
// to that one repo. Tokens are kept in memory until five minutes before expiry.

import { createSign } from 'node:crypto';

type Fetch = typeof fetch;

export const GITHUB_API = 'https://api.github.com';

export interface GithubAppConfig {
  appId: string;
  /** The App's private key, PEM. */
  privateKey: string;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** The App's own JWT (RS256), valid ten minutes, issued a minute in the past for clock drift. */
export function appJwt(cfg: GithubAppConfig, now: number = Date.now()): string {
  const iat = Math.floor(now / 1000) - 60;
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iat, exp: iat + 600, iss: cfg.appId }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  return `${header}.${payload}.${b64url(signer.sign(cfg.privateKey))}`;
}

export const githubHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'ghostaff-engine',
});

/** `owner/name`, both GitHub-safe. */
export const isRepo = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(s);

export type RepoTokens = (installation: number, repo: string) => Promise<string>;

/** A token with when it stops working. */
export interface MintedToken {
  token: string;
  /** ISO time GitHub gave. */
  expiresAt: string;
}

/**
 * What a token may do with a repo: read its contents, write them, or also handle its pull requests with `gh`
 * (`prs`, agents.repos): PRs and issues, and reading its CI (checks, commit statuses, Actions), which is what a
 * landing script like Órdago's `pnpm pr:land` asks; or set the record's push hook to the engine (`hooks`, recordPush.ts,
 * the «Webhooks» permission). The App must have each permission, and the organisation's
 * installation must have accepted it, or GitHub refuses the token.
 */
export type RepoAccess = 'read' | 'write' | 'prs' | 'hooks';

/** The installation token's permissions for each RepoAccess. */
export function repoPermissions(access: RepoAccess): Record<string, 'read' | 'write'> {
  if (access === 'read') return { contents: 'read', metadata: 'read' };
  if (access === 'write') return { contents: 'write', metadata: 'read' };
  if (access === 'hooks') return { repository_hooks: 'write', metadata: 'read' };
  return { contents: 'write', metadata: 'read', pull_requests: 'write', issues: 'write', checks: 'read', statuses: 'read', actions: 'read' };
}

/** A new installation token for one repo, with contents write unless `access` says otherwise; never cached. */
export type FreshRepoToken = (installation: number, repo: string, access?: RepoAccess) => Promise<MintedToken>;

export function freshRepoToken(loadConfig: () => Promise<GithubAppConfig | null>, f: Fetch = fetch, now = () => Date.now()): FreshRepoToken {
  return async (installation, repo, access = 'write') => {
    const cfg = await loadConfig();
    if (!cfg) throw new Error('the GitHub record connector is not configured (GITHUB_APP_ID and its key)');
    const res = await f(`${GITHUB_API}/app/installations/${installation}/access_tokens`, {
      method: 'POST',
      headers: { ...githubHeaders(appJwt(cfg, now())), 'Content-Type': 'application/json' },
      body: JSON.stringify({ repositories: [repo.split('/')[1]], permissions: repoPermissions(access) }),
    });
    if (!res.ok) throw new Error(`GitHub refused an installation token for ${repo}: ${res.status}`);
    const body = (await res.json()) as { token: string; expires_at: string };
    return { token: body.token, expiresAt: body.expires_at };
  };
}

/** A token that may only read one repo's Actions, minted for one call and never cached. */
async function actionsToken(cfg: GithubAppConfig, installation: number, repo: string, f: Fetch, at: number): Promise<string> {
  const minted = await f(`${GITHUB_API}/app/installations/${installation}/access_tokens`, {
    method: 'POST',
    headers: { ...githubHeaders(appJwt(cfg, at)), 'Content-Type': 'application/json' },
    body: JSON.stringify({ repositories: [repo.split('/')[1]], permissions: { actions: 'read', metadata: 'read' } }),
  });
  if (!minted.ok) throw new Error(`GitHub refused a token to read ${repo}'s Actions: ${minted.status}`);
  return ((await minted.json()) as { token: string }).token;
}

/**
 * How many GitHub Actions runs wait queued in a repo, for a `ritmo` with a CI rule (runner.ts): read with a token
 * that may only read that repo's Actions, minted for this call. Throws when it cannot tell, which skips the fire.
 * The App needs the «Actions: read» permission, and the organisation's installation must have accepted it.
 */
export function queuedRuns(loadConfig: () => Promise<GithubAppConfig | null>, f: Fetch = fetch, now = () => Date.now()) {
  return async (installation: number, repo: string): Promise<number> => {
    const cfg = await loadConfig();
    if (!cfg) throw new Error('the GitHub record connector is not configured (GITHUB_APP_ID and its key)');
    if (!isRepo(repo)) throw new Error(`not a repo: ${repo}`);
    const token = await actionsToken(cfg, installation, repo, f, now());
    const res = await f(`${GITHUB_API}/repos/${repo}/actions/runs?status=queued&per_page=1`, { headers: githubHeaders(token) });
    if (!res.ok) throw new Error(`GitHub refused ${repo}'s Actions runs: ${res.status}`);
    const body = (await res.json()) as { total_count?: unknown };
    if (!Number.isInteger(body.total_count)) throw new Error(`no count of ${repo}'s queued runs`);
    return body.total_count as number;
  };
}

/**
 * How a GitHub Actions run ended, for a wait on it (waits.ts, agent-wake-ups.md step 3): its conclusion
 * (`success`, `failure`, `cancelled`…) once completed, null while it is queued or running. Read with a token that
 * may only read that repo's Actions, minted for this call, as queuedRuns. Throws when it cannot tell.
 */
export function runConclusion(loadConfig: () => Promise<GithubAppConfig | null>, f: Fetch = fetch, now = () => Date.now()) {
  return async (installation: number, repo: string, runId: number): Promise<string | null> => {
    const cfg = await loadConfig();
    if (!cfg) throw new Error('the GitHub record connector is not configured (GITHUB_APP_ID and its key)');
    if (!isRepo(repo)) throw new Error(`not a repo: ${repo}`);
    if (!Number.isSafeInteger(runId) || runId <= 0) throw new Error(`not a run id: ${runId}`);
    const token = await actionsToken(cfg, installation, repo, f, now());
    const res = await f(`${GITHUB_API}/repos/${repo}/actions/runs/${runId}`, { headers: githubHeaders(token) });
    if (!res.ok) throw new Error(`GitHub refused ${repo}'s run ${runId}: ${res.status}`);
    const body = (await res.json()) as { status?: unknown; conclusion?: unknown };
    if (typeof body.status !== 'string') throw new Error(`no status of ${repo}'s run ${runId}`);
    if (body.status !== 'completed') return null;
    return typeof body.conclusion === 'string' && /^[a-z_]{1,40}$/.test(body.conclusion) ? body.conclusion : 'unknown';
  };
}

/**
 * Installation tokens for one repo each, cached until near expiry: for the
 * engine's own sync only. A token handed to an agent run is always fresh
 * (freshRepoToken), so no run holds the token the sync or another run uses.
 */
export function repoTokens(loadConfig: () => Promise<GithubAppConfig | null>, f: Fetch = fetch, now = () => Date.now()): RepoTokens {
  const mint = freshRepoToken(loadConfig, f, now);
  const cache = new Map<string, { token: string; expires: number }>();
  return async (installation, repo) => {
    const key = `${installation}:${repo}`;
    const hit = cache.get(key);
    if (hit && hit.expires - 5 * 60_000 > now()) return hit.token;
    const t = await mint(installation, repo);
    cache.set(key, { token: t.token, expires: Date.parse(t.expiresAt) });
    return t.token;
  };
}
