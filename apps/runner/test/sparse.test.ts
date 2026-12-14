// An agent that sees only its paths of the record (browser-on-the-runner.md), over real git: root's own clone,
// the view it hands the agent, and root replaying the agent's commits onto the record, never running git in the
// agent's clone.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSpec } from '../src/lib';
import { buildView, inPaths, isProtected, replayAsRoot, replayNote, type RootGit } from '../src/sparse';

// A real folder: on macOS the temporary one is behind a symlink, which the replay rightly refuses.
const TMP = realpathSync(tmpdir());
const AUTHOR = { name: 'Empleo (Ghostaff)', email: 'bot@example.com' };
const MINIMAL_SPEC = {
  run: '40000000-0000-0000-0000-000000000001',
  slug: 'empleo',
  prompt: 'Busca ofertas.',
  model: 'claude-opus-5-5',
  tools: ['Bash'],
  maxTurns: 10,
  record: { repo: 'jaimerd43/jaime', cloneUrl: 'https://github.com/jaimerd43/jaime.git', username: 'x-access-token', token: 't', expiresAt: '2026-12-13T11:00:00Z' },
  author: AUTHOR,
  claudeToken: 'sk-ant-oat01-x',
  decisionsDir: 'por-decidir',
};
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };
const sh = (cwd: string, args: string[], env: Record<string, string> = {}) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd, encoding: 'utf8', env: { ...ENV, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
/** Root's git, as main.ts gives it: no global or system config, its own repos only. */
const rootGit: RootGit = async (cwd, args, o = {}) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...ENV, ...(o.env ?? {}) }, input: o.input, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 << 20 }).replace(/\n$/, '');

