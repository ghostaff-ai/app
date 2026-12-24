import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readSpec } from '../src/lib';
import { hitLimit, notRestoredNote, readManifest, redactJson, restoreState, savesFor, saveState, sessionIdOf } from '../src/resume';

const SESSION = 'e8ec6e67-7e20-4970-902f-2a962641e698';
const SHA = 'a'.repeat(40);

describe('what a run at its limit is told apart by', () => {
  // The lines of a real run of Claude Code 2.1.330 that reached its 5-hour limit (beta, 2026-11-28).
  const init = JSON.stringify({ type: 'system', subtype: 'init', session_id: SESSION });
  const rateLimit = { status: 'rejected', resetsAt: 1795876800, rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: 1.02, status: 'rejected' }, seven_day: { utilization: 0.11, status: 'allowed' } } };
  const result = JSON.stringify({ type: 'result', subtype: 'success', is_error: true, api_error_status: 429, result: 'You’ve hit your 5-hour limit · resets 2:40pm (UTC)' });

  it('reads the session from the init line only', () => {
    expect(sessionIdOf(init)).toBe(SESSION);
    expect(sessionIdOf(result)).toBeNull();
    expect(sessionIdOf(JSON.stringify({ type: 'system', subtype: 'init', session_id: '../x' }))).toBeNull();
    expect(sessionIdOf('not json')).toBeNull();
  });

  it('a limit reached, by the limits or the result', () => {
    expect(hitLimit(rateLimit, result)).toBe(true);
    expect(hitLimit({ status: 'allowed', unifiedWindows: { seven_day: { status: 'rejected' } } }, '')).toBe(true);
    expect(hitLimit(undefined, result)).toBe(true);
    expect(hitLimit({ status: 'allowed', unifiedWindows: { five_hour: { status: 'allowed' } } }, JSON.stringify({ type: 'result', is_error: true }))).toBe(false);
  });

  it('saves the conversation at a limit, only the files when a key is out of credit, and nothing otherwise', () => {
    const spent = JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, api_error_status: 401, result: 'API Error: Your credit balance is too low' });
    const broken = JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, api_error_status: 500, result: 'API Error' });
    expect(savesFor({ rateLimit, last: result, onKey: false })).toBe('conversation');
    expect(savesFor({ rateLimit: undefined, last: spent, onKey: true })).toBe('files');
    expect(savesFor({ rateLimit: undefined, last: spent, onKey: false })).toBeNull();
    expect(savesFor({ rateLimit: undefined, last: broken, onKey: true })).toBeNull();
  });

  it('a spec that carries on, or not, is read', () => {
    const spec = {
      run: 'r',
      slug: 'la-mesa',
      prompt: 'p',
      model: 'claude-opus-5-5',
      tools: ['Read'],
      maxTurns: 10,
      record: { repo: 'ordago-app/business', cloneUrl: 'https://github.com/ordago-app/business.git', username: 'x-access-token', token: 't', expiresAt: '2026-11-28T00:00:00Z' },
      author: { name: 'La Mesa (Ghostaff)', email: 'bot@example.com' },
      claudeToken: 'sk',
      decisionsDir: 'por-decidir',
    };
    expect(readSpec(spec).resume).toBeUndefined();
    expect(readSpec({ ...spec, resume: null }).resume).toBeNull();
    expect(readSpec({ ...spec, resume: { prompt: 'sigue' } }).resume).toEqual({ prompt: 'sigue' });
    expect(() => readSpec({ ...spec, resume: { prompt: 3 } })).toThrow();
  });
});

const USED = { tokens: { input: 22, output: 4_000, cacheRead: 600_000, cacheWrite: 50_000 }, running: true };

const WEB = { searched: 4, opened: 2, given: ['AbCdEf-123456_78'] };

