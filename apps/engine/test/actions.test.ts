import type { ActionPart } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { type ActionRecord, type ActionStore, approveAction, editableOf, previewOf, rejectAction, undoAction } from '../src/actions';
import { createApp } from '../src/app';
import type { Membership } from '../src/connections';
import { type AgentTools, NO_TOOLS } from '../src/tools';
import { fakeSupabase } from './fixtures/fakeSupabase';
import { step } from '../src/tools';

const ORG = '10000000-0000-0000-0000-000000000001';
const ACTION = '50000000-0000-0000-0000-000000000001';

function setup(opts: { state?: 'working' | 'done'; fails?: boolean } = {}) {
  const members: Record<string, Membership> = {
    ana: { role: 'owner', displayName: 'Ana' },
    bea: { role: 'member', displayName: 'Bea' },
  };
  const record: ActionRecord = {
    id: ACTION,
    orgId: ORG,
    threadId: 't',
    messageId: 'm',
    agentId: null,
    tool: 'instagram_publish',
    input: { kind: 'reel', caption: 'Hola' },
    label: 'Publicar en Instagram',
    status: 'pending',
    messageState: opts.state ?? 'done',
    decider: 'owner',
    requestedBy: null,
    undo: null,
    undoneBy: null,
  };
  const cards: Array<Partial<ActionPart>> = [];
  const ran: Array<{ name: string; input: unknown }> = [];
  const claimed: Array<{ input: Record<string, unknown>; drafted: Record<string, unknown> } | undefined> = [];
  const actions: ActionStore = {
    membership: async (o, u) => (o === ORG ? (members[u] ?? null) : null),
    action: async (id) => (id === ACTION ? record : null),
    claim: async (_id, to, _u, _n, edited) => {
      if (record.status !== 'pending') return false;
      record.status = to;
      claimed.push(edited);
      return true;
    },
    settle: async (_id, status, result) => {
      record.status = status;
      cards.push({ status, result });
    },
    updateCard: async (_m, _a, patch) => {
      cards.push(patch);
    },
    keepUndo: async () => {},
    claimUndo: async () => false,
    releaseUndo: async () => {},
  };
  const tools: AgentTools = {
    specs: [],
    accounts: [],
    stepFor: () => step(''),
    writes: () => true,
    actionFor: () => '',
    editableFor: (name) => (name === 'instagram_publish' ? [{ field: 'caption', label: 'Texto', max: 20, multiline: true }] : []),
    run: async (name, input) => {
      ran.push({ name, input });
      return opts.fails ? { content: 'Instagram no deja hacerlo.', isError: true } : { content: '{"published":true,"link":"https://ig/p/1"}', isError: false };
    },
  };
  const app = createApp({
    store: {} as never,
    vault: {} as never,
    checks: {} as never,
    userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
    chat: {} as never,
    accounts: {} as never,
    actions: { actions, toolsFor: async () => tools },
  });
  const press = (user: string, what: 'approve' | 'reject', id = ACTION, body?: unknown) =>
    app.request(`/actions/${id}/${what}`, {
      method: 'POST',
      headers: { Authorization: `Bearer token-${user}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  return { record, cards, ran, claimed, press, deps: { actions, toolsFor: async () => tools } };
}

describe('approving what an agent proposes', () => {
  it('an owner approves: it runs once, from the stored action, and the card says how it went', async () => {
    const { press, ran, cards, record } = setup();
    const res = await press('ana', 'approve');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'done', result: '{"published":true,"link":"https://ig/p/1"}' });
    expect(ran).toEqual([{ name: 'instagram_publish', input: { kind: 'reel', caption: 'Hola' } }]);
    expect(cards[0]).toEqual({ status: 'running', decidedBy: 'Ana' });
    expect(cards.at(-1)).toMatchObject({ status: 'done', decidedBy: 'Ana' });
    expect(record.status).toBe('done');
    expect((await press('ana', 'approve')).status).toBe(409);
    expect(ran).toHaveLength(1);
  });

  it('a member cannot approve, and hears what an outsider hears', async () => {
    const { press, ran } = setup();
    const member = await press('bea', 'approve');
    const outsider = await press('zoe', 'approve');
    expect(member.status).toBe(403);
    expect(await outsider.json()).toEqual(await member.json());
    expect(ran).toHaveLength(0);
  });

  it('a failure is recorded as failed, with the tool\'s words', async () => {
    const { deps, record } = setup({ fails: true });
    expect(await approveAction(deps, 'ana', ACTION)).toEqual({ status: 'failed', result: 'Instagram no deja hacerlo.' });
    expect(record.status).toBe('failed');
  });

  it('rejecting runs nothing; nothing is decided while the agent is still writing', async () => {
    const rejected = setup();
    expect(await rejectAction(rejected.deps, 'ana', ACTION)).toEqual({ status: 'rejected' });
    expect(rejected.ran).toHaveLength(0);
    expect((await rejected.press('ana', 'approve')).status).toBe(409);

    const writing = setup({ state: 'working' });
    expect((await writing.press('ana', 'approve')).status).toBe(409);
    expect((await writing.press('ana', 'approve', 'not-a-uuid')).status).toBe(400);
  });

  it('«Editar»: an owner changes the text before approving; it runs edited, the draft is kept, the card says so', async () => {
    const { press, ran, cards, claimed } = setup();
    const res = await press('ana', 'approve', ACTION, { edits: { caption: 'Hola a todos' } });
    expect(res.status).toBe(200);
    expect(ran).toEqual([{ name: 'instagram_publish', input: { kind: 'reel', caption: 'Hola a todos' } }]);
    expect(claimed).toEqual([{ input: { kind: 'reel', caption: 'Hola a todos' }, drafted: { kind: 'reel', caption: 'Hola' } }]);
    expect(cards[0]).toEqual({
      status: 'running',
      decidedBy: 'Ana',
      edited: true,
      preview: 'kind: reel\ncaption: Hola a todos',
      editable: [{ field: 'caption', label: 'Texto', max: 20, multiline: true, value: 'Hola a todos' }],
    });
  });

  it('edits that change nothing approve it as drafted', async () => {
    const { press, claimed, cards } = setup();
    expect((await press('ana', 'approve', ACTION, { edits: { caption: 'Hola' } })).status).toBe(200);
    expect(claimed).toEqual([undefined]);
    expect(cards[0]).toEqual({ status: 'running', decidedBy: 'Ana' });
  });

  it('refuses edits to a field the tool does not let change, an empty or too long text, or edits that are not texts; nothing runs', async () => {
    const t = setup();
    for (const edits of [{ kind: 'image' }, { caption: '   ' }, { caption: 'x'.repeat(21) }, { caption: 3 }, ['caption']]) {
      expect((await t.press('ana', 'approve', ACTION, { edits })).status).toBe(400);
    }
    expect(t.ran).toHaveLength(0);
    expect(t.record.status).toBe('pending');
  });

  it('a card offers the editable fields the input has as text, within their limit', () => {
    const specs = [
      { field: 'subject', label: 'Asunto', max: 300 },
      { field: 'text', label: 'Texto', max: 10, multiline: true },
    ];
    expect(editableOf(specs, { subject: 'Hola', text: 'Muy largo de verdad' })).toEqual([{ field: 'subject', label: 'Asunto', max: 300, value: 'Hola' }]);
    expect(editableOf(specs, { replyTo: 'x', text: 'Breve' })).toEqual([{ field: 'text', label: 'Texto', max: 10, multiline: true, value: 'Breve' }]);
  });

  it('the card shows the input field by field, long values cut', () => {
    expect(previewOf({ caption: 'Hola', media: ['https://a/1.jpg'] })).toEqual({ preview: 'caption: Hola\nmedia: ["https://a/1.jpg"]' });
    const cut = previewOf({ para: 'ana', text: 'x'.repeat(500) });
    expect(cut.preview.length).toBeLessThan(430);
    expect(cut.full).toBe(`para: ana\ntext: ${'x'.repeat(500)}`);
  });

  it('many short values that together are cut keep their whole text too, and no cut leaves half an emoji', () => {
    const many = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}`, 'y'.repeat(300)]));
    expect(previewOf(many).preview).toHaveLength(2001);
    expect(previewOf(many).full).toContain(`f9: ${'y'.repeat(300)}`);
    expect(previewOf({ t: `${'z'.repeat(399)}👻 y más` }).preview).toBe(`t: ${'z'.repeat(399)}…`);
  });
});

