import { request } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { serveGoogleMetadata } from '../src/googleMetadata';

const ACCOUNT = 'agt-0123456789abcdef01234567@ghostaff-tenants-beta.iam.gserviceaccount.com';
const NOW = Date.parse('2026-12-16T10:00:00Z');
let server: Awaited<ReturnType<typeof serveGoogleMetadata>> | null = null;
afterEach(() => server?.close());

function ask(host: string, path: string, headers: Record<string, string> = { 'Metadata-Flavor': 'Google' }, method = 'GET'): Promise<{ status: number; text: string; flavor: unknown }> {
  const [hostname, port] = host.split(':');
  return new Promise((ok, no) => {
    const req = request({ hostname, port, path, method, headers }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => ok({ status: res.statusCode!, text, flavor: res.headers['metadata-flavor'] }));
    });
    req.on('error', no).end();
  });
}

describe('the run’s Google account for Google’s own libraries', () => {
  it('gives the token root holds now, with what is left of it, as default and by the account’s name', async () => {
    let held = { token: 'ya29.first', expiresAt: '2026-12-16T11:00:00Z' };
    server = await serveGoogleMetadata(ACCOUNT, 'ordago-prod', () => held, () => NOW);
    const at = '/computeMetadata/v1/instance/service-accounts';
    expect(JSON.parse((await ask(server.host, `${at}/default/token?scopes=a,b`)).text)).toEqual({ access_token: 'ya29.first', expires_in: 3600, token_type: 'Bearer' });
    held = { token: 'ya29.second', expiresAt: '2026-12-16T10:30:00Z' };
    expect(JSON.parse((await ask(server.host, `${at}/${encodeURIComponent(ACCOUNT)}/token`)).text)).toMatchObject({ access_token: 'ya29.second', expires_in: 1800 });
    expect(JSON.parse((await ask(server.host, `${at}/default/?recursive=true`)).text)).toMatchObject({ email: ACCOUNT });
    expect((await ask(server.host, `${at}/default/email`)).text).toBe(ACCOUNT);
    expect((await ask(server.host, '/computeMetadata/v1/project/project-id')).text).toBe('ordago-prod');
    // How a library finds there is a server at all.
    expect(await ask(server.host, '/computeMetadata/v1/instance')).toMatchObject({ status: 200, flavor: 'Google' });
  });

  it('gives nothing without Google’s header or through another name, and nothing else a machine would say', async () => {
    server = await serveGoogleMetadata(ACCOUNT, null, () => ({ token: 'ya29.x', expiresAt: '2026-12-16T11:00:00Z' }), () => NOW);
    const token = '/computeMetadata/v1/instance/service-accounts/default/token';
    const status = async (path: string, headers?: Record<string, string>, method?: string) => (await ask(server!.host, path, headers, method)).status;
    expect(await status(token, {})).toBe(403);
    expect(await status(token, { 'Metadata-Flavor': 'Google', Host: 'evil.example' })).toBe(421);
    expect(await status(token, undefined, 'POST')).toBe(405);
    for (const path of [
      '/computeMetadata/v1/project/project-id',
      '/computeMetadata/v1/instance/service-accounts/default/identity?audience=x',
      '/computeMetadata/v1/instance/service-accounts/other@x.iam.gserviceaccount.com/token',
      '/computeMetadata/v1/instance/attributes/ssh-keys',
      '/token',
    ])
      expect(await status(path), path).toBe(404);
    // A bad path is an answer, not the end of the run.
    expect(await status('/%E0%A4%A')).toBe(400);
  });
});
