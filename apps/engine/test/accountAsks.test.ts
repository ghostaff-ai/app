// Asking for an account (accountAsks.ts) on its own: which connectors the tool offers an organisation, and the card a
// bank ask becomes. Through a reply: chat.test.ts.

import type { AccountAskPart } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { type AskStore, askToolSpec, proposeAsk } from '../src/accountAsks';

const ORG = '10000000-0000-0000-0000-000000000001';

function store(states: Record<string, 'ok' | 'failing'>, previews: string[]) {
  const proposed: Array<Parameters<AskStore['propose']>[0]> = [];
  const s: AskStore = {
    accountStates: async () => new Map(Object.entries(states)),
    previewConnectors: async () => previews,
    propose: async (a) => (proposed.push(a), 'ask-1'),
    ask: async () => null,
    claim: async () => false,
    reopen: async () => {},
    updateCard: async () => {},
    memberName: async () => null,
  };
  return { s, proposed };
}

const at = (agentAccounts: string[] | null) => ({ orgId: ORG, threadId: 't', messageId: 'm', agentId: 'a', agentAccounts, userId: 'ana' });
const ask = (st: AskStore, connector: string, agentAccounts: string[] | null = null, already: AccountAskPart[] = []) =>
  proposeAsk(st, at(agentAccounts), { connector, why: 'Para ver tus movimientos' }, already);

describe('the ask tool for an organisation', () => {
  it('lists preview connectors only when the organisation is on their allow-list', () => {
    expect(askToolSpec([]).description).not.toMatch(/^(banco|myinvestor|traderepublic):/m);
    expect(askToolSpec([]).description).toMatch(/^google: Google$/m);
    expect(askToolSpec(['traderepublic']).description).toMatch(/^traderepublic: Trade Republic$/m);
    expect(askToolSpec(['traderepublic']).description).not.toMatch(/^banco:/m);
  });

  it('a preview connector outside the allow-list is asked for as an app we cannot connect yet', async () => {
    const { s, proposed } = store({}, []);
    const out = await ask(s, 'traderepublic');
    expect(out.part).toMatchObject({ need: 'unsupported', name: 'traderepublic' });
    expect(out.part).not.toHaveProperty('connector');
    expect(proposed[0]?.connector).toBeNull();
  });
});

describe('asking for a bank', () => {
  it('with one bank working and given, the card connects another bank or renews one, never «ya tienes»', async () => {
    const { s } = store({ banco: 'ok' }, ['banco']);
    const out = await ask(s, 'banco', ['banco']);
    expect(out.part).toEqual({ type: 'account_ask', askId: 'ask-1', name: 'Banco', why: 'Para ver tus movimientos', need: 'connect', status: 'open', connector: 'banco', another: true });
    expect(out.outcome).toMatchObject({ isError: false, content: expect.stringContaining('conecta otro banco o renueva el que ha caducado') });
  });

  it('a bank not yet given is still a grant, without `another`', async () => {
    const { s } = store({ banco: 'ok' }, ['banco']);
    const out = await ask(s, 'banco', null);
    expect(out.part).toMatchObject({ need: 'grant', connector: 'banco' });
    expect(out.part).not.toHaveProperty('another');
  });

  it('Trade Republic already there is still «ya tienes»: one account, nothing to add', async () => {
    const { s } = store({ traderepublic: 'ok' }, ['traderepublic']);
    expect((await ask(s, 'traderepublic', ['traderepublic'])).outcome).toMatchObject({ isError: true, content: expect.stringContaining('Ya tienes Trade Republic') });
  });
});
