import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { dictate } from '../src/dictation';
import { NoteLimiter } from '../src/transcribe';

const ORG = '7f3a9c1e-1234-4abc-8def-0123456789ab';
const member = (yes: boolean) => () =>
  ({ from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: yes ? { org_id: ORG } : null, error: null }) }) }) }) }) }) as unknown as SupabaseClient;
const note = (bytes = 3, type = 'audio/mp4') => ({ contentType: type, contentLength: String(bytes), body: new Response(new Uint8Array(bytes)).body });

describe('dictate', () => {
  it('turns a member’s spoken note into text, keeping nothing', async () => {
    const heard: [number, string][] = [];
    const transcriber = { transcribe: async (a: Uint8Array, t: string) => (heard.push([a.byteLength, t]), '  Mejor el lunes \n') };
    expect(await dictate({ transcriber, limiter: new NoteLimiter(), asPerson: member(true) }, 'u', 't', ORG, note(3, 'audio/x-m4a'))).toEqual({ text: 'Mejor el lunes' });
    expect(heard).toEqual([[3, 'audio/mp4']]);
  });

  it('refuses who is not a member, what is not audio, past the hourly limit, and with no transcriber', async () => {
    const transcriber = { transcribe: async () => 'x' };
    const deps = { transcriber, limiter: new NoteLimiter({ max: 1 }), asPerson: member(true) };
    await expect(dictate({ ...deps, asPerson: member(false) }, 'u', 't', ORG, note())).rejects.toMatchObject({ status: 404 });
    await expect(dictate(deps, 'u', 't', ORG, note(3, 'text/plain'))).rejects.toMatchObject({ status: 415 });
    await dictate(deps, 'u', 't', ORG, note());
    await expect(dictate(deps, 'u', 't', ORG, note())).rejects.toMatchObject({ status: 429 });
    await expect(dictate({ ...deps, transcriber: undefined }, 'u', 't', ORG, note())).rejects.toMatchObject({ status: 503 });
    await expect(dictate(deps, 'u', 't', 'x', note())).rejects.toMatchObject({ status: 400 });
  });

  it('says the provider failed, never what it said', async () => {
    const transcriber = { transcribe: async () => Promise.reject(new Error('quota for project 123')) };
    await expect(dictate({ transcriber, limiter: new NoteLimiter(), asPerson: member(true) }, 'u', 't', ORG, note())).rejects.toMatchObject({ status: 502 });
  });
});
