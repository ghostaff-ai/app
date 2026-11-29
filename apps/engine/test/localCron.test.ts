import { afterEach, describe, expect, it, vi } from 'vitest';
import { localCronSeconds, startLocalCron } from '../src/localCron';

describe('localCronSeconds', () => {
  it('ticks only with the in-memory vault and a positive number of seconds', () => {
    expect(localCronSeconds({ VAULT: 'memory', LOCAL_CRON_SECONDS: '30' })).toBe(30);
    expect(localCronSeconds({ VAULT: 'memory' })).toBeNull();
    expect(localCronSeconds({ VAULT: 'memory', LOCAL_CRON_SECONDS: '0' })).toBeNull();
    expect(localCronSeconds({ VAULT: 'memory', LOCAL_CRON_SECONDS: 'soon' })).toBeNull();
  });

  it('never ticks with a real vault, whatever LOCAL_CRON_SECONDS says', () => {
    expect(localCronSeconds({ LOCAL_CRON_SECONDS: '30' })).toBeNull();
    expect(localCronSeconds({ VAULT: 'secret-manager', LOCAL_CRON_SECONDS: '30' })).toBeNull();
  });
});

describe('startLocalCron', () => {
  afterEach(() => vi.useRealTimers());
  const quiet = { info: () => {}, error: () => {} };

  it('ticks every interval and stops when told', async () => {
    vi.useFakeTimers();
    const tick = vi.fn(async () => ({ ok: true }));
    const stop = startLocalCron(tick, 10, quiet);
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(tick).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('never overlaps a tick still running, and a failed tick does not stop the next', async () => {
    vi.useFakeTimers();
    let finish: () => void = () => {};
    const tick = vi
      .fn<() => Promise<unknown>>()
      .mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
      .mockImplementationOnce(async () => {
        throw new Error('down');
      })
      .mockImplementation(async () => ({}));
    const errors: string[] = [];
    const stop = startLocalCron(tick, 10, { info: () => {}, error: (m) => errors.push(m) });
    await vi.advanceTimersByTimeAsync(10_000); // first tick starts and hangs
    await vi.advanceTimersByTimeAsync(10_000); // due again: skipped
    expect(tick).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(10_000); // second tick fails
    await vi.advanceTimersByTimeAsync(10_000); // third still runs
    expect(tick).toHaveBeenCalledTimes(3);
    expect(errors).toEqual(['local cron failed: down']);
    stop();
  });
});