describe('the saved state’s manifest', () => {
  const repo = { name: 'registro', branch: 'main', head: SHA, commit: 'b'.repeat(40), bundle: 'repos/0.bundle' };
  it('is read back only when everything in it is what the runner writes', () => {
    expect(readManifest(JSON.stringify({ version: 1, sessionId: SESSION, repos: [repo], left: ['repos/x'] }))).toEqual({ version: 1, sessionId: SESSION, repos: [repo], left: ['repos/x'], used: null, web: null });
    for (const used of [{ tokens: { input: 1 }, running: true }, { tokens: { input: -1, output: 0, cacheRead: 0, cacheWrite: 0 }, running: true }, 7]) {
      expect(readManifest(JSON.stringify({ version: 1, sessionId: null, repos: [], left: [], used }))?.used).toBeNull();
    }
    for (const bad of [
      { ...repo, name: '../etc' },
      { ...repo, name: 'repos/../x' },
      { ...repo, branch: '--upload-pack=x' },
      { ...repo, branch: 'a..b' },
      { ...repo, head: 'HEAD' },
      { ...repo, bundle: '/etc/passwd' },
    ]) {
      expect(readManifest(JSON.stringify({ version: 1, sessionId: null, repos: [bad], left: [] }))).toBeNull();
    }
    expect(readManifest(JSON.stringify({ version: 1, sessionId: 'x', repos: [], left: [] }))).toBeNull();
    expect(readManifest('{')).toBeNull();
  });

  it('hides a secret in a JSON file, written plain or escaped', () => {
    const secret = 'abc"def\\ghi-123';
    const line = JSON.stringify({ out: `token ${secret}` });
    expect(line).not.toContain(secret);
    expect(redactJson(line, [secret])).toBe(JSON.stringify({ out: 'token [secreto]' }));
    expect(redactJson('plain sk-ant-oat-123456', ['sk-ant-oat-123456'])).toBe('plain [secreto]');
  });

  it('names what it could not put back', () => {
    expect(notRestoredNote([])).toBe('');
    expect(notRestoredNote(['registro', 'repos/ordago-reels', 'registro'])).toContain('el registro, `~/repos/ordago-reels`.');
  });
});

