import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { actionCardFromRow, cardOrigin, decisionFromRow, type DecisionRow, proposalCardFromRow } from '../src/services';

// Where a card started and the conversation around it (card-screen.md, PR 4).

/** A real supabase-js client whose requests are recorded and answered in turn from `answers`. */
function recordingClient(answers: unknown[]) {
  const urls: URL[] = [];
  const fetch = async (input: RequestInfo | URL) => {
    urls.push(new URL(input instanceof Request ? input.url : String(input)));
    const body = answers[urls.length - 1] ?? [];
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const client = createClient('http://supabase.test', 'anon-key', { global: { fetch }, auth: { persistSession: false } });
  return { client, urls };
}

const message = (id: string, at: string) => ({
  id,
  thread_id: 't1',
  author_kind: 'agent',
  author_user: null,
  author_agent: 'g1',
  author_name: 'Finanzas',
  parts: [{ type: 'text', text: id }],
  state: 'done',
  steps: [],
  routine_id: null,
  reply_to: null,
  edited_at: null,
  deleted_at: null,
  created_at: at,
});

describe('where a card started', () => {
  it('a decision asked in a chat points at its message; one from the record at nothing', () => {
    const base = { id: 'd1', org_id: 'o', record_id: 'r', source_path: 'p', area: 'a', kind: 'k', question: 'q', context: 'c', proposed_by: 'f', created_on: '2026-12-07' } as DecisionRow;
    expect(decisionFromRow({ ...base, origin_message: 'm1' }).origin).toEqual({ messageId: 'm1' });
    expect(decisionFromRow(base).origin).toBeNull();
  });

  it('a photo proposal takes its message only while it is the proposal that message wrote', () => {
    const row = {
      agent_id: 'g1',
      proposal: { title: 'Pendiente de cobro', why: null, block: { kind: 'figure' as const, title: 'Pendiente de cobro', value: 3, unit: null, change: null, period: null } },
      updated_at: '2026-12-07T09:00:00Z',
      agents: { name: 'Finanzas', ghost: 'finanzas' },
      proposal_origin_message: 'm1',
    };
    expect(proposalCardFromRow({ ...row, proposal_origin_title: 'Pendiente de cobro' } as never, 'o').origin).toEqual({ messageId: 'm1' });
    expect(proposalCardFromRow({ ...row, proposal_origin_title: 'Otra cosa' } as never, 'o').origin).toBeNull();
  });

  it('an action points at its conversation up to when it was proposed', () => {
    const c = actionCardFromRow({ id: 'a1', thread_id: 't1', agent_id: 'g1', agent_name: 'Redes', agent_ghost: 'redes', label: 'Publicar', preview: 'x', created_at: '2026-12-07T10:00:00Z' }, 'o');
    expect(c.origin).toEqual({ threadId: 't1', before: '2026-12-07T10:00:00Z' });
  });
});

describe('cardOrigin', () => {
  it('reads the last messages up to the one that asked it, oldest first', async () => {
    const { client, urls } = recordingClient([
      { thread_id: 't1', created_at: '2026-12-07T10:00:00Z' },
      [message('m3', '2026-12-07T10:00:00Z'), message('m2', '2026-12-07T09:59:00Z')],
    ]);
    const v = await cardOrigin(client, { messageId: 'm3' }, 4);
    expect(v).toMatchObject({ threadId: 't1', messageId: 'm3' });
    expect(v!.messages.map((m) => m.id)).toEqual(['m2', 'm3']);
    const read = urls[1]!;
    expect(read.searchParams.get('thread_id')).toBe('eq.t1');
    expect(read.searchParams.get('created_at')).toBe('lte.2026-12-07T10:00:00Z');
    expect(read.searchParams.get('limit')).toBe('4');
  });

  it('is null when the person can’t see the message it started in', async () => {
    const { client, urls } = recordingClient([null]);
    expect(await cardOrigin(client, { messageId: 'm3' })).toBeNull();
    expect(urls).toHaveLength(1);
  });

  it('for an action, reads its conversation up to then and points at the last message', async () => {
    const { client } = recordingClient([[message('m9', '2026-12-07T09:59:59Z'), message('m8', '2026-12-07T09:50:00Z')]]);
    const v = await cardOrigin(client, { threadId: 't1', before: '2026-12-07T10:00:00Z' });
    expect(v).toMatchObject({ threadId: 't1', messageId: 'm9' });
  });
});
