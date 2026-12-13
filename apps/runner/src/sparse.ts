// A record cloned only in the agent's paths (agents.record_paths, docs/plans/ready/browser-on-the-runner.md).
//
// An agent that reads anyone's pages must not hold what a hidden instruction could make it type out. So the run
// clones the record without blobs, checks out only the agent's paths, and seals the clone: it stops being a
// partial clone that fetches a missing blob on demand. The record's credential is then withdrawn from the
// credential helper (main.ts), so not even a fetch the agent starts itself gets through. When Claude Code ends,
// root pushes the agent's commits with a token only its own process holds: fetch, rebase, push, never forced.

/** Clones without any blob and without checking out: the paths come next (sparseSetArgs). */
export function sparseCloneArgs(cloneUrl: string, dir: string): string[] {
  return ['clone', '--quiet', '--filter=blob:none', '--no-checkout', cloneUrl, dir];
}

/**
 * The agent's paths as no-cone sparse-checkout patterns, each anchored at the record's root so `cv/` is never
 * some other folder's `cv/`; a `!` in front keeps excluding. The paths were checked (lib.ts readSpec).
 */
export function sparseSetArgs(paths: string[]): string[] {
  return ['sparse-checkout', 'set', '--no-cone', ...paths.map((p) => (p.startsWith('!') ? `!/${p.slice(1)}` : `/${p}`))];
}

/** After the checkout: no more fetching blobs on demand, so what was left out stays out. */
export function sealArgs(): string[][] {
  return [
    ['config', 'remote.origin.promisor', 'false'],
    ['config', '--unset', 'remote.origin.partialclonefilter'],
  ];
}

export type RootPush = 'pushed' | 'nothing' | 'conflict' | 'failed';

/**
 * Pushes what the agent committed, as root, with `git` already running in the record with root's credential:
 * fetch, rebase the agent's commits over what others pushed meanwhile, push. A conflict leaves the remote as it
 * was and the agent's commits in the clone (the report says so); a push that keeps failing gives up after three.
 * Root has no git identity of its own: the rebase commits as the run's author.
 */
export async function pushAsRoot(git: (args: string[]) => Promise<string>, author: { name: string; email: string }): Promise<RootPush> {
  await git(['fetch', '--quiet', 'origin']);
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (Number(await git(['rev-list', '--count', `origin/${branch}..HEAD`])) === 0) return 'nothing';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await git(['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, 'rebase', '--quiet', `origin/${branch}`]);
    } catch {
      await git(['rebase', '--abort']).catch(() => '');
      return 'conflict';
    }
    try {
      await git(['push', '--quiet', 'origin', `HEAD:${branch}`]);
      return 'pushed';
    } catch {
      await git(['fetch', '--quiet', 'origin']);
    }
  }
  return 'failed';
}
