// The record connector's GitHub side (docs/plans/ongoing/ordago-agents-in-ghostaff.md):
// our GitHub App «Ghostaff Registro», installed by an organisation on its record
// repo. The engine signs a ten-minute JWT with the App's key (Secret Manager,
// never in the database) and swaps it for a one-hour installation token limited
// to that one repo. The engine's own tokens are kept in memory until five minutes
// before expiry (cachedRepoToken).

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
 * landing script like Órdago's `pnpm pr:land` asks; or read all of that and write none of it (`prs-read`); or set the
 * record's push hook to the engine (`hooks`, recordPush.ts, the «Webhooks» permission). `workflows` is `prs` and
 * changing `.github/workflows/` too. `evidence` reads what a plan source's code says (codePlanMirror.ts): its contents,
 * pull requests and Actions runs, nothing more. None may start CI: the engine does that for a run (ci.ts). The App must
 * have each permission, and the organisation's installation must have accepted it, or GitHub refuses the token.
 */
export type RepoAccess = 'read' | 'prs-read' | 'evidence' | 'write' | 'prs' | 'workflows' | 'hooks';

/** The installation token's permissions for each RepoAccess. */
export function repoPermissions(access: RepoAccess): Record<string, 'read' | 'write'> {
  if (access === 'read') return { contents: 'read', metadata: 'read' };
  if (access === 'evidence') return { contents: 'read', metadata: 'read', pull_requests: 'read', actions: 'read' };
  if (access === 'prs-read') return { contents: 'read', metadata: 'read', pull_requests: 'read', issues: 'read', checks: 'read', statuses: 'read', actions: 'read' };
  if (access === 'write') return { contents: 'write', metadata: 'read' };
  if (access === 'hooks') return { repository_hooks: 'write', metadata: 'read' };
  return {
    contents: 'write', metadata: 'read', pull_requests: 'write', issues: 'write', checks: 'read', statuses: 'read', actions: 'read',
    ...(access === 'workflows' ? { workflows: 'write' as const } : {}),
  };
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

/** GitHub would not do what was asked: its status, its own words when it gave any, and whether it is the organisation that has not accepted starting Actions. */
export class GithubRefused extends Error {
  constructor(
    what: string,
    readonly status: number,
    readonly said = '',
    readonly lacksPermission = false,
  ) {
    super(`GitHub refused ${what}: ${status}`);
  }
}

/** A token that may only read (or also start) one repo's Actions, minted for one call and never cached. */
async function actionsToken(cfg: GithubAppConfig, installation: number, repo: string, f: Fetch, at: number, access: 'read' | 'write' = 'read'): Promise<string> {
  const minted = await f(`${GITHUB_API}/app/installations/${installation}/access_tokens`, {
    method: 'POST',
    headers: { ...githubHeaders(appJwt(cfg, at)), 'Content-Type': 'application/json' },
    body: JSON.stringify({ repositories: [repo.split('/')[1]], permissions: { actions: access, metadata: 'read' } }),
  });
  if (!minted.ok) throw new GithubRefused(`a token to ${access} ${repo}'s Actions`, minted.status, '', access === 'write' && minted.status === 422);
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

/** A GitHub Actions run, as far as deciding whether it may be started again needs. */
export interface ActionsRun {
  event: string;
  /** The branch it ran for; null when GitHub names none. */
  branch: string | null;
  /** Its workflow's file name: two workflows may share a title. */
  workflow: string;
  status: string;
  conclusion: string | null;
  /** 1 the first time. */
  attempt: number;
}

/** Starting a repo's GitHub Actions; ci.ts, its only caller, decides what may be. GithubRefused when GitHub says no. */
export interface ActionsWriter {
  run(installation: number, repo: string, runId: number): Promise<ActionsRun>;
  /** Starts a workflow file on a branch: the new run's id, or null when GitHub does not say it. */
  start(installation: number, repo: string, file: string, branch: string, inputs: Record<string, string>): Promise<number | null>;
  rerunFailed(installation: number, repo: string, runId: number): Promise<void>;
}

/**
 * The App needs «Actions: write», and the organisation's installation must have accepted it. Only starting asks for
 * it, so an installation that has not accepted still gives every other token.
 */
export function actionsWriter(loadConfig: () => Promise<GithubAppConfig | null>, f: Fetch = fetch, now = () => Date.now()): ActionsWriter {
  async function ask(installation: number, repo: string, path: string, post?: unknown): Promise<unknown> {
    const cfg = await loadConfig();
    if (!cfg) throw new Error('the GitHub record connector is not configured (GITHUB_APP_ID and its key)');
    if (!isRepo(repo)) throw new Error(`not a repo: ${repo}`);
    const token = await actionsToken(cfg, installation, repo, f, now(), post === undefined ? 'read' : 'write');
    const res = await f(
      `${GITHUB_API}/repos/${repo}/actions/${path}`,
      post === undefined
        ? { headers: githubHeaders(token) }
        : { method: 'POST', headers: { ...githubHeaders(token), 'Content-Type': 'application/json' }, body: JSON.stringify(post) },
    );
    const text = await res.text();
    if (!res.ok) {
      const said = /"message"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(text)?.[1];
      throw new GithubRefused(`${repo}'s actions/${path}`, res.status, said ? String(JSON.parse(said)).slice(0, 300) : '');
    }
    return text ? JSON.parse(text) : null;
  }
  return {
    async run(installation, repo, runId) {
      const r = (await ask(installation, repo, `runs/${runId}`)) as Record<string, unknown> | null;
      if (typeof r?.event !== 'string' || typeof r.path !== 'string' || typeof r.status !== 'string' || !Number.isInteger(r.run_attempt))
        throw new Error(`cannot tell what ${repo}'s run ${runId} is`);
      return {
        event: r.event,
        branch: typeof r.head_branch === 'string' ? r.head_branch : null,
        workflow: r.path.split('@')[0]!.split('/').pop()!,
        status: r.status,
        conclusion: typeof r.conclusion === 'string' ? r.conclusion : null,
        attempt: r.run_attempt as number,
      };
    },
    async start(installation, repo, file, branch, inputs) {
      const r = (await ask(installation, repo, `workflows/${encodeURIComponent(file)}/dispatches`, {
        ref: `refs/heads/${branch}`,
        inputs,
        return_run_details: true,
      })) as { workflow_run_id?: unknown } | null;
      return Number.isSafeInteger(r?.workflow_run_id) ? (r!.workflow_run_id as number) : null;
    },
    async rerunFailed(installation, repo, runId) {
      await ask(installation, repo, `runs/${runId}/rerun-failed-jobs`, {});
    },
  };
}

/** How long before it expires a cached token is minted again: a call made with it must not outlive it. */
const TOKEN_MARGIN_MS = 5 * 60_000;

/**
 * Tokens of one `access`, one per installation and repo, each kept until five minutes before it expires: for the
 * engine's own reads only (the record's sync, a plan source's evidence). A token handed to an agent run is always
 * fresh, so no run holds the token the engine or another run uses. Asked for another access, it refuses rather than
 * hand out a token that may do something else.
 */
export function cachedRepoToken(fresh: FreshRepoToken, access: RepoAccess, now = () => Date.now()): FreshRepoToken {
  const cache = new Map<string, MintedToken>();
  return async (installation, repo, asked = access) => {
    if (asked !== access) throw new Error(`a cached token of ${repo} is for ${access}, not ${asked}`);
    const key = `${installation}:${repo}`;
    const hit = cache.get(key);
    if (hit && Date.parse(hit.expiresAt) - TOKEN_MARGIN_MS > now()) return hit;
    const minted = await fresh(installation, repo, access);
    cache.set(key, minted);
    return minted;
  };
}

/** Installation tokens that write one repo's contents each, cached (cachedRepoToken): the record's sync. */
export function repoTokens(loadConfig: () => Promise<GithubAppConfig | null>, f: Fetch = fetch, now = () => Date.now()): RepoTokens {
  const token = cachedRepoToken(freshRepoToken(loadConfig, f, now), 'write', now);
  return async (installation, repo) => (await token(installation, repo)).token;
}
