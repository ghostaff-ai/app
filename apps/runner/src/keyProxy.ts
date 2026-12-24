// The agent's keys for makers Ghostaff knows, kept out of the agent's reach (docs/plans/ongoing/keys-stay-out-of-runs.md),
// as claudeProxy.ts does with the AI's. The run's variable holds a stand-in, and this process (root) is the run's
// HTTPS proxy: a connection to a maker's own API ends here, with a certificate made for this run, and the stand-in is
// changed for the key only where that maker reads its key, never in content. Any other connection is passed on
// unread. What the maker answers is cleaned: the key, and any other key in it (Meta gives a page's token), goes back as a
// stand-in that works the same way.
//
// Where a key may go is written here, never said by the agent. Without this proxy there is no key: it throws, and the
// run ends saying so.

import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createTlsServer, request as httpsRequest, type RequestOptions } from 'node:https';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { output } from './exec';
import type { SecretVar } from './lib';

/** The makers whose keys never enter a run. The same names as the engine's keyCheck.ts. */
export type KeyMaker = 'elevenlabs' | 'meta';

interface Maker {
  hosts: string[];
  /** The headers it reads its key from: the whole value, or what follows `Bearer` or `OAuth`. */
  headers: { name: string; scheme?: RegExp }[];
  /** The query's and a form's field it reads its key from. With one, a call that carries the key has no other kind of body. */
  field?: string;
  /** Whether a call may carry the key, by its path's segments: only what agents use a maker for, never its account's keys or people. */
  allows(segments: string[]): boolean;
  /** Any key of this maker's, as it writes them. */
  anyKey: RegExp;
}

const ELEVENLABS_USES = new Set([
  'audio-isolation', 'dubbing', 'forced-alignment', 'history', 'models', 'music', 'pronunciation-dictionaries', 'shared-voices',
  'sound-generation', 'speech-to-speech', 'speech-to-text', 'text-to-dialogue', 'text-to-speech', 'text-to-voice', 'usage', 'voices',
]);
/** What hangs from a page, an account, a piece or a campaign in the Graph API: content, its figures and its ads. */
const META_USES = new Set([
  'ads', 'adcreatives', 'adimages', 'adsets', 'advideos', 'campaigns', 'children', 'comments', 'content_publishing_limit', 'feed', 'insights',
  'leadgen_forms', 'media', 'media_publish', 'mentions', 'photos', 'posts', 'published_posts', 'recent_media', 'replies', 'stories', 'tags',
  'thumbnails', 'top_media', 'video_insights', 'video_reels', 'videos',
]);
const isVersion = (s: string | undefined) => /^v\d+(\.\d+)?$/i.test(s ?? '');
const isMetaId = (s: string | undefined) => /^(?:me|(?:act_)?\d+(?:_\d+)*)$/.test(s ?? '');

export const MAKERS: Record<KeyMaker, Maker> = {
  elevenlabs: {
    hosts: ['api.elevenlabs.io', 'api.us.elevenlabs.io', 'api.eu.residency.elevenlabs.io', 'api.in.residency.elevenlabs.io', 'api.sg.residency.elevenlabs.io'],
    headers: [{ name: 'xi-api-key' }],
    allows: ([version, use, what]) => isVersion(version) && (ELEVENLABS_USES.has(use ?? '') || (use === 'user' && what === 'subscription')),
    anyKey: /sk_[A-Fa-f0-9]{40,}/g,
  },
  meta: {
    hosts: ['graph.facebook.com'],
    headers: [{ name: 'authorization', scheme: /^(?:Bearer|OAuth) +/i }],
    field: 'access_token',
    allows: (segments) => {
      const [id, ...uses] = isVersion(segments[0]) ? segments.slice(1) : segments;
      // Finding a hashtag has no id before it.
      if (id === 'ig_hashtag_search') return uses.length === 0;
      return isMetaId(id) && uses.every((u) => META_USES.has(u));
    },
    anyKey: /EAA[A-Za-z0-9]{60,}/g,
  },
};

export const isKeyMaker = (m: unknown): m is KeyMaker => typeof m === 'string' && Object.hasOwn(MAKERS, m);

/** Whose key this is by how it is written, for one that came without its maker. */
const makerByShape = (value: string) => (Object.keys(MAKERS) as KeyMaker[]).find((m) => value.trim().replace(MAKERS[m].anyKey, '') === '');

/** Headers of one hop, and the ones that would have the answer come in pieces or packed, where a key could go unseen. */
const DROPPED = new Set([
  'connection', 'keep-alive', 'proxy-connection', 'proxy-authorization', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'host', 'content-length',
  'accept-encoding', 'range', 'if-range',
]);
const ANSWER_DROPPED = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'trailer', 'content-length', 'content-encoding']);
const MAX_FORM_BYTES = 10 * 1024 * 1024;
const MAX_ANSWER_BYTES = 64 * 1024 * 1024;

