import type { Connection } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import {
  accountErrorMessage,
  accountResultMessage,
  aiAccountAhead,
  aiAccountName,
  aiOrderWithFirst,
  aiUsageLine,
  canRunAgents,
  hasAiAccount,
  claudeSignInMessage,
  connectErrorMessage,
  connectorSections,
  costLabel,
  PROVIDERS,
  resetText,
  tokensLabel,
  toolRows,
  usdLabel,
} from '@/lib/connections';
import { monthName } from '@/lib/format';
import { keyMaker } from '@/lib/keys';

describe('what the connections screen says when the engine refuses', () => {
  it('names the right key prefix for each provider', () => {
    const e = new EngineError('bad_key_format', 400, 'x');
    expect(connectErrorMessage(e, 'anthropic')).toContain('sk-ant-');
    expect(connectErrorMessage(e, 'openai')).toContain('sk-.');
  });

  it('points a missing Google Cloud permission back to the steps', () => {
    expect(connectErrorMessage(new EngineError('no_access', 422, 'x'), 'vertex')).toContain('permiso');
  });

  it('never shows the raw error', () => {
    expect(connectErrorMessage(new Error('sk-ant-secret'), 'anthropic')).toBe('Algo ha fallado. Inténtalo de nuevo.');
  });
});

describe('the Claude subscription card', () => {
  it('warns that Anthropic can cut it off, and what happens then', () => {
    expect(PROVIDERS.claude.title).toBe('Claude · tu suscripción');
    expect(PROVIDERS.claude.warning).toContain('sin aviso');
    expect(PROVIDERS.claude.warning).toContain('siguiente cuenta de IA');
    expect(PROVIDERS.claude.warning).toContain('varias personas');
    // Agents on a subscription use the connected apps too (subscription-tools.md): nothing to warn about.
    expect(PROVIDERS.claude.limit).toBeUndefined();
  });

  it('says in Spanish why a sign-in did not work, never the raw code', () => {
    expect(claudeSignInMessage('bad_code')).toContain('código');
    expect(claudeSignInMessage('timeout')).toContain('demasiado tiempo');
    expect(claudeSignInMessage('expired')).toContain('caducado');
    expect(claudeSignInMessage('not_owner')).toContain('propietario');
    expect(claudeSignInMessage('weird_internal_code')).toBe('Algo ha fallado. Inténtalo de nuevo.');
  });
});

describe('what the connections screen says about an outside account', () => {
  it('says plainly how a sign-in ended', () => {
    expect(accountResultMessage('ok')).toEqual({ text: expect.stringContaining('Conectada'), ok: true });
    expect(accountResultMessage('denied').ok).toBe(false);
    expect(accountResultMessage('missing_scopes').text).toContain('marcar');
    expect(accountResultMessage('whatever').text).toContain('No hemos podido');
  });

  it('never shows the raw error, and says when a connector is not available yet', () => {
    expect(accountErrorMessage(new Error('refresh-token-secret'))).toBe('Algo ha fallado. Inténtalo de nuevo.');
    expect(accountErrorMessage(new EngineError('provider_not_configured', 503, 'x'))).toContain('todavía no está disponible');
  });

  it('says the browser blocked the sign-in window, and how to let it through', () => {
    // What expo-web-browser throws on the web when window.open returns nothing.
    const blocked = Object.assign(new Error('Popup window was blocked by the browser'), { code: 'ERR_WEB_BROWSER_BLOCKED' });
    expect(accountErrorMessage(blocked)).toBe(
      'Tu navegador ha bloqueado la ventana para entrar. Permite las ventanas emergentes de esta web y vuelve a tocar Conectar.',
    );
    expect(accountErrorMessage(Object.assign(new Error('x'), { code: 'ERR_SOMETHING_ELSE' }))).toBe('Algo ha fallado. Inténtalo de nuevo.');
    expect(accountErrorMessage(null)).toBe('Algo ha fallado. Inténtalo de nuevo.');
  });
});

