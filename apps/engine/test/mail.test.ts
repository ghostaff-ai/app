import { describe, expect, it } from 'vitest';
import { automaticSigns, gmailQuery, imapQuery, MailboxRefused, midnightIn, refusalWords, refusedFrom, withDefaults } from '../src/mail';

describe('a search on the server', () => {
  it('asks Gmail from midnight in Madrid, in seconds: a date alone is midnight in California there', () => {
    // 1 December 2026 starts at 23:00 UTC on the 30th in Madrid (winter, UTC+1).
    expect(midnightIn('2026-12-01', 'Europe/Madrid').toISOString()).toBe('2026-11-30T23:00:00.000Z');
    expect(midnightIn('2026-07-01', 'Europe/Madrid').toISOString()).toBe('2026-06-30T22:00:00.000Z');
    expect(gmailQuery({ since: '2026-12-01' })).toBe(`after:${Date.parse('2026-11-30T23:00:00Z') / 1000}`);
  });

  it('quotes what the model typed, so it never becomes another operator', () => {
    expect(gmailQuery({ from: 'Luis "x" OR in:trash', subject: 'factura', text: 'pago', unread: true })).toBe(
      'from:"Luis  x  OR in:trash" subject:"factura" is:unread "pago"',
    );
    expect(gmailQuery({ since: 'ayer' })).toBe('');
  });

  it('elsewhere, the same filter as SEARCH keys; nothing at all is the last week', () => {
    expect(imapQuery({ from: 'luis@x.es', since: '2026-12-01', unread: true })).toEqual({ from: 'luis@x.es', since: new Date('2026-12-01T00:00:00Z'), seen: false });
    expect(withDefaults({}, new Date('2026-12-08T10:00:00Z'))).toEqual({ since: '2026-12-01' });
    expect(withDefaults({ unread: true }, new Date('2026-12-08T10:00:00Z'))).toEqual({ unread: true });
    // What is new since a kept uid may be older than a week, after days without a run.
    expect(withDefaults({ afterUid: 7 }, new Date('2026-12-08T10:00:00Z'))).toEqual({ afterUid: 7 });
  });

  it('says which messages are mass or automatic, from their headers', () => {
    expect(automaticSigns('List-Unsubscribe: <https://x.es/baja>\r\nPrecedence: bulk\r\n\r\n')).toEqual(['lista de correo', 'envío automático']);
    expect(automaticSigns('Auto-Submitted: auto-replied\r\n\r\n')).toEqual(['envío automático']);
    expect(automaticSigns('Auto-Submitted: no\r\n\r\n')).toEqual([]);
    expect(automaticSigns('')).toEqual([]);
  });
});

describe('a server that says no', () => {
  const login = (serverResponseCode?: string, responseText = '') => Object.assign(new Error('Command failed'), { authenticationFailed: true, serverResponseCode, responseText });

  it('is a wrong password only when it refuses the credentials', () => {
    expect(refusedFrom(login('AUTHENTICATIONFAILED', 'Invalid credentials')).reason).toBe('auth');
    expect(refusedFrom(login(undefined)).reason).toBe('auth');
    expect(refusedFrom(login('ALERT', 'Application-specific password required')).reason).toBe('auth');
    // The server's own trouble: the mailbox stays as it is.
    expect(refusedFrom(login('UNAVAILABLE', 'Temporary System Error')).reason).toBe('unreachable');
    expect(refusedFrom(login('LIMIT', 'Too many simultaneous connections')).reason).toBe('unreachable');
    expect(refusedFrom(Object.assign(new Error('x'), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' })).reason).toBe('tls');
    expect(refusedFrom(Object.assign(new Error('x'), { code: 'ECONNREFUSED' })).reason).toBe('unreachable');
  });

  it("is told in the provider's words", () => {
    const auth = (said = '') => new MailboxRefused('auth', said);
    expect(refusalWords('gmail', auth(), 'imap.gmail.com')).toMatch(/^Google no acepta la contraseña.*myaccount\.google\.com\/apppasswords/);
    expect(refusalWords('workspace', auth('[ALERT] Web login required'), 'imap.gmail.com')).toMatch(/quien administra el dominio/);
    expect(refusalWords('icloud', auth(), 'imap.mail.me.com')).toMatch(/^Apple no acepta.*account\.apple\.com/);
    expect(refusalWords('yahoo', auth(), 'imap.mail.yahoo.com')).toMatch(/^Yahoo no acepta/);
    expect(refusalWords('other', auth(), 'mail.x.es')).toBe('El servidor no acepta la dirección o la contraseña. Revisa las dos.');
    expect(refusalWords('other', new MailboxRefused('not_public'), '10.0.0.5')).toBe('10.0.0.5 no es un servidor de correo de internet.');
    expect(refusalWords('other', new MailboxRefused('unreachable'), 'mail.x.es')).toMatch(/^No hemos podido conectar con mail\.x\.es/);
  });
});
