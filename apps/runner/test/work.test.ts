// leftWork over real git: a bare remote, a clone, commits by the run's author and by others, pushed or not.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { leftWork, workLogArgs } from '../src/lib';

const ME = { name: 'Producto (Ghostaff)', email: 'agentes@ghostaff.ai' };
const OTHER = { name: 'Comercial (Ghostaff)', email: 'agentes@ghostaff.ai' };

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'work-'));
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  git(root, 'init', '--quiet', '--bare', '--initial-branch=main', 'remote.git');
  git(root, 'clone', '--quiet', join(root, 'remote.git'), 'clone');
  const dir = join(root, 'clone');
  const commit = (who: { name: string; email: string }, file: string, text: string, date?: string) => {
    writeFileSync(join(dir, file), text);
    git(dir, 'add', file);
    git(dir, '-c', `user.name=${who.name}`, '-c', `user.email=${who.email}`, 'commit', '--quiet', '-m', file, ...(date ? [`--date=${date}`] : []));
  };
  // What the record held before the run: yesterday's.
  const yesterday = new Date(Date.now() - 86_400_000).toISOString();
  process.env.GIT_COMMITTER_DATE = yesterday;
  commit(OTHER, 'README.md', 'registro\n', yesterday);
  delete process.env.GIT_COMMITTER_DATE;
  git(dir, 'push', '--quiet', 'origin', 'main');
  const since = new Date(Date.now() - 1000).toISOString();
  const log = (record: boolean) => git(dir, ...workLogArgs(since, record)).trim();
  return { dir, git, commit, log };
}

describe('leftWork', () => {
  it('in the record: a pushed commit of its own that added a file', () => {
    const r = repo();
    r.commit(ME, 'hallazgo.md', 'una conclusión\n');
    expect(leftWork(ME, r.log(true), [])).toEqual({ work: false, code: false }); // not pushed yet
    r.git(r.dir, 'push', '--quiet', 'origin', 'main');
    expect(leftWork(ME, r.log(true), [])).toEqual({ work: true, code: false });
  });

  it('in the record: a commit that only changed a file (a register line) is not work, nor another agent’s new file', () => {
    const r = repo();
    r.commit(ME, 'README.md', 'registro\nuna línea\n');
    r.commit(OTHER, 'otro.md', 'suyo\n');
    r.git(r.dir, 'push', '--quiet', 'origin', 'main');
    expect(leftWork(ME, r.log(true), [])).toEqual({ work: false, code: false });
  });

  it('in a repo it writes: any pushed commit of its own, on any branch', () => {
    const r = repo();
    r.git(r.dir, 'checkout', '--quiet', '-b', 'desarrollo/arreglo');
    r.commit(ME, 'README.md', 'arreglado\n');
    expect(leftWork(ME, '', [r.log(false)])).toEqual({ work: false, code: false });
    r.git(r.dir, 'push', '--quiet', 'origin', 'desarrollo/arreglo');
    expect(leftWork(ME, '', [r.log(false)])).toEqual({ work: true, code: true });
    expect(leftWork(OTHER, '', [r.log(false)])).toEqual({ work: false, code: false });
  });

  it('nothing at all: empty logs', () => {
    expect(leftWork(ME, '', [])).toEqual({ work: false, code: false });
    expect(leftWork(ME, '', [''])).toEqual({ work: false, code: false });
  });
});
