import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findMailServer, imapFromAutoconfig, type LookupDeps, typedServer } from '../src/mailServers';

// Thunderbird's real answer for web.de (autoconfig.thunderbird.net/v1.1/web.de, 2026-12-01).
const webDe = readFileSync(join(__dirname, 'fixtures/ispdb-web.de.xml'), 'utf8');

/** Lookup deps answering from tables: what each URL serves and each domain's MX. Anything else is a 404. */
function deps(pages: Record<string, string>, mx: Record<string, string[]> = {}): LookupDeps & { asked: string[] } {
  const asked: string[] = [];
  const serve = (async (url: string | URL | Request) => {
    const u = String(url);
    asked.push(u);
    const page = pages[u];
    return page === undefined ? new Response('not found', { status: 404 }) : new Response(page);
  }) as typeof fetch;
  return {
    asked,
    fetch: serve,
    fetchPublic: serve,
    resolveMx: async (d) => {
      const hosts = mx[d];
      if (!hosts) throw Object.assign(new Error('no MX'), { code: 'ENODATA' });
      return hosts.map((exchange, priority) => ({ exchange, priority }));
    },
  };
}

describe('the IMAP server in an autoconfig document', () => {
  it('takes the first one on implicit TLS, with the user for this address', () => {
    expect(imapFromAutoconfig(webDe, 'lena@web.de')).toEqual({ host: 'imap.web.de', port: 993, user: 'lena' });
  });

  it('skips servers that start in clear, and anything that is not a host name', () => {
    const xml = (host: string, socket: string, user = '%EMAILADDRESS%') =>
      `<clientConfig><emailProvider><incomingServer type="imap"><hostname>${host}</hostname><port>993</port><socketType>${socket}</socketType><username>${user}</username></incomingServer></emailProvider></clientConfig>`;
    expect(imapFromAutoconfig(xml('imap.x.es', 'STARTTLS'), 'a@x.es')).toBeNull();
    expect(imapFromAutoconfig(xml('imap.x.es; rm -rf', 'SSL'), 'a@x.es')).toBeNull();
    expect(imapFromAutoconfig(xml('mail.%EMAILDOMAIN%', 'SSL'), 'a@x.es')).toEqual({ host: 'mail.x.es', port: 993, user: 'a@x.es' });
    // A placeholder we don't know falls back to the address.
    expect(imapFromAutoconfig(xml('imap.x.es', 'SSL', '%REALNAME%'), 'a@x.es')?.user).toBe('a@x.es');
  });
});

describe('finding the server from an address', () => {
  it('knows the big providers without asking anyone, and sends Outlook to the Microsoft card', async () => {
    const d = deps({});
    expect(await findMailServer(d, 'jaime@gmail.com')).toEqual({ result: 'found', server: { host: 'imap.gmail.com', port: 993, user: 'jaime@gmail.com', provider: 'gmail' } });
    expect(await findMailServer(d, 'ana@me.com')).toMatchObject({ result: 'found', server: { host: 'imap.mail.me.com', provider: 'icloud' } });
    expect(await findMailServer(d, 'ana@yahoo.es')).toMatchObject({ result: 'found', server: { host: 'imap.mail.yahoo.com', provider: 'yahoo' } });
    expect(await findMailServer(d, 'ana@hotmail.es')).toEqual({ result: 'microsoft' });
    expect(d.asked).toEqual([]);
  });

  it('asks the ISPDB, then the domain itself', async () => {
    expect(await findMailServer(deps({ 'https://autoconfig.thunderbird.net/v1.1/web.de': webDe }), 'lena@web.de')).toMatchObject({
      result: 'found',
      server: { host: 'imap.web.de', provider: 'other' },
    });
    const own = deps({
      'https://autoconfig.tienda.es/mail/config-v1.1.xml':
        '<clientConfig><emailProvider><incomingServer type="imap"><hostname>correo.tienda.es</hostname><port>993</port><socketType>SSL</socketType><username>%EMAILADDRESS%</username></incomingServer></emailProvider></clientConfig>',
    });
    expect(await findMailServer(own, 'pepa@tienda.es')).toMatchObject({ result: 'found', server: { host: 'correo.tienda.es', user: 'pepa@tienda.es' } });
    expect(own.asked).toEqual(['https://autoconfig.thunderbird.net/v1.1/tienda.es', 'https://autoconfig.tienda.es/mail/config-v1.1.xml']);
  });

  it('reads the MX: Google is Workspace, Outlook is Microsoft, Private Email is ours, another host is looked up by its domain', async () => {
    expect(await findMailServer(deps({}, { 'ghostaff.ai': ['aspmx.l.google.com.'] }), 'jaime@ghostaff.ai')).toEqual({
      result: 'found',
      server: { host: 'imap.gmail.com', port: 993, user: 'jaime@ghostaff.ai', provider: 'workspace' },
    });
    expect(await findMailServer(deps({}, { 'empresa.es': ['empresa-es.mail.protection.outlook.com'] }), 'a@empresa.es')).toEqual({ result: 'microsoft' });
    expect(await findMailServer(deps({}, { 'ordago.club': ['mx1.privateemail.com.', 'mx2.privateemail.com.'] }), 'info@ordago.club')).toEqual({
      result: 'found',
      server: { host: 'mail.privateemail.com', port: 993, user: 'info@ordago.club', provider: 'other' },
    });
    const viaWebDe = deps({ 'https://autoconfig.thunderbird.net/v1.1/web.de': webDe }, { 'mio.de': ['mx-ha03.web.de'] });
    expect(await findMailServer(viaWebDe, 'k@mio.de')).toMatchObject({ result: 'found', server: { host: 'imap.web.de' } });
  });

  it('answers unknown when nothing finds it, so the form asks', async () => {
    expect(await findMailServer(deps({}, { 'raro.es': ['mx.raro.es'] }), 'a@raro.es')).toEqual({ result: 'unknown' });
    expect(await findMailServer(deps({}), 'a@sin-mx.es')).toEqual({ result: 'unknown' });
  });
});

describe('a server the person types', () => {
  it('takes a host name and a port, 993 when none', () => {
    expect(typedServer({ host: ' IMAP.Tienda.es ' })).toEqual({ host: 'imap.tienda.es', port: 993 });
    expect(typedServer({ host: 'imap.tienda.es', port: '995', user: 'pepa' })).toEqual({ host: 'imap.tienda.es', port: 995, user: 'pepa' });
    expect(typedServer({ host: 'http://imap.tienda.es' })).toBeNull();
    expect(typedServer({ host: 'imap.tienda.es', port: 70000 })).toBeNull();
    expect(typedServer(null)).toBeNull();
    // localhost only on a laptop's engine, for a test server.
    expect(typedServer({ host: 'localhost', port: 3993 })).toBeNull();
    expect(typedServer({ host: 'localhost', port: 3993 }, true)).toEqual({ host: 'localhost', port: 3993 });
  });
});
