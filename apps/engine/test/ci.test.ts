import { generateKeyPairSync } from 'node:crypto';
import type { AgentRepo } from '@ghostaff/shared/record';
import { describe, expect, it } from 'vitest';
import { ciLine, ciTools, mayStartCi, RERUN_CI_TOOL, START_CI_TOOL } from '../src/ci';
import { type ActionsRun, actionsWriter, freshRepoToken } from '../src/githubApp';

const APPS = 'ordago-app/ordago-apps';
const RELEASER: AgentRepo = {
  repo: APPS,
  write: true,
  prs: true,
  ci: { start: { 'mobile-e2e.yml': {}, 'run-backfill.yml': { env: 'beta' } }, rerun: { 'develop-tests.yml': 'develop' }, rerun_prs: ['ci.yml'] },
};
const pem = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }).privateKey;
const cfg = async () => ({ appId: '42', privateKey: pem });

/** GitHub as the writer meets it: each token's permissions, and each Actions call made with it. */
function github(opts: { run?: Record<string, unknown>; accepted?: boolean; answer?: () => Response } = {}) {
  const tokens: unknown[] = [];
  const calls: { method: string; url: string; body?: unknown }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as { permissions?: { actions?: string } }) : undefined;
    if (url.endsWith('/access_tokens')) {
      tokens.push(body!.permissions);
      if (opts.accepted === false && body!.permissions!.actions === 'write') return new Response('{"message":"The permissions requested are not granted to this installation."}', { status: 422 });
      return new Response(JSON.stringify({ token: 'ghs_x', expires_at: '2026-12-16T11:00:00Z' }), { status: 201 });
    }
    calls.push({ method: init?.method ?? 'GET', url: url.replace('https://api.github.com/repos/', ''), ...(body ? { body } : {}) });
    if (!init?.method) return new Response(JSON.stringify(opts.run));
    return opts.answer ? opts.answer() : new Response(null, { status: 204 });
  }) as typeof fetch;
  return { tokens, calls, actions: actionsWriter(cfg, f) };
}

const toolsOver = (g: ReturnType<typeof github>, repos: AgentRepo[] = [RELEASER], installation: number | null = 7) =>
  ciTools(g.actions, repos, async () => installation, { run: 'r', org: 'o' });

