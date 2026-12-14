// What an agent with `agents.record_paths` sees of the record (docs/plans/ready/browser-on-the-runner.md): an agent
// that reads anyone's pages holds only what its work needs, and no credential for the record.
//
// At the start, root clones the whole record into a folder of its own (0700) and builds the agent's view: one
// commit with no history and only the agent's paths (no symlink, no submodule), handed over as a bundle. The
// agent's clone has no other object and no remote that knows more.
//
// At the end, root never runs git in the agent's clone: its config, hooks and remote are the agent's to change
// (core.fsmonitor, a pre-push hook, remote.origin.url would run code as root or send root's token anywhere). Root
// copies only the clone's object files, without following a symlink, into a quarantine repo of its own; there
// every object the agent's commits name must be present (a tree naming a blob the agent never had is how a
// withheld file would be copied into its paths), every change must be a plain file in a path it may write,
// and then root replays the commits, change by change, onto the record in its own clone and pushes, never forced.

import { lstatSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRegular } from './resume';

/** Git as root, in one of root's own repos: `cwd` is the repo, `input` its stdin, `env` added to root's. */
export type RootGit = (cwd: string, args: string[], o?: { input?: string; env?: Record<string, string> }) => Promise<string>;

/**
 * Whether `path` is in `patterns` (record_paths, browser-on-the-runner.md): a pattern ending in `/` is a folder and
 * takes what is under it, any other is one file; a `!` in front takes it out. The last pattern that matches wins.
 */
export function inPaths(path: string, patterns: string[]): boolean {
  let inside = false;
  for (const raw of patterns) {
    const out = raw.startsWith('!');
    const p = out ? raw.slice(1) : raw;
    if (p.endsWith('/') ? path.startsWith(p) : path === p) inside = !out;
  }
  return inside;
}

/** What no agent's run changes in the record, whatever its paths: anyone's instructions, and git's or GitHub's files. */
export function isProtected(path: string): boolean {
  const parts = path.split('/');
  const name = parts.at(-1)!;
  return name === 'AGENTS.md' || name === 'CLAUDE.md' || parts.some((p) => p.startsWith('.git'));
}

const PLAIN = new Set(['100644', '100755']);
const NO_SHA = /^0+$/;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const VIEW_AUTHOR = {
  GIT_AUTHOR_NAME: 'Ghostaff',
  GIT_AUTHOR_EMAIL: 'agentes@ghostaff.ai',
  GIT_AUTHOR_DATE: '1970-01-01T00:00:00Z',
  GIT_COMMITTER_NAME: 'Ghostaff',
  GIT_COMMITTER_EMAIL: 'agentes@ghostaff.ai',
  GIT_COMMITTER_DATE: '1970-01-01T00:00:00Z',
};

/** `ls-tree -r -z` or `ls-files -s -z` records: `<mode> <type|sha> …\t<path>`. */
function records(z: string): { meta: string[]; path: string }[] {
  return z
    .split('\0')
    .filter(Boolean)
    .map((r) => {
      const tab = r.indexOf('\t');
      return { meta: r.slice(0, tab).split(' '), path: r.slice(tab + 1) };
    });
}

/**
 * The agent's view of root's clone `full` (its default branch): a bundle, in `work`, of one commit with only the
 * plain files in `paths`. Built in a bare repo that borrows `full`'s objects, so `full` is never touched.
 */
export async function buildView(git: RootGit, o: { full: string; work: string; paths: string[] }): Promise<{ bundle: string; base: string; branch: string }> {
  const branch = await git(o.full, ['symbolic-ref', '--short', 'HEAD']);
  const files = records(await git(o.full, ['ls-tree', '-r', '-z', '--full-tree', 'HEAD'])).filter(
    ({ meta: [mode, type], path }) => type === 'blob' && PLAIN.has(mode!) && inPaths(path, o.paths),
  );
  const view = join(o.work, 'view.git');
  await git(o.work, ['init', '--quiet', '--bare', view]);
  writeFileSync(join(view, 'objects', 'info', 'alternates'), `${join(o.full, '.git', 'objects')}\n`);
  const env = { GIT_INDEX_FILE: join(o.work, 'view.index'), ...VIEW_AUTHOR };
  await git(view, ['read-tree', '--empty'], { env });
  await git(view, ['update-index', '-z', '--index-info'], { env, input: files.map(({ meta: [mode, , sha], path }) => `${mode} ${sha}\t${path}\0`).join('') });
  const tree = await git(view, ['write-tree'], { env });
  const base = await git(view, ['commit-tree', tree, '-m', 'Registro: solo tus rutas'], { env });
  await git(view, ['update-ref', `refs/heads/${branch}`, base]);
  await git(view, ['symbolic-ref', 'HEAD', `refs/heads/${branch}`]);
  const bundle = join(o.work, 'registro.bundle');
  await git(view, ['bundle', 'create', '-q', bundle, 'HEAD', `refs/heads/${branch}`]);
  return { bundle, base, branch };
}

