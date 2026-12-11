import { describe, expect, it } from 'vitest';
import { ACCOUNT_PROVIDERS, accountNeed, accountStatesFrom, CONNECTOR_AREAS, CONNECTORS, accountsWithGrant, grantedByDefault, isLoginPhone, offeredConnectors, type Connector } from '../src/connectors';

describe('the connector catalogue', () => {
  it('ids fit the database check and are unique', () => {
    // supabase/migrations/20261119000000_account_connections.sql: provider ~ '^[a-z][a-z0-9]{1,30}$'
    for (const id of ACCOUNT_PROVIDERS) expect(id).toMatch(/^[a-z][a-z0-9]{1,30}$/);
    expect(new Set(ACCOUNT_PROVIDERS).size).toBe(ACCOUNT_PROVIDERS.length);
  });

  it('every maker\'s server is https, and every card says plainly what agents can do', () => {
    for (const c of CONNECTORS) {
      if (c.kind === 'mcp') expect(new URL(c.url).protocol).toBe('https:');
      expect(c.title.length).toBeGreaterThan(0);
      expect(c.reach).toMatch(/^Tus agentes podrán /);
    }
  });

  it('Google comes first: the order Conexiones shows is the order of priority', () => {
    expect(CONNECTORS[0]?.id).toBe('google');
  });

  it('every area has cards, and the catalogue is in area order', () => {
    for (const area of CONNECTOR_AREAS) expect(CONNECTORS.some((c) => c.area === area)).toBe(true);
    const order = CONNECTORS.map((c) => CONNECTOR_AREAS.indexOf(c.area));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe("a provider's health from its accounts", () => {
  it('works while any of its accounts does: one failing mailbox of two does not stop the agent', () => {
    const states = accountStatesFrom([
      { provider: 'correo', status: 'failing' },
      { provider: 'correo', status: 'ok' },
      { provider: 'google', status: 'failing' },
    ]);
    expect([...states]).toEqual([
      ['correo', 'ok'],
      ['google', 'failing'],
    ]);
    expect(accountNeed('correo', states, null)).toBe('have');
    expect(accountNeed('google', states, null)).toBe('reconnect');
  });
});

describe('the finance connectors', () => {
  it.each(['banco', 'myinvestor', 'traderepublic'])('%s is a preview, explicit-grant card in the bank area', (id) => {
    const c = (CONNECTORS as readonly Connector[]).find((x) => x.id === id);
    expect(c?.area).toBe('Facturas, cobros y banco');
    expect(c?.preview).toBe(true);
    expect(c?.explicitGrant).toBe(true);
  });

  it('banco is PSD2, MyInvestor is read from its mails, Trade Republic is a login', () => {
    const kind = (id: string) => (CONNECTORS as readonly Connector[]).find((x) => x.id === id);
    expect(kind('banco')?.kind).toBe('bank');
    expect(kind('traderepublic')?.kind).toBe('login');
    const m = kind('myinvestor');
    expect(m?.kind === 'mail' && m.sender).toBe('notificaciones@myinvestor.es');
  });

  it('a preview connector is offered only to an organisation that lists it', () => {
    const ids = (previews: string[] | null) => offeredConnectors(previews).map((c) => c.id);
    for (const none of [[], null]) {
      expect(ids(none)).not.toEqual(expect.arrayContaining(['banco']));
      expect(ids(none).some((id) => ['banco', 'myinvestor', 'traderepublic'].includes(id))).toBe(false);
      expect(ids(none)).toEqual(expect.arrayContaining(['google', 'correo']));
    }
    expect(ids(['banco']).filter((id) => ['banco', 'myinvestor', 'traderepublic'].includes(id))).toEqual(['banco']);
    expect(ids(['banco', 'myinvestor', 'traderepublic'])).toHaveLength(CONNECTORS.length);
  });

  it('a broker login phone is E.164 with 8 to 15 digits after the +, one rule for the app and the engine', () => {
    expect(isLoginPhone('+34600112233')).toBe(true);
    expect(isLoginPhone('+12345678')).toBe(true);
    expect(isLoginPhone('+123456789012345')).toBe(true);
    for (const bad of ['+1234567', '+1234567890123456', '+0123456789', '34600112233', '+34 600 11 22 33']) expect(isLoginPhone(bad)).toBe(false);
  });

  it('an explicit-grant connector is never part of «every account»', () => {
    expect(grantedByDefault('banco')).toBe(false);
    expect(grantedByDefault('correo')).toBe(true);
    const states = new Map([['banco', 'ok' as const]]);
    expect(accountNeed('banco', states, null)).toBe('grant');
    expect(accountNeed('banco', states, ['banco'])).toBe('have');
  });

  it('granting an explicit connector to «every account» makes the list explicit, keeping the default ones connected', () => {
    expect(accountsWithGrant(null, ['google', 'banco', 'correo'], 'banco')).toEqual(['google', 'correo', 'banco']);
    expect(accountsWithGrant(null, ['google'], 'correo')).toBeNull();
    expect(accountsWithGrant(['google'], ['google', 'banco'], 'banco')).toEqual(['google', 'banco']);
  });
});
