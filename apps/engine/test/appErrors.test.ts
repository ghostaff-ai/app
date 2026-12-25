import { afterEach, describe, expect, it, vi } from 'vitest';
import { logAppErrors } from '../src/appErrors';

afterEach(() => vi.restoreAllMocks());

describe("the app's errors", () => {
  it('writes one warning each, with where it was and which build, and secrets blanked', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = { kind: 'shown', at: '2026-12-25T12:36:51Z', path: '/general', name: 'EngineError', message: 'refused for ana@example.com', code: 'forbidden', stack: 'at a\nat b', times: 3 };
    expect(logAppErrors('u1', { source: { platform: 'android', runtime: 'r1', update: null, osVersion: '36' }, errors: [error] })).toBe(1);
    expect(JSON.parse(warn.mock.calls[0]![0] as string)).toEqual({
      severity: 'WARNING',
      message: 'engine.app.error.reported',
      kind: 'shown',
      name: 'EngineError',
      errorMessage: 'refused for <email>',
      code: 'forbidden',
      stack: 'at a\nat b',
      path: '/general',
      at: '2026-12-25T12:36:51Z',
      times: 3,
      userId: 'u1',
      platform: 'android',
      osVersion: '36',
      runtime: 'r1',
    });
  });

  it('skips what is not an error and takes twenty at most', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(logAppErrors('u1', null)).toBe(0);
    expect(logAppErrors('u1', { errors: 'x' })).toBe(0);
    expect(logAppErrors('u1', { errors: [null, { kind: 'other', name: 'E' }, { kind: 'crash' }] })).toBe(0);
    expect(logAppErrors('u1', { errors: Array.from({ length: 30 }, () => ({ kind: 'crash', name: 'E' })) })).toBe(20);
    expect(warn).toHaveBeenCalledTimes(20);
  });
});