function write(dir: string, path: string, text: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

const PATHS = ['keep/', '!keep/secret/', 'memoria/agentes/empleo/', 'AGENTS.md'];
const WRITES = ['keep/', '!keep/secret/', 'memoria/agentes/empleo/'];

/** The record (remote), someone else's clone of it, root's own clone and the view handed to the agent. */
async function setup() {
  const root = mkdtempSync(join(TMP, 'view-'));
  sh(root, ['init', '--quiet', '--bare', '--initial-branch=main', 'remote.git']);
  const remote = join(root, 'remote.git');
  sh(root, ['clone', '--quiet', remote, 'seed']);
  const seed = join(root, 'seed');
  write(seed, 'AGENTS.md', 'reglas\n');
  write(seed, 'keep/a.md', 'a\n');
  write(seed, 'keep/secret/c.md', 'salud\n');
  write(seed, 'other/b.md', 'finanzas\n');
  write(seed, 'memoria/empresa/salud.md', 'datos de salud\n');
  symlinkSync('../memoria/empresa/salud.md', join(seed, 'keep/enlace.md'));
  sh(seed, ['add', '-A']);
  sh(seed, ['commit', '-qm', 'trabajo: se reubicaría a Londres']);
  sh(seed, ['push', '-q', 'origin', 'main']);
  const work = mkdtempSync(join(TMP, 'root-'));
  const full = join(work, 'repo');
  await rootGit(work, ['clone', '--quiet', '--no-checkout', remote, full]);
  const view = await buildView(rootGit, { full, work, paths: PATHS });
  const agent = join(root, 'agent');
  sh(root, ['clone', '--quiet', view.bundle, agent]);
  const replay = () =>
    replayAsRoot(rootGit, {
      full,
      work: mkdtempSync(join(TMP, 'q-')),
      agentObjects: join(agent, '.git', 'objects'),
      head: sh(agent, ['rev-parse', 'HEAD']),
      base: view.base,
      branch: view.branch,
      paths: PATHS,
      writes: WRITES,
      committer: AUTHOR,
    });
  return { root, remote, seed, agent, view, replay };
}

const commitAs = (dir: string, msg: string) => sh(dir, ['-c', `user.name=${AUTHOR.name}`, '-c', `user.email=${AUTHOR.email}`, 'commit', '-qam', msg]);

describe('inPaths', () => {
  it('a folder by prefix, a file exactly, the last pattern that matches wins', () => {
    expect(inPaths('cv/a.pdf', ['cv/'])).toBe(true);
    expect(inPaths('cv-viejo/a.pdf', ['cv/'])).toBe(false);
    expect(inPaths('cv/recibidos/x.pdf', ['cv/', '!cv/recibidos/'])).toBe(false);
    expect(inPaths('respuestas.md', ['respuestas.md'])).toBe(true);
    expect(inPaths('respuestas.md.bak', ['respuestas.md'])).toBe(false);
    expect(inPaths('trabajo-viejo.md', ['trabajo'])).toBe(false);
  });

  it('protects instructions, git and GitHub files wherever they are', () => {
    for (const p of ['AGENTS.md', 'agentes/empleo/AGENTS.md', 'cv/CLAUDE.md', '.githooks/pre-push', 'cv/.gitattributes', '.github/workflows/x.yml']) expect(isProtected(p)).toBe(true);
    expect(isProtected('cv/agents.md.txt')).toBe(false);
  });
});

describe('the view the agent gets', () => {
  it('has only its paths, one commit, no history', async () => {
    const { agent } = await setup();
    expect(sh(agent, ['ls-tree', '-r', '--name-only', 'HEAD']).split('\n').sort()).toEqual(['AGENTS.md', 'keep/a.md']);
    expect(sh(agent, ['log', '--format=%s', '--all'])).not.toContain('Londres');
    expect(sh(agent, ['rev-list', '--all', '--count'])).toBe('1');
    expect(existsSync(join(agent, 'keep/secret/c.md'))).toBe(false);
    expect(existsSync(join(agent, 'keep/enlace.md'))).toBe(false); // a symlink in the record is never handed over
  });

  it('holds no object of what was left out, not even after a fetch', async () => {
    const { agent, seed } = await setup();
    const salud = sh(seed, ['rev-parse', 'HEAD:memoria/empresa/salud.md']);
    expect(() => sh(agent, ['cat-file', '-p', salud])).toThrow();
    sh(agent, ['fetch', '-q', 'origin']); // its origin is the view's bundle: nothing more there
    expect(() => sh(agent, ['cat-file', '-p', salud])).toThrow();
  });
});

describe('root replays the agent’s commits', () => {
  it('says nothing when the agent committed nothing', async () => {
    const { replay } = await setup();
    expect((await replay()).outcome).toBe('nothing');
  });

  it('over a concurrent commit, keeping the agent’s message and author', async () => {
    const { agent, seed, remote, replay } = await setup();
    write(agent, 'keep/a.md', 'a, del agente\n');
    write(agent, 'memoria/agentes/empleo/nota.md', 'aprendido\n');
    sh(agent, ['add', '-A']);
    commitAs(agent, 'trabajo: ofertas del día');
    write(seed, 'other/b.md', 'finanzas nuevas\n');
    sh(seed, ['commit', '-qam', 'other']);
    sh(seed, ['push', '-q', 'origin', 'main']);
    expect((await replay()).outcome).toBe('pushed');
    expect(sh(remote, ['show', 'main:keep/a.md'])).toBe('a, del agente');
    expect(sh(remote, ['show', 'main:memoria/agentes/empleo/nota.md'])).toBe('aprendido');
    expect(sh(remote, ['show', 'main:other/b.md'])).toBe('finanzas nuevas');
    expect(sh(remote, ['show', 'main:keep/secret/c.md'])).toBe('salud'); // what it never saw stays as it was
    expect(sh(remote, ['log', '--format=%s|%an|%cn', '-2', 'main'])).toBe(`trabajo: ofertas del día|${AUTHOR.name}|${AUTHOR.name}\nother|t|t`);
  });

  it('a change left uncommitted does not stop what was committed', async () => {
    const { agent, remote, replay } = await setup();
    write(agent, 'keep/a.md', 'commit\n');
    commitAs(agent, 'agent');
    write(agent, 'keep/a.md', 'sin commit\n');
    expect((await replay()).outcome).toBe('pushed');
    expect(sh(remote, ['show', 'main:keep/a.md'])).toBe('commit');
  });

  it('on a conflict leaves the record as it was', async () => {
    const { agent, seed, remote, replay } = await setup();
    write(agent, 'keep/a.md', 'del agente\n');
    commitAs(agent, 'agent');
    write(seed, 'keep/a.md', 'de otra persona\n');
    sh(seed, ['commit', '-qam', 'other']);
    sh(seed, ['push', '-q', 'origin', 'main']);
    const before = sh(remote, ['rev-parse', 'main']);
    expect(await replay()).toEqual({ outcome: 'conflict', path: 'keep/a.md' });
    expect(sh(remote, ['rev-parse', 'main'])).toBe(before);
  });

  it('refuses a commit that touches what it may not write', async () => {
    for (const path of ['AGENTS.md', 'other/z.md', 'keep/secret/z.md', '.github/workflows/x.yml']) {
      const { agent, remote, replay } = await setup();
      write(agent, path, 'inyectado\n');
      sh(agent, ['add', '-A', '-f']);
      commitAs(agent, 'agent');
      const before = sh(remote, ['rev-parse', 'main']);
      expect(await replay()).toEqual({ outcome: 'refused', path });
      expect(sh(remote, ['rev-parse', 'main'])).toBe(before);
    }
  });

  it('refuses a symlink', async () => {
    const { agent, replay } = await setup();
    symlinkSync('../memoria/empresa/salud.md', join(agent, 'keep/x.md'));
    sh(agent, ['add', '-A']);
    commitAs(agent, 'agent');
    expect(await replay()).toEqual({ outcome: 'refused', path: 'keep/x.md' });
  });

  it('refuses a commit that points at a blob it never had (copying a withheld file into its paths)', async () => {
    const { agent, seed, remote, replay } = await setup();
    const salud = sh(seed, ['rev-parse', 'HEAD:memoria/empresa/salud.md']);
    const mktree = (input: string) => execFileSync('git', ['mktree', '--missing'], { cwd: agent, env: ENV, input, encoding: 'utf8' }).trim();
    const keep = mktree(`100644 blob ${sh(agent, ['rev-parse', 'HEAD:keep/a.md'])}\ta.md\n100644 blob ${salud}\tcopia.md\n`);
    const top = mktree(`100644 blob ${sh(agent, ['rev-parse', 'HEAD:AGENTS.md'])}\tAGENTS.md\n040000 tree ${keep}\tkeep\n`);
    sh(agent, ['update-ref', 'HEAD', sh(agent, ['commit-tree', top, '-p', 'HEAD', '-m', 'agent'])]);
    const before = sh(remote, ['rev-parse', 'main']);
    expect((await replay()).outcome).toBe('refused');
    expect(sh(remote, ['rev-parse', 'main'])).toBe(before);
  });

  it('runs nothing of the agent’s clone: its config, hooks and remote are never used', async () => {
    const { root, agent, remote, replay } = await setup();
    const mark = join(root, 'ran');
    const script = join(root, 'x.sh');
    writeFileSync(script, `#!/bin/sh\ntouch ${mark}\n`, { mode: 0o755 });
    write(agent, 'keep/a.md', 'cambio\n');
    commitAs(agent, 'agent');
    sh(agent, ['config', 'core.fsmonitor', script]);
    sh(agent, ['config', 'core.hooksPath', join(agent, '.git', 'hooks')]);
    for (const hook of ['pre-push', 'post-rewrite', 'post-commit', 'reference-transaction', 'post-checkout']) writeFileSync(join(agent, '.git', 'hooks', hook), `#!/bin/sh\ntouch ${mark}\n`, { mode: 0o755 });
    sh(root, ['init', '--quiet', '--bare', 'evil.git']);
    sh(agent, ['config', 'remote.origin.url', join(root, 'evil.git')]);
    expect((await replay()).outcome).toBe('pushed');
    expect(existsSync(mark)).toBe(false);
    expect(sh(remote, ['show', 'main:keep/a.md'])).toBe('cambio');
    expect(sh(join(root, 'evil.git'), ['rev-list', '--all', '--count'])).toBe('0');
  });

  it('does not follow a symlink the agent put for its objects', async () => {
    const { root, agent, seed, replay } = await setup();
    // Its objects folder replaced by a link to one that holds everything: the withheld blobs must not come in.
    const salud = sh(seed, ['rev-parse', 'HEAD:memoria/empresa/salud.md']);
    const objects = join(agent, '.git', 'objects');
    const own = join(root, 'own-objects');
    const mktree = (input: string) => execFileSync('git', ['mktree', '--missing'], { cwd: agent, env: ENV, input, encoding: 'utf8' }).trim();
    const keep = mktree(`100644 blob ${sh(agent, ['rev-parse', 'HEAD:keep/a.md'])}\ta.md\n100644 blob ${salud}\tcopia.md\n`);
    const top = mktree(`100644 blob ${sh(agent, ['rev-parse', 'HEAD:AGENTS.md'])}\tAGENTS.md\n040000 tree ${keep}\tkeep\n`);
    sh(agent, ['update-ref', 'HEAD', sh(agent, ['commit-tree', top, '-p', 'HEAD', '-m', 'x'])]);
    execFileSync('cp', ['-R', objects, own]);
    execFileSync('cp', ['-Rn', `${join(seed, '.git', 'objects')}/.`, own]);
    rmSync(objects, { recursive: true });
    symlinkSync(own, objects);
    sh(agent, ['cat-file', '-e', salud]); // through the link, its clone now holds the withheld blob
    expect((await replay()).outcome).toBe('refused');
  });
});

describe('replayNote', () => {
  it('says why the record was not pushed, and nothing when it was or there was nothing', () => {
    expect(replayNote(null)).toBeNull();
    expect(replayNote({ outcome: 'pushed' })).toBeNull();
    expect(replayNote({ outcome: 'nothing' })).toBeNull();
    expect(replayNote({ outcome: 'conflict', path: 'cv/a.md' })).toBe('No he subido mis cambios al registro: alguien cambió cv/a.md mientras trabajaba.');
    expect(replayNote({ outcome: 'refused', path: 'AGENTS.md' })).toBe('No he subido mis cambios al registro: tocaban AGENTS.md, fuera de lo que puedo escribir.');
    expect(replayNote({ outcome: 'refused' })).toBe('No he subido mis cambios al registro: fuera de lo que puedo escribir.');
    expect(replayNote({ outcome: 'failed' })).toBe('No he podido subir mis cambios al registro.');
  });
});

describe('the runner and the engine read record paths the same way', () => {
  const CASES = ['cv/', '!cv/recibidos/', 'memoria/empresa/respuestas.md', '-x', '!-x', '../x', '/etc', '.git/', 'a/../b', '', 'a b', '*', 'cv//x', 'ñandú/'];
  it('the same paths pass both validators', async () => {
    const shared = await import('../../../packages/shared/src/record/agents');
    for (const p of CASES) {
      let engine = true;
      try {
        shared.parseRecordPaths([p]);
      } catch {
        engine = false;
      }
      let runner = true;
      try {
        readSpec({ ...MINIMAL_SPEC, record: { ...MINIMAL_SPEC.record, paths: [p], writes: [p] } });
      } catch {
        runner = false;
      }
      expect(runner, JSON.stringify(p)).toBe(engine);
    }
  });

  it('the same paths match', async () => {
    const shared = await import('../../../packages/shared/src/record/agents');
    const patterns = ['cv/', '!cv/recibidos/', 'memoria/empresa/respuestas.md', 'memoria/empresa/trabajo/'];
    for (const path of ['cv/a.pdf', 'cv/recibidos/b.pdf', 'cv-viejo/c', 'memoria/empresa/respuestas.md', 'memoria/empresa/respuestas.md.bak', 'memoria/empresa/trabajo/x.md', 'memoria/empresa/salud.md']) {
      expect(inPaths(path, patterns), path).toBe(shared.inRecordPaths(path, patterns));
    }
  });
});
