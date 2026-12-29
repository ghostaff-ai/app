import { afterEach, describe, expect, it, vi } from 'vitest';
import { githubCodeHost } from '../src/codeHost';
import { GithubRefused } from '../src/githubApp';

// The GitHub calls the code evidence needs (plan «Plan sees the work», slice 2). The pages, the `Link` header, the
// 300 files a page of a commit and the statuses of a refusal are GitHub's own, observed on public repos.

afterEach(() => vi.restoreAllMocks());

const REPO = 'ghostaff-ai/app';
const API = 'https://api.github.com';

/** Answers each URL below the API with its body, `next` as GitHub's `Link` header; anything else is a 404. */
function fakeFetch(pages: Record<string, { body: unknown; next?: string }>) {
  const urls: string[] = [];
  const headers: Record<string, string>[] = [];
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    headers.push(init?.headers as Record<string, string>);
    const page = pages[url.replace(API, '')];
    if (!page) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    const link = page.next ? { Link: `<${API}${page.next}>; rel="next", <${API}${page.next}>; rel="last"` } : undefined;
    return new Response(JSON.stringify(page.body), { headers: link });
  }) as typeof fetch;
  return { urls, headers, host: githubCodeHost(REPO, 'tok', f) };
}

const file = (i: number) => ({ filename: `src/${i}.ts`, status: 'modified' });
const files = (from: number, n: number) => Array.from({ length: n }, (_, i) => file(from + i));

const gitCommit = (over: { author?: unknown; files?: unknown[] } = {}) => ({
  sha: 'abc',
  commit: {
    message: 'feat: x (#3)\n\nbody',
    author: { name: 'Jaime R', date: '2026-12-20T09:00:00Z' },
    committer: { name: 'GitHub', date: '2026-12-21T10:00:00Z' },
  },
  author: { login: 'jaimerd43' },
  parents: [{ sha: 'p1' }, { sha: 'p2' }],
  files: [file(1)],
  ...over,
});

describe('head', () => {
  it('reads the default branch’s head, or a branch named, slashes kept in its ref', async () => {
    const { host, urls } = fakeFetch({
      [`/repos/${REPO}`]: { body: { default_branch: 'develop' } },
      [`/repos/${REPO}/git/ref/heads/develop`]: { body: { object: { sha: 'd1' } } },
      [`/repos/${REPO}/git/ref/heads/release/1.0`]: { body: { object: { sha: 'r1' } } },
    });
    expect(await host.head(null)).toEqual({ branch: 'develop', sha: 'd1' });
    expect(await host.head('release/1.0')).toEqual({ branch: 'release/1.0', sha: 'r1' });
    expect(urls).toEqual([`${API}/repos/${REPO}`, `${API}/repos/${REPO}/git/ref/heads/develop`, `${API}/repos/${REPO}/git/ref/heads/release/1.0`]);
  });

  it('throws GithubRefused for a branch that does not exist', async () => {
    const { host } = fakeFetch({});
    await expect(host.head('nope')).rejects.toMatchObject({ status: 404 });
    await expect(host.head('nope')).rejects.toBeInstanceOf(GithubRefused);
  });
});

describe('history', () => {
  it('reads one page of a commit’s history: parents, when each was committed, its message and author', async () => {
    const { host, urls } = fakeFetch({
      [`/repos/${REPO}/commits?sha=abc&per_page=100`]: {
        body: [
          { sha: 'abc', parents: [{ sha: 'p1' }, { sha: 'side' }], commit: { message: 'feat: x\n\nbody', author: { name: 'Jaime R' }, committer: { date: '2026-12-21T10:00:00Z' } }, author: { login: 'jaimerd43' } },
          { sha: 'side', parents: [{ sha: 'p1' }], commit: { message: 'fix: y', author: { name: 'Jaime R' }, committer: { date: '2026-12-20T12:00:00Z' } }, author: null },
          { sha: 'p1', parents: [], commit: { message: 'init', author: null, committer: { date: '2026-12-20T10:00:00Z' } }, author: null },
        ],
        next: `/repos/${REPO}/commits?sha=abc&per_page=100&page=2`,
      },
    });
    expect(await host.history('abc')).toEqual([
      { sha: 'abc', parents: ['p1', 'side'], date: '2026-12-21T10:00:00Z', message: 'feat: x\n\nbody', author: 'jaimerd43' },
      { sha: 'side', parents: ['p1'], date: '2026-12-20T12:00:00Z', message: 'fix: y', author: 'Jaime R' },
      { sha: 'p1', parents: [], date: '2026-12-20T10:00:00Z', message: 'init', author: null },
    ]);
    // One page: the walk asks for the next from where this one ends.
    expect(urls).toEqual([`${API}/repos/${REPO}/commits?sha=abc&per_page=100`]);
  });
});

