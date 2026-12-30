import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { LATEST_RUNS_SCAN, listEndedRuns, listLatestRuns } from '../src/services';

// The news on Equipo's cards (empresa-equipo-decision.md, decision 12): each agent's last run with something to tell, in one query.

/** A real supabase-js client answering `agent_runs` with `rows`, recording the URL it was sent. */
function fakeClient(rows: unknown[]) {
  const sent: URL[] = [];
  const fetch = async (input: RequestInfo | URL) => {
    sent.push(new URL(input instanceof Request ? input.url : String(input)));
    return new Response(JSON.stringify(rows), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { client: createClient('http://supabase.test', 'anon-key', { global: { fetch }, auth: { persistSession: false } }), sent };
}

const run = (id: string, agent: string, startedAt: string, summary = `Hizo ${id}`) => ({
  id,
  org_id: 'o',
  agent_id: agent,
  origin: 'routine',
  state: 'done',
  summary,
  headline: `Titular ${id}`,
  noteworthy: true,
  decisions_opened: 0,
  started_at: startedAt,
  finished_at: startedAt,
});

describe('listLatestRuns', () => {
  it('keeps each agent’s newest run, in the order the database returns them', async () => {
    const { client } = fakeClient([run('r3', 'b', '2026-12-09T10:00:00Z'), run('r2', 'a', '2026-12-09T09:00:00Z'), run('r1', 'b', '2026-12-08T09:00:00Z')]);
    const latest = await listLatestRuns(client, 'o', new Date('2026-12-02T00:00:00Z'));
    expect(latest.map((r) => [r.agentId, r.id, r.summary, r.headline])).toEqual([
      ['b', 'r3', 'Hizo r3', 'Titular r3'],
      ['a', 'r2', 'Hizo r2', 'Titular r2'],
    ]);
  });

  it('passes over a run that ended with nothing to tell, for the one before it', async () => {
    const { client } = fakeClient([
      run('r3', 'a', '2026-12-09T10:00:00Z', 'Ya estaba hecho.\n\n**SIN NOVEDAD**'),
      run('r2', 'a', '2026-12-09T09:00:00Z', 'SIN NOVEDAD'),
      run('r1', 'a', '2026-12-08T09:00:00Z', 'Esta semana, sin novedad en bunq.'),
    ]);
    expect((await listLatestRuns(client, 'o', new Date('2026-12-02T00:00:00Z'))).map((r) => r.id)).toEqual(['r1']);
  });

  it('asks once for the organisation’s finished runs that say something, newest first, since the day given', async () => {
    const { client, sent } = fakeClient([]);
    expect(await listLatestRuns(client, 'o', new Date('2026-12-02T00:00:00Z'))).toEqual([]);
    expect(sent).toHaveLength(1);
    const q = sent[0]!.searchParams;
    expect(sent[0]!.pathname).toBe('/rest/v1/agent_runs');
    expect(q.get('org_id')).toBe('eq.o');
    expect(q.get('state')).toBe('eq.done');
    expect(q.get('noteworthy')).toBe('eq.true');
    expect(q.get('summary')).toBe('not.is.null');
    expect(q.get('started_at')).toBe('gte.2026-12-02T00:00:00.000Z');
    expect(q.get('order')).toBe('started_at.desc');
    expect(q.get('limit')).toBe(String(LATEST_RUNS_SCAN));
  });
});

describe('listEndedRuns', () => {
  it('asks for one agent’s last runs that ended, well or badly, newest first', async () => {
    const { client, sent } = fakeClient([{ ...run('r2', 'a', '2026-12-09T09:00:00Z'), state: 'failed', summary: null }, run('r1', 'a', '2026-12-08T09:00:00Z')]);
    const ended = await listEndedRuns(client, 'a');
    expect(ended.map((r) => [r.id, r.state])).toEqual([['r2', 'failed'], ['r1', 'done']]);
    const q = sent[0]!.searchParams;
    expect([q.get('agent_id'), q.get('state'), q.get('order'), q.get('limit')]).toEqual(['eq.a', 'in.(done,failed)', 'started_at.desc', '7']);
  });
});
