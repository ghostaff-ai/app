// The minute tick's steps, run one after another so that one failing never sinks the rest:
// each is caught, logged as `engine.tick.<name>.failed` and answered with its fallback, and the
// next step runs. server.ts lists the steps; Cloud Scheduler calls them through POST /cron.
//
// The last line of a tick, `engine.tick.run.finished`, says it got to the end, failed steps included (each
// is its own ERROR). scripts/setup-alerts.sh counts it: 15 minutes without one emails a founder.

import { log } from './log';

/** The event scripts/setup-alerts.sh counts; test/tick.test.ts holds the two together. */
export const TICK_FINISHED = 'engine.tick.run.finished';

export interface TickStep<T> {
  run: () => Promise<T>;
  /** What the tick reports for this step when it throws. */
  fallback: T;
}

/** Runs `fn`; when it throws, logs `engine.tick.<name>.failed`, tells `onFailed` and returns `fallback`. */
export async function step<T>(name: string, fn: () => Promise<T>, fallback: T, onFailed?: () => void): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    log.error(`engine.tick.${name}.failed`, { step: name, error: e });
    onFailed?.();
    return fallback;
  }
}

export type TickResult<S extends Record<string, TickStep<unknown>>> = { [K in keyof S]: Awaited<ReturnType<S[K]['run']>> | S[K]['fallback'] };

/** Every step in order, each through `step()`, then the tick's own line; what each did, keyed by its name. */
export async function runTick<S extends Record<string, TickStep<unknown>>>(steps: S): Promise<TickResult<S>> {
  const startedAt = Date.now();
  const failed: string[] = [];
  const out: Record<string, unknown> = {};
  for (const [name, s] of Object.entries(steps)) out[name] = await step(name, s.run, s.fallback, () => failed.push(name));
  log.info(TICK_FINISHED, { ms: Date.now() - startedAt, failed });
  return out as TickResult<S>;
}
