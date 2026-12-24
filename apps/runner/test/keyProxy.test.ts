import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { type AddressInfo, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { output } from '../src/exec';
import { holdKeys, type HeldKeys } from '../src/keyProxy';

const ELEVEN = 'sk_eleven+/ "real" key';
const META = `EAA${'Meta1'.repeat(30)}`;
const PAGE = `EAA${'Page2'.repeat(30)}`;

/** The makers' APIs, as the proxy reaches them, and a client that is a real one: curl, as the agent would. */
const dir = mkdtempSync(join(tmpdir(), 'keyproxy-test-'));
const got: { method?: string; url: string; headers: IncomingHttpHeaders; body: string }[] = [];
let answer: { status?: number; headers?: Record<string, string>; body: string | Buffer } = { body: '{}' };
const errors: unknown[] = [];
const seen: string[] = [];
let held: HeldKeys;
let api: ReturnType<typeof createTlsServer>;

beforeAll(async () => {
  const [key, cert] = [join(dir, 'up.key'), join(dir, 'up.crt')];
  await output('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-subj', '/CN=up', '-keyout', key, '-out', cert]);
  api = createTlsServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (d: Buffer) => chunks.push(d));
    req.on('end', () => {
      got.push({ method: req.method, url: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks).toString('latin1') });
      res.writeHead(answer.status ?? 200, { 'Content-Type': 'application/json', ...answer.headers }).end(answer.body);
    });
  });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
  held = await holdKeys({
    secrets: [
      { env: 'ELEVENLABS_API_KEY', value: ELEVEN, maker: 'elevenlabs' },
      { env: 'META_TOKEN', value: META, maker: 'meta' },
      { env: 'OTHER_KEY', value: 'another-key-1234' },
    ],
    onSecret: (s) => seen.push(s),
    onError: (e) => errors.push(e),
    trust: async (authority) => {
      const file = join(dir, 'authority.crt');
      writeFileSync(file, authority);
      return { bundle: file, authority: file };
    },
    upstream: () => ({ host: '127.0.0.1', port: (api.address() as AddressInfo).port, rejectUnauthorized: false }),
  });
});
afterAll(() => {
  held.close();
  api.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  got.length = 0;
  errors.length = 0;
  answer = { body: '{}' };
});

