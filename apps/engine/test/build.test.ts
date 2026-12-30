import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const freePort = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => done(port));
    });
  });

// What the image runs is compiled (Dockerfile), not the source: it must start and answer.
it('the engine starts and answers as its image compiles it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'engine-build-'));
  const app = fileURLToPath(new URL('..', import.meta.url));
  let stop = () => {};
  try {
    execFileSync('pnpm', ['build', `--outdir=${dir}`], { cwd: app, stdio: 'pipe' });
    expect(readFileSync(join(app, 'Dockerfile'), 'utf8')).toContain('"dist/server.mjs"');
    const port = await freePort();
    const child = spawn(process.execPath, [join(dir, 'server.mjs')], {
      env: { PATH: process.env.PATH, PORT: String(port), VAULT: 'memory', SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'a.b.c' },
    });
    stop = () => void child.kill('SIGKILL');
    let said = '';
    await new Promise<void>((done, fail) => {
      const hear = (d: Buffer) => {
        said += d;
        if (said.includes('engine.server.listen.succeeded')) done();
      };
      child.stdout.on('data', hear);
      child.stderr.on('data', hear);
      child.on('close', (code) => fail(new Error(`it ended (${code}): ${said.slice(-2000)}`)));
    });
    expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${port}/orgs/x/plan`)).status).toBe(401);
  } finally {
    stop();
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
