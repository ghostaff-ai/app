import { PostgrestError } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { describeError, TEXTS, TimeoutError, withTimeout } from '../src/errors';
import { EngineError } from '../src/services';

const pg = (code: string, message: string) => new PostgrestError({ code, message, details: '', hint: '' });

describe('describeError', () => {
  it('says a fetch that never landed is the network, whatever form it arrives in', () => {
    // What supabase-js resolves with when fetch rejects: a plain object, not an Error.
    expect(describeError({ message: 'TypeError: Network request failed', details: '', hint: '', code: '' })).toEqual({
      kind: 'network',
      text: TEXTS.network,
      retry: true,
    });
    expect(describeError(new TypeError('Failed to fetch')).kind).toBe('network');
    expect(describeError(new Error('La conexión a Internet parece estar desactivada.')).kind).toBe('network');
    expect(describeError(new EngineError('unreachable', 0, 'Load failed'))).toEqual({ kind: 'network', text: TEXTS.network, retry: true });
    expect(describeError(new EngineError('timeout', 0, 'engine did not answer GET /x within 30000 ms'))).toEqual({ kind: 'network', text: TEXTS.timeout, retry: true });
  });

  it('never shows the raw rows of a reply cut short, even when they are in Spanish', () => {
    // postgrest-js turns a 200 whose body fails JSON.parse (the connection dropped mid-download) into an error whose
    // message is the whole body: the chat's messages, accents and all.
    const cut = '[{"id":"b04e","author_name":"Jaime Rubio Díaz","parts":[{"text": "Buenos días:\\n\\nSoy Jaime, cofundador de Órdago';
    expect(describeError(pg('', cut))).toEqual({ kind: 'network', text: TEXTS.network, retry: true });
    expect(describeError(pg('', '{"id":"b04e","author_name":"Díaz"')).kind).toBe('network');
    expect(describeError(pg('', '<html><body>Página no disponible</body></html>')).kind).toBe('network');
  });

  it('does not call a programming TypeError the network', () => {
    expect(describeError(new TypeError("undefined is not an object (evaluating 'x.y')")).kind).toBe('unknown');
  });

  it('says a timeout is slow, and lets it be retried', () => {
    expect(describeError(new TimeoutError(15000))).toEqual({ kind: 'network', text: TEXTS.timeout, retry: true });
  });

  it('classifies Postgres and PostgREST codes', () => {
    expect(describeError(pg('42501', 'new row violates row-level security policy'))).toEqual({
      kind: 'permission',
      text: TEXTS.permission,
      retry: false,
    });
    expect(describeError(pg('PGRST116', 'JSON object requested, multiple (or no) rows returned')).kind).toBe('notFound');
    expect(describeError(pg('54000', 'too many agents'))).toEqual({ kind: 'limit', text: 'Ya tienes demasiados agentes.', retry: false });
    expect(describeError(pg('PGRST301', 'JWT expired')).text).toBe(TEXTS.session);
  });

  it("says our functions' own messages in Spanish", () => {
    expect(describeError(pg('54000', 'too many organisations')).text).toBe('Ya tienes demasiados espacios.');
    expect(describeError(pg('54000', 'too many reports today')).text).toBe('Hoy ya has denunciado muchos mensajes. Prueba mañana.');
    expect(describeError(pg('23505', 'already a member')).text).toBe('Esa persona ya está en la empresa.');
    expect(describeError(pg('42501', 'only an owner invites')).text).toBe('Solo quien es propietario puede hacerlo.');
    expect(describeError(pg('P0002', 'decision not found'))).toEqual({ kind: 'notFound', text: TEXTS.notFound, retry: false });
    // A tray's (sede-and-trays.md).
    expect(describeError(pg('22023', 'tray item already answered')).text).toBe('Ya se respondió desde otro sitio.');
    expect(describeError(pg('P0002', 'tray item not found'))).toEqual({ kind: 'notFound', text: 'Ya no está en la bandeja: el agente la ha cambiado.', retry: false });
    expect(describeError(pg('P0002', 'collection item not found')).text).toBe('Ya no está en la colección: el agente la ha cambiado.');
    expect(describeError(pg('22023', "not one of the collection's stages")).text).toBe('Esa fase ya no está en la colección: el agente la ha cambiado.');
    expect(describeError(pg('22023', 'this answer needs a note')).text).toBe('Esta respuesta lleva una nota: escribe qué habrías puesto.');
    expect(describeError(pg('22023', "not one of the tray's actions")).text).toBe('Esa respuesta ya no está en la bandeja: el agente la ha cambiado.');
    expect(describeError(pg('42501', 'only who may talk to the agent answers its trays')).text).toBe('Solo quien puede hablar con el agente responde sus bandejas.');
    expect(describeError(pg('22023', 'the agent already has the answer')).text).toBe('El agente ya tiene la respuesta: no se puede deshacer.');
  });

  it('never shows English or a raw object', () => {
    expect(describeError(pg('22023', 'visibility must be private, read or write')).text).toBe(TEXTS.unknown);
    expect(describeError({ weird: true }).text).toBe(TEXTS.unknown);
    expect(describeError(undefined).text).toBe(TEXTS.unknown);
  });

  it('keeps a message already written in Spanish for the person', () => {
    expect(describeError(new Error('Google no ha devuelto la identificación. Prueba otra vez.')).text).toBe(
      'Google no ha devuelto la identificación. Prueba otra vez.',
    );
    expect(describeError('No hay sesión: vuelve a entrar.').text).toBe('No hay sesión: vuelve a entrar.');
  });

  it("maps the engine's common refusals, and keeps its Spanish", () => {
    expect(describeError(new EngineError('not_owner', 403, 'not an owner')).kind).toBe('permission');
    expect(describeError(new EngineError('unauthorized', 401, 'bad token')).text).toBe(TEXTS.session);
    expect(describeError(new EngineError('not_found', 404, 'no such thread')).kind).toBe('notFound');
    expect(describeError(new EngineError('still_writing', 409, 'busy')).text).toBe(TEXTS.busy);
    expect(describeError(new EngineError('rate_limited', 429, 'slow down')).kind).toBe('limit');
    expect(describeError(new EngineError('failed', 500, 'engine answered 500'))).toEqual({ kind: 'engine', text: TEXTS.engine, retry: true });
    // A refusal the engine words for people is shown as it comes, even without an accent (widget-look.md).
    expect(describeError(new EngineError('photo_changed', 409, 'ya hay 3 widgets fijados: quita uno antes'))).toEqual({ kind: 'engine', text: 'ya hay 3 widgets fijados: quita uno antes', retry: false });
    expect(describeError(new EngineError('too_big', 413, 'La foto pesa demasiado: hazla más pequeña.')).text).toBe(
      'La foto pesa demasiado: hazla más pequeña.',
    );
  });
});

describe('withTimeout', () => {
  it('passes the result through when the work is in time', async () => {
    await expect(withTimeout(1000, Promise.resolve(7))).resolves.toBe(7);
  });

  it('rejects with a TimeoutError when the work hangs', async () => {
    vi.useFakeTimers();
    const hung = withTimeout(15000, new Promise(() => undefined));
    vi.advanceTimersByTime(15000);
    await expect(hung).rejects.toBeInstanceOf(TimeoutError);
    vi.useRealTimers();
  });
});

describe('who an agent answers to (agent-sheet.md)', () => {
  it.each([
    ['this agent answers to that person: choose someone else first', /responde ante esa persona/],
    ['that person cannot see this agent', /no puede ver este agente/],
    ['that person is not a member of this organisation', /ya no está en la empresa/],
  ])('%s says what to do, not to retry', (message, text) => {
    const said = describeError({ message, code: '22023' });
    expect(said.text).toMatch(text);
    expect(said.retry).toBe(false);
  });
});