describe('commit', () => {
  it('reads the commit, dated when it was committed, a renamed file with its old path', async () => {
    const { host, urls, headers } = fakeFetch({
      [`/repos/${REPO}/commits/abc`]: {
        body: gitCommit({
          files: [
            { filename: 'docs/plans/ongoing/a.md', status: 'renamed', previous_filename: 'docs/plans/ready/a.md' },
            { filename: 'src/copy.ts', status: 'copied', previous_filename: 'src/1.ts' },
          ],
        }),
      },
    });
    expect(await host.commit('abc')).toEqual({
      sha: 'abc',
      parents: ['p1', 'p2'],
      message: 'feat: x (#3)\n\nbody',
      author: 'jaimerd43',
      date: '2026-12-21T10:00:00Z',
      files: [
        { path: 'docs/plans/ongoing/a.md', previous: 'docs/plans/ready/a.md' },
        { path: 'src/copy.ts', previous: null },
      ],
    });
    expect(urls).toEqual([`${API}/repos/${REPO}/commits/abc`]);
    expect(headers[0]).toMatchObject({ Authorization: 'Bearer tok', 'User-Agent': 'ghostaff-engine' });
  });

  it('names the git author when GitHub knows no account, and nobody when there is no name', async () => {
    const unknown = fakeFetch({ [`/repos/${REPO}/commits/abc`]: { body: gitCommit({ author: null }) } });
    expect((await unknown.host.commit('abc')).author).toBe('Jaime R');
    const nameless = gitCommit({ author: null });
    nameless.commit.author.name = '';
    const none = fakeFetch({ [`/repos/${REPO}/commits/abc`]: { body: nameless } });
    expect((await none.host.commit('abc')).author).toBeNull();
  });

  it('reads every page of its files', async () => {
    const next = '/repositories/1/commits/abc?page=2';
    const { host, urls } = fakeFetch({
      [`/repos/${REPO}/commits/abc`]: { body: gitCommit({ files: files(0, 300) }), next },
      [next]: { body: gitCommit({ files: files(300, 2) }) },
    });
    const commit = await host.commit('abc');
    expect(commit.files).toHaveLength(302);
    expect(commit.files.at(-1)).toEqual({ path: 'src/301.ts', previous: null });
    expect(urls).toEqual([`${API}/repos/${REPO}/commits/abc`, `${API}${next}`]);
  });

  it("says when a commit reaches GitHub's 3000 files, and takes what it read", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host } = fakeFetch({ [`/repos/${REPO}/commits/abc`]: { body: gitCommit({ files: files(0, 3000) }) } });
    expect((await host.commit('abc')).files).toHaveLength(3000);
    expect(JSON.parse(String(warn.mock.calls[0]![0]))).toMatchObject({ message: 'engine.codeHost.files.truncated', repo: REPO, of: 'commits/abc', files: 3000 });
  });
});

it('reads every page of the open pull requests, oldest first so that a new one moves no page', async () => {
  const pull = (number: number) => ({ number, title: `PR ${number}`, head: { sha: `h${number}` }, updated_at: '2026-12-22T00:00:00Z', body: 'x' });
  const first = `/repos/${REPO}/pulls?state=open&sort=created&direction=asc&per_page=100`;
  const next = '/repositories/1/pulls?page=2';
  const { host, urls } = fakeFetch({ [first]: { body: [pull(1)], next }, [next]: { body: [pull(2)] } });
  expect(await host.openPulls()).toEqual([
    { number: 1, title: 'PR 1', headSha: 'h1', updatedAt: '2026-12-22T00:00:00Z' },
    { number: 2, title: 'PR 2', headSha: 'h2', updatedAt: '2026-12-22T00:00:00Z' },
  ]);
  expect(urls).toEqual([`${API}${first}`, `${API}${next}`]);
});

