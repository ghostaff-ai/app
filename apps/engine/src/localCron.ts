// The minute tick without Cloud Scheduler, for local work only. In production
// Cloud Scheduler calls POST /cron with its identity; locally nothing does, so
// routines, paused replies, record provisioning and syncs never happen. With the
// in-memory vault (which only local work uses) and LOCAL_CRON_SECONDS set, the
// engine ticks itself instead. Any other vault means a real environment: off.

import { log as engineLog } from './log';

export interface LocalCronEnv {
  VAULT?: string;
  LOCAL_CRON_SECONDS?: string;
}

/** Seconds between local ticks, or null when the engine must not tick itself. */
export function localCronSeconds(env: LocalCronEnv): number | null {
  if (env.VAULT !== 'memory') return null;
  const seconds = Number(env.LOCAL_CRON_SECONDS);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/**
 * Calls `tick` every `seconds`, one at a time: a tick still running when the
 * next is due is not overlapped. Returns a function that stops it.
 */
export function startLocalCron(
  tick: () => Promise<unknown>,
  seconds: number,
  log: { info(msg: string): void; error(msg: string): void } = {
    info: (msg) => engineLog.info('engine.localCron.tick.succeeded', { summary: msg }),
    error: (msg) => engineLog.error('engine.localCron.tick.failed', { reason: msg }),
  },
): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    tick()
      .then((did) => log.info(`local cron: ${JSON.stringify(did)}`))
      .catch((e) => log.error(`local cron failed: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => {
        running = false;
      });
  }, seconds * 1000);
  timer.unref?.();
  return () => clearInterval(timer);
}