/** The run's keys, each with its stand-in, and those the makers answered with. */
class Keys {
  private readonly byStandIn = new Map<string, { maker: KeyMaker; value: string }>();
  constructor(private readonly onSecret: (value: string) => void) {}

  standInFor(maker: KeyMaker, value: string): string {
    for (const [standIn, k] of this.byStandIn) if (k.maker === maker && k.value === value) return standIn;
    const standIn = `ghostaff-${maker}-${randomBytes(24).toString('hex')}`;
    this.byStandIn.set(standIn, { maker, value });
    return standIn;
  }

  real(maker: KeyMaker, standIn: string): string | null {
    const k = this.byStandIn.get(standIn);
    return k?.maker === maker ? k.value : null;
  }

  /** `text` with every key in it, known or only shaped like one of the maker's, as its stand-in. */
  clean(maker: KeyMaker, text: string): string {
    let out = text;
    const known = [...this.byStandIn].sort(([, a], [, b]) => b.value.length - a.value.length);
    for (const [standIn, { value }] of known)
      for (const written of new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)])) out = out.split(written).join(standIn);
    return out.replace(MAKERS[maker].anyKey, (key) => {
      this.onSecret(key);
      return this.standInFor(maker, key);
    });
  }
}

/** `a=1&b=2` with the stand-in in `field`, and nowhere else, changed for the key; and the names of its fields. */
function swapFields(keys: Keys, maker: KeyMaker, query: string): { text: string; names: string[]; swapped: boolean } {
  const decode = (s: string) => {
    try {
      return decodeURIComponent(s.replace(/\+/g, ' '));
    } catch {
      return s;
    }
  };
  let swapped = false;
  const names: string[] = [];
  const text = query
    .split('&')
    .map((pair) => {
      const at = pair.indexOf('=');
      const name = decode(at < 0 ? pair : pair.slice(0, at));
      names.push(name);
      const real = at >= 0 && name === MAKERS[maker].field ? keys.real(maker, decode(pair.slice(at + 1))) : null;
      if (real === null) return pair;
      swapped = true;
      return `${pair.slice(0, at)}=${encodeURIComponent(real)}`;
    })
    .join('&');
  return { text, names, swapped };
}

function swapHeaders(keys: Keys, maker: KeyMaker, given: IncomingHttpHeaders): { headers: Record<string, string | string[]>; swapped: boolean } {
  const headers: Record<string, string | string[]> = {};
  let swapped = false;
  for (const [name, value] of Object.entries(given)) {
    if (value === undefined || DROPPED.has(name)) continue;
    headers[name] = value;
    const place = MAKERS[maker].headers.find((h) => h.name === name);
    if (!place || typeof value !== 'string') continue;
    const scheme = place.scheme ? (place.scheme.exec(value)?.[0] ?? null) : '';
    const real = scheme === null ? null : keys.real(maker, value.slice(scheme.length).trim());
    if (real === null) continue;
    headers[name] = scheme + real;
    swapped = true;
  }
  return { headers, swapped };
}

/** The path's segments, or null for one that could be read as another path further on. */
function segmentsOf(path: string): string[] | null {
  if (!path.startsWith('/') || /[%\\;]|\/\/|\/\.{1,2}(?:\/|$)/.test(path)) return null;
  return path.split('/').filter(Boolean);
}

