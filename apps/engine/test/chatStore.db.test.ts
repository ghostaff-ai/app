// The chat's store (chatStore.ts) against a real Postgres, skipped unless one is given. CI's
// `Row-level security (pgTAP)` lane runs it against its local Supabase (`pnpm test:db`).
// runner.test.ts and chat.test.ts drive this store's fake; this checks the database keeps how an AI
// account did the way that fake assumes, gives the accounts back in the order it assumes, and keeps
// a stopped reply (stop_reply) from the engine's late writes as that fake does.
// Against the local Supabase (`pnpm db:start`): `pnpm test:db`.
//
// It makes its own organisation and accounts, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REFUSED_RETRY_MS, supabaseChatStore } from '../src/chatStore';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the chat’s store, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const first = randomUUID();
  const second = randomUUID();

  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };
  const statusOf = async (id: string) =>
    check(await admin.from('connections').select('status, status_reason').eq('id', id).single()) as { status: string; status_reason: string | null };
  const use = (connectionId: string, outcome: 'ok' | 'refused') => ({
    orgId,
    connectionId,
    agentId: null,
    source: 'run' as const,
    outcome,
    model: null,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    costUsd: null,
    limits: null,
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    check(await admin.from('organizations').insert({ id: orgId, slug: `c${orgId.slice(0, 8)}`, name: 'Cuentas' }));
    const subscription = { org_id: orgId, kind: 'ai', provider: 'claude', method: 'subscription', connected_by_name: 'Ana', for_agents: true };
    check(
      await admin.from('connections').insert([
        { id: first, position: 1, hint: 'primera', ...subscription },
        { id: second, position: 2, hint: 'segunda', ...subscription },
      ]),
    );
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
  });

  it('reads a space’s name, whether it is personal (direccion-files-everything.md) and its preview connectors', async () => {
    const chat = supabaseChatStore(admin);
    expect(await chat.org(orgId)).toEqual({ name: 'Cuentas', kind: 'company', previewConnectors: [], runsBetweenAnswers: false });
    const personal = randomUUID();
    check(await admin.from('organizations').insert({ id: personal, slug: `p${personal.slice(0, 8)}`, name: 'Personal', kind: 'personal', preview_connectors: ['banco'], runs_between_answers: true }));
    try {
      expect(await chat.org(personal)).toEqual({ name: 'Personal', kind: 'personal', previewConnectors: ['banco'], runsBetweenAnswers: true });
    } finally {
      await admin.from('organizations').delete().eq('id', personal);
    }
  });

  it('keeps a run’s web searches in the count without clearing the mark of an account just refused', async () => {
    const chat = supabaseChatStore(admin);
    await chat.recordAiUse(use(first, 'refused'));
    await chat.recordAiUse({ ...use(first, 'ok'), model: 'claude-haiku-5-5', costUsd: 0.13, aside: true });
    expect(await statusOf(first)).toEqual({ status: 'failing', status_reason: 'refused' });
    expect(check(await admin.from('ai_usage').select('model, cost_usd').eq('org_id', orgId).eq('connection_id', first).eq('outcome', 'ok'))).toEqual([{ model: 'claude-haiku-5-5', cost_usd: 0.13 }]);
    check(await admin.from('ai_usage').delete().eq('org_id', orgId));
    await chat.recordAiUse(use(first, 'ok'));
    check(await admin.from('ai_usage').delete().eq('org_id', orgId));
  });

  it('a subscription Anthropic refused is marked failing, tried last, and back in its place an hour later', async () => {
    const chat = supabaseChatStore(admin);
    expect(await chat.aiAccounts(orgId)).toEqual([
      { id: first, provider: 'claude' },
      { id: second, provider: 'claude' },
    ]);

    await chat.recordAiUse(use(first, 'refused'));
    expect(await statusOf(first)).toEqual({ status: 'failing', status_reason: 'refused' });
    expect(await chat.aiAccounts(orgId)).toEqual([
      { id: second, provider: 'claude' },
      { id: first, provider: 'claude', refused: true },
    ]);

    // Refused longer ago than the wait: tried in its place again.
    const longAgo = new Date(Date.now() - REFUSED_RETRY_MS - 60_000).toISOString();
    check(await admin.from('connections').update({ checked_at: longAgo }).eq('id', first));
    expect(await chat.aiAccounts(orgId)).toEqual([
      { id: first, provider: 'claude' },
      { id: second, provider: 'claude' },
    ]);

    // It answered again: working.
    await chat.recordAiUse(use(first, 'ok'));
    expect(await statusOf(first)).toEqual({ status: 'ok', status_reason: null });
  });

  it('with the subscription with the most use left first, as an owner chose, a run and a reply take that one', async () => {
    const chat = supabaseChatStore(admin);
    const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    // The first has a tenth of its week left for a week; the second half of it for a day.
    check(await admin.from('connections').update({ limits: { seven_day: { utilization: 0.9, resets_at: inHours(160), status: 'allowed' } } }).eq('id', first));
    check(await admin.from('connections').update({ limits: { seven_day: { utilization: 0.5, resets_at: inHours(24), status: 'allowed' } } }).eq('id', second));
    expect((await chat.aiAccounts(orgId)).map((a) => a.id)).toEqual([first, second]);

    check(await admin.from('organizations').update({ ai_pick: 'most_left' }).eq('id', orgId));
    expect((await chat.aiAccounts(orgId)).map((a) => a.id)).toEqual([second, first]);

    // A stored week whose reset has passed is a fresh one: the first has all of a week again, with a week to go less a day.
    check(await admin.from('connections').update({ limits: { seven_day: { utilization: 0.9, resets_at: inHours(-24), status: 'allowed' } } }).eq('id', first));
    check(await admin.from('connections').update({ limits: { seven_day: { utilization: 0.99, resets_at: inHours(100), status: 'allowed' } } }).eq('id', second));
    expect((await chat.aiAccounts(orgId)).map((a) => a.id)).toEqual([first, second]);
  });

  it('a key with a monthly credit carries what it spent since it last renewed, and goes before the subscriptions while behind its month', async () => {
    const chat = supabaseChatStore(admin);
    const key = randomUUID();
    const day = 86_400_000;
    // Renewed ten days ago, of a month: about a third of it gone.
    const renewed = new Date(Date.now() - 10 * day);
    check(
      await admin.from('connections').insert({
        id: key,
        org_id: orgId,
        kind: 'ai',
        provider: 'anthropic',
        method: 'api_key',
        hint: 'cred',
        connected_by_name: 'Ana',
        for_agents: true,
        position: 3,
        credit_usd: 200,
        credit_renews_at: renewed.toISOString(),
      }),
    );
    const spend = (costUsd: number, at: Date) => ({ org_id: orgId, connection_id: key, source: 'chat', outcome: 'ok', cost_usd: costUsd, at: at.toISOString() });
    try {
      check(await admin.from('organizations').update({ ai_pick: 'most_left' }).eq('id', orgId));
      // Spent 30 this month, and 150 the month before, which no longer counts.
      check(await admin.from('ai_usage').insert([spend(10, new Date(Date.now() - day)), spend(20, new Date(Date.now() - 2 * day)), spend(150, new Date(renewed.getTime() - day))]));
      const accounts = await chat.aiAccounts(orgId);
      expect(accounts[0]).toEqual({ id: key, provider: 'anthropic', credit: { usd: 200, renewsAt: expect.any(String), usedUsd: 30 } });
      expect(Date.parse((accounts[0] as { credit: { renewsAt: string } }).credit.renewsAt)).toBe(renewed.getTime());
      // Ahead of its month: after the subscriptions.
      check(await admin.from('ai_usage').insert(spend(100, new Date())));
      expect((await chat.aiAccounts(orgId)).map((a) => a.id).at(-1)).toBe(key);
    } finally {
      await admin.from('connections').delete().eq('id', key);
      check(await admin.from('organizations').update({ ai_pick: 'order' }).eq('id', orgId));
    }
  });

  it('a new account starts deactivated and is left out until activated, except for an agent given a model of OpenAI’s', async () => {
    const chat = supabaseChatStore(admin);
    const key = randomUUID();
    check(
      await admin
        .from('connections')
        .insert({ id: key, org_id: orgId, kind: 'ai', provider: 'openai', method: 'api_key', hint: 'test', connected_by_name: 'Ana' }),
    );
    try {
      const left = (await chat.aiAccounts(orgId, 'claude-opus-5-5')).map((a) => a.id);
      expect(left).toHaveLength(2);
      expect(left).not.toContain(key);
      expect(await chat.aiAccounts(orgId, 'gpt-6.2-sol')).toEqual([{ id: key, provider: 'openai' }]);
      check(await admin.from('connections').update({ for_agents: true }).eq('id', key));
      expect((await chat.aiAccounts(orgId)).map((a) => a.id)).toContain(key);
    } finally {
      await admin.from('connections').delete().eq('id', key);
    }
  });

  it('keeps a reply\'s steps with their kind and detail, and their words for app builds from before', async () => {
    const chat = supabaseChatStore(admin);
    const agentId = randomUUID();
    const threadId = randomUUID();
    check(await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Contable', ghost: 'finanzas', department: 'finanzas' }));
    check(await admin.from('threads').insert({ id: threadId, org_id: orgId, agent_id: agentId, title: 'Contable', kind: 'agent' }));
    const agent = { id: agentId, orgId, name: 'Contable', ghost: 'finanzas', department: 'finanzas' } as const;
    const replyId = await chat.startReply({ id: threadId, orgId, agentId, title: 'Contable' }, agent, [{ text: 'Leyendo la conversación', kind: 'conversation' }]);
    const read = async () => check(await admin.from('messages').select('steps, step_items').eq('id', replyId!).single()) as { steps: string[]; step_items: unknown };
    expect(await read()).toEqual({ steps: ['Leyendo la conversación'], step_items: [{ text: 'Leyendo la conversación', kind: 'conversation' }] });

    const mail = { text: 'Buscando en el correo', kind: 'mail', detail: 'facturas de la gestoría' } as const;
    await chat.updateReply(replyId!, { steps: [{ text: 'Leyendo la conversación', kind: 'conversation' }, mail, { text: '4 s', kind: 'took' }], state: 'done' });
    expect(await read()).toEqual({
      steps: ['Leyendo la conversación', 'Buscando en el correo', '4 s'],
      step_items: [{ text: 'Leyendo la conversación', kind: 'conversation' }, mail, { text: '4 s', kind: 'took' }],
    });
  });

  it('a reply someone stopped is seen as stopped, and nothing the engine still writes reaches it', async () => {
    const chat = supabaseChatStore(admin);
    const agentId = randomUUID();
    const threadId = randomUUID();
    check(await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas' }));
    check(await admin.from('threads').insert({ id: threadId, org_id: orgId, agent_id: agentId, title: 'Finanzas', kind: 'agent' }));
    const agent = { id: agentId, orgId, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas' } as const;
    const replyId = await chat.startReply({ id: threadId, orgId, agentId, title: 'Finanzas' }, agent, [{ text: 'Leyendo la conversación', kind: 'conversation' }]);
    expect(replyId).not.toBeNull();
    await chat.updateReply(replyId!, { text: 'Este mes vamos' });
    expect(await chat.replyStopped!(replyId!)).toBe(false);

    // What stop_reply leaves (its own checks are supabase/tests/database/stop_reply.test.sql).
    check(await admin.from('messages').update({ state: 'done', stopped_at: new Date().toISOString(), finished_at: new Date().toISOString() }).eq('id', replyId!));
    expect(await chat.replyStopped!(replyId!)).toBe(true);
    await chat.updateReply(replyId!, { text: 'Este mes vamos bien, y además', steps: [{ text: 'Leyendo la conversación', kind: 'conversation' }, { text: '3 s', kind: 'took' }], state: 'failed' });
    const row = check(await admin.from('messages').select('parts, state, steps').eq('id', replyId!).single()) as { parts: Array<{ text?: string }>; state: string; steps: string[] };
    expect(row).toMatchObject({ state: 'done', steps: ['Leyendo la conversación'] });
    expect(row.parts.map((p) => p.text)).toEqual(['Este mes vamos']);

    // A message that is gone is stopped too: nobody is waiting for it.
    expect(await chat.replyStopped!(randomUUID())).toBe(true);

    // The tick's retry of a paused reply removes it only while it still waits: never a stopped one.
    expect(await chat.dropPausedReply!(replyId!)).toBe(false);
    expect(check(await admin.from('messages').select('id').eq('id', replyId!))).toHaveLength(1);
    const paused = await chat.startReply({ id: threadId, orgId, agentId, title: 'Finanzas' }, agent, [{ text: 'Leyendo la conversación', kind: 'conversation' }]);
    expect(await chat.dropPausedReply!(paused!)).toBe(true);
    expect(check(await admin.from('messages').select('id').eq('id', paused!))).toHaveLength(0);
  });
});
