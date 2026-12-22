import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTick, step, TICK_FINISHED } from '../src/tick';

afterEach(() => vi.restoreAllMocks());

describe('the minute tick', () => {
  it('runs every step even when one throws, and reports its fallback', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const ran: string[] = [];
    const did = await runTick({
      expired: { run: async () => (ran.push('expired'), 2), fallback: 0 },
      started: {
        run: async (): Promise<number> => {
          ran.push('started');
          throw new Error('runner down');
        },
        fallback: 0,
      },
      routines: { run: async () => (ran.push('routines'), 1), fallback: 0 },
      pushes: { run: async () => (ran.push('pushes'), { sent: 1 }), fallback: null },
    });
    expect(ran).toEqual(['expired', 'started', 'routines', 'pushes']);
    expect(did).toEqual({ expired: 2, started: 0, routines: 1, pushes: { sent: 1 } });
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(error.mock.calls[0]?.[0]))).toMatchObject({
      severity: 'ERROR',
      message: 'engine.tick.started.failed',
      step: 'started',
      error: { name: 'Error', message: 'runner down' },
    });
    // The line the «no tick» alert counts: written once, at the end, though a step failed.
    expect(info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(info.mock.calls[0]?.[0]))).toMatchObject({ severity: 'INFO', message: TICK_FINISHED, failed: ['started'] });
  });

  it('a step that throws something other than an Error still gives its fallback', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await step('digests', () => Promise.reject('nope'), 0)).toBe(0);
  });

  it('writes no finished line until every step is over', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    let release = () => {};
    const tick = runTick({ stuck: { run: () => new Promise<number>((done) => (release = () => done(1))), fallback: 0 } });
    await Promise.resolve();
    expect(info).not.toHaveBeenCalled();
    release();
    await tick;
    expect(info).toHaveBeenCalledTimes(1);
  });

  it('is counted by the alert under the name it is logged with', () => {
    const script = readFileSync(new URL('../../../scripts/setup-alerts.sh', import.meta.url), 'utf8');
    expect(script).toContain(`TICK_EVENT=${TICK_FINISHED}\n`);
  });
});