async function readAll(stream: IncomingMessage, max: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Bytes to text and back, one character per byte, so cleaning an answer never changes the rest of it. */
const cleanBytes = (keys: Keys, maker: KeyMaker, bytes: Buffer) => Buffer.from(keys.clean(maker, bytes.toString('latin1')), 'latin1');

/** How a request reaches the maker; a test sends it elsewhere. */
export type Upstream = (host: string) => RequestOptions;

async function forward(keys: Keys, maker: KeyMaker, host: string, req: IncomingMessage, res: ServerResponse, upstream: Upstream): Promise<void> {
  const refuse = (status: number, message: string) => void res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: `Ghostaff: ${message}` } }));
  const url = req.url ?? '/';
  const at = url.indexOf('?');
  const path = at < 0 ? url : url.slice(0, at);
  const query = at < 0 ? null : swapFields(keys, maker, url.slice(at + 1));
  const { headers, swapped: inHeader } = swapHeaders(keys, maker, req.headers);
  const isForm = !!MAKERS[maker].field && /^application\/x-www-form-urlencoded *(?:;|$)/i.test(req.headers['content-type'] ?? '');
  let form: { text: string; names: string[]; swapped: boolean } | null = null;
  if (isForm) {
    const body = await readAll(req, MAX_FORM_BYTES);
    if (!body) return refuse(413, 'the form is too big');
    form = swapFields(keys, maker, body.toString('latin1'));
  }
  if (inHeader || query?.swapped || form?.swapped) {
    const segments = segmentsOf(path);
    const hasBody = req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0;
    // A batch is many calls in one, each with a path of its own, and a `method` field is a call's real method: in a body that isn't a form, they would go unseen.
    const names = [...(query?.names ?? []), ...(form?.names ?? [])];
    if (!['GET', 'HEAD', 'POST'].includes(req.method ?? '') || !segments || !MAKERS[maker].allows(segments) || (MAKERS[maker].field && ((hasBody && !isForm) || names.some((n) => /batch|method/i.test(n)))))
      return refuse(403, 'an agent’s key does not open this call');
  }

  headers.host = host;
  headers['accept-encoding'] = 'identity';
  if (form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    headers['content-length'] = String(Buffer.byteLength(form.text, 'latin1'));
  } else if (req.headers['content-length'] !== undefined) headers['content-length'] = req.headers['content-length'];
  // Said again, or node sends a GET's body bare, and the maker reads it as another request.
  else if (req.headers['transfer-encoding'] !== undefined) headers['transfer-encoding'] = 'chunked';
  const answer = await new Promise<IncomingMessage>((ok, fail) => {
    // A connection of its own: no two requests ever share one.
    const out = httpsRequest({ agent: false, host, port: 443, method: req.method, path: query ? `${path}?${query.text}` : url, headers, ...upstream(host) }, ok);
    out.on('error', fail);
    res.on('close', () => out.destroy());
    if (form) out.end(Buffer.from(form.text, 'latin1'));
    else req.pipe(out);
  });

  const encoding = answer.headers['content-encoding'];
  if (encoding && encoding !== 'identity') {
    answer.destroy();
    return refuse(502, 'the maker’s answer came packed');
  }
  const back: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(answer.headers))
    if (v !== undefined && !ANSWER_DROPPED.has(k)) back[k] = Array.isArray(v) ? v.map((x) => keys.clean(maker, x)) : keys.clean(maker, v);
  // Sound and pictures go through as they come: they are big, and no key is written in them.
  if (/^(?:audio|video|image)\//i.test(answer.headers['content-type'] ?? '')) {
    res.writeHead(answer.statusCode ?? 502, back);
    answer.on('error', () => res.destroy());
    answer.pipe(res);
    return;
  }
  const body = await readAll(answer, MAX_ANSWER_BYTES);
  if (!body) return refuse(502, 'the maker’s answer is too big');
  res.writeHead(answer.statusCode ?? 502, back).end(cleanBytes(keys, maker, body));
}

