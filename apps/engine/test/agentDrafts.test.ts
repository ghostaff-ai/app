// «Que empiece» and the main agent's draft tool (agentDrafts.ts, agent-builder.md slice 2), with the
// database faked; agentDrafts.db.test.ts holds them to the real one.

import { AGENT_OR_SKILL } from '@ghostaff/shared';
import { DATABASE_FUNCTIONS } from '@ghostaff/shared/services';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { AGENT_DRAFT_TOOL, builderLines, draftSummary, draftTools, startDraft } from '../src/agentDrafts';
import type { RecordRepo } from '../src/recordSync';

const DRAFT = '40000000-0000-0000-0000-000000000001';
const started = { id: 'agent-1', org_id: 'org-1', name: 'Facturas', slug: 'facturas', task: 'Cada mañana lees las facturas.' };

/** A person's client whose one rpc answers `data` or fails with `error`. */
function person(result: { data?: unknown; error?: { code: string; message: string } }) {
  const calls: Array<{ name: string; args: unknown }> = [];
  const client = {
    rpc: (name: string, args: unknown) => {
      calls.push({ name, args });
      const done = Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
      return Object.assign(done, { single: () => done });
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

function repo(opts: { moves?: number; fails?: boolean } = {}) {
  const commits: Array<{ files: unknown; message: string }> = [];
  let moves = opts.moves ?? 0;
  const r = {
    head: async () => ({ branch: 'main', sha: 'abc' }),
    commit: async (_head: unknown, files: unknown, message: string) => {
      if (opts.fails) throw new Error('forgejo down');
      if (moves-- > 0) return null;
      commits.push({ files, message });
      return `c${commits.length}`;
    },
  } as unknown as RecordRepo;
  return { r, commits };
}

describe('the main agent’s draft tool', () => {
  it('is how the main agent writes a draft without an approval: rule 6’s «draft» class', () => {
    expect(DATABASE_FUNCTIONS.update_agent_draft).toEqual({ reach: 'draft', tool: AGENT_DRAFT_TOOL });
    expect(DATABASE_FUNCTIONS.start_agent_draft).toMatchObject({ reach: 'never' });
  });

  it('sends only the draft’s fields, and says what «Que empiece» still needs', async () => {
    const p = person({ data: { name: 'Facturas', ghost: 'base', department: null, description: null, task: null, accounts: null, routines: [], status: 'open' } });
    const out = await draftTools(p.client, DRAFT).run(AGENT_DRAFT_TOOL, { name: 'Facturas', runner: 'ghostaff', is_main: true });
    expect(p.calls).toEqual([{ name: 'update_agent_draft', args: { target_draft: DRAFT, patch: { name: 'Facturas' } } }]);
    expect(out).toMatchObject({ isError: false });
    expect(out.content).toContain('falta: instrucciones');
  });

  it('refuses a call with none of them, without touching the database', async () => {
    const p = person({});
    expect(await draftTools(p.client, DRAFT).run(AGENT_DRAFT_TOOL, { runner: 'ghostaff' })).toMatchObject({ isError: true });
    expect(p.calls).toEqual([]);
  });

  it('tells the model the database’s refusal', async () => {
    const p = person({ error: { code: '22023', message: 'a weekday is 1 to 7' } });
    const out = await draftTools(p.client, DRAFT).run(AGENT_DRAFT_TOOL, { routines: [] });
    expect(out).toEqual({ isError: true, content: 'No se ha guardado: a weekday is 1 to 7.' });
  });

  it('says every account, none, or which', () => {
    const base = { name: 'F', ghost: 'base', department: null, description: null, task: 'x', routines: [], status: 'open' };
    expect(draftSummary({ ...base, accounts: null })).toContain('Cuentas: todas');
    expect(draftSummary({ ...base, accounts: [] })).toContain('Cuentas: ninguna');
    expect(draftSummary({ ...base, accounts: ['google'] })).toContain('Cuentas: google');
    expect(draftSummary({ ...base, accounts: null })).toContain('Ya puede pulsar «Que empiece»');
  });
});

describe('«Que empiece»', () => {
  it('starts the draft as the person and commits its instructions to the record in their name', async () => {
    const p = person({ data: started });
    const { r, commits } = repo();
    const out = await startDraft({ asPerson: () => p.client, repoFor: async () => r, memberName: async () => 'Ana' }, 'ana', 'token', DRAFT);
    expect(out).toEqual({ agentId: 'agent-1' });
    expect(p.calls).toEqual([{ name: 'start_agent_draft', args: { target_draft: DRAFT } }]);
    expect(commits).toEqual([{ files: [{ path: 'agentes/facturas/AGENTS.md', content: 'Cada mañana lees las facturas.' }], message: 'agentes: instrucciones de Facturas (por Ana)' }]);
  });

  it('tries once more when the record moved meanwhile', async () => {
    const { r, commits } = repo({ moves: 1 });
    await startDraft({ asPerson: () => person({ data: started }).client, repoFor: async () => r }, 'ana', 'token', DRAFT);
    expect(commits).toHaveLength(1);
  });

  it('keeps the agent when the record can’t be written: it works from its row', async () => {
    const { r } = repo({ fails: true });
    await expect(startDraft({ asPerson: () => person({ data: started }).client, repoFor: async () => r }, 'ana', 'token', DRAFT)).resolves.toEqual({ agentId: 'agent-1' });
  });

  it('writes nothing to a record that isn’t there', async () => {
    await expect(startDraft({ asPerson: () => person({ data: started }).client, repoFor: async () => null }, 'ana', 'token', DRAFT)).resolves.toEqual({ agentId: 'agent-1' });
  });

  it('turns the database’s refusals into the engine’s', async () => {
    const as = (code: string) => ({ asPerson: () => person({ error: { code, message: 'a draft needs a name and instructions to start' } }).client });
    await expect(startDraft(as('22023'), 'ana', 't', DRAFT)).rejects.toMatchObject({ status: 409, code: 'draft_incomplete' });
    await expect(startDraft(as('P0002'), 'ana', 't', DRAFT)).rejects.toMatchObject({ status: 404 });
    await expect(startDraft(as('42501'), 'ana', 't', DRAFT)).rejects.toMatchObject({ status: 403 });
    await expect(startDraft(as('22023'), 'ana', 't', 'not-a-uuid')).rejects.toMatchObject({ status: 400 });
  });
});

describe('the builder (agents-under-agents.md, decision 7)', () => {
  it('first looks whether the work belongs to an agent that exists, by the rule', () => {
    const lines = builderLines().join('\n');
    expect(lines).toContain(AGENT_OR_SKILL);
    expect(lines).toContain('como habilidad o tarea programada');
  });
});