it("reads every page of a pull request's files", async () => {
  const next = '/repositories/1/pulls/7/files?page=2';
  const { host, urls } = fakeFetch({
    [`/repos/${REPO}/pulls/7/files?per_page=100`]: { body: files(0, 100), next },
    [next]: { body: [{ filename: 'b.ts', status: 'renamed', previous_filename: 'a.ts' }] },
  });
  const read = await host.pullFiles(7);
  expect(read).toHaveLength(101);
  expect(read.at(-1)).toEqual({ path: 'b.ts', previous: 'a.ts' });
  expect(urls).toHaveLength(2);
  // Each page is a request, and counted as one.
  expect(host.calls()).toBe(2);
});

it('gives the 20 newest completed runs of a workflow on a branch, each at when it completed and with what started it', async () => {
  const url = `/repos/${REPO}/actions/workflows/deploy.yml/runs?branch=feat%2Fx&status=completed&per_page=20`;
  const { host, urls } = fakeFetch({
    [url]: {
      body: {
        total_count: 40,
        workflow_runs: [
          { id: 9, head_sha: 'abc', event: 'push', created_at: '2026-12-22T10:00:00Z', updated_at: '2026-12-22T10:20:00Z', conclusion: 'success' },
          { id: 8, head_sha: 'abd', event: 'pull_request', created_at: '2026-12-22T09:00:00Z', updated_at: '2026-12-22T09:20:00Z', conclusion: 'success' },
        ],
      },
      // The older runs are not asked for.
      next: '/repositories/1/actions/workflows/2/runs?page=2',
    },
  });
  expect(await host.runs('deploy.yml', 'feat/x')).toEqual([
    { id: 9, sha: 'abc', at: '2026-12-22T10:20:00Z', event: 'push' },
    { id: 8, sha: 'abd', at: '2026-12-22T09:20:00Z', event: 'pull_request' },
  ]);
  expect(urls).toEqual([`${API}${url}`]);
});

it("reads every page of a run's jobs, each with its steps", async () => {
  const next = '/repositories/1/actions/runs/9/jobs?page=2';
  const { host } = fakeFetch({
    [`/repos/${REPO}/actions/runs/9/jobs?per_page=100`]: { body: { total_count: 2, jobs: [{ id: 1, name: 'build', conclusion: 'success', steps: [{ name: 'Set up job', status: 'completed', conclusion: 'success', number: 1 }, { name: 'Publish', status: 'completed', conclusion: 'skipped', number: 2 }] }] }, next },
    [next]: { body: { total_count: 2, jobs: [{ id: 2, name: 'deploy', conclusion: null }] } },
  });
  expect(await host.jobs(9)).toEqual([
    { name: 'build', conclusion: 'success', steps: [{ name: 'Set up job', conclusion: 'success' }, { name: 'Publish', conclusion: 'skipped' }] },
    // A job GitHub gives no steps for has none.
    { name: 'deploy', conclusion: null, steps: [] },
  ]);
});

it('throws what GitHub refused', async () => {
  const { host } = fakeFetch({});
  for (const asked of [host.commit('nope'), host.openPulls(), host.pullFiles(1), host.runs('nope.yml', 'main'), host.jobs(1)]) {
    const refused = await asked.then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(GithubRefused);
    expect(refused).toMatchObject({ status: 404, said: 'Not Found' });
  }
});

it('never sends its token to a next page outside GitHub', async () => {
  const urls: string[] = [];
  const f = (async (input: string | URL) => {
    urls.push(String(input));
    return new Response('[]', { headers: { Link: '<https://evil.example/pulls?page=2>; rel="next"' } });
  }) as typeof fetch;
  await expect(githubCodeHost(REPO, 'tok', f).openPulls()).rejects.toThrow('a next page outside GitHub');
  expect(urls).toHaveLength(1);
});
