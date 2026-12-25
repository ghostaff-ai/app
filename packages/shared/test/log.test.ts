import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLog, describeError, nameOnly, redact } from '../src/log';

const log = createLog();

afterEach(() => vi.restoreAllMocks());

const lines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);

describe('log', () => {
  it('writes one JSON line with the severity Cloud Logging reads, the event as message, and the attributes', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    log.info('test.thing.succeeded', { orgId: 'org-1', count: 3, skipped: undefined });
    log.warn('test.thing.skipped');
    log.error('test.thing.failed', { error: new Error('down') });
    expect(info.mock.calls[0]).toHaveLength(1);
    expect(lines(info)).toEqual([{ severity: 'INFO', message: 'test.thing.succeeded', orgId: 'org-1', count: 3 }]);
    expect(lines(warn)).toEqual([{ severity: 'WARNING', message: 'test.thing.skipped' }]);
    const [e] = lines(error);
    expect(e).toMatchObject({ severity: 'ERROR', message: 'test.thing.failed', error: { name: 'Error', message: 'down' } });
    expect((e?.error as { stack: string }).stack).toContain('log.test.ts');
  });

  it('redacts the error message, its stack and string attributes', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const key = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789';
    log.error('test.key.failed', { error: new Error(`rejected ${key} for ana@example.com`), note: `Bearer ${key}` });
    const out = String(error.mock.calls[0]?.[0]);
    expect(out).not.toContain(key);
    expect(out).not.toContain('ana@example.com');
    expect(out).toContain('<email>');
  });

  it('logs only the name of a nameOnly error', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    log.error('test.secret.failed', { error: nameOnly(new TypeError('the password is hunter2')) });
    expect(lines(error)).toEqual([{ severity: 'ERROR', message: 'test.secret.failed', error: { name: 'TypeError' } }]);
  });
});

describe('describeError', () => {
  it('keeps the cause fetch puts its real reason in', () => {
    const e = new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
    expect(describeError(e)).toMatchObject({ name: 'TypeError', message: 'fetch failed', cause: { name: 'Error', message: 'connect ECONNREFUSED', code: 'ECONNREFUSED' } });
  });

  it('takes a plain object’s message and code, never its details', () => {
    expect(describeError({ message: 'connection reset', code: '57014', details: 'Secreto' })).toEqual({ name: 'object', message: 'connection reset', code: '57014' });
    expect(describeError('boom')).toEqual({ name: 'string', message: 'boom' });
    expect(describeError(undefined)).toEqual({ name: 'undefined' });
  });
});

describe('redact', () => {
  it.each([
    ['Authorization: Bearer abc.def-ghi_jkl123', 'abc.def-ghi_jkl123'],
    ['key sk-proj-AbCdEfGhIjKlMnOpQrStUv', 'sk-proj-AbCdEfGhIjKlMnOpQrStUv'],
    ['token ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8', 'ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'],
    ['jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig_part-1', 'eyJhbGciOiJIUzI1NiJ9'],
    ['google ya29.a0AfH6SMBx-secret_stuff', 'ya29.a0AfH6SMBx'],
    ['https://x/cb?code=4%2F0Adeu5B&state=s', '4%2F0Adeu5B'],
    ['https://user:hunter2@git.example/repo', 'hunter2'],
    ['{"refresh_token":"1//0gabc","x":1}', '1//0gabc'],
    ['-----BEGIN PRIVATE KEY-----\nMIIEv\n-----END PRIVATE KEY-----', 'MIIEv'],
    ['random 9f8e7d6c5b4a39281706f5e4d3c2b1a0deadbeef', '9f8e7d6c5b4a39281706f5e4d3c2b1a0deadbeef'],
    ['mail ana.lopez+x@empresa.es', 'ana.lopez+x@empresa.es'],
  ])('blanks %s', (text, secret) => {
    expect(redact(text)).not.toContain(secret);
  });

  it('leaves ids and ordinary words alone', () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    expect(redact(`run ${id} not started: statement timeout`)).toBe(`run ${id} not started: statement timeout`);
    expect(redact('connect ECONNREFUSED 127.0.0.1:5432')).toBe('connect ECONNREFUSED 127.0.0.1:5432');
    expect(redact('the_record_store_is_unreachable_now')).toBe('the_record_store_is_unreachable_now');
  });
});

describe('createLog', () => {
  it('adds its base attributes to every line, under the line\u2019s own', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const own = createLog({ base: { run: 'run-1', step: 'start' } });
    own.info('test.thing.succeeded', { step: 'end', skipped: undefined });
    own.info('test.other.succeeded');
    expect(lines(info)).toEqual([
      { severity: 'INFO', message: 'test.thing.succeeded', run: 'run-1', step: 'end' },
      { severity: 'INFO', message: 'test.other.succeeded', run: 'run-1', step: 'start' },
    ]);
  });

  it('blanks what hide knows is secret in attributes, the error\u2019s message, stack and cause, before the patterns', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // A held secret no pattern catches whole: the email pattern alone would blank its middle and leave the rest.
    const held = 'casa ana@casa.es 4471';
    const hidden = createLog({ hide: (text) => text.split(held).join('[secreto]') });
    const e = new Error(`refused ${held}`, { cause: new Error(`with ${held}`) });
    hidden.error('test.key.failed', { error: e, note: `sent ${held}` });
    const out = String(error.mock.calls[0]?.[0]);
    expect(out).not.toContain('4471');
    const [line] = lines(error);
    expect(line).toMatchObject({ note: 'sent [secreto]', error: { message: 'refused [secreto]', cause: { message: 'with [secreto]' } } });
    expect((line?.error as { stack: string }).stack).toContain('refused [secreto]');
  });

  it('hides a secret across the stack\u2019s cut and clips each of its lines', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const held = `${Array.from({ length: 14 }, (_, i) => `linea ${i}`).join('\n')}`;
    const hidden = createLog({ hide: (text) => text.split(held).join('[secreto]') });
    hidden.error('test.key.failed', { error: new Error(`refused ${held} ${'x '.repeat(400)}`) });
    const stack = (lines(error)[0]?.error as { stack: string }).stack;
    expect(stack).not.toContain('linea');
    expect(stack.split('\n').every((l) => l.length <= 501)).toBe(true);
  });
});
