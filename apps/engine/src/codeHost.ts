// The GitHub calls the code evidence needs (plan «Plan sees the work», slice 2): a commit of the branch, the open
// pull requests and their files, and the runs of the roads to beta. Apart from RecordRepo: a record needs none of them.

import type { CodeCommit, RoadRun } from './codeEvidence';
import { GITHUB_API, githubHeaders, GithubRefused } from './githubApp';
import { log } from './log';

type Fetch = typeof fetch;

export interface CodeHost {
  /**
   * How many requests it made to GitHub so far, each page of a list one: an installation's calls are counted by the
   * hour, and shared with its agents.
   */
  calls(): number;
  /** A branch and the commit at its head; the repo's default branch when `branch` is null. */
  head(branch: string | null): Promise<{ branch: string; sha: string }>;
  /**
   * One page of the commits reachable from `sha`, `sha` first, newest first, `HISTORY_PAGE` at most: their shas,
   * parents, dates, messages and authors, without their files. Enough to follow the first parents and know which to
   * read, and to keep one that can't be read.
   */
  history(sha: string): Promise<Omit<CodeCommit, 'files'>[]>;
  commit(sha: string): Promise<CodeCommit>;
  openPulls(): Promise<{ number: number; title: string; headSha: string; updatedAt: string }[]>;
  pullFiles(number: number): Promise<CodeCommit['files']>;
  /** The 20 newest completed runs of a workflow (its file name) on a branch, whatever started them. */
  runs(workflow: string, branch: string): Promise<Omit<RoadRun, 'jobs'>[]>;
  /** A run's jobs, each with its steps. */
  jobs(runId: number): Promise<RoadRun['jobs']>;
}

/** The commits one page of a history gives, GitHub's most. */
export const HISTORY_PAGE = 100;

/** GitHub lists no more files than this for a commit or a pull request. */
const MAX_FILES = 3000;

interface GithubFile {
  filename: string;
  status: string;
  previous_filename?: string;
}

/** A commit as a history lists it: what a commit's own answer holds too, but its files. */
interface GithubListedCommit {
  sha: string;
  commit: { message: string; author: { name?: string } | null; committer: { date: string } };
  /** The GitHub account of the git author; null when GitHub knows none. */
  author: { login?: string } | null;
  parents: { sha: string }[];
}

interface GithubCommit extends GithubListedCommit {
  files: GithubFile[];
}

interface GithubJob {
  name: string;
  conclusion: string | null;
  steps?: { name: string; conclusion: string | null }[];
}

/** A commit's author: the GitHub account's login, else the git author's name, else nobody. */
const authorOf = (c: GithubListedCommit): string | null => c.author?.login || c.commit.author?.name || null;

/** What a history and a commit's own answer say alike of it. */
const described = (c: GithubListedCommit): Omit<CodeCommit, 'files'> => ({
  sha: c.sha,
  parents: c.parents.map((p) => p.sha),
  message: c.commit.message,
  author: authorOf(c),
  // When it was committed, which is when it got to the branch: its author's date may be long before.
  date: c.commit.committer.date,
});

export function githubCodeHost(repo: string, token: string, f: Fetch = fetch): CodeHost {
  let calls = 0;
  /** One answer, with the URL of the page after it when its `Link` header names one. */
  const get = async <T>(url: string): Promise<{ body: T; next: string | null }> => {
    // The token goes with the request: never to where GitHub's API is not.
    if (!url.startsWith(`${GITHUB_API}/`)) throw new Error(`${repo}: a next page outside GitHub`);
    calls++;
    const res = await f(url, { headers: githubHeaders(token) });
    if (!res.ok) {
      const said = ((await res.json().catch(() => null)) as { message?: unknown } | null)?.message;
      const what = url.slice(GITHUB_API.length).split('?')[0]!;
      throw new GithubRefused(what, res.status, typeof said === 'string' ? said.slice(0, 300) : '');
    }
    return { body: (await res.json()) as T, next: /<([^>]*)>;\s*rel="next"/.exec(res.headers.get('link') ?? '')?.[1] ?? null };
  };
  const at = (path: string) => `${GITHUB_API}/repos/${repo}/${path}`;

  /** Every page of a list, following GitHub's own links. */
  async function every<B, T>(path: string, items: (body: B) => T[]): Promise<T[]> {
    const all: T[] = [];
    let url: string | null = at(path);
    while (url) {
      const page: { body: B; next: string | null } = await get<B>(url);
      all.push(...items(page.body));
      url = page.next;
    }
    return all;
  }

  /** `of` is the commit or pull request these are the files of. */
  const changed = (of: string, files: GithubFile[]): CodeCommit['files'] => {
    if (files.length >= MAX_FILES) log.warn('engine.codeHost.files.truncated', { repo, of, files: files.length });
    // A copy names where it came from too, but that file did not change.
    return files.map((x) => ({ path: x.filename, previous: x.status === 'renamed' ? (x.previous_filename ?? null) : null }));
  };

  return {
    calls: () => calls,
    async head(branch) {
      const name = branch ?? (await get<{ default_branch: string }>(`${GITHUB_API}/repos/${repo}`)).body.default_branch;
      // A branch's name may hold slashes (`release/1.0`), which the ref's path keeps.
      const ref = name.split('/').map(encodeURIComponent).join('/');
      return { branch: name, sha: (await get<{ object: { sha: string } }>(at(`git/ref/heads/${ref}`))).body.object.sha };
    },
    async history(sha) {
      const { body } = await get<GithubListedCommit[]>(at(`commits?sha=${encodeURIComponent(sha)}&per_page=${HISTORY_PAGE}`));
      return body.map(described);
    },
    async commit(sha) {
      let first: GithubCommit | undefined;
      // Every page repeats the commit; only its files go on.
      const files = await every(`commits/${encodeURIComponent(sha)}`, (body: GithubCommit) => {
        first ??= body;
        return body.files;
      });
      return { ...described(first!), files: changed(`commits/${sha}`, files) };
    },
    async openPulls() {
      // Oldest first: one opened while paging is added at the end, and repeats none.
      const pulls = await every(
        'pulls?state=open&sort=created&direction=asc&per_page=100',
        (body: { number: number; title: string; head: { sha: string }; updated_at: string }[]) => body,
      );
      return pulls.map((p) => ({ number: p.number, title: p.title, headSha: p.head.sha, updatedAt: p.updated_at }));
    },
    async pullFiles(number) {
      return changed(`pulls/${number}`, await every(`pulls/${number}/files?per_page=100`, (body: GithubFile[]) => body));
    },
    async runs(workflow, branch) {
      const { body } = await get<{ workflow_runs: { id: number; head_sha: string; updated_at: string; event: string }[] }>(
        at(`actions/workflows/${encodeURIComponent(workflow)}/runs?branch=${encodeURIComponent(branch)}&status=completed&per_page=20`),
      );
      // A completed run is last updated when it completes.
      return body.workflow_runs.map((r) => ({ id: r.id, sha: r.head_sha, at: r.updated_at, event: r.event }));
    },
    async jobs(runId) {
      const jobs = await every(`actions/runs/${runId}/jobs?per_page=100`, (body: { jobs: GithubJob[] }) => body.jobs);
      return jobs.map((j) => ({ name: j.name, conclusion: j.conclusion, steps: (j.steps ?? []).map((s) => ({ name: s.name, conclusion: s.conclusion })) }));
    },
  };
}
