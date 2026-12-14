import { describe, expect, it, vi } from 'vitest';
import { Refusal } from '../src/connections';
import { audioType, LIVE_TURN_MS, LIVE_WAITS_MS, liveFirst, MAX_AUDIO_BYTES, NoteLimiter, readAudio, vertexTranscriber } from '../src/transcribe';

describe('audioType', () => {
  it('takes only audio, as its bare type', () => {
    expect(audioType('Audio/WebM; codecs=opus')).toBe('audio/webm');
    expect(audioType('audio/mp4')).toBe('audio/mp4');
    for (const bad of ['text/plain', 'audio/webm junk', 'audio/', undefined]) {
      expect(() => audioType(bad)).toThrow(expect.objectContaining({ status: 415, code: 'unsupported_media' }));
    }
  });

  it('names the m4a aliases audio/mp4', () => {
    expect(audioType('audio/x-m4a')).toBe('audio/mp4');
    expect(audioType('audio/m4a')).toBe('audio/mp4');
  });
});

describe('readAudio', () => {
  const body = (bytes: Uint8Array<ArrayBuffer>) => new Response(bytes).body;

  it('reads the exact bytes', async () => {
    expect([...(await readAudio({ contentLength: '4', body: body(new Uint8Array([7, 8, 9, 10])) }))]).toEqual([7, 8, 9, 10]);
  });

  it('is capped at 10 MB, whatever Content-Length claims, and refuses nothing', async () => {
    expect(MAX_AUDIO_BYTES).toBe(10 * 1024 * 1024);
    await expect(readAudio({ contentLength: undefined, body: body(new Uint8Array(MAX_AUDIO_BYTES + 1)) })).rejects.toMatchObject({ status: 413, code: 'too_large' });
    await expect(readAudio({ contentLength: String(MAX_AUDIO_BYTES + 1), body: body(new Uint8Array([1])) })).rejects.toMatchObject({ status: 413 });
    await expect(readAudio({ contentLength: '0', body: body(new Uint8Array()) })).rejects.toMatchObject({ status: 400 });
    await expect(readAudio({ contentLength: undefined, body: null })).rejects.toMatchObject({ status: 400 });
  });
});

describe('NoteLimiter', () => {
  it('gives each person 30 notes in a rolling hour', () => {
    let now = 0;
    const limiter = new NoteLimiter({ now: () => now });
    for (let i = 0; i < 30; i++) {
      expect(limiter.take('ana')).toBe(true);
      now += 1000;
    }
    expect(limiter.take('ana')).toBe(false);
    expect(limiter.take('bea')).toBe(true);
    // The first note leaves the window an hour after it was sent.
    now = 3_600_000;
    expect(limiter.take('ana')).toBe(true);
    expect(limiter.take('ana')).toBe(false);
  });
});