describe('starting a workflow', () => {
  it('starts a listed one on the branch, with its fixed inputs put in, and says its run', async () => {
    const g = github({ answer: () => new Response(JSON.stringify({ workflow_run_id: 991 })) });
    const out = await toolsOver(g).run(START_CI_TOOL, { repo: 'Ordago-App/ordago-apps', workflow: 'run-backfill.yml', rama: 'beta', campos: { name: 'ratings', dry_run: false } });
    expect(out).toEqual({ content: `Lanzado \`run-backfill.yml\` en \`beta\` de ${APPS}. Es la ejecución 991: https://github.com/${APPS}/actions/runs/991`, isError: false });
    expect(g.tokens).toEqual([{ actions: 'write', metadata: 'read' }]);
    expect(g.calls).toEqual([
      {
        method: 'POST',
        url: `${APPS}/actions/workflows/run-backfill.yml/dispatches`,
        body: { ref: 'refs/heads/beta', inputs: { name: 'ratings', dry_run: 'false', env: 'beta' }, return_run_details: true },
      },
    ]);
  });

  it('says how to find the run when GitHub does not name it', async () => {
    const out = await toolsOver(github()).run(START_CI_TOOL, { repo: APPS, workflow: 'mobile-e2e.yml', rama: 'fix/x' });
    expect(out).toMatchObject({ isError: false, content: expect.stringContaining(`gh run list -R ${APPS} --workflow mobile-e2e.yml`) });
  });

  it.each([
    [{ workflow: 'production-build.yml' }, /solo puedes lanzar: `mobile-e2e.yml`, `run-backfill.yml`/],
    [{ workflow: 'constructor' }, /solo puedes lanzar/],
    [{ workflow: 'RUN-BACKFILL.yml' }, /solo puedes lanzar/],
    [{ repo: 'ordago-app/business' }, /es uno de estos/],
    [{ campos: { env: 'production' } }, /va siempre como `beta`/],
    // GitHub reads an input's name in any case.
    [{ campos: { ENV: 'production' } }, /va siempre como `beta`/],
    [{ campos: { name: 'a', NAME: 'b' } }, /dos veces/],
    [{ campos: { name: { x: 1 } } }, /un texto/],
    [{ campos: ['env'] }, /objeto/],
    [{ campos: { 'a b': 'x' } }, /nombre de un campo/],
    [{ rama: undefined }, /`rama`/],
    [{ rama: 'refs/tags/v1' }, /`rama`/],
    [{ rama: 'a..b' }, /`rama`/],
  ])('refuses %j, starting nothing', async (over, why) => {
    const g = github();
    const out = await toolsOver(g).run(START_CI_TOOL, { repo: APPS, workflow: 'run-backfill.yml', rama: 'beta', ...over });
    expect(out).toMatchObject({ isError: true, content: expect.stringMatching(why) });
    expect(g.tokens).toEqual([]);
    expect(g.calls).toEqual([]);
  });

  it('an organisation that has not accepted the permission says what to accept; every other token still comes', async () => {
    const g = github({ accepted: false });
    const out = await toolsOver(g).run(START_CI_TOOL, { repo: APPS, workflow: 'mobile-e2e.yml', rama: 'fix/x' });
    expect(out).toMatchObject({ isError: true, content: expect.stringContaining('«Actions: Read and write»') });
    expect(g.calls).toEqual([]);
  });

  it('passes on GitHub’s own words when it refuses the start, and throws what is not GitHub’s no', async () => {
    const g = github({ answer: () => new Response('{"message":"Unexpected inputs provided: [\\"x\\"]"}', { status: 422 }) });
    expect(await toolsOver(g).run(START_CI_TOOL, { repo: APPS, workflow: 'mobile-e2e.yml', rama: 'fix/x' })).toEqual({
      content: 'GitHub no lo ha aceptado (422): Unexpected inputs provided: ["x"]',
      isError: true,
    });
    const html = github({ answer: () => new Response('<html>', { status: 502 }) });
    expect(await toolsOver(html).run(START_CI_TOOL, { repo: APPS, workflow: 'mobile-e2e.yml', rama: 'fix/x' })).toEqual({ content: 'GitHub no lo ha aceptado (502).', isError: true });
    const down = github({ answer: () => { throw new Error('network'); } });
    await expect(toolsOver(down).run(START_CI_TOOL, { repo: APPS, workflow: 'mobile-e2e.yml', rama: 'fix/x' })).rejects.toThrow('network');
  });

  it('GitHub failing to give a token is not a permission somebody must accept', async () => {
    for (const status of [401, 404, 502]) {
      const actions = actionsWriter(cfg, (async () => new Response('', { status })) as typeof fetch);
      const out = await ciTools(actions, [RELEASER], async () => 7, { run: 'r', org: 'o' }).run(START_CI_TOOL, { repo: APPS, workflow: 'mobile-e2e.yml', rama: 'x' });
      expect(out).toEqual({ content: `GitHub no lo ha aceptado (${status}).`, isError: true });
    }
  });

  it('without a GitHub installation, says so', async () => {
    expect(await toolsOver(github(), [RELEASER], null).run(START_CI_TOOL, { repo: APPS, workflow: 'mobile-e2e.yml', rama: 'x' })).toMatchObject({ isError: true });
  });
});

