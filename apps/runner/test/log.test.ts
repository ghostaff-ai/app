import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('the runner’s log', () => {
  it('carries the run’s id on every line and blanks every secret the run holds, by value', async () => {
    vi.stubEnv('GHOSTAFF_RUN', '550e8400-e29b-41d4-a716-446655440000');
    const { log, secrets } = await import('../src/log');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // A password no pattern knows: only holding it tells it apart.
    secrets.push('mi perro se llama Toby');
    log.error('runner.test.thing.failed', { error: new Error('git said mi perro se llama Toby'), note: 'mi perro se llama Toby' });
    const out = String(error.mock.calls[0]?.[0]);
    expect(out).not.toContain('Toby');
    expect(JSON.parse(out)).toMatchObject({
      severity: 'ERROR',
      message: 'runner.test.thing.failed',
      runId: '550e8400-e29b-41d4-a716-446655440000',
      note: '[secreto]',
      error: { name: 'Error', message: 'git said [secreto]' },
    });
  });

  it('leaves the run’s id out where the process has none (the harness, run as the agent)', async () => {
    vi.stubEnv('GHOSTAFF_RUN', '');
    const { log } = await import('../src/log');
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    log.info('runner.test.thing.succeeded');
    expect(JSON.parse(String(info.mock.calls[0]?.[0]))).toEqual({ severity: 'INFO', message: 'runner.test.thing.succeeded' });
  });
});

describe('the runner logs only through log.ts', () => {
  const src = join(__dirname, '../src');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
    });

  it('has no console call outside log.ts', () => {
    const offenders = files(src)
      .filter((p) => p !== join(src, 'log.ts'))
      .flatMap((p) =>
        readFileSync(p, 'utf8')
          .split('\n')
          .map((line, i) => ({ line, at: `${p.slice(src.length + 1)}:${i + 1}` }))
          .filter(({ line }) => /\bconsole\s*\.\s*[a-z]+\s*\(|\bconsole\s*\.\s*(log|info|warn|error|debug)\b/.test(line)),
      )
      .map((o) => `${o.at}: ${o.line.trim()}`);
    expect(offenders).toEqual([]);
  });
});
