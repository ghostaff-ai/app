// A run that reaches its Claude subscription's limit carries on later, in another execution, from where it
// stopped (apps/engine/src/runResume.ts; docs/decisions/multiple-ai-accounts.md, «A limit never stops a run»).
//
// Before the run reports, root saves what the next execution needs, in one gzipped tar sent to the engine:
// - Claude Code's session files (~/.claude/projects), redacted of every secret the run held, so the next
//   execution resumes the same conversation (`claude -p --resume <session>`);
// - for the record and each repo the agent writes, what it had not pushed: a snapshot commit of its working
//   tree on top of HEAD (staged, unstaged and untracked files, as .gitignore allows), in a git bundle of what
//   the remote lacks, and which branch it was on.
// A run whose AI key was refused halfway (its credit spent) saves the same without the conversation: it moves to
// another account, maybe on the other harness, which could not read it, and starts over with its files.
// The next execution clones as usual, puts each repo back on its branch with the snapshot's files as
// uncommitted changes, and the session files back in ~/.claude.
//
// git runs as the agent, in its own clones; root only copies the bundles out, never through a symlink the agent
// left, and builds the tar in its own folder. Putting the state back runs as the agent, in the agent's home.

import { chownSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { output, run } from './exec';
import { accountRefused, redact } from './lib';
import { log } from './log';
import { type Used, usedFrom } from './usage';
import { type WebState, webStateFrom } from './web';

/** The biggest saved state the engine takes: its bucket's limit. */
export const MAX_STATE_BYTES = 20 * 1024 * 1024;
/** A repo whose unpushed work is bigger than this is left out of the saved state, and the agent told. */
export const MAX_BUNDLE_BYTES = 12 * 1024 * 1024;
/** Where the snapshot commit is kept while it travels: never pushed (a ref outside refs/heads). */
export const SNAPSHOT_REF = 'refs/ghostaff/snapshot';
const MAX_SESSION_FILES = 2000;

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const isSha = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(s);
/** A branch name with nothing a command line reads as an option; git checks the rest (check-ref-format). */
const isBranch = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_./-]{0,199}$/.test(s) && !s.includes('..');
/** A repo as the saved state names it: `registro`, or `repos/<dir>`. */
const isRepoName = (s: unknown): s is string => typeof s === 'string' && /^(registro|repos\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99})$/.test(s) && !s.includes('..');
/** A path segment of Claude Code's session files: a project's folder starts with a dash (`-home-agente-registro`). */
const isSegment = (s: string) => /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,199}$/.test(s);
const TEXT_FILE = /\.(jsonl|json|txt|md)$/;

/** Whether Claude Code stopped at the subscription's limit: its last limits say so, or its result is a 429. */
export function hitLimit(rateLimit: unknown, lastLine: string): boolean {
  const info = (rateLimit ?? {}) as { status?: unknown; unifiedWindows?: Record<string, { status?: unknown } | undefined> };
  if (info.status === 'rejected') return true;
  if (Object.values(info.unifiedWindows ?? {}).some((w) => w?.status === 'rejected')) return true;
  try {
    const e = JSON.parse(lastLine) as { type?: string; api_error_status?: unknown };
    return e.type === 'result' && e.api_error_status === 429;
  } catch {
    return false;
  }
}

/**
 * What a run that did not finish saves for the next execution: at a limit, everything, to carry on the same
 * conversation; when its AI key was refused, only its files; otherwise nothing.
 */
export function savesFor(end: { rateLimit: unknown; last: string; onKey: boolean }): 'conversation' | 'files' | null {
  if (hitLimit(end.rateLimit, end.last)) return 'conversation';
  return end.onKey && accountRefused(end.last) ? 'files' : null;
}

/** The session Claude Code works in, from its `system` `init` line; null on any other line. */
export function sessionIdOf(line: string): string | null {
  try {
    const e = JSON.parse(line) as { type?: string; subtype?: string; session_id?: unknown };
    return e.type === 'system' && e.subtype === 'init' && isUuid(e.session_id) ? e.session_id : null;
  } catch {
    return null;
  }
}

