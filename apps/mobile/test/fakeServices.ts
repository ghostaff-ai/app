// test/fakeServices.ts
//
// Test-only. Lives outside `__tests__/` because jest-expo runs every file there as a suite.
// Ported from Órdago's apps/ordago-app/testing/fakeModule.ts.

type Services = typeof import('@ghostaff/shared/services');

/** What a test replaces: only the exports it needs to answer something specific. */
export type ServiceOverrides = { [K in keyof Services]?: unknown };

export type FakeOptions = {
  /**
   * Exports the code under test should run for real: pure helpers (`sortSpaces`, `splitLinks`, …),
   * or `'all'` to keep every export not overridden real (the old `...jest.requireActual` spread).
   */
  real?: (keyof Services)[] | 'all';
};

/**
 * A fake of `@ghostaff/shared/services` with exactly the real module's exports, for a
 * `jest.mock` factory:
 *
 *   jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
 *     getAgent: jest.fn(async () => mockAgent),
 *   }));
 *
 * Every function export becomes a bare `jest.fn()` (returning `undefined`) unless an override
 * replaces it or `real` keeps it; a class (`EngineError`) and every constant stays real, so
 * `instanceof` and column lists still work. An override or `real` entry naming an export the
 * module doesn't have throws at once: a hand-written factory kept passing against a function
 * that had been renamed or removed, and this one can't.
 */
export function fakeServices(overrides: ServiceOverrides = {}, options: FakeOptions = {}): Services {
  const actual = jest.requireActual<Record<string, unknown>>('@ghostaff/shared/services');
  const keepAll = options.real === 'all';
  const real = new Set<string>(keepAll ? [] : (options.real ?? []));
  const phantoms = [...Object.keys(overrides), ...real].filter((key) => !(key in actual));
  if (phantoms.length > 0) {
    throw new Error(`fakeServices: ${phantoms.join(', ')} is not exported by @ghostaff/shared/services`);
  }

  const fake: Record<string, unknown> = { __esModule: true };
  for (const [key, value] of Object.entries(actual)) {
    if (key in overrides) fake[key] = (overrides as Record<string, unknown>)[key];
    else if (typeof value === 'function' && !keepAll && !real.has(key) && !isClass(value)) fake[key] = jest.fn();
    else fake[key] = value;
  }
  return fake as Services;
}

function isClass(fn: Function): boolean {
  return /^class\b/.test(Function.prototype.toString.call(fn)) || /^[A-Z]/.test(fn.name);
}