describe('the account cards of Conexiones', () => {
  it('show the connected ones first, then every area of the catalogue, each card once', () => {
    const sections = connectorSections(new Set(['instagram']));
    expect(sections[0]).toMatchObject({ title: 'Conectadas', connectors: [expect.objectContaining({ id: 'instagram' })] });
    expect(sections[1]?.title).toBe('Google');
    const ids = sections.flatMap((s) => s.connectors.map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('hide a preview connector the organisation does not list', () => {
    const ids = (previews?: string[]) => connectorSections(new Set(), '', previews).flatMap((s) => s.connectors.map((c) => c.id));
    expect(ids()).not.toContain('banco');
    expect(ids(['myinvestor'])).toContain('myinvestor');
    expect(ids(['myinvestor'])).not.toContain('banco');
    expect(ids(['banco'])).toContain('banco');
  });

  it('a search ignores accents and case, and finds a card by what it does', () => {
    const ids = (q: string) => connectorSections(new Set(), q).flatMap((s) => s.connectors.map((c) => c.id));
    expect(ids('RESENAS')).toEqual(['googlebusiness']);
    expect(ids('facturas')).toContain('holded');
    expect(ids('nada que exista')).toEqual([]);
  });
});

describe('whether an organisation has an AI account its agents run on', () => {
  const conn = (kind: Connection['kind'], provider: Connection['provider']): Connection => ({
    id: provider,
    orgId: 'o',
    kind,
    provider,
    method: 'api_key',
    hint: '1234',
    settings: {},
    status: 'ok',
    statusReason: null,
    checkedAt: '',
    connectedByName: 'Ana',
    updatedAt: '',
    position: 1,
    label: null,
    limits: {},
    lastUsedAt: null, forAgents: true,
    agentId: null,
  });

  it('counts a Claude subscription, Claude on Google Cloud, or an Anthropic or OpenAI key', () => {
    expect(canRunAgents([conn('ai', 'claude')])).toBe(true);
    expect(canRunAgents([conn('ai', 'anthropic')])).toBe(true);
    expect(canRunAgents([conn('ai', 'vertex')])).toBe(true);
    expect(canRunAgents([conn('ai', 'openai')])).toBe(true);
    expect(canRunAgents([{ ...conn('ai', 'openai'), forAgents: false }])).toBe(false);
    expect(hasAiAccount([{ ...conn('ai', 'openai'), forAgents: false }])).toBe(true);
    expect(hasAiAccount([conn('account', 'google')])).toBe(false);
  });

  it('does not count accounts that are not an AI', () => {
    expect(canRunAgents([])).toBe(false);
    expect(canRunAgents([conn('account', 'google')])).toBe(false);
  });
});

describe('an AI account in the list', () => {
  const base: Connection = {
    id: 'c1',
    orgId: 'o',
    kind: 'ai',
    provider: 'claude',
    method: 'subscription',
    hint: 'abcd',
    settings: {},
    status: 'ok',
    statusReason: null,
    checkedAt: '',
    connectedByName: 'Ana',
    updatedAt: '',
    position: 1,
    label: null,
    limits: {},
    lastUsedAt: null, forAgents: true,
    agentId: null,
  };
  const usage = { uses: 12, failures: 0, tokens: 1_234_000, costUsd: 18.4, lastAt: null, byDay: [], byAgent: [] };

  it('is called by the name an owner gave it, else by its kind', () => {
    expect(aiAccountName(base)).toBe('Claude con tu suscripción');
    expect(aiAccountName({ ...base, label: 'Claude de Jaime' })).toBe('Claude de Jaime');
  });

  it('a subscription shows its weekly and 5-hour limits; at a limit, says so', () => {
    const limits = { sevenDay: { utilization: 0.62, resetsAt: null, status: 'allowed' }, fiveHour: { utilization: 0.2, resetsAt: null, status: 'allowed' } };
    expect(aiUsageLine({ ...base, limits }, usage)).toBe('Semana 62 % · 5 h 20 %');
    expect(aiUsageLine({ ...base, limits: { sevenDay: { utilization: 1, resetsAt: null, status: 'rejected' } } }, usage)).toBe('Semana: límite alcanzado');
  });

  it('a key shows its last 30 days with the estimated cost; a subscription never a cost', () => {
    expect(aiUsageLine({ ...base, provider: 'anthropic', method: 'api_key' }, usage)).toBe('30 días: 12 usos · 1,2 M tokens · ~18 $');
    expect(aiUsageLine(base, usage)).toBe('30 días: 12 usos · 1,2 M tokens');
    expect(aiUsageLine(base, null)).toBe('Sin usar en los últimos 30 días');
    expect(aiUsageLine({ ...base, forAgents: false }, usage)).toBe('Tus agentes no la usan');
  });

  it('a failing account says why before anything else', () => {
    expect(aiUsageLine({ ...base, status: 'failing', statusReason: 'limited' }, usage)).toBe('Ha llegado a su límite');
    expect(aiUsageLine({ ...base, status: 'failing', statusReason: 'refused' }, usage)).toContain('mira si sigue conectada y con saldo');
  });

  it('numbers as a person reads them', () => {
    expect(tokensLabel(850)).toBe('850');
    expect(tokensLabel(12_400)).toBe('12 mil');
    expect(costLabel(0.4)).toBe('~0,40 $');
    expect(costLabel(0.001)).toBe('<0,01 $');
    const now = new Date('2026-11-22T12:00:00Z');
    expect(resetText('2026-11-22T12:40:00Z', now)).toBe('Se renueva en 40 min');
    expect(resetText('2026-11-22T15:00:00Z', now)).toBe('Se renueva en 3 h');
  });

  // Beta, 2026-11-30: a subscription last read on the 28th, its week renewed on Sunday the 29th at 8:00, said «Se
  // renueva ya» and its old percentage, as if it were about to renew.
  it('a limit whose renewal has passed says when it renewed, and its old use is not shown as current', () => {
    const sunday8 = new Date(2026, 10, 29, 8, 0);
    const monday = new Date(2026, 10, 30, 10, 0);
    expect(resetText(sunday8.toISOString(), monday)).toBe('Se renovó el domingo a las 8:00');
    expect(resetText(sunday8.toISOString(), new Date(2026, 10, 29, 9, 30))).toBe('Se renovó hoy a las 8:00');
    const stale = {
      sevenDay: { utilization: 0.62, resetsAt: sunday8.toISOString(), status: 'allowed' },
      fiveHour: { utilization: 1, resetsAt: new Date(2026, 10, 28, 12, 0).toISOString(), status: 'rejected' },
    };
    // Renewed since it was read: what it used then is not shown, and the row falls back to its last 30 days.
    expect(aiUsageLine({ ...base, limits: stale }, usage, monday)).toBe('30 días: 12 usos · 1,2 M tokens');
    expect(aiUsageLine({ ...base, limits: { sevenDay: { ...stale.sevenDay, resetsAt: new Date(2026, 11, 3, 8, 0).toISOString() } } }, usage, monday)).toBe('Semana 62 %');
  });
});

// Jaime (2026-11-23): he added his Claude sign-in and the agents kept using the
// first account. A new account goes last, as a spare; its page says which one
// the agents use before it and offers to put it first.
describe('an AI account that is not first', () => {
  const account = (id: string, position: number, kind: Connection['kind'] = 'ai'): Connection => ({
    id,
    orgId: 'o',
    kind,
    provider: kind === 'ai' ? 'claude' : 'google',
    method: kind === 'ai' ? 'subscription' : 'oauth',
    hint: 'abcd',
    settings: {},
    status: 'ok',
    statusReason: null,
    checkedAt: '',
    connectedByName: 'Ana',
    updatedAt: '',
    position,
    label: `Cuenta ${id}`,
    limits: {},
    lastUsedAt: null, forAgents: true,
    agentId: null,
  } as Connection);
  // As listConnections returns them: outside accounts (position 0) mixed in.
  const items = [account('google', 0, 'account'), account('a', 1), account('b', 2), account('c', 3)];

  it('names the account the agents use before it', () => {
    expect(aiAccountAhead(items, 'b')?.id).toBe('a');
    expect(aiAccountAhead(items, 'c')?.id).toBe('a');
  });

  it('has none ahead when it is first, or not an AI account of the list', () => {
    expect(aiAccountAhead(items, 'a')).toBeNull();
    expect(aiAccountAhead(items, 'google')).toBeNull();
    expect(aiAccountAhead(items, 'gone')).toBeNull();
  });

  it('passes over an account the agents do not use', () => {
    const off = items.map((c) => (c.id === 'a' ? { ...c, forAgents: false } : c));
    expect(aiAccountAhead(off, 'c')?.id).toBe('b');
    expect(aiAccountAhead(off, 'b')).toBeNull();
    expect(aiAccountAhead(off, 'a')).toBeNull();
  });

  it('put first, the others keep their order behind it', () => {
    expect(aiOrderWithFirst(items, 'c')).toEqual(['c', 'a', 'b']);
    expect(aiOrderWithFirst(items, 'a')).toEqual(['a', 'b', 'c']);
  });

  it('follows the owner\'s order, not the order the rows came in', () => {
    const shuffled = [account('c', 3), account('a', 1), account('b', 2)];
    expect(aiAccountAhead(shuffled, 'b')?.id).toBe('a');
    expect(aiOrderWithFirst(shuffled, 'b')).toEqual(['b', 'a', 'c']);
  });
});

describe('the month’s spending on Empresa', () => {
  it('says dollars with two decimals, and a speck as under a cent', () => {
    expect(usdLabel(18.4)).toBe('18,40 $');
    expect(usdLabel(1234.5)).toBe('1234,50 $');
    expect(usdLabel(0)).toBe('0,00 $');
    expect(usdLabel(0.004)).toBe('<0,01 $');
  });

  it('names the month in Spanish', () => {
    expect(monthName('2026-12')).toBe('diciembre');
    expect(monthName('2026-01')).toBe('enero');
  });
});

describe('the tools on Empresa', () => {
  const conn = (p: Partial<Connection>): Connection => ({
    id: 'x',
    orgId: 'o',
    kind: 'account',
    provider: 'google',
    method: 'oauth',
    hint: 'a@b.es',
    settings: {},
    agentId: null,
    status: 'ok',
    statusReason: null,
    checkedAt: '',
    connectedByName: 'Ana',
    updatedAt: '',
    position: 0,
    label: null,
    limits: {},
    lastUsedAt: null, forAgents: true,
    ...p,
  });

  it('are each outside account by itself, by service then account, a failing one marked, without the AI or unknown ones', () => {
    const rows = toolRows([
      conn({ id: '1', provider: 'stripe', status: 'failing', hint: '' }),
      conn({ id: '2', provider: 'google', hint: 'ana@horno.es' }),
      conn({ id: '3', kind: 'ai', provider: 'claude', method: 'subscription' }),
      conn({ id: '4', provider: 'not-in-the-catalogue' }),
    ]);
    expect(rows.map((r) => [r.id, r.title, r.subtitle])).toEqual([
      ['2', 'ana@horno.es', 'Google'],
      ['1', 'Stripe', null],
    ]);
    expect(rows[1]).toMatchObject({ failing: true, href: '/empresa/conexiones/stripe' });
    expect(rows[0]).toMatchObject({ failing: false });
  });

  it('shows a mailbox by its address and its provider, each opening its own page', () => {
    const rows = toolRows([
      conn({ id: 'm1', provider: 'correo', method: 'imap', hint: 'ana@gmail.com', settings: { provider: 'gmail', host: 'imap.gmail.com', port: 993 } }),
      conn({ id: 'm2', provider: 'correo', method: 'imap', hint: 'ana@horno.es', settings: { provider: 'other', host: 'mail.horno.es', port: 993 } }),
      conn({ id: 'm3', provider: 'correo', method: 'imap', hint: 'ana@icloud.com', settings: { provider: 'icloud', host: 'imap.mail.me.com', port: 993 } }),
    ]);
    expect(rows.map((r) => [r.title, r.subtitle, r.logo, r.href])).toEqual([
      ['ana@horno.es', 'Correo', 'correo', '/empresa/conexiones/correo?id=m2'],
      ['ana@gmail.com', 'Gmail', 'mail-gmail', '/empresa/conexiones/correo?id=m1'],
      ['ana@icloud.com', 'iCloud', 'mail-icloud', '/empresa/conexiones/correo?id=m3'],
    ]);
  });
});

describe('the maker of a key stored without one, for its logo', () => {
  it('keeps the maker it was stored with', () => {
    expect(keyMaker('stripe', 'Clave de Holded')).toBe('stripe');
  });

  it('finds a catalogue maker named in its label or its name, as a whole word, accents and case aside', () => {
    expect(keyMaker(null, 'Clave de Stripe')).toBe('stripe');
    expect(keyMaker(null, 'stripe-api-key')).toBe('stripe');
    expect(keyMaker(null, 'MAILCHIMP_KEY')).toBe('mailchimp');
    expect(keyMaker(null, 'API de Notión')).toBe('notion');
  });

  it('prefers the longest name, so Google Search Console is not plain Google', () => {
    expect(keyMaker(null, 'Google Search Console')).toBe('searchconsole');
    expect(keyMaker(null, 'Google Maps')).toBe('google');
  });

  it('is none for a generic key or a word that only contains a maker', () => {
    expect(keyMaker(null, 'Clave')).toBeNull();
    expect(keyMaker(null, 'Contraseña del banco')).toBeNull();
    expect(keyMaker(null, 'stripes')).toBeNull();
    expect(keyMaker(null, 'Contraseña del correo')).toBeNull();
    expect(keyMaker(null, 'MAKE_TARGET', 'close-account')).toBeNull();
  });

  it('looks at the vault name when the label says nothing', () => {
    expect(keyMaker(null, 'Clave de pagos', 'stripe-live')).toBe('stripe');
  });
});