/** Hides the run's secrets in a JSON file too, where one with a quote or a backslash is written escaped. */
export function redactJson(text: string, secrets: (string | null | undefined)[]): string {
  const all = secrets.flatMap((s) => (s ? [s, JSON.stringify(s).slice(1, -1)] : []));
  return redact(text, all);
}

/** What the saved state holds, as its manifest.json says. */
export interface Manifest {
  version: 1;
  sessionId: string | null;
  repos: { name: string; branch: string | null; head: string; commit: string; bundle: string }[];
  /** Repos it had unpushed work in that did not fit, by name. */
  left: string[];
  /** What its session had used when it stopped, already reported: the next execution counts from there (usage.ts). */
  used: Used | null;
  /** What it had done on the web (web.ts), when it may search. */
  web?: WebState | null;
}

/** A manifest as read back, checked: nothing in it reaches a command line unchecked. */
export function readManifest(text: string): Manifest | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!m || m.version !== 1 || (m.sessionId !== null && !isUuid(m.sessionId)) || !Array.isArray(m.repos) || m.repos.length > 20) return null;
  const repos = (m.repos as Record<string, unknown>[]).filter(
    (r, i) =>
      r && isRepoName(r.name) && (r.branch === null || isBranch(r.branch)) && isSha(r.head) && isSha(r.commit) && r.bundle === `repos/${i}.bundle`,
  ) as Manifest['repos'];
  if (repos.length !== m.repos.length) return null;
  const left = Array.isArray(m.left) ? (m.left as unknown[]).filter(isRepoName) : [];
  return { version: 1, sessionId: (m.sessionId as string | null) ?? null, repos, left, used: usedFrom(m.used), web: webStateFrom(m.web) };
}

/** A file the agent may have left, read by root only if it is a regular file (never a symlink) within `max`. */
export function readRegular(path: string, max: number): Buffer | null {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) return null;
    const buf = Buffer.alloc(st.size);
    let read = 0;
    while (read < st.size) {
      const n = readSync(fd, buf, read, st.size - read, read);
      if (n === 0) break;
      read += n;
    }
    return buf.subarray(0, read);
  } finally {
    closeSync(fd);
  }
}

/** Copies Claude Code's session files into `dest`: regular files only, the text ones, redacted. */
function copySessions(src: string, dest: string, secrets: string[], budget: { bytes: number; files: number }, depth = 0): void {
  if (depth > 6) return;
  let names: string[];
  try {
    if (!lstatSync(src).isDirectory()) return;
    names = readdirSync(src);
  } catch {
    return;
  }
  mkdirSync(dest, { recursive: true, mode: 0o700 });
  for (const name of names) {
    if (!isSegment(name) || budget.files >= MAX_SESSION_FILES) continue;
    const from = join(src, name);
    let st;
    try {
      st = lstatSync(from);
    } catch {
      continue;
    }
    if (st.isDirectory()) copySessions(from, join(dest, name), secrets, budget, depth + 1);
    else if (st.isFile() && TEXT_FILE.test(name)) {
      const buf = readRegular(from, budget.bytes);
      if (!buf) continue;
      const clean = Buffer.from(redactJson(buf.toString('utf8'), secrets), 'utf8');
      budget.bytes -= clean.byteLength;
      budget.files += 1;
      writeFileSync(join(dest, name), clean, { mode: 0o600 });
    }
  }
}

export interface StateRepo {
  /** `registro`, or `repos/<dir>`. */
  name: string;
  /** Its clone. */
  dir: string;
}

export interface Agent {
  uid: number;
  gid: number;
  home: string;
  /** git's environment as the agent (lib.ts gitEnv). */
  env: Record<string, string>;
}

/** git as the agent in one of its clones; what it printed. */
const git = (a: Agent, cwd: string, args: string[], env: Record<string, string> = {}) =>
  output('git', args, { uid: a.uid, gid: a.gid, cwd, env: { ...a.env, ...env } });

