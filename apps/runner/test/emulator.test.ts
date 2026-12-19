// The run's side of the phone (emulator.ts) against the machine's real door (scripts/emulator-image/server.py), with
// an adb and a Maestro that only write down what they were asked.

import { type ChildProcess, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parseAllDocuments } from 'yaml';
import { mcpServersConfig } from '../src/browser';
import { serveEmulator } from '../src/emulator';
import { mcpTools } from '../src/harness/mcp';

const SECRET = 's'.repeat(43);
const SERVER = new URL('../../../scripts/emulator-image/server.py', import.meta.url).pathname;

const ADB = `#!/usr/bin/env python3
import os, sys
box = os.environ["BOX"]
args = sys.argv[3:]
with open(box + "/adb.log", "a") as f: f.write(" ".join(args) + "\\n")
if args[:2] == ["shell", "getprop"]: print("1" if os.path.exists(box + "/booted") else "")
elif args[0] == "install":
    data = open(args[-1], "rb").read()
    if data.startswith(b"bad"): print("Failure [INSTALL_FAILED_INVALID_APK]"); sys.exit(1)
    open(box + "/installed", "wb").write(data); print("Success")
elif args[0] == "logcat": print("E/App: boom")
elif args[0] == "emu": print("OK" if os.path.exists(os.environ["HOME"] + "/.emulator_console_auth_token") else "KO: unknown command")
`;
const MAESTRO = `#!/usr/bin/env python3
import json, os, sys
if sys.argv[1:] != ["mcp", "--no-viewer"]: sys.exit(1)
box = os.environ["BOX"]
with open(box + "/starts", "a") as f: f.write("x")
for line in sys.stdin:
    m = json.loads(line)
    if "id" not in m: continue
    if m["method"] == "initialize": r = {}
    else:
        name, a = m["params"]["name"], m["params"]["arguments"]
        if a.get("yaml") == "die": sys.exit(1)
        if name == "take_screenshot": r = {"content": [{"type": "image", "data": "aG9sYQ==", "mimeType": "image/png"}]}
        else:
            read = [open(f).read() for f in a.get("files", [])]
            r = {"content": [{"type": "text", "text": json.dumps([name, a, read])}], "isError": a.get("yaml") == "fails"}
    print("a line that is not for us")
    print(json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": r}), flush=True)
`;

const port = () =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => ok(p));
    });
  });

