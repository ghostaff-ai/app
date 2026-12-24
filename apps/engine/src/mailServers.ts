// Where a mailbox's IMAP server is, from its address alone
// (docs/plans/ongoing/mail-from-direccion.md): our own table for the big
// providers, then what mail clients do. Thunderbird's database of providers
// (ISPDB), the domain's own `autoconfig.<domain>` (through fetchPublic: the
// domain is the person's, so its name may point anywhere), then the domain's
// MX: Google's MX is Google Workspace, Outlook's is Microsoft, a few hosts the
// ISPDB lacks are ours (Private Email, Hostinger, IONOS, Zoho), and any other
// MX host is looked up in the ISPDB by its own domain. What none of them
// finds, the person types.
//
// Only servers on implicit TLS (port 993 or another SSL port) count: the engine
// never sends a password over a connection that starts in clear.

import { resolveMx as dnsResolveMx } from 'node:dns/promises';
import type { MailboxSettings, MailProvider, MailServerLookup } from '@ghostaff/shared';
import { fetchPublic as realFetchPublic } from '@ghostaff/harness';

export interface LookupDeps {
  /** For Thunderbird's ISPDB, a fixed public host. */
  fetch: typeof fetch;
  /** For `autoconfig.<domain>`: public addresses only. */
  fetchPublic: typeof fetch;
  resolveMx: (domain: string) => Promise<{ exchange: string; priority: number }[]>;
}

export const realLookupDeps = (): LookupDeps => ({ fetch, fetchPublic: realFetchPublic, resolveMx: dnsResolveMx });

const ISPDB = 'https://autoconfig.thunderbird.net/v1.1';
/** Each lookup step gives up after this; the form asks for the server rather than wait. */
const STEP_TIMEOUT_MS = 5_000;

const GMAIL = { host: 'imap.gmail.com', port: 993 };

const known: { domains: RegExp; provider: MailProvider | 'microsoft'; host?: string }[] = [
  { domains: /^(gmail|googlemail)\.com$/, provider: 'gmail', host: GMAIL.host },
  { domains: /^(icloud|me|mac)\.com$/, provider: 'icloud', host: 'imap.mail.me.com' },
  { domains: /^(yahoo\.[a-z.]+|ymail\.com|rocketmail\.com)$/, provider: 'yahoo', host: 'imap.mail.yahoo.com' },
  { domains: /^(outlook|hotmail|live|msn|windowslive)\.[a-z.]+$/, provider: 'microsoft' },
];

/**
 * Hosts that many small businesses' domains use and the ISPDB lacks, by the
 * domain of their MX: Namecheap's Private Email (Órdago's info@ordago.club),
 * Hostinger, IONOS and Zoho.
 */
const byMxDomain: { mx: RegExp; host: (m: RegExpExecArray) => string }[] = [
  { mx: /(^|\.)privateemail\.com$/, host: () => 'mail.privateemail.com' },
  { mx: /(^|\.)hostinger\.com$/, host: () => 'imap.hostinger.com' },
  { mx: /(^|\.)ionos\.(es|de|fr|it|com|co\.uk)$/, host: (m) => `imap.ionos.${m[2]}` },
  { mx: /(^|\.)zoho\.(eu|com|in)$/, host: (m) => `imap.zoho.${m[2]}` },
];

/** The provider a server host belongs to, for a domain that is not one of the big ones' own. */
function providerOfHost(host: string): MailProvider | 'microsoft' {
  if (host === GMAIL.host) return 'workspace';
  if (host === 'imap.mail.me.com') return 'icloud';
  if (host === 'imap.mail.yahoo.com') return 'yahoo';
  if (/(^|\.)(office365|outlook)\.com$/.test(host)) return 'microsoft';
  return 'other';
}

const validHost = (h: string) => h.length <= 253 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(h);

/**
 * The first IMAP server on implicit TLS in a Thunderbird autoconfig document
 * (https://wiki.mozilla.org/Thunderbird:Autoconfiguration:ConfigFileFormat),
 * with its user for this address. Null when it has none.
 */