describe('approving a settings change (agent-settings.md)', () => {
  const INVITATION = '60000000-0000-0000-0000-000000000001';
  function store(record: ActionRecord): ActionStore {
    return {
      membership: async (_o, u) => (u === 'ana' ? { role: 'owner', displayName: 'Ana' } : null),
      action: async () => record,
      claim: async (_id, to) => {
        record.status = to;
        return true;
      },
      settle: async (_id, status) => {
        record.status = status;
      },
      updateCard: async () => {},
      keepUndo: async () => {},
      claimUndo: async () => false,
      releaseUndo: async () => {},
    };
  }
  const record = (): ActionRecord => ({
    id: ACTION,
    orgId: ORG,
    threadId: 't',
    messageId: 'm',
    agentId: '20000000-0000-0000-0000-000000000001',
    tool: 'settings_revoke_invitation',
    input: { invitation_id: INVITATION },
    label: 'Retirar la invitación de luis@panaderia.es',
    status: 'pending',
    messageState: 'done',
    decider: 'owner',
    requestedBy: null,
    undo: null,
    undoneBy: null,
  });

  it("runs as the owner who approved, through the app's own function", async () => {
    const db = fakeSupabase({ invitations: [{ id: INVITATION, email: 'luis@panaderia.es', role: 'member', invited_by_name: 'Ana', created_at: '' }] });
    const tokens: string[] = [];
    const out = await approveAction(
      {
        actions: store(record()),
        toolsFor: async () => {
          throw new Error('a setting never goes through the connected accounts');
        },
        asPerson: (t) => {
          tokens.push(t);
          return db.client;
        },
      },
      'ana',
      ACTION,
      'jwt-of-ana',
    );
    expect(out).toEqual({ status: 'done', result: 'Invitación de luis@panaderia.es retirada.' });
    expect(tokens).toEqual(['jwt-of-ana']);
    expect(db.rpcs).toEqual([{ name: 'revoke_invitation', args: { invitation_id: INVITATION } }]);
  });

  it("is refused without the owner's session, and stays pending", async () => {
    const r = record();
    await expect(approveAction({ actions: store(r), toolsFor: async () => NO_TOOLS }, 'ana', ACTION)).rejects.toMatchObject({ status: 503 });
    expect(r.status).toBe('pending');
  });
});