describe('the phone of a run (emulator.ts)', () => {
  const box = mkdtempSync(join(tmpdir(), 'phone-'));
  const home = join(box, 'home');
  let door: ChildProcess;
  let doorPort = 0;
  const closers: (() => void)[] = [];

  beforeAll(async () => {
    mkdirSync(join(box, 'bin'));
    mkdirSync(home);
    for (const [name, code] of [['adb', ADB], ['maestro', MAESTRO]] as const) {
      writeFileSync(join(box, 'bin', name), code);
      chmodSync(join(box, 'bin', name), 0o755);
    }
    writeFileSync(join(box, 'secret'), `${SECRET}\n`);
    writeFileSync(join(box, 'booted'), '');
    doorPort = await port();
    door = spawn('python3', [SERVER], {
      env: { PATH: `${join(box, 'bin')}:${process.env.PATH}`, BOX: box, HOME: box, EMULATOR_SECRET_FILE: join(box, 'secret'), EMULATOR_FLOWS: join(box, 'flows'), EMULATOR_PORT: String(doorPort) },
      stdio: 'inherit',
    });
    for (let i = 0; i < 100; i++) {
      if (await fetch(`http://127.0.0.1:${doorPort}/health`).then(() => true, () => false)) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error('the door did not open');
  });
  afterEach(() => {
    for (const c of closers.splice(0)) c();
  });
  afterAll(() => {
    door.kill();
    rmSync(box, { recursive: true, force: true });
  });

  /** A run with the phone: `engine` answers for the engine, `at` is where the machine is said to be. */
  async function run(o: { engine?: (path: string, n: number) => Response; at?: string; renewMs?: number; bootMs?: number; machinePort?: number; uid?: number } = {}) {
    const asked: string[] = [];
    const secrets: string[] = [];
    const saved: { name: string; bytes: string }[] = [];
    const machine = () => Response.json({ address: o.at ?? '127.0.0.1', secret: SECRET, endsAt: '' });
    const s = await serveEmulator({
      ask: async (path) => {
        asked.push(path);
        return o.engine?.(path, asked.filter((p) => p === path).length) ?? (path === '/emulator' ? machine() : Response.json({ ok: true }));
      },
      ids: { uid: o.uid ?? process.getuid!(), gid: process.getgid!(), home },
      save: (name, bytes) => {
        saved.push({ name, bytes: Buffer.from(bytes).toString() });
        return `/files/${name}`;
      },
      onSecret: (x) => secrets.push(x),
      onError: () => {},
      port: o.machinePort ?? doorPort,
      pollMs: 20,
      bootMs: o.bootMs ?? 5000,
      renewMs: o.renewMs,
    });
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: { Authorization: `Bearer ${s.token}` } } }));
    closers.push(() => {
      void client.close();
      s.close();
    });
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = (await client.callTool({ name, arguments: args })) as { content: { type: string; text?: string }[]; isError?: boolean };
      return { text: r.content.map((c) => c.text ?? c.type).join('\n'), isError: r.isError === true };
    };
    return { call, asked, secrets, saved, client, url: s.url, token: s.token };
  }

  it('asks for the machine at the first call and only once, however many come together', async () => {
    const t = await run();
    expect((await t.client.listTools()).tools.map((x) => x.name)).toEqual(['instalar', 'ver_pantalla', 'captura', 'hacer', 'flujos', 'registro', 'reiniciar', 'ayuda']);
    expect(t.asked).toEqual([]);
    await Promise.all([t.call('ver_pantalla'), t.call('ayuda'), t.call('registro')]);
    expect(t.asked).toEqual(['/emulator']);
    expect(t.secrets).toEqual([SECRET]);
  });

  it('shows `hacer` a whole flow, with its appId, as Maestro takes it', async () => {
    const t = await run();
    const hacer = (await t.client.listTools()).tools.find((x) => x.name === 'hacer');
    const example = String(hacer?.description).split('Ejemplo entero:\n')[1]?.split('\nTodas')[0] ?? '';
    const [header, orders] = parseAllDocuments(example).map((d) => d.toJS());
    expect(header).toEqual({ appId: 'com.ejemplo.app' });
    expect(orders).toContain('launchApp');
  });

  it('gives Maestro the orders and always this phone, and says when they failed', async () => {
    const t = await run();
    const [name, args] = JSON.parse((await t.call('hacer', { yaml: '- tapOn: A', variables: { PASS: 'x' } })).text);
    expect([name, args]).toEqual(['run', { yaml: '- tapOn: A', env: { PASS: 'x' }, device_id: 'emulator-5554' }]);
    expect((await t.call('hacer', { yaml: 'fails' })).isError).toBe(true);
    expect(await t.call('hacer')).toEqual({ text: 'Falta el YAML con lo que hay que hacer.', isError: true });
    expect((await t.call('run_on_cloud')).isError).toBe(true);
  });

  it('starts Maestro again after it died', async () => {
    const t = await run();
    expect((await t.call('hacer', { yaml: 'die' })).isError).toBe(true);
    expect((await t.call('hacer', { yaml: '- back' })).isError).toBe(false);
  });

  it('installs a file of the agent whole, and says why one is refused', async () => {
    const t = await run();
    const bytes = Buffer.alloc(3_000_000, 'apk');
    writeFileSync(join(home, 'app.apk'), bytes);
    expect(await t.call('instalar', { apk: 'app.apk' })).toEqual({ text: 'Instalada. Success', isError: false });
    expect(readFileSync(join(box, 'installed')).equals(bytes)).toBe(true);
    writeFileSync(join(home, 'bad.apk'), 'bad');
    const bad = await t.call('instalar', { apk: join(home, 'bad.apk') });
    expect(bad).toEqual({ text: 'No ha salido: Failure [INSTALL_FAILED_INVALID_APK]', isError: true });
  });

  it('a file that is not there costs no machine', async () => {
    const t = await run();
    expect(await t.call('instalar', { apk: '/no/hay.apk' })).toEqual({ text: 'No puedo leer /no/hay.apk.', isError: true });
    expect((await t.call('flujos', { carpeta: '/no/hay', archivos: ['a.yaml'] })).isError).toBe(true);
    expect(t.asked).toEqual([]);
  });

  it('runs the flows of a folder, only from what was sent', async () => {
    const t = await run();
    mkdirSync(join(home, 'flows/sub'), { recursive: true });
    writeFileSync(join(home, 'flows/sub/a.yaml'), 'the flow');
    const [, , read] = JSON.parse((await t.call('flujos', { carpeta: 'flows', archivos: ['sub/a.yaml'] })).text);
    expect(read).toEqual(['the flow']);
    expect(existsSync(join(box, 'secret'))).toBe(true);
    for (const f of ['../secret', join(box, 'secret'), 'sub', 'b.yaml']) expect((await t.call('flujos', { carpeta: 'flows', archivos: [f] })).isError).toBe(true);
  });

  it('runs two folders of flows one after the other, each with its own', async () => {
    const t = await run();
    for (const d of ['one', 'two']) {
      mkdirSync(join(home, d), { recursive: true });
      writeFileSync(join(home, d, 'a.yaml'), d);
    }
    const both = await Promise.all(['one', 'two'].map((d) => t.call('flujos', { carpeta: d, archivos: ['a.yaml'] })));
    expect(both.map((r) => JSON.parse(r.text)[2])).toEqual([['one'], ['two']]);
  });

  it.skipIf(process.getuid!() === 0)('reads a file as the agent’s user, never as its own', async () => {
    const t = await run({ uid: 65534 });
    writeFileSync(join(home, 'mine.apk'), 'apk');
    // Only root may become another user: that it fails here says the tool asked to.
    expect((await t.call('instalar', { apk: join(home, 'mine.apk') })).isError).toBe(true);
    expect((await t.call('flujos', { carpeta: home, archivos: ['a.yaml'] })).isError).toBe(true);
    expect(t.asked).toEqual([]);
  });

  it('shows a screenshot and keeps it in a file', async () => {
    const t = await run();
    expect((await t.call('captura')).text).toBe('image\nGuardada en: /files/captura.png');
    expect(t.saved).toEqual([{ name: 'captura.png', bytes: 'hola' }]);
  });

  it('reads the log with bounds, and puts the phone back', async () => {
    const t = await run();
    expect((await t.call('registro', { lineas: 999999, nivel: 'E' })).text).toBe('E/App: boom');
    expect((await t.call('registro', { nivel: 'E; reboot' })).isError).toBe(true);
    // As the real adb: without the console's password it says KO and ends well.
    expect((await t.call('reiniciar')).isError).toBe(true);
    writeFileSync(join(box, '.emulator_console_auth_token'), 'x');
    expect((await t.call('reiniciar')).isError).toBe(false);
    const log = readFileSync(join(box, 'adb.log'), 'utf8');
    expect(log).toContain('logcat -d -v time -t 5000 *:E\n');
    expect(log).toContain('emu avd snapshot load default_boot\n');
    expect(log).not.toContain('reboot');
  });

  it('tells the agent why it gets none, and asks again at the next call', async () => {
    const t = await run({ engine: (path, n) => (n === 1 ? Response.json({ error: 'day_spent' }, { status: 429 }) : Response.json({ address: '127.0.0.1', secret: SECRET })) });
    expect((await t.call('ayuda')).text).toContain('todo tu tiempo');
    expect((await t.call('ayuda')).isError).toBe(false);
  });

  it('waits for a phone that is still booting, and for the same one at the next call', async () => {
    rmSync(join(box, 'booted'));
    const t = await run({ bootMs: 100 });
    expect((await t.call('ayuda')).text).toContain('no acaba de encenderse');
    writeFileSync(join(box, 'booted'), '');
    expect((await t.call('ayuda')).isError).toBe(false);
    expect(t.asked).toEqual(['/emulator']);
  });

  it('renews the machine while the run goes, and stops when it ends', async () => {
    const t = await run({ renewMs: 20 });
    await t.call('ayuda');
    await expect.poll(() => t.asked.filter((p) => p === '/emulator/renew').length).toBeGreaterThan(2);
    closers.splice(0).forEach((c) => c());
    const n = t.asked.length;
    await new Promise((ok) => setTimeout(ok, 80));
    expect(t.asked.length).toBeLessThanOrEqual(n + 1);
  });

  it('a machine the engine says is gone is told as lost, and the next call gets another', async () => {
    // A door that answers it has booted and then hangs up.
    const dying = createServer((req, res) => (req.url === '/health' ? res.end('{}') : req.socket.destroy()));
    await new Promise<void>((ok) => dying.listen(0, '127.0.0.1', ok));
    closers.push(() => dying.close());
    let gone = true;
    const t = await run({
      machinePort: (dying.address() as AddressInfo).port,
      engine: (path) => (path === '/emulator/renew' && gone ? Response.json({ error: 'no_emulator' }, { status: 409 }) : Response.json({ address: '127.0.0.1', secret: SECRET })),
    });
    expect((await t.call('ayuda')).text).toContain('se ha perdido');
    gone = false;
    expect((await t.call('ayuda')).text).toContain('ha fallado');
    expect(t.asked.filter((p) => p === '/emulator')).toHaveLength(2);
  });

  it('neither door opens without its secret', async () => {
    const t = await run();
    expect((await fetch(t.url, { method: 'POST' })).status).toBe(401);
    for (const Authorization of ['', 'Bearer ', `Bearer ${'x'.repeat(43)}`]) {
      expect((await fetch(`http://127.0.0.1:${doorPort}/health`, { headers: { Authorization } })).status).toBe(401);
      expect((await fetch(`http://127.0.0.1:${doorPort}/reset`, { method: 'POST', headers: { Authorization } })).status).toBe(401);
    }
  });

  it('our own harness waits for it as long as the config says', async () => {
    const t = await run({ engine: () => new Promise<Response>(() => {}) as never });
    const config = join(box, 'mcp.json');
    const server = { type: 'http', url: t.url, headers: { Authorization: `Bearer ${t.token}` }, timeout: 100 };
    writeFileSync(config, JSON.stringify({ mcpServers: { emulador: server } }));
    const tools = await mcpTools(config, ['mcp__emulador'], box, (_, e) => {
      throw e;
    });
    expect((await tools.run('mcp__emulador__ayuda', {}, undefined as never)).isError).toBe(true);
    await tools.close();
  });

  it('goes in the run’s config beside the others', () => {
    const c = JSON.parse(mcpServersConfig(null, null, { url: 'http://127.0.0.1:1/mcp', token: 't' }));
    expect(c.mcpServers).toEqual({ emulador: { type: 'http', url: 'http://127.0.0.1:1/mcp', headers: { Authorization: 'Bearer t' }, timeout: 25 * 60_000 } });
  });
});