/** The most the agent's objects may weigh: a run's writing, not a mirror. */
const MAX_OBJECT_BYTES = 512 * 1024 * 1024;

/**
 * Copies the object files of the agent's clone into `into` (a quarantine repo's objects): loose objects and packs
 * only, each a regular file read without following a symlink, the folder itself where it says it is. False if the
 * folder is not a real one or holds more than MAX_OBJECT_BYTES.
 */
function copyObjects(from: string, into: string): boolean {
  try {
    if (realpathSync(from) !== from || !lstatSync(from).isDirectory()) return false;
  } catch {
    return false;
  }
  let left = MAX_OBJECT_BYTES;
  const copy = (src: string, dst: string): boolean => {
    const bytes = readRegular(src, left);
    if (!bytes) return false;
    left -= bytes.length;
    writeFileSync(dst, bytes, { mode: 0o444 });
    return true;
  };
  for (const d of readdirSync(from, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const dir = join(from, d.name);
    if (/^[0-9a-f]{2}$/.test(d.name)) {
      mkdirSync(join(into, d.name), { recursive: true });
      for (const f of readdirSync(dir, { withFileTypes: true })) {
        if (f.isFile() && /^[0-9a-f]{38}([0-9a-f]{24})?$/.test(f.name) && !copy(join(dir, f.name), join(into, d.name, f.name))) return false;
      }
    } else if (d.name === 'pack') {
      for (const f of readdirSync(dir, { withFileTypes: true })) {
        if (f.isFile() && /^pack-[0-9a-f]+\.(pack|idx)$/.test(f.name) && !copy(join(dir, f.name), join(into, 'pack', f.name))) return false;
      }
    }
  }
  return true;
}

export type Replay = { outcome: 'pushed' | 'nothing' | 'failed' } | { outcome: 'conflict' | 'refused'; path?: string };

type Change = { oldMode: string; newMode: string; oldSha: string; newSha: string; path: string };

/** `diff-tree -r -z --no-renames` records: `:<old mode> <new mode> <old sha> <new sha> <status>\0<path>\0`. */
function changes(z: string): Change[] {
  const parts = z.split('\0').filter(Boolean);
  const out: Change[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [oldMode, newMode, oldSha, newSha] = parts[i]!.slice(1).split(' ');
    out.push({ oldMode: oldMode!, newMode: newMode!, oldSha: oldSha!, newSha: newSha!, path: parts[i + 1]! });
  }
  return out;
}

/**
 * Replays the agent's commits (`base..head` of its view) onto the record's `branch` in root's clone `full` and
 * pushes them. `agentObjects` is the agent's `.git/objects`: nothing else of its clone is read. A change outside
 * `paths` or `writes`, to a protected file, or that is not a plain file is refused; a file someone else changed
 * meanwhile is a conflict; the record is then left as it was. Commits keep their message and author; the
 * committer is the run's. A push that loses a race starts over from the new tip, three times at most.
 */
export async function replayAsRoot(
  git: RootGit,
  o: {
    full: string;
    work: string;
    agentObjects: string;
    head: string;
    base: string;
    branch: string;
    paths: string[];
    writes: string[];
    committer: { name: string; email: string };
  },
): Promise<Replay> {
  if (!SHA.test(o.head)) return { outcome: 'refused' };
  if (o.head === o.base) return { outcome: 'nothing' };
  const q = join(o.work, 'quarantine.git');
  await git(o.work, ['init', '--quiet', '--bare', q]);
  if (!copyObjects(o.agentObjects, join(q, 'objects'))) return { outcome: 'refused' };
  // Every object of every commit, the view's own included, must be here: nothing is borrowed from the record.
  try {
    await git(q, ['rev-list', '--objects', '--missing=error', o.head]);
    await git(q, ['merge-base', '--is-ancestor', o.base, o.head]);
  } catch {
    return { outcome: 'refused' };
  }
  const list = (await git(q, ['rev-list', '--reverse', '--parents', `${o.base}..${o.head}`])).split('\n').filter(Boolean);
  const commits: { sha: string; changes: Change[] }[] = [];
  for (const line of list) {
    const [sha, ...parents] = line.split(' ');
    if (parents.length !== 1) return { outcome: 'refused' };
    const cs = changes(await git(q, ['diff-tree', '-r', '-z', '--no-renames', '--no-commit-id', parents[0]!, sha!]));
    for (const c of cs) {
      const plain = PLAIN.has(c.newMode) || (c.newMode === '000000' && NO_SHA.test(c.newSha));
      if (!plain || isProtected(c.path) || !inPaths(c.path, o.paths) || !inPaths(c.path, o.writes)) return { outcome: 'refused', path: c.path };
    }
    commits.push({ sha: sha!, changes: cs });
  }
  if (!commits.length) return { outcome: 'nothing' };
  await git(q, ['update-ref', 'refs/heads/agent', o.head]);
  await git(o.full, ['fetch', '--quiet', '--no-tags', q, '+refs/heads/agent:refs/ghostaff/agent']);

  const env = { GIT_INDEX_FILE: join(o.work, 'replay.index') };
  for (let attempt = 0; attempt < 3; attempt++) {
    await git(o.full, ['fetch', '--quiet', 'origin']);
    let tip = await git(o.full, ['rev-parse', `refs/remotes/origin/${o.branch}`]);
    await git(o.full, ['read-tree', tip], { env });
    for (const c of commits) {
      for (const ch of c.changes) {
        const now = records(await git(o.full, ['ls-files', '-s', '-z', '--', `:(literal)${ch.path}`], { env }))[0];
        const was = NO_SHA.test(ch.oldSha) ? undefined : ch.oldSha;
        if (now?.meta[1] !== was) return { outcome: 'conflict', path: ch.path };
      }
      const info = c.changes.map((ch) => (NO_SHA.test(ch.newSha) ? `0 ${'0'.repeat(40)}\t${ch.path}\0` : `${ch.newMode} ${ch.newSha}\t${ch.path}\0`)).join('');
      await git(o.full, ['update-index', '-z', '--index-info'], { env, input: info });
      const tree = await git(o.full, ['write-tree'], { env });
      const [name, email, date, ...msg] = (await git(o.full, ['log', '-1', '--format=%an%x00%ae%x00%aI%x00%B', c.sha])).split('\0');
      tip = await git(o.full, ['commit-tree', tree, '-p', tip, '-F', '-'], {
        input: msg.join('\0'),
        env: {
          GIT_AUTHOR_NAME: name!,
          GIT_AUTHOR_EMAIL: email!,
          GIT_AUTHOR_DATE: date!,
          GIT_COMMITTER_NAME: o.committer.name,
          GIT_COMMITTER_EMAIL: o.committer.email,
        },
      });
    }
    try {
      await git(o.full, ['push', '--quiet', 'origin', `${tip}:refs/heads/${o.branch}`]);
      return { outcome: 'pushed' };
    } catch {
      // Someone pushed in between: start over from their commit.
    }
  }
  return { outcome: 'failed' };
}

/** What the run says when root did not push the agent's commits to the record (sparse.ts); null when all went. */
export function replayNote(r: Replay | null): string | null {
  if (!r || r.outcome === 'pushed' || r.outcome === 'nothing') return null;
  if (r.outcome === 'conflict') return `No he subido mis cambios al registro: alguien cambió ${r.path ?? 'lo mismo'} mientras trabajaba.`;
  if (r.outcome === 'refused') return `No he subido mis cambios al registro: ${r.path ? `tocaban ${r.path}, ` : ''}fuera de lo que puedo escribir.`;
  return 'No he podido subir mis cambios al registro.';
}