describe('starting a run again', () => {
  const failed = (over: Partial<Record<string, unknown>> = {}) => ({
    event: 'pull_request', head_branch: 'fix/x', path: '.github/workflows/ci.yml@refs/pull/7/merge', status: 'completed', conclusion: 'failure', run_attempt: 1, ...over,
  });
  const rerun = async (run: Record<string, unknown>, repos = [RELEASER]) => {
    const g = github({ run });
    return { g, out: await toolsOver(g, repos).run(RERUN_CI_TOOL, { repo: APPS, ejecucion: 55 }) };
  };

  it('a pull request’s failed jobs, and a listed workflow’s on its branch: read first, then started', async () => {
    for (const run of [failed(), failed({ event: 'push', head_branch: 'develop', path: '.github/workflows/develop-tests.yml' })]) {
      const { g, out } = await rerun(run);
      expect(out).toEqual({ content: `Relanzados los jobs caídos de la ejecución 55 (intento 2): https://github.com/${APPS}/actions/runs/55`, isError: false });
      expect(g.tokens).toEqual([{ actions: 'read', metadata: 'read' }, { actions: 'write', metadata: 'read' }]);
      expect(g.calls.map((c) => [c.method, c.url])).toEqual([
        ['GET', `${APPS}/actions/runs/55`],
        ['POST', `${APPS}/actions/runs/55/rerun-failed-jobs`],
      ]);
    }
  });

  it.each([
    ['production’s pull request', { head_branch: 'beta' }, /no la puedes relanzar/],
    ['one from main', { head_branch: 'main' }, /no la puedes relanzar/],
    ['a push to beta, which deploys', { event: 'push', head_branch: 'beta', path: '.github/workflows/develop-tests.yml' }, /no la puedes relanzar/],
    ['another workflow’s push', { event: 'push', head_branch: 'develop', path: '.github/workflows/deploy.yml' }, /no la puedes relanzar/],
    ['a listed workflow’s push to another branch', { event: 'push', head_branch: 'x', path: '.github/workflows/develop-tests.yml' }, /no la puedes relanzar/],
    ['one a person started', { event: 'workflow_dispatch', path: '.github/workflows/production.yml' }, /no la puedes relanzar/],
    ['a pull request’s run with the base’s secrets', { event: 'pull_request_target' }, /no la puedes relanzar/],
    ['one of no known branch', { head_branch: null }, /no la puedes relanzar/],
    // A workflow that deploys when a pull request is merged runs as `pull_request` too, from any branch.
    ['a deploy of a merged pull request', { head_branch: 'hotfix/x', path: '.github/workflows/production.yml' }, /no la puedes relanzar/],
    ['one still going', { status: 'in_progress', conclusion: null }, /aún no ha terminado/],
    ['one that went well', { conclusion: 'success' }, /acabó bien/],
    ['one that keeps failing', { run_attempt: 4 }, /ya se ha relanzado 3 veces/],
  ])('never %s', async (_what, over, why) => {
    const { g, out } = await rerun(failed(over));
    expect(out).toMatchObject({ isError: true, content: expect.stringMatching(why) });
    expect(g.calls.map((c) => c.method)).toEqual(['GET']);
  });

  it('an empty `ci` lets it start nothing', async () => {
    const only: AgentRepo = { repo: APPS, write: true, prs: true, ci: {} };
    expect((await rerun(failed(), [only])).out).toMatchObject({ isError: true, content: expect.stringContaining('solo ninguna') });
    expect((await rerun(failed({ event: 'push', head_branch: 'develop', path: '.github/workflows/develop-tests.yml' }), [only])).out.isError).toBe(true);
    expect(await toolsOver(github(), [only]).run(START_CI_TOOL, { repo: APPS, workflow: 'ci.yml', rama: 'x' })).toMatchObject({ isError: true, content: expect.stringContaining('ningún workflow') });
  });

  it('a run GitHub describes without its attempt, or a bad run number, is never started again', async () => {
    await expect(rerun(failed({ run_attempt: undefined }))).rejects.toThrow(/cannot tell/);
    for (const ejecucion of ['55', 0, 1.5, undefined]) {
      const g = github({ run: failed() });
      expect(await toolsOver(g).run(RERUN_CI_TOOL, { repo: APPS, ejecucion })).toMatchObject({ isError: true });
      expect(g.calls).toEqual([]);
    }
  });
});

describe('which agents may', () => {
  it('only with `ci` on a repo whose pull requests it handles', () => {
    expect(mayStartCi([RELEASER])).toBe(true);
    for (const r of [{ ...RELEASER, ci: undefined }, { ...RELEASER, prs: false }, { ...RELEASER, write: false }]) {
      expect(mayStartCi([r])).toBe(false);
      expect(ciLine([r])).toBeNull();
    }
  });

  it('is told what, with the fixed inputs, and not to use `gh` for it', () => {
    const line = ciLine([RELEASER])!;
    expect(line).toContain('`run-backfill.yml` (siempre con `env=beta`)');
    expect(line).toContain('`develop-tests.yml` en un push a `develop`');
    expect(line).toContain('nunca con `gh workflow run` ni `gh run rerun`');
  });

  it('changing workflows is asked of GitHub only for a repo that says so', async () => {
    const asked: { permissions: Record<string, string> }[] = [];
    const f = (async (_url: string, init?: RequestInit) => {
      asked.push(JSON.parse(String(init?.body)) as { permissions: Record<string, string> });
      return new Response(JSON.stringify({ token: 't', expires_at: '2026-12-16T11:00:00Z' }), { status: 201 });
    }) as typeof fetch;
    await freshRepoToken(cfg, f)(7, APPS, 'prs');
    await freshRepoToken(cfg, f)(7, APPS, 'workflows');
    expect(asked[0]!.permissions.workflows).toBeUndefined();
    expect(asked[1]!.permissions).toEqual({ ...asked[0]!.permissions, workflows: 'write' });
    expect(asked[1]!.permissions.actions).toBe('read');
    // Where it only reads them, the token can do nothing else.
    await freshRepoToken(cfg, f)(7, APPS, 'prs-read');
    expect(Object.keys(asked[2]!.permissions).sort()).toEqual(Object.keys(asked[0]!.permissions).sort());
    expect(new Set(Object.values(asked[2]!.permissions))).toEqual(new Set(['read']));
  });
});
