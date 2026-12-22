// How a reply quotes a message is written twice: quote_part in Postgres, and quotePart in the app while the
// reply is being sent. This holds one to the other. Against the local Supabase: `pnpm test:db`.

import { randomUUID } from 'node:crypto';
import { type MessagePart, quotePart } from '@ghostaff/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;
const file = { type: 'document', path: 'o/t/m/f.pdf', mediaType: 'application/pdf', name: 'f.pdf', size: 10 };

const MESSAGES: Array<[string, MessagePart[]]> = [
  ['words', [{ type: 'text', text: 'hola' }]],
  ['a PDF with no words', [file]],
  ['a photo with words', [{ ...file, mediaType: 'image/jpeg', name: 'i.jpg' }, { type: 'text', text: 'mira' }]],
  ['three files and a decision', [{ type: 'decision', decisionId: 'd', question: 'q' }, file, { ...file, name: 'g.pdf' }, file]],
  ['a file with a very long name', [{ ...file, name: `${'ñ👻'.repeat(150)}.pdf` }]],
  ['a voice note', [{ type: 'voice', path: 'p', mediaType: 'audio/mp4', durationMs: 4200, transcription: 'pending' }]],
  ['a voice note of unknown length', [{ type: 'voice', path: 'p', mediaType: 'audio/mp4', durationMs: null, transcription: 'empty' }]],
  ['an audio', [{ type: 'audio', path: 'p', mediaType: 'audio/mpeg', durationMs: 9000, title: 'Episodio' }]],
  ['a decision', [{ type: 'text', text: 'Falta esto' }, { type: 'decision', decisionId: 'd', question: '¿Pagamos?' }]],
  ['an action', [{ type: 'action', actionId: 'a', label: 'Publicar', preview: 'x', status: 'pending' }]],
  ['a chart', [{ type: 'blocks', blocks: [{ kind: 'bars', title: 'Gastos', bars: [] }] }]],
  ['headlines', [{ type: 'blocks', blocks: [{ kind: 'headlines' }] }]],
  ['a guide', [{ type: 'guide', guideId: 'g', app: 'Holded', why: 'x', status: 'open' }]],
  ['an account', [{ type: 'account_ask', askId: 'a', name: 'Gmail', why: 'x', need: 'connect', status: 'open' }]],
  ['a key', [{ type: 'key_ask', name: 'eleven', label: 'ElevenLabs' }]],
  ['a way in', [{ type: 'way_in', way: 'correo', benefit: 'Te aviso' }]],
  ['a browser hand-off', [{ type: 'navegador', handoffId: 'h', motivo: 'Entrar', personId: 'p' }]],
];

describe.skipIf(!url || !key)('a quote, on Postgres and in the app', () => {
  let admin: SupabaseClient;
  let threadId: string;
  const orgId = randomUUID();

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const org = await admin.from('organizations').insert({ id: orgId, slug: `q${orgId.slice(0, 8)}`, name: 'Citas' });
    if (org.error) throw org.error;
    const thread = await admin.from('threads').select('id').eq('org_id', orgId).eq('kind', 'general').single();
    if (thread.error) throw thread.error;
    threadId = thread.data.id;
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
  });

  it.each(MESSAGES)('is the same for %s', async (_, parts) => {
    const id = randomUUID();
    const put = await admin.from('messages').insert({ id, org_id: orgId, thread_id: threadId, author_kind: 'person', author_name: 'Ana', parts });
    if (put.error) throw put.error;
    const { data, error } = await admin.rpc('quote_part', { target_message: id, target_thread: threadId });
    if (error) throw error;
    expect(data).toEqual(quotePart({ id, authorName: 'Ana', parts }));
  });
});