const standIn = (env: string) => held.secrets.find((s) => s.env === env)!.value;
const asAgent = (program: string, args: string[]) =>
  new Promise<string>((ok, fail) => {
    const child = spawn(program, args, { env: { PATH: process.env.PATH, HOME: dir, ...held.env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString('latin1')));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.on('close', (code) => (code === 0 ? ok(out) : fail(new Error(`${program} ${code}: ${err}`))));
  });
const curl = (...args: string[]) => asAgent('curl', ['-sS', '--max-time', '10', '-w', '\n%{http_code}', ...args]);

describe('the proxy that holds an agent’s keys (keyProxy.ts)', () => {
  it('gives the run a stand-in for each key with a maker, and leaves the rest', () => {
    expect(held.secrets.map((s) => s.env)).toEqual(['ELEVENLABS_API_KEY', 'META_TOKEN', 'OTHER_KEY']);
    expect(standIn('ELEVENLABS_API_KEY')).toMatch(/^ghostaff-elevenlabs-[0-9a-f]{48}$/);
    expect(standIn('META_TOKEN')).toMatch(/^ghostaff-meta-[0-9a-f]{48}$/);
    expect(standIn('OTHER_KEY')).toBe('another-key-1234');
    expect(JSON.stringify(held)).not.toContain(META);
  });

  it('starts nothing for a run with no key to hold', async () => {
    const none = await holdKeys({ secrets: [{ env: 'A', value: 'a-long-value' }], onSecret() {}, onError() {}, trust: () => Promise.reject(new Error('not asked')) });
    expect(none).toMatchObject({ secrets: [{ env: 'A', value: 'a-long-value' }], env: {} });
  });

  it('throws when it cannot start: the run never gets the key in its place', async () => {
    await expect(holdKeys({ secrets: [{ env: 'A', value: META, maker: 'meta' }], onSecret() {}, onError() {}, trust: () => Promise.reject(new Error('no store')) })).rejects.toThrow('no store');
  });

  it('puts ElevenLabs’ key in its header, and never in what it is asked to say', async () => {
    const ph = standIn('ELEVENLABS_API_KEY');
    const body = JSON.stringify({ text: ph });
    expect(await curl('https://api.elevenlabs.io/v1/text-to-speech/abc?x=1', '-H', `xi-api-key: ${ph}`, '-H', `x-other: ${ph}`, '-H', 'Content-Type: application/json', '-d', body)).toBe('{}\n200');
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ method: 'POST', url: '/v1/text-to-speech/abc?x=1', body });
    expect(got[0]!.headers).toMatchObject({ 'xi-api-key': ELEVEN, 'x-other': ph, host: 'api.elevenlabs.io', 'accept-encoding': 'identity' });
  });

  it('puts Meta’s token in its field of the query or a form, and in its header, and nowhere else', async () => {
    const ph = standIn('META_TOKEN');
    await curl(`https://graph.facebook.com/v23.0/1/media?fields=id&access_token=${ph}&q=${ph}`);
    await curl('https://graph.facebook.com/v23.0/1/replies', '--data-urlencode', `message=a&b ${ph}`, '-d', `access_token=${ph}`);
    await curl('https://graph.facebook.com/v23.0/me', '-H', `Authorization: Bearer ${ph}`);
    expect(got.map((g) => g.url)).toEqual([`/v23.0/1/media?fields=id&access_token=${META}&q=${ph}`, '/v23.0/1/replies', '/v23.0/me']);
    expect(got[1]!.body).toBe(`message=a%26b+${ph}&access_token=${META}`.replace('+', got[1]!.body.includes('%20') ? '%20' : '+'));
    expect(got[2]!.headers.authorization).toBe(`Bearer ${META}`);
  });

  it('keeps a key to its own maker, and out of a file’s bytes', async () => {
    const [eleven, meta] = [standIn('ELEVENLABS_API_KEY'), standIn('META_TOKEN')];
    await curl(`https://graph.facebook.com/v23.0/me?access_token=${eleven}`);
    await curl('https://api.elevenlabs.io/v1/voices', '-H', `xi-api-key: ${meta}`);
    await curl('https://graph.facebook.com/v23.0/1/photos', '-F', `access_token=${meta}`);
    expect(got).toHaveLength(3);
    expect(JSON.stringify(got)).not.toContain(META);
    expect(JSON.stringify(got)).not.toContain('sk_eleven');
  });

  it('refuses the calls that manage the account’s keys or people, however they are written', async () => {
    const eleven = ['-H', `xi-api-key: ${standIn('ELEVENLABS_API_KEY')}`];
    const meta = `access_token=${standIn('META_TOKEN')}`;
    const bearer = ['-H', `Authorization: Bearer ${standIn('META_TOKEN')}`];
    const refused = [
      ['https://api.elevenlabs.io/v1/service-accounts/x/api-keys', ...eleven],
      ['https://api.elevenlabs.io/v1/workspace/invites/add', ...eleven],
      ['--path-as-is', 'https://api.elevenlabs.io/v1/voices/../workspace/invites/add', ...eleven],
      ['https://api.elevenlabs.io/v1/voices/%2e%2e/workspace', ...eleven],
      ['https://api.elevenlabs.io//v1/workspace', ...eleven],
      [`https://graph.facebook.com/v23.0/1/access_tokens?${meta}`],
      [`https://graph.facebook.com/v23.0/1/Assigned_Users?method=post&${meta}`],
      [`https://graph.facebook.com/v23.0/?batch=[]&${meta}`],
      [`https://graph.facebook.com/v23.0/?${meta}`],
      ['https://graph.facebook.com/v23.0/me', '-d', `batch=[]&${meta}`],
      ['https://graph.facebook.com/v23.0/me', '-d', `%20batch=[]&${meta}`],
      ['https://graph.facebook.com/V23.0/', '-d', meta],
      ['https://graph.facebook.com/v23.0/me', ...bearer, '-F', 'batch=[]'],
      ['https://graph.facebook.com/v23.0/me', ...bearer, '-H', 'Content-Type: application/json', '-d', '{"batch":[]}'],
      ['https://graph.facebook.com/v23.0/me', ...bearer, '-H', 'Content-Type: application/x-www-form-urlencoded-not', '-d', 'a=1'],
      ['https://graph.facebook.com/v23.0/act_1/async_batch_requests', '-d', meta],
      [`https://graph.facebook.com/refresh_access_token?${meta}`],
      [`https://graph.facebook.com/v23.0/1/an_edge_of_tomorrow?${meta}`],
      ['https://graph.facebook.com/v23.0/1', '-d', `method=delete&${meta}`],
      ['-X', 'DELETE', `https://graph.facebook.com/v23.0/1?${meta}`],
      ['-X', 'DELETE', 'https://api.elevenlabs.io/v1/voices/abc', ...eleven],
      ['https://api.elevenlabs.io/v1/user', ...eleven],
      ['https://api.elevenlabs.io/v1/single-use-token/x', ...eleven],
    ];
    for (const args of refused) expect(await curl('-g', ...args), args.join(' ')).toMatch(/\n403$/);
    expect(got).toHaveLength(0);
  });

  it('lets through every call the agents’ scripts make', async () => {
    const meta = `access_token=${standIn('META_TOKEN')}`;
    for (const path of ['17', '17/media', '17/stories', '18_2/insights', '17/tags', 'ig_hashtag_search', '9/recent_media', '9/video_reels', '18/comments', 'act_1/campaigns', '5/adsets'])
      expect(await curl(`https://graph.facebook.com/v23.0/${path}?${meta}`), path).toMatch(/\n200$/);
    for (const path of ['18/replies', '17/mentions', '18']) expect(await curl(`https://graph.facebook.com/v23.0/${path}`, '-d', `hide=true&${meta}`), path).toMatch(/\n200$/);
    for (const path of ['user/subscription', 'speech-to-text', 'text-to-speech/v/with-timestamps', 'text-to-dialogue/with-timestamps', 'music?output_format=mp3_44100_128'])
      expect(await curl(`https://api.elevenlabs.io/v1/${path}`, '-H', `xi-api-key: ${standIn('ELEVENLABS_API_KEY')}`), path).toMatch(/\n200$/);
    expect(got).toHaveLength(19);
  });

  it('holds a key that came without its maker, when it is written as one of a maker’s or is one it holds', async () => {
    const trust = async () => ({ bundle: '', authority: '' });
    const run = await holdKeys({
      secrets: [
        { env: 'REELS', value: META },
        { env: 'VOICE', value: `sk_${'0a'.repeat(24)}` },
        { env: 'A', value: ELEVEN },
        { env: 'B', value: ELEVEN, maker: 'elevenlabs' },
        { env: 'OTHER', value: 'sk_of_another_maker' },
      ],
      onSecret() {},
      onError() {},
      trust,
    });
    run.close();
    expect(run.secrets.map((s) => s.value.split('-').slice(0, 2).join('-'))).toEqual(['ghostaff-meta', 'ghostaff-elevenlabs', 'ghostaff-elevenlabs', 'ghostaff-elevenlabs', 'sk_of_another_maker']);
  });

  it('answers with stand-ins for the keys the maker writes, and those work as the keys do', async () => {
    answer = { headers: { Location: `https://graph.facebook.com/next?access_token=${META}` }, body: JSON.stringify({ access_token: PAGE, paging: { next: `https://graph.facebook.com/x?access_token=${META}&after=1` } }) };
    const out = await curl('-i', `https://graph.facebook.com/v23.0/1?fields=access_token&access_token=${standIn('META_TOKEN')}`);
    expect(out).not.toContain(META);
    expect(out).not.toContain(PAGE);
    expect(out).toContain(`next?access_token=${standIn('META_TOKEN')}`);
    expect(seen).toContain(PAGE);
    const page = /"access_token":"([^"]+)"/.exec(out)![1]!;
    answer = { body: '{}' };
    await curl(`https://graph.facebook.com/v23.0/1/video_reels?access_token=${page}`);
    expect(got[1]!.url).toBe(`/v23.0/1/video_reels?access_token=${PAGE}`);
  });

  it('never lets an answer come in pieces or packed', async () => {
    const auth = ['-H', `Authorization: Bearer ${standIn('META_TOKEN')}`];
    await curl('https://graph.facebook.com/v23.0/me', ...auth, '-H', 'Range: bytes=0-9', '-H', 'Accept-Encoding: gzip');
    expect(got[0]!.headers.range).toBeUndefined();
    expect(got[0]!.headers['accept-encoding']).toBe('identity');
    answer = { headers: { 'Content-Encoding': 'gzip' }, body: gzipSync(META) };
    expect(await curl('https://graph.facebook.com/v23.0/me', ...auth)).toMatch(/packed.*\n502$/s);
  });

  it('passes sound through byte for byte', async () => {
    const sound = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
    answer = { headers: { 'Content-Type': 'audio/mpeg' }, body: sound };
    const out = await curl('https://api.elevenlabs.io/v1/music', '-H', `xi-api-key: ${standIn('ELEVENLABS_API_KEY')}`, '-d', '{}');
    expect(Buffer.from(out.slice(0, 256), 'latin1').equals(sound)).toBe(true);
  });

  it('works for Python’s urllib as the agents’ scripts use it', async () => {
    const script = `
import json, os, ssl, urllib.parse, urllib.request
ctx = ssl.create_default_context(cafile=os.environ['SSL_CERT_FILE'])
q = urllib.parse.urlencode({'access_token': '${standIn('META_TOKEN')}'})
print(json.load(urllib.request.urlopen('https://graph.facebook.com/v23.0/me?' + q, context=ctx, timeout=10)))
print(json.load(urllib.request.urlopen(urllib.request.Request('https://api.elevenlabs.io/v1/user/subscription', headers={'xi-api-key': '${standIn('ELEVENLABS_API_KEY')}'}), timeout=10)))`;
    expect(await asAgent('python3', ['-c', script])).toBe('{}\n{}\n');
    expect(got[0]!.url).toContain(META);
    expect(got[1]!.headers['xi-api-key']).toBe(ELEVEN);
  });

  it('works for node’s fetch', async () => {
    const script = `const r = await fetch('https://graph.facebook.com/v23.0/me', { headers: { Authorization: 'Bearer ${standIn('META_TOKEN')}' } }); console.log(r.status)`;
    expect(await asAgent('node', ['--input-type=module', '-e', script])).toBe('200\n');
    expect(got[0]!.headers.authorization).toBe(`Bearer ${META}`);
  });

  it('adds nothing of its own to what a node program prints', async () => {
    expect(await asAgent('sh', ['-c', `node -e "fetch('https://graph.facebook.com/v23.0/me').then((r) => console.log(r.status))" 2>&1`])).toBe('200\n');
  });

  it('gives each request a frame and a connection of its own, so none carries into the next', async () => {
    const chunked = ['-X', 'GET', '-H', 'Transfer-Encoding: chunked'];
    await curl('https://api.elevenlabs.io/v1/voices', ...chunked, '--data-binary', 'POST /v1/service-accounts/x/api-keys HTTP/1.1\r\nX-Pad: ');
    await curl('https://api.elevenlabs.io/v1/voices', '-H', `xi-api-key: ${standIn('ELEVENLABS_API_KEY')}`);
    expect(got.map((g) => `${g.method} ${g.url}`)).toEqual(['GET /v1/voices', 'GET /v1/voices']);
    expect(got[0]!.body).toContain('service-accounts');
    expect(got.map((g) => g.headers.connection)).toEqual(['close', 'close']);
  });

  it('answers a connection to a port that does not exist, and goes on', async () => {
    const { hostname, port } = new URL(held.env.HTTPS_PROXY!);
    const said = await new Promise<string>((ok, fail) => {
      const s = connect(Number(port), hostname, () => s.write('CONNECT example.test:99999 HTTP/1.1\r\nHost: x\r\n\r\n'));
      let all = '';
      s.on('data', (d: Buffer) => (all += d.toString()));
      s.on('error', fail);
      s.on('close', () => ok(all));
    });
    expect(said).toMatch(/^HTTP\/1.1 400/);
    expect(await curl('https://graph.facebook.com/v23.0/me')).toBe('{}\n200');
  });

  it('passes any other connection on, unread', async () => {
    const other = createTlsServer({ key: readFileSync(join(dir, 'up.key')), cert: readFileSync(join(dir, 'up.crt')) }, (_req, res) => res.end('its own certificate'));
    await new Promise<void>((ok) => other.listen(0, '127.0.0.1', ok));
    const port = (other.address() as AddressInfo).port;
    try {
      expect(await curl('--noproxy', '', '-k', '-v', `https://127.0.0.1:${port}/`)).toBe('its own certificate\n200');
      expect(got).toHaveLength(0);
    } finally {
      other.close();
    }
  });

  it('says so when a host cannot be reached, and serves nothing but connections', async () => {
    const dead = createServer();
    await new Promise<void>((ok) => dead.listen(0, '127.0.0.1', ok));
    const port = (dead.address() as AddressInfo).port;
    await new Promise((ok) => dead.close(ok));
    await expect(curl('--noproxy', '', '-k', `https://127.0.0.1:${port}/`)).rejects.toThrow('502');
    expect((await fetch(held.env.HTTPS_PROXY!)).status).toBe(405);
  });
});
