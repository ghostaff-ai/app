// A record cloned only in an agent's paths (browser-on-the-runner.md), over real git: a bare remote that serves
// partial clones, the agent's sparse clone, and root's push at the end.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pushAsRoot, sealArgs, sparseCloneArgs, sparseSetArgs } from '../src/sparse';

const AUTHOR = { name: 'Empleo (Ghostaff)', email: 'bot@example.com' };
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };
const sh = (cwd: string, args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd, encoding: 'utf8', env: ENV, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitIn = (cwd: string) => async (args: string[]) => sh(cwd, args);

function write(dir: string, path: string, text: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

/** A remote with keep/a.md, keep/secret/c.md and other/b.md, and the agent's clone of it with only keep/ but keep/secret/. */
async function setup() {
  const root = mkdtempSync(join(tmpdir(), 'sparse-'));
  sh(root, ['init', '--quiet', '--bare', '--initial-branch=main', 'remote.git']);
  const remote = join(root, 'remote.git');
  sh(remote, ['config', 'uploadpack.allowFilter', 'true']);
  sh(remote, ['config', 'uploadpack.allowAnySHA1InWant', 'true']);
  sh(root, ['clone', '--quiet', remote, 'seed']);
  const seed = join(root, 'seed');
  write(seed, 'keep/a.md', 'a\n');
  write(seed, 'keep/secret/c.md', 'salud\n');
  write(seed, 'other/b.md', 'finanzas\n');
  sh(seed, ['add', '-A']);
  sh(seed, ['commit', '-qm', 'seed']);
  sh(seed, ['push', '-q', 'origin', 'main']);
  const agent = join(root, 'agent');
  await gitIn(root)(sparseCloneArgs(`file://${remote}`, agent));
  await gitIn(agent)(sparseSetArgs(['keep/', '!keep/secret/']));
  await gitIn(agent)(['checkout', 'main']);
  for (const args of sealArgs()) await gitIn(agent)(args);
  return { root, remote, seed, agent };
}

describe('a sparse record', () => {
  it('has only the agent’s paths on disk', async () => {
    const { agent } = await setup();
    expect(existsSync(join(agent, 'keep/a.md'))).toBe(true);
    expect(existsSync(join(agent, 'keep/secret/c.md'))).toBe(false);
    expect(existsSync(join(agent, 'other/b.md'))).toBe(false);
  });

  it('sparse run cannot fetch withheld blobs', async () => {
    const { agent } = await setup();
    expect(() => sh(agent, ['show', 'origin/main:other/b.md'])).toThrow();
    expect(() => sh(agent, ['show', 'HEAD:keep/secret/c.md'])).toThrow();
    expect(sh(agent, ['show', 'HEAD:keep/a.md'])).toBe('a');
  });

  it('builds patterns anchored at the record’s root, exclusions kept', () => {
    expect(sparseSetArgs(['memoria/empresa/trabajo/', '!cv/recibidos/', 'scripts/'])).toEqual([
      'sparse-checkout', 'set', '--no-cone', '/memoria/empresa/trabajo/', '!/cv/recibidos/', '/scripts/',
    ]);
  });
});

describe('root’s push at the end', () => {
  it('says nothing when the agent committed nothing', async () => {
    const { agent } = await setup();
    expect(await pushAsRoot(gitIn(agent), AUTHOR)).toBe('nothing');
  });

  it('final push rebases over a concurrent commit', async () => {
    const { agent, seed, remote } = await setup();
    write(agent, 'keep/a.md', 'a, del agente\n');
    sh(agent, ['commit', '-qam', 'agent']);
    // Someone else pushed meanwhile, outside the agent's paths.
    write(seed, 'other/b.md', 'finanzas nuevas\n');
    sh(seed, ['commit', '-qam', 'other']);
    sh(seed, ['push', '-q', 'origin', 'main']);
    expect(await pushAsRoot(gitIn(agent), AUTHOR)).toBe('pushed');
    expect(sh(remote, ['show', 'main:keep/a.md'])).toBe('a, del agente');
    expect(sh(remote, ['show', 'main:other/b.md'])).toBe('finanzas nuevas');
    expect(sh(remote, ['log', '--format=%s', '-2', 'main'])).toBe('agent\nother');
  });

  it('rebases as root, who has no git identity of its own, committing as the run’s author', async () => {
    const { agent, seed } = await setup();
    write(agent, 'keep/a.md', 'a, del agente\n');
    sh(agent, ['commit', '-qam', 'agent']);
    write(seed, 'other/b.md', 'otra cosa\n');
    sh(seed, ['commit', '-qam', 'other']);
    sh(seed, ['push', '-q', 'origin', 'main']);
    const bare = async (args: string[]) =>
      execFileSync('git', args, { cwd: agent, encoding: 'utf8', env: { ...ENV, HOME: '/nonexistent', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.useConfigOnly', GIT_CONFIG_VALUE_0: 'true' }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    expect(await pushAsRoot(bare, AUTHOR)).toBe('pushed');
    expect(sh(agent, ['log', '--format=%cn <%ce>', '-1'])).toBe('Empleo (Ghostaff) <bot@example.com>');
  });

  it('on a conflict leaves the remote as it was and never forces', async () => {
    const { agent, seed, remote } = await setup();
    write(agent, 'keep/a.md', 'del agente\n');
    sh(agent, ['commit', '-qam', 'agent']);
    write(seed, 'keep/a.md', 'de otra persona\n');
    sh(seed, ['commit', '-qam', 'other']);
    sh(seed, ['push', '-q', 'origin', 'main']);
    const before = sh(remote, ['rev-parse', 'main']);
    expect(await pushAsRoot(gitIn(agent), AUTHOR)).toBe('conflict');
    expect(sh(remote, ['rev-parse', 'main'])).toBe(before);
    expect(sh(agent, ['log', '--format=%s', '-1'])).toBe('agent'); // the agent's commit is kept, not lost
  });
});
