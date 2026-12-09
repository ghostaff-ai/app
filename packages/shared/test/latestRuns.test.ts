import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { LATEST_RUNS_SCAN, listLatestRuns } from '../src/services';

// «Lo último» on Equipo's cards (empresa-equipo-decision.md, decision 4): each agent's last run, in one query.

/** A real supabase-js client answering `agent_runs` with `rows`, recording the URL it was sent. */
function fakeClient(rows: unknown[]) {
  const sent: URL[] = [];
  const fetch = async (input: RequestInfo | URL) => {
    sent.push(new URL(input instanceof Request ? input.url : String(input)));
    return new Response(JSON.stringify(rows), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { client: createClient('http://supabase.test', 'anon-key', { global: { fetch }, auth: { persistSession: false } }), sent };
}

const run = (id: string, agent: string, startedAt: string) => ({
  id,
  org_id: 'o',
  agent_id: agent,
  origin: 'routine',
  state: 'done',
  summary: `Hizo ${id}`,
  noteworthy: false,
  decisions_opened: 0,
  started_at: startedAt,
  finished_at: startedAt,
});

describe('listLatestRuns', () => {
  it('keeps each agent’s newest run, in the order the database returns them', async () => {
    const { client } = fakeClient([run('r3', 'b', '2026-12-09T10:00:00Z'), run('r2', 'a', '2026-12-09T09:00:00Z'), run('r1', 'b', '2026-12-08T09:00:00Z')]);
    const latest = await listLatestRuns(client, 'o', new Date('2026-12-02T00:00:00Z'));
    expect(latest.map((r) => [r.agentId, r.id, r.summary])).toEqual([
      ['b', 'r3', 'Hizo r3'],
      ['a', 'r2', 'Hizo r2'],
    ]);
  });

  it('asks once for the organisation’s finished runs that say something, newest first, since the day given', async () => {
    const { client, sent } = fakeClient([]);
    expect(await listLatestRuns(client, 'o', new Date('2026-12-02T00:00:00Z'))).toEqual([]);
    expect(sent).toHaveLength(1);
    const q = sent[0]!.searchParams;
    expect(sent[0]!.pathname).toBe('/rest/v1/agent_runs');
    expect(q.get('org_id')).toBe('eq.o');
    expect(q.get('state')).toBe('eq.done');
    expect(q.get('summary')).toBe('not.is.null');
    expect(q.get('started_at')).toBe('gte.2026-12-02T00:00:00.000Z');
    expect(q.get('order')).toBe('started_at.desc');
    expect(q.get('limit')).toBe(String(LATEST_RUNS_SCAN));
  });
});
