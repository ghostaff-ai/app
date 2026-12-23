import { createClient } from '@supabase/supabase-js';
import { expect, it } from 'vitest';
import { answerDecision, getDecision, listOpenDecisions } from '../src/services';

it('asks the database who signs each decision, wherever one is read, and says it', async () => {
  const selects: (string | null)[] = [];
  const row = { id: 'd1', org_id: 'o1', question: '¿?', owner_signs: true };
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    selects.push(url.searchParams.get('select'));
    const one = new Headers(init?.headers).get('Accept')?.includes('object');
    return new Response(JSON.stringify(one ? row : [row]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const client = createClient('http://supabase.test', 'anon-key', { global: { fetch }, auth: { persistSession: false } });
  expect((await listOpenDecisions(client, 'o1'))[0]?.ownerSigns).toBe(true);
  expect((await getDecision(client, 'd1'))?.ownerSigns).toBe(true);
  expect((await answerDecision(client, { decisionId: 'd1', answer: 'no' })).ownerSigns).toBe(true);
  expect(selects).toHaveLength(3);
  for (const s of selects) expect(s).toContain('owner_signs');
});