describe('vertexTranscriber', () => {
  const reply = (text: string) => ({ status: 200, data: { candidates: [{ content: { role: 'model', parts: [{ text }] } }] } });

  it('calls Gemini in the eu multi-region with the audio inline, in SMART mode', async () => {
    const calls: Array<{ url: string; body: any; opts: unknown }> = [];
    const t = vertexTranscriber({
      project: 'ghostaff-beta',
      model: 'gemini-3.5-transcribe',
      request: async (url, body, opts) => {
        calls.push({ url, body, opts });
        return reply('  Hola, mundo.\n');
      },
    });
    expect(await t.transcribe(new Uint8Array([104, 105]), 'audio/webm')).toBe('Hola, mundo.');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(
      'https://aiplatform.eu.rep.googleapis.com/v1/projects/ghostaff-beta/locations/eu/publishers/google/models/gemini-3.5-transcribe:generateContent',
    );
    expect(calls[0]!.body).toEqual({
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/webm', data: 'aGk=' } }] }],
      generationConfig: { audioTranscriptionConfig: { mode: 'SMART' } },
    });
    expect(calls[0]!.opts).toEqual({ timeoutMs: 120_000 });
  });

  it('gives an empty text when there was no speech, and throws when Google refuses', async () => {
    const empty = vertexTranscriber({ project: 'p', model: 'm', request: async () => ({ status: 200, data: { candidates: [{ content: { parts: [] } }] } }) });
    expect(await empty.transcribe(new Uint8Array([1]), 'audio/wav')).toBe('');
    const none = vertexTranscriber({ project: 'p', model: 'm', request: async () => ({ status: 200, data: {} }) });
    expect(await none.transcribe(new Uint8Array([1]), 'audio/wav')).toBe('');
  });

  it('Google’s quota a minute is a 503 provider_busy, to send again later, with the status only', async () => {
    const quota = vertexTranscriber({ project: 'p', model: 'm', request: async () => ({ status: 429, data: { error: { message: 'said: hola mundo' } } }) });
    const err = await quota.transcribe(new Uint8Array([1]), 'audio/wav').catch((e) => e);
    expect(err).toBeInstanceOf(Refusal);
    expect(err).toMatchObject({ status: 503, code: 'provider_busy' });
    expect(err.message).toContain('429');
    expect(err.message).not.toContain('hola');
  });

  it('a refusal or no answer from Google is a 502 provider_unavailable, with the status only', async () => {
    const refused = vertexTranscriber({ project: 'p', model: 'm', request: async () => ({ status: 400, data: { error: { message: 'said: hola mundo' } } }) });
    const err = await refused.transcribe(new Uint8Array([1]), 'audio/wav').catch((e) => e);
    expect(err).toMatchObject({ status: 502, code: 'provider_unavailable' });
    expect(err.message).toContain('400');
    expect(err.message).not.toContain('hola');
    const timedOut = vertexTranscriber({ project: 'p', model: 'm', request: async () => { throw new Error('timeout of 120000ms exceeded'); } });
    await expect(timedOut.transcribe(new Uint8Array([1]), 'audio/wav')).rejects.toMatchObject({ status: 502, code: 'provider_unavailable' });
  });

  it('warns with the status or «timeout», the type and the size, never the content', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const quota = vertexTranscriber({ project: 'p', model: 'm', request: async () => ({ status: 429, data: { error: { message: 'said: hola mundo' } } }) });
    await quota.transcribe(new Uint8Array([1, 2]), 'audio/mp4').catch(() => {});
    const hung = vertexTranscriber({ project: 'p', model: 'm', request: async () => { throw new Error('boom: hola'); } });
    await hung.transcribe(new Uint8Array([1, 2, 3]), 'audio/webm').catch(() => {});
    expect(warn.mock.calls.map((args) => JSON.parse(String(args[0])))).toEqual([
      { severity: 'WARNING', message: 'engine.transcribe.vertex.failed', status: 429, mimeType: 'audio/mp4', bytes: 2 },
      { severity: 'WARNING', message: 'engine.transcribe.vertex.failed', status: 'timeout', mimeType: 'audio/webm', bytes: 3 },
    ]);
    warn.mockRestore();
  });
});

describe('liveFirst', () => {
  const busy = () => new Refusal(503, 'provider_busy', 'Vertex AI answered 429');
  const audio = new Uint8Array([1]);

  it('tries a spoken note again while Google is busy, and gives its text', async () => {
    const waits: number[] = [];
    let calls = 0;
    const t = liveFirst({ transcribe: async () => { if (++calls < 4) throw busy(); return 'Hola'; } }, { wait: async (ms) => void waits.push(ms) });
    expect(await t.transcribe(audio, 'audio/mp4')).toBe('Hola');
    expect(waits).toEqual(LIVE_WAITS_MS.slice(0, 3));
  });

  it('says it is busy after the last try, within the two minutes the app waits', async () => {
    let calls = 0;
    const t = liveFirst({ transcribe: async () => { calls += 1; throw busy(); } }, { wait: async () => {} });
    await expect(t.transcribe(audio, 'audio/mp4')).rejects.toMatchObject({ status: 503, code: 'provider_busy' });
    expect(calls).toBe(LIVE_WAITS_MS.length + 1);
    expect(LIVE_WAITS_MS.reduce((a, b) => a + b)).toBeLessThanOrEqual(60_000);
  });

  it('does not try again what would fail the same', async () => {
    let calls = 0;
    const t = liveFirst({ transcribe: async () => { calls += 1; throw new Refusal(502, 'provider_unavailable', 'no'); } }, { wait: async () => {} });
    await expect(t.transcribe(audio, 'audio/mp4')).rejects.toMatchObject({ code: 'provider_unavailable' });
    expect(calls).toBe(1);
  });

  it('keeps imported notes away from Google for a minute after a spoken one found it busy, and only then', async () => {
    let now = 0;
    let full = false;
    const asked: string[] = [];
    const t = liveFirst(
      { transcribe: async (_a, _t, o) => { asked.push(o?.history ? 'imported' : 'spoken'); if (full) { full = false; throw busy(); } return 'x'; } },
      { wait: async () => {}, now: () => now },
    );
    const imported = () => t.transcribe(audio, 'audio/mp4', { history: true });
    // An imported note that finds it busy is the import screen's to send again: no tries here, and no turn taken.
    full = true;
    await expect(imported()).rejects.toMatchObject({ code: 'provider_busy' });
    expect(await imported()).toBe('x');
    full = true;
    await t.transcribe(audio, 'audio/mp4');
    asked.length = 0;
    await expect(imported()).rejects.toMatchObject({ code: 'provider_busy' });
    expect(asked).toEqual([]);
    now = LIVE_TURN_MS;
    expect(await imported()).toBe('x');
  });
});