/** A certificate for `hosts`, signed by an authority made for it, whose key is gone when this returns. */
async function makeCertificate(hosts: string[]): Promise<{ authority: string; cert: string; key: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'ghostaff-keys-'));
  try {
    const at = (name: string) => join(dir, name);
    const openssl = (...args: string[]) => output('openssl', args);
    const ec = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
    writeFileSync(
      at('leaf.ext'),
      ['basicConstraints=critical,CA:FALSE', 'keyUsage=critical,digitalSignature', 'extendedKeyUsage=serverAuth', 'subjectKeyIdentifier=hash', 'authorityKeyIdentifier=keyid', `subjectAltName=${hosts.map((h) => `DNS:${h}`).join(',')}`].join('\n'),
    );
    await openssl('req', '-x509', ...ec, '-days', '2', '-subj', '/CN=Ghostaff run', '-keyout', at('ca.key'), '-out', at('ca.crt'), '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
    await openssl('req', '-new', ...ec, '-subj', '/CN=Ghostaff run keys', '-keyout', at('leaf.key'), '-out', at('leaf.csr'));
    await openssl('x509', '-req', '-days', '2', '-in', at('leaf.csr'), '-CA', at('ca.crt'), '-CAkey', at('ca.key'), '-CAcreateserial', '-extfile', at('leaf.ext'), '-out', at('leaf.crt'));
    const read = (name: string) => readFileSync(at(name), 'utf8');
    return { authority: read('ca.crt'), cert: read('leaf.crt'), key: read('leaf.key') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The machine's list of authorities, and where a new one goes for `update-ca-certificates` (Debian). */
const SYSTEM_BUNDLE = '/etc/ssl/certs/ca-certificates.crt';
const RUN_AUTHORITY = '/usr/local/share/ca-certificates/ghostaff-run.crt';

/** Has the whole container trust the run's authority; where tools that keep a list of their own find it. */
export async function trustInSystem(authority: string): Promise<{ bundle: string; authority: string }> {
  writeFileSync(RUN_AUTHORITY, authority, { mode: 0o644 });
  await output('update-ca-certificates', []);
  return { bundle: SYSTEM_BUNDLE, authority: RUN_AUTHORITY };
}

export interface HeldKeys {
  /** The run's secrets as Claude Code gets them: a stand-in for each key held here, the rest as they came. */
  secrets: SecretVar[];
  /** What the run needs to go through here; empty when no key is held. */
  env: Record<string, string>;
  close(): void;
}

/** Holds the keys of `secrets` that say their maker, or are written as one's, until closed. With none, nothing is started. */
export async function holdKeys(o: {
  secrets: SecretVar[];
  /** A key a maker answered with, so the run never prints or reports it. */
  onSecret: (value: string) => void;
  onError: (e: unknown) => void;
  trust?: (authority: string) => Promise<{ bundle: string; authority: string }>;
  upstream?: Upstream;
}): Promise<HeldKeys> {
  const { onError, trust = trustInSystem, upstream = () => ({}) } = o;
  const makerOfValue = new Map<string, KeyMaker>();
  for (const s of o.secrets) {
    const maker = s.maker ?? makerByShape(s.value);
    if (maker) makerOfValue.set(s.value, maker);
  }
  if (!makerOfValue.size) return { secrets: o.secrets, env: {}, close() {} };
  const keys = new Keys(o.onSecret);
  const secrets = o.secrets.map((s) => {
    const maker = s.maker ?? makerOfValue.get(s.value);
    return maker ? { env: s.env, value: keys.standInFor(maker, s.value) } : s;
  });
  const makerOf = new Map((Object.keys(MAKERS) as KeyMaker[]).flatMap((m) => MAKERS[m].hosts.map((h) => [h, m] as const)));
  const made = await makeCertificate([...makerOf.keys()]);
  const trusted = await trust(made.authority);

  const inside = createTlsServer({ cert: made.cert, key: made.key }, (req, res) => {
    const host = (req.headers.host ?? '').toLowerCase().replace(/:443$/, '');
    const maker = makerOf.get(host);
    if (!maker) return void res.writeHead(421).end();
    forward(keys, maker, host, req, res, upstream).catch((e: unknown) => {
      onError(e);
      if (res.headersSent) res.destroy();
      else res.writeHead(502, { 'Content-Type': 'application/json' }).end('{"error":{"message":"Ghostaff: the maker could not be reached"}}');
    });
  });
  const open = new Set<Socket>();
  const proxy = createServer((_req, res) => void res.writeHead(405).end());
  proxy.on('connect', (req: IncomingMessage, client: Socket, head: Buffer) => {
    open.add(client);
    client.on('close', () => open.delete(client));
    client.on('error', () => client.destroy());
    const m = /^(\[[0-9A-Fa-f:.]+\]|[^:[\]/]+):(\d{1,5})$/.exec(req.url ?? '');
    if (!m || Number(m[2]) > 65535) return void client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    const host = m[1]!.replace(/^\[|\]$/g, '').toLowerCase();
    if (makerOf.has(host) && m[2] === '443') {
      client.write('HTTP/1.1 200 OK\r\n\r\n');
      if (head.length) client.unshift(head);
      inside.emit('connection', client);
      return;
    }
    let through = false;
    const out = connect(Number(m[2]), host, () => {
      through = true;
      client.write('HTTP/1.1 200 OK\r\n\r\n');
      if (head.length) out.write(head);
      out.pipe(client);
      client.pipe(out);
    });
    out.on('error', () => void (through ? client.destroy() : client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')));
    out.on('close', () => through && client.destroy());
    client.on('close', () => out.destroy());
  });
  await new Promise<void>((ok, fail) => proxy.once('error', fail).listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  const direct = 'localhost,127.0.0.1,::1,metadata.google.internal';
  return {
    secrets,
    env: {
      HTTPS_PROXY: url,
      https_proxy: url,
      NO_PROXY: direct,
      no_proxy: direct,
      // node's own fetch reads neither the proxy nor the machine's authorities unless told; Python's requests and httpx bring a list of their own.
      NODE_USE_ENV_PROXY: '1',
      // That makes node 22 warn «EnvHttpProxyAgent is experimental» in every command's output, which the agent reads.
      NODE_NO_WARNINGS: '1',
      NODE_EXTRA_CA_CERTS: trusted.authority,
      SSL_CERT_FILE: trusted.bundle,
      REQUESTS_CA_BUNDLE: trusted.bundle,
      CURL_CA_BUNDLE: trusted.bundle,
    },
    close() {
      for (const s of open) s.destroy();
      proxy.close();
    },
  };
}