/** A snapshot of one clone: a commit of its working tree on top of HEAD, in a bundle of what the remote lacks. */
async function snapshot(a: Agent, repo: StateRepo, scratch: string, i: number): Promise<{ branch: string | null; head: string; commit: string; bundle: string } | null> {
  const head = await git(a, repo.dir, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => '');
  if (!isSha(head)) return null;
  const branch = await git(a, repo.dir, ['symbolic-ref', '-q', '--short', 'HEAD']).catch(() => '');
  // Its own index, so the agent's own staging is left as it was.
  const index = { GIT_INDEX_FILE: join(scratch, `${i}.index`) };
  await git(a, repo.dir, ['read-tree', 'HEAD'], index);
  await git(a, repo.dir, ['add', '-A'], index);
  const tree = await git(a, repo.dir, ['write-tree'], index);
  const commit = await git(a, repo.dir, ['commit-tree', tree, '-p', head, '-m', 'ghostaff: lo que no estaba subido al llegar al límite']);
  if (!isSha(commit)) return null;
  await git(a, repo.dir, ['update-ref', SNAPSHOT_REF, commit]);
  const bundle = join(scratch, `${i}.bundle`);
  await git(a, repo.dir, ['bundle', 'create', '-q', bundle, SNAPSHOT_REF, '--not', '--remotes']);
  await git(a, repo.dir, ['update-ref', '-d', SNAPSHOT_REF]).catch(() => '');
  return { branch: isBranch(branch) ? branch : null, head, commit, bundle };
}

/**
 * What the run had when it reached its limit, as one gzipped tar; null when nothing fits. `stage` is root's own
 * empty folder (0700). A repo whose snapshot fails or does not fit is left out and named in the manifest.
 */
export async function saveState(o: { agent: Agent; repos: StateRepo[]; sessionId: string | null; used: Used | null; web?: WebState | null; secrets: string[]; stage: string }): Promise<Buffer | null> {
  const { agent } = o;
  const root = join(o.stage, 'state');
  mkdirSync(join(root, 'repos'), { recursive: true, mode: 0o700 });
  // The agent's scratch folder for its indexes and bundles: root reads them back without following a symlink.
  const scratch = mkdtempSync('/tmp/ghostaff-snapshot-');
  chownSync(scratch, agent.uid, agent.gid);
  const manifest: Manifest = { version: 1, sessionId: null, repos: [], left: [], used: o.used, ...(o.web ? { web: o.web } : {}) };
  try {
    for (const repo of o.repos) {
      const i = manifest.repos.length;
      try {
        const s = await snapshot(agent, repo, scratch, i);
        if (!s) continue;
        const bytes = readRegular(s.bundle, MAX_BUNDLE_BYTES);
        if (!bytes) {
          manifest.left.push(repo.name);
          continue;
        }
        writeFileSync(join(root, 'repos', `${i}.bundle`), bytes, { mode: 0o600 });
        manifest.repos.push({ name: repo.name, branch: s.branch, head: s.head, commit: s.commit, bundle: `repos/${i}.bundle` });
      } catch (e) {
        log.error('runner.state.repo.save.failed', { repo: repo.name, error: e });
        manifest.left.push(repo.name);
      }
    }
    if (isUuid(o.sessionId)) {
      copySessions(join(agent.home, '.claude', 'projects'), join(root, 'claude', 'projects'), o.secrets, { bytes: MAX_STATE_BYTES, files: 0 });
      manifest.sessionId = o.sessionId;
    }
    const tar = async () => {
      writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest), { mode: 0o600 });
      const file = join(o.stage, 'state.tar.gz');
      await run('tar', ['-czf', file, '-C', root, '.']);
      return statSync(file).size <= MAX_STATE_BYTES ? readFileSync(file) : null;
    };
    const whole = await tar();
    if (whole) return whole;
    // Too big: the conversation alone, which is what carrying on needs most.
    rmSync(join(root, 'repos'), { recursive: true, force: true });
    manifest.left.push(...manifest.repos.map((r) => r.name));
    manifest.repos = [];
    return await tar();
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Whether Claude Code has the session's file to resume it, anywhere under ~/.claude/projects. */
function hasSession(dir: string, sessionId: string, depth = 0): boolean {
  if (depth > 2) return false;
  try {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      const st = lstatSync(path);
      if (st.isFile() && name === `${sessionId}.jsonl`) return true;
      if (st.isDirectory() && hasSession(path, sessionId, depth + 1)) return true;
    }
  } catch {
    // nothing there
  }
  return false;
}