export function imapFromAutoconfig(xml: string, address: string): Omit<MailboxSettings, 'provider'> | null {
  const [local, domain] = address.split('@') as [string, string];
  for (const m of xml.matchAll(/<incomingServer\s+type\s*=\s*["']imap["']\s*>([\s\S]*?)<\/incomingServer>/gi)) {
    const block = m[1] ?? '';
    const field = (name: string) => new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`, 'i').exec(block)?.[1] ?? '';
    if (field('socketType').toUpperCase() !== 'SSL') continue;
    const host = field('hostname').toLowerCase().replace(/%emaildomain%/g, domain);
    const port = Number(field('port'));
    if (!validHost(host) || !Number.isInteger(port) || port < 1 || port > 65535) continue;
    const rawUser = field('username');
    const user = rawUser
      .replace(/%EMAILADDRESS%/g, address)
      .replace(/%EMAILLOCALPART%/g, local)
      .replace(/%EMAILDOMAIN%/g, domain);
    return { host, port, user: user && !user.includes('%') ? user : address };
  }
  return null;
}

async function getText(f: typeof fetch, url: string): Promise<string | null> {
  try {
    const res = await f(url, { signal: AbortSignal.timeout(STEP_TIMEOUT_MS), redirect: 'follow' });
    if (!res.ok) return null;
    const text = await res.text();
    return text.length <= 200_000 ? text : null;
  } catch {
    // Not found, not reachable, not public: the next way to find the server.
    return null;
  }
}

const fromIspdb = async (deps: LookupDeps, domain: string, address: string) => {
  const xml = await getText(deps.fetch, `${ISPDB}/${encodeURIComponent(domain)}`);
  return xml ? imapFromAutoconfig(xml, address) : null;
};

const settings = (found: Omit<MailboxSettings, 'provider'>, provider: MailProvider): MailServerLookup => ({ result: 'found', server: { ...found, provider } });

/** The registrable part of a host, roughly: its last two labels (mx1.privateemail.com → privateemail.com). */
const baseDomain = (host: string) => host.split('.').slice(-2).join('.');

/** Where the IMAP server of `address` is. `address` is already a valid, lowercased address (mailAddress). */
export async function findMailServer(deps: LookupDeps, address: string): Promise<MailServerLookup> {
  const domain = address.split('@')[1] ?? '';
  const big = known.find((k) => k.domains.test(domain));
  if (big) {
    if (big.provider === 'microsoft' || !big.host) return { result: 'microsoft' };
    return settings({ host: big.host, port: 993, user: address }, big.provider);
  }

  const found = (await fromIspdb(deps, domain, address)) ?? (await fromAutoconfig(deps, domain, address));
  if (found) {
    const p = providerOfHost(found.host);
    return p === 'microsoft' ? { result: 'microsoft' } : settings(found, p);
  }

  let mx: { exchange: string; priority: number }[] = [];
  try {
    mx = await deps.resolveMx(domain);
  } catch {
    // No MX (or no such domain): nothing more to find.
  }
  const best = [...mx].sort((a, b) => a.priority - b.priority)[0]?.exchange.toLowerCase().replace(/\.$/, '');
  if (!best) return { result: 'unknown' };
  if (/(^|\.)(google|googlemail)\.com$/.test(best)) return settings({ ...GMAIL, user: address }, 'workspace');
  if (/(^|\.)outlook\.com$/.test(best)) return { result: 'microsoft' };
  if (/(^|\.)icloud\.com$/.test(best)) return settings({ host: 'imap.mail.me.com', port: 993, user: address }, 'icloud');
  if (/(^|\.)yahoodns\.net$/.test(best)) return settings({ host: 'imap.mail.yahoo.com', port: 993, user: address }, 'yahoo');
  for (const k of byMxDomain) {
    const m = k.mx.exec(best);
    if (m) return settings({ host: k.host(m), port: 993, user: address }, 'other');
  }
  const byMx = await fromIspdb(deps, baseDomain(best), address);
  if (byMx) {
    const p = providerOfHost(byMx.host);
    return p === 'microsoft' ? { result: 'microsoft' } : settings(byMx, p);
  }
  return { result: 'unknown' };
}

async function fromAutoconfig(deps: LookupDeps, domain: string, address: string) {
  const xml = await getText(deps.fetchPublic, `https://autoconfig.${domain}/mail/config-v1.1.xml`);
  return xml ? imapFromAutoconfig(xml, address) : null;
}

/** A server the person typed: a host name and a port, or null. A laptop's engine (`local`) also takes localhost, for a test server. */
export function typedServer(raw: unknown, local = false): { host: string; port: number; user?: string } | null {
  const s = raw as { host?: unknown; port?: unknown; user?: unknown } | null;
  if (!s || typeof s !== 'object' || typeof s.host !== 'string') return null;
  const host = s.host.trim().toLowerCase();
  const port = s.port === undefined || s.port === null || s.port === '' ? 993 : Number(s.port);
  if (!(validHost(host) || (local && host === 'localhost')) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  const user = typeof s.user === 'string' && s.user.trim() ? s.user.trim().slice(0, 200) : undefined;
  return { host, port, ...(user ? { user } : {}) };
}

/** The provider of a typed server: the big ones by host, any other `other`. */
export const providerOfTyped = (host: string): MailProvider | 'microsoft' => providerOfHost(host);