describe('«Deshacer» on a done settings change (agent-settings.md)', () => {
  const PROPOSER = '20000000-0000-0000-0000-000000000001';
  function world(opts: { pick?: string; refuseSecond?: boolean } = {}) {
    const org = { name: 'Acme', kind: 'company', logo_path: null, ai_pick: opts.pick ?? 'order' };
    const db = fakeSupabase({ organizations: [org] });
    const recorded = db.client.rpc.bind(db.client);
    let calls = 0;
    (db.client as { rpc: unknown }).rpc = (name: string, args: { pick: string }) => {
      if (name === 'set_ai_pick') {
        calls += 1;
        if (opts.refuseSecond && calls > 1) return Promise.resolve({ data: null, error: { code: '42501' } });
        org.ai_pick = args.pick;
      }
      return recorded(name, args);
    };
    const record: ActionRecord = {
      id: ACTION,
      orgId: ORG,
      threadId: 't',
      messageId: 'm',
      agentId: PROPOSER,
      tool: 'settings_ai_pick',
      input: { pick: 'most_left' },
      label: 'Cambiar qué cuenta de IA usan primero',
      status: 'pending',
      messageState: 'done',
      decider: 'owner',
      requestedBy: null,
      undo: null,
      undoneBy: null,
    };
    const members: Record<string, Membership> = {
      ana: { role: 'owner', displayName: 'Ana' },
      eva: { role: 'owner', displayName: 'Eva' },
      bea: { role: 'member', displayName: 'Bea' },
    };
    const cards: Array<Partial<ActionPart>> = [];
    const tokens: string[] = [];
    const actions: ActionStore = {
      membership: async (o, u) => (o === ORG ? (members[u] ?? null) : null),
      action: async (id) => (id === ACTION ? { ...record } : null),
      claim: async (_id, to) => {
        if (record.status !== 'pending') return false;
        record.status = to;
        return true;
      },
      settle: async (_id, status) => {
        record.status = status;
      },
      updateCard: async (_m, _a, patch) => {
        cards.push(patch);
      },
      keepUndo: async (_id, undo) => {
        record.undo = undo;
      },
      claimUndo: async (_id, _u, name) => {
        if (record.status !== 'done' || !record.undo || record.undoneBy !== null) return false;
        record.undoneBy = name;
        return true;
      },
      releaseUndo: async () => {
        record.undoneBy = null;
      },
    };
    const deps = {
      actions,
      toolsFor: async (): Promise<AgentTools> => {
        throw new Error('a setting never goes through the connected accounts');
      },
      asPerson: (t: string) => {
        tokens.push(t);
        return db.client;
      },
    };
    const app = createApp({
      store: {} as never,
      vault: {} as never,
      checks: {} as never,
      userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
      chat: {} as never,
      accounts: {} as never,
      actions: deps,
    });
    const undo = (user: string) => app.request(`/actions/${ACTION}/undo`, { method: 'POST', headers: { Authorization: `Bearer token-${user}` } });
    return { org, db, record, cards, tokens, deps, undo };
  }

  it('approving keeps what was there and what it left; the card offers «Deshacer»', async () => {
    const w = world();
    expect(await approveAction(w.deps, 'ana', ACTION, 'jwt-ana')).toMatchObject({ status: 'done' });
    expect(w.record.undo).toEqual({ input: { pick: 'order' }, after: { pick: 'most_left' } });
    expect(w.cards.at(-1)).toMatchObject({ status: 'done', decidedBy: 'Ana', undoable: true });
  });

  it('an owner puts it back, as themselves, through the same function; once', async () => {
    const w = world();
    await approveAction(w.deps, 'ana', ACTION, 'jwt-ana');
    const res = await w.undo('eva');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'undone', result: 'Guardado: en el orden de la lista.' });
    expect(w.org.ai_pick).toBe('order');
    expect(w.db.rpcs.map((r) => r.args)).toEqual([
      { target_org: ORG, pick: 'most_left' },
      { target_org: ORG, pick: 'order' },
    ]);
    expect(w.tokens.at(-1)).toBe('token-eva');
    expect(w.record.undoneBy).toBe('Eva');
    expect(w.cards.at(-1)).toEqual({ undoneBy: 'Eva' });
    const again = await w.undo('ana');
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: 'already_undone' });
    expect(w.db.rpcs).toHaveLength(2);
  });

  it('is refused once someone has changed it since, and changes nothing', async () => {
    const w = world();
    await approveAction(w.deps, 'ana', ACTION, 'jwt-ana');
    w.org.ai_pick = 'order';
    await expect(undoAction(w.deps, 'ana', ACTION, 'jwt-ana')).rejects.toMatchObject({ status: 409, code: 'changed_since' });
    expect(w.db.rpcs).toHaveLength(1);
    expect(w.record.undoneBy).toBeNull();
  });

  it('a change back the database refuses is reported, and can be tried again', async () => {
    const w = world({ refuseSecond: true });
    await approveAction(w.deps, 'ana', ACTION, 'jwt-ana');
    expect(await undoAction(w.deps, 'ana', ACTION, 'jwt-ana')).toEqual({
      status: 'failed',
      result: 'Solo quien es propietario de la empresa puede hacer este cambio.',
    });
    expect(w.record.undoneBy).toBeNull();
    expect(w.cards.some((c) => 'undoneBy' in c)).toBe(false);
  });

  it('only whoever decides such a change may undo it; a member hears what an outsider hears', async () => {
    const w = world();
    await approveAction(w.deps, 'ana', ACTION, 'jwt-ana');
    const member = await w.undo('bea');
    const outsider = await w.undo('zoe');
    expect(member.status).toBe(403);
    expect(await outsider.json()).toEqual(await member.json());
    expect(w.org.ai_pick).toBe('most_left');
  });

  it('nothing to undo: still pending, a change that changed nothing, or no session', async () => {
    const pending = world();
    await expect(undoAction(pending.deps, 'ana', ACTION, 'jwt-ana')).rejects.toMatchObject({ status: 409, code: 'not_undoable' });

    const same = world({ pick: 'most_left' });
    await approveAction(same.deps, 'ana', ACTION, 'jwt-ana');
    expect(same.record.undo).toBeNull();
    expect(same.cards.at(-1)).not.toHaveProperty('undoable');
    await expect(undoAction(same.deps, 'ana', ACTION, 'jwt-ana')).rejects.toMatchObject({ status: 409, code: 'not_undoable' });

    const w = world();
    await approveAction(w.deps, 'ana', ACTION, 'jwt-ana');
    await expect(undoAction(w.deps, 'ana', ACTION)).rejects.toMatchObject({ status: 503 });
    await expect(undoAction(w.deps, 'ana', 'not-a-uuid', 'jwt-ana')).rejects.toMatchObject({ status: 400 });
  });
});