/**
 * Puts a saved state back before Claude Code starts: the session files in ~/.claude, and each repo cloned
 * again on its branch, at the commit it was on, with the snapshot's files as uncommitted changes. Returns the
 * session to resume (null: start over), what it had used, and the repos that could not be put back, by name.
 */
export async function restoreState(o: { agent: Agent; repos: StateRepo[]; gz: Buffer }): Promise<{ sessionId: string | null; used: Used | null; web?: WebState | null; notRestored: string[] }> {
  const { agent } = o;
  const dir = join(agent.home, '.ghostaff-resume');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { mode: 0o700 });
  chownSync(dir, agent.uid, agent.gid);
  const file = join(dir, 'state.tar.gz');
  writeFileSync(file, o.gz, { mode: 0o600 });
  chownSync(file, agent.uid, agent.gid);
  const asAgent = { uid: agent.uid, gid: agent.gid, env: agent.env };
  try {
    const into = join(dir, 'state');
    await run('mkdir', [into], asAgent);
    await run('tar', ['-xzf', file, '-C', into, '--no-same-owner', '--no-same-permissions'], asAgent);
    const text = readRegular(join(into, 'manifest.json'), 1024 * 1024);
    const manifest = text ? readManifest(text.toString('utf8')) : null;
    if (!manifest) return { sessionId: null, used: null, notRestored: [] };

    let sessionId: string | null = null;
    if (manifest.sessionId && existsSync(join(into, 'claude', 'projects')) && lstatSync(join(into, 'claude', 'projects')).isDirectory()) {
      await run('mkdir', ['-p', join(agent.home, '.claude')], asAgent);
      await run('cp', ['-R', join(into, 'claude', 'projects'), join(agent.home, '.claude')], asAgent);
      if (hasSession(join(agent.home, '.claude', 'projects'), manifest.sessionId)) sessionId = manifest.sessionId;
    }

    const notRestored = [...manifest.left];
    for (const r of manifest.repos) {
      const repo = o.repos.find((x) => x.name === r.name);
      if (!repo) {
        notRestored.push(r.name);
        continue;
      }
      try {
        await git(agent, repo.dir, ['fetch', '-q', join(into, r.bundle), `${SNAPSHOT_REF}:${SNAPSHOT_REF}`]);
        if ((await git(agent, repo.dir, ['rev-parse', SNAPSHOT_REF])) !== r.commit) throw new Error('not the snapshot it saved');
        if (r.branch) {
          await git(agent, repo.dir, ['check-ref-format', '--branch', r.branch]);
          await git(agent, repo.dir, ['checkout', '-q', '-B', r.branch, r.head]);
        } else {
          await git(agent, repo.dir, ['checkout', '-q', '--detach', r.head]);
        }
        await git(agent, repo.dir, ['restore', '--source', r.commit, '--staged', '--worktree', '--', '.']);
        await git(agent, repo.dir, ['reset', '-q']);
        if (r.branch && (await git(agent, repo.dir, ['rev-parse', '-q', '--verify', `refs/remotes/origin/${r.branch}`]).catch(() => ''))) {
          await git(agent, repo.dir, ['branch', '-q', `--set-upstream-to=origin/${r.branch}`, r.branch]).catch(() => '');
        }
        await git(agent, repo.dir, ['update-ref', '-d', SNAPSHOT_REF]).catch(() => '');
      } catch (e) {
        log.error('runner.state.repo.restore.failed', { repo: r.name, error: e });
        notRestored.push(r.name);
      }
    }
    return { sessionId, used: manifest.used, web: manifest.web ?? null, notRestored };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What the agent is told, after the engine's resume prompt, about the repos it did not get back as it left them. */
export function notRestoredNote(names: string[]): string {
  if (!names.length) return '';
  const list = [...new Set(names)].map((n) => (n === 'registro' ? 'el registro' : `\`~/${n}\``)).join(', ');
  return `\n\nNo he podido devolverte como los dejaste: ${list}. Los tienes como están en el remoto, sin lo que no habías subido: mira qué falta antes de seguir.`;
}