describe('saving and putting back what a run had', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const temp = (name: string) => {
    const d = mkdtempSync(join(tmpdir(), `${name}-`));
    dirs.push(d);
    return d;
  };
  const env = (home: string) => ({
    HOME: home,
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    GIT_AUTHOR_NAME: 'La Mesa',
    GIT_AUTHOR_EMAIL: 'bot@example.com',
    GIT_COMMITTER_NAME: 'La Mesa',
    GIT_COMMITTER_EMAIL: 'bot@example.com',
    GIT_CONFIG_NOSYSTEM: '1',
  });
  const git = (cwd: string, home: string, ...args: string[]) => execFileSync('git', args, { cwd, env: env(home), encoding: 'utf8' }).trim();
  const me = (home: string) => ({ uid: process.getuid!(), gid: process.getgid!(), home, env: env(home) });

  it('a new execution gets back its branch, its unpushed commits and files, and its conversation, redacted', async () => {
    const origin = temp('origin');
    const seed = temp('seed');
    git(seed, seed, 'init', '-q', '-b', 'main');
    writeFileSync(join(seed, 'guion.md'), 'v1\n');
    writeFileSync(join(seed, 'viejo.md'), 'se borra\n');
    git(seed, seed, 'add', '.');
    git(seed, seed, 'commit', '-q', '-m', 'inicio');
    git(origin, origin, 'clone', '-q', '--bare', seed, join(origin, 'r.git'));
    const remote = join(origin, 'r.git');

    // The execution that reached its limit: a branch with a commit it never pushed, and work not committed.
    const homeA = temp('homeA');
    const recordA = join(homeA, 'registro');
    git(homeA, homeA, 'clone', '-q', remote, recordA);
    git(recordA, homeA, 'checkout', '-q', '-b', 'episodio-12');
    writeFileSync(join(recordA, 'guion.md'), 'v2\n');
    git(recordA, homeA, 'commit', '-q', '-am', 'guion v2');
    writeFileSync(join(recordA, 'guion.md'), 'v3 a medias\n');
    writeFileSync(join(recordA, 'notas.md'), 'sin seguimiento\n');
    writeFileSync(join(recordA, '.gitignore'), 'render/\n');
    mkdirSync(join(recordA, 'render'));
    writeFileSync(join(recordA, 'render', 'video.mp4'), 'ignorado');
    git(recordA, homeA, 'rm', '-q', 'viejo.md');
    const unpushed = git(recordA, homeA, 'rev-parse', 'HEAD');
    const projects = join(homeA, '.claude', 'projects', '-home-agente-registro');
    mkdirSync(join(projects, SESSION, 'subagents'), { recursive: true });
    writeFileSync(join(projects, `${SESSION}.jsonl`), `${JSON.stringify({ type: 'user', text: 'mi token es sk-ant-oat-secreto-1' })}\n`);
    writeFileSync(join(projects, SESSION, 'subagents', 'agent-1.jsonl'), '{"x":1}\n');

    const stage = temp('stage');
    const gz = await saveState({ agent: me(homeA), repos: [{ name: 'registro', dir: recordA }], sessionId: SESSION, used: USED, web: WEB, secrets: ['sk-ant-oat-secreto-1'], stage });
    expect(gz).not.toBeNull();
    // The agent's clone is as it left it.
    expect(git(recordA, homeA, 'status', '--porcelain')).toContain('notas.md');
    expect(git(recordA, homeA, 'for-each-ref', 'refs/ghostaff')).toBe('');

    // Meanwhile someone pushes to main.
    git(seed, seed, 'push', '-q', remote, 'main');

    // The next execution: a fresh clone, then the state back.
    const homeB = temp('homeB');
    const recordB = join(homeB, 'registro');
    git(homeB, homeB, 'clone', '-q', remote, recordB);
    const back = await restoreState({ agent: me(homeB), repos: [{ name: 'registro', dir: recordB }, { name: 'repos/otro', dir: join(homeB, 'otro') }], gz: gz! });
    expect(back).toEqual({ sessionId: SESSION, used: USED, web: WEB, notRestored: [] });
    expect(git(recordB, homeB, 'symbolic-ref', '--short', 'HEAD')).toBe('episodio-12');
    expect(git(recordB, homeB, 'rev-parse', 'HEAD')).toBe(unpushed);
    expect(readFileSync(join(recordB, 'guion.md'), 'utf8')).toBe('v3 a medias\n');
    expect(readFileSync(join(recordB, 'notas.md'), 'utf8')).toBe('sin seguimiento\n');
    expect(existsSync(join(recordB, 'viejo.md'))).toBe(false);
    expect(existsSync(join(recordB, 'render'))).toBe(false);
    // Not committed: the agent sees it as work in progress, nothing staged.
    expect(git(recordB, homeB, 'diff', '--name-status')).toBe('M\tguion.md\nD\tviejo.md');
    expect(git(recordB, homeB, 'diff', '--cached', '--name-only')).toBe('');
    expect(git(recordB, homeB, 'ls-files', '--others', '--exclude-standard')).toBe('.gitignore\nnotas.md');
    expect(git(recordB, homeB, 'for-each-ref', 'refs/ghostaff')).toBe('');
    expect(existsSync(join(homeB, '.ghostaff-resume'))).toBe(false);

    const session = readFileSync(join(homeB, '.claude', 'projects', '-home-agente-registro', `${SESSION}.jsonl`), 'utf8');
    expect(session).toContain('mi token es [secreto]');
    expect(session).not.toContain('sk-ant-oat-secreto-1');
    expect(existsSync(join(homeB, '.claude', 'projects', '-home-agente-registro', SESSION, 'subagents', 'agent-1.jsonl'))).toBe(true);
  });

  it('a repo the next execution does not have is named, and the rest goes on', async () => {
    const seed = temp('seed');
    git(seed, seed, 'init', '-q', '-b', 'main');
    writeFileSync(join(seed, 'a.md'), 'a\n');
    git(seed, seed, 'add', '.');
    git(seed, seed, 'commit', '-q', '-m', 'a');
    const homeA = temp('homeA');
    const clone = join(homeA, 'repos', 'reels');
    git(homeA, homeA, 'clone', '-q', seed, clone);
    writeFileSync(join(clone, 'a.md'), 'b\n');
    const gz = await saveState({ agent: me(homeA), repos: [{ name: 'repos/reels', dir: clone }], sessionId: null, used: null, secrets: [], stage: temp('stage') });
    const homeB = temp('homeB');
    expect(await restoreState({ agent: me(homeB), repos: [], gz: gz! })).toEqual({ sessionId: null, used: null, web: null, notRestored: ['repos/reels'] });
  });
});