describe('approving a write through a guided access', () => {
  const FINANZAS = '20000000-0000-0000-0000-000000000001';
  const record = (agentId: string | null): ActionRecord => ({
    id: ACTION,
    orgId: ORG,
    threadId: 't',
    messageId: 'm',
    agentId,
    tool: 'xwordpress_request',
    input: { method: 'POST', path: '/wp/v2/posts', body: { title: 'Pan' } },
    label: 'WordPress: POST /wp/v2/posts',
    status: 'pending',
    messageState: 'done',
    decider: 'owner',
    requestedBy: null,
    undo: null,
    undoneBy: null,
  });
  const store = (r: ActionRecord): ActionStore => ({
    membership: async () => ({ role: 'owner', displayName: 'Ana' }),
    action: async () => r,
    claim: async (_id, to) => {
      r.status = to;
      return true;
    },
    settle: async (_id, status) => {
      r.status = status;
    },
    updateCard: async () => {},
    keepUndo: async () => {},
    claimUndo: async () => false,
    releaseUndo: async () => {},
  });
  const guidedOf = (asked: string[]) => async (orgId: string, agentId: string): Promise<AgentTools> => {
    asked.push(`${orgId}/${agentId}`);
    return {
      ...NO_TOOLS,
      specs: [{ name: 'xwordpress_request', description: '', input_schema: { type: 'object', properties: {} } }],
      run: async (name) => (name === 'xwordpress_request' ? { content: 'HTTP 201', isError: false } : NO_TOOLS.run(name, {})),
    };
  };

  it('runs with the tools of the agent that proposed it', async () => {
    const asked: string[] = [];
    const out = await approveAction({ actions: store(record(FINANZAS)), toolsFor: async () => NO_TOOLS, guidedToolsFor: guidedOf(asked) }, 'ana', ACTION);
    expect(out).toEqual({ status: 'done', result: 'HTTP 201' });
    expect(asked).toEqual([`${ORG}/${FINANZAS}`]);
  });

  it('a draft an agent proposed is left with the mailboxes’ tools', async () => {
    const r = { ...record(null), tool: 'correo_borrador', input: { to: ['luis@example.test'], subject: 'Hola', text: 'Qué tal' }, label: 'Dejar un borrador' };
    const mail = async (): Promise<AgentTools> => ({
      ...NO_TOOLS,
      specs: [{ name: 'correo_borrador', description: '', input_schema: { type: 'object', properties: {} } }],
      run: async (name, input) => (name === 'correo_borrador' ? { content: `Borrador para ${(input as { to: string[] }).to[0]}`, isError: false } : NO_TOOLS.run(name, {})),
    });
    const out = await approveAction({ actions: store(r), toolsFor: async () => NO_TOOLS, mailToolsFor: mail }, 'ana', ACTION);
    expect(out).toEqual({ status: 'done', result: 'Borrador para luis@example.test' });
  });

  it('runs with the finance tools too, the same seam as the chat', async () => {
    const r = { ...record(null), tool: 'banco_cuentas', input: {}, label: 'Leer' };
    const finance = async (): Promise<AgentTools> => ({
      ...NO_TOOLS,
      specs: [{ name: 'banco_cuentas', description: '', input_schema: { type: 'object', properties: {} } }],
      run: async (name) => (name === 'banco_cuentas' ? { content: 'CaixaBank: 10,00 EUR', isError: false } : NO_TOOLS.run(name, {})),
    });
    const out = await approveAction({ actions: store(r), toolsFor: async () => NO_TOOLS, financeToolsFor: finance }, 'ana', ACTION);
    expect(out).toEqual({ status: 'done', result: 'CaixaBank: 10,00 EUR' });
  });

  it('the finance tools failing never fail an approval', async () => {
    const r = { ...record(null), tool: 'correo_borrador', input: { to: ['luis@example.test'], subject: 'Hola', text: 'Qué tal' }, label: 'Dejar un borrador' };
    const mail = async (): Promise<AgentTools> => ({
      ...NO_TOOLS,
      specs: [{ name: 'correo_borrador', description: '', input_schema: { type: 'object', properties: {} } }],
      run: async () => ({ content: 'Borrador guardado', isError: false }),
    });
    const finance = async (): Promise<AgentTools> => {
      throw new Error('database down');
    };
    const out = await approveAction({ actions: store(r), toolsFor: async () => NO_TOOLS, mailToolsFor: mail, financeToolsFor: finance }, 'ana', ACTION);
    expect(out).toEqual({ status: 'done', result: 'Borrador guardado' });
  });

  it('an action with no agent gets no guided tools', async () => {
    const asked: string[] = [];
    const out = await approveAction({ actions: store(record(null)), toolsFor: async () => NO_TOOLS, guidedToolsFor: guidedOf(asked) }, 'ana', ACTION);
    expect(out.status).toBe('failed');
    expect(asked).toEqual([]);
  });
});
