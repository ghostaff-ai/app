// The run's Google Cloud token for Google's own libraries (google-auth, in node, Python…). `gcloud` and `bq` read it
// from a file; a library cannot: it looks for a key file, then for the machine's metadata server. So the runner (root)
// answers on 127.0.0.1 as that server would (GCE_METADATA_HOST), for the run's account only, with the token it already
// keeps fresh. Anything else of a real one (an identity token, the machine's attributes) is not there.

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isLoopbackHost } from './lib';

const V1 = '/computeMetadata/v1/';
const SCOPES = ['https://www.googleapis.com/auth/cloud-platform'];

export async function serveGoogleMetadata(
  account: string,
  project: string | null,
  current: () => { token: string; expiresAt: string },
  now: () => number = Date.now,
): Promise<{ host: string; close(): void }> {
  const about = { aliases: ['default'], email: account, scopes: SCOPES };
  /** What is at a path under V1: text, an object sent as JSON, or undefined for nothing. */
  function at(path: string, recursive: boolean): string | object | undefined {
    if (path === 'instance') return 'service-accounts/';
    if (path === 'project/project-id') return project ?? undefined;
    if (path === 'universe/universe-domain' || path === 'universe/universe_domain') return 'googleapis.com';
    if (path === 'instance/service-accounts') return recursive ? { default: about, [account]: about } : `default/\n${account}/\n`;
    const [, who, what] = /^instance\/service-accounts\/([^/]+)(?:\/([a-z]+))?$/.exec(path) ?? [];
    if (who !== 'default' && who !== account) return undefined;
    if (what === undefined) return recursive ? about : 'aliases\nemail\nscopes\ntoken\n';
    if (what === 'email') return account;
    if (what === 'scopes') return SCOPES.join('\n');
    if (what !== 'token') return undefined;
    const { token, expiresAt } = current();
    return { access_token: token, expires_in: Math.max(0, Math.floor((Date.parse(expiresAt) - now()) / 1000)), token_type: 'Bearer' };
  }
  const server = createServer((req, res) => {
    res.setHeader('Metadata-Flavor', 'Google');
    if (!isLoopbackHost(req.headers.host, (server.address() as AddressInfo).port)) return res.writeHead(421).end();
    if (req.method !== 'GET') return res.writeHead(405).end();
    let path: string;
    let recursive: boolean;
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      path = decodeURIComponent(url.pathname);
      recursive = url.searchParams.get('recursive') === 'true';
    } catch {
      return res.writeHead(400).end();
    }
    if (path === '/') return res.writeHead(200).end();
    // As Google's: a page cannot send this header, so nothing a browser opens reads the token.
    if (req.headers['metadata-flavor'] !== 'Google') return res.writeHead(403).end();
    const found = path.startsWith(V1) ? at(path.slice(V1.length).replace(/\/+$/, ''), recursive) : undefined;
    if (found === undefined) return res.writeHead(404).end();
    if (typeof found === 'string') return res.writeHead(200, { 'Content-Type': 'application/text' }).end(found);
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(found));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { host: `127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
