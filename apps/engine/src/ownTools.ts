// A person's own tools reaching Ghostaff (docs/plans/ongoing/use-from-your-own-tools.md): a remote MCP
// server at `/mcp` that Claude Code, or any MCP client, adds once and signs in to as the person.
//
// - Sign-in is Supabase Auth's OAuth 2.1 server: the client finds it through this resource's metadata
//   (RFC 9728), registers itself there, and the person approves it on the app's `/autorizar` screen. The
//   token it gets is the person's, issued to that client (its `client_id` claim); the engine's other routes
//   refuse such a token (app.ts), so this door can do only what is served here.
// - What is served: the tools that read of the connected accounts of every organisation the person owns,
//   named `<organisation slug>__<tool>`. Nothing that writes, so no call from here needs an approval card.
// - Every call is noted before it runs (who, which client, which organisation, which tool; never its input
//   or what it read), and a call that can't be noted doesn't run.
//
// Stateless: one MCP server and transport per request, as the SDK asks for a server without sessions.

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { bearer } from './googleCaller';
import { log, nameOnly } from './log';
import { readOnly } from './runTools';
import { type AgentTools, NO_TOOLS, type ToolSpec } from './tools';
import { exposedName } from './toolServer';

export interface OwnedOrg {
  id: string;
  slug: string;
  name: string;
}

export interface OutsideCall {
  orgId: string;
  userId: string;
  clientId: string;
  tool: string;
}

export interface OwnToolsStore {
  /** The organisations `userId` is an owner of. */
  ownedOrgs(userId: string): Promise<OwnedOrg[]>;
  /** Notes one call from outside; throws if it can't. */
  recordCall(call: OutsideCall): Promise<void>;
}

export interface OwnToolsDeps {
  store: OwnToolsStore;
  /** The person behind a token Supabase's OAuth server issued, and the client it went to; null for any other token. */
  callerFromToken(token: string): Promise<{ userId: string; clientId: string } | null>;
  /** An organisation's connected accounts' tools. Only those that read are served, whatever this returns. */
  toolsOf(orgId: string): Promise<AgentTools>;
  /** The engine's public address, without a trailing slash. */
  publicUrl: string;
  /** The authorization server: `<SUPABASE_URL>/auth/v1`. */
  authServer: string;
}

/** The path the MCP server answers on. */
export const OWN_TOOLS_PATH = '/mcp';

/** RFC 9728's metadata for this resource, at `/.well-known/oauth-protected-resource[/mcp]`. */
export function resourceMetadata(deps: Pick<OwnToolsDeps, 'publicUrl' | 'authServer'>) {
  return {
    resource: `${deps.publicUrl}${OWN_TOOLS_PATH}`,
    authorization_servers: [deps.authServer],
    bearer_methods_supported: ['header'],
    resource_name: 'Ghostaff',
  };
}

const metadataUrl = (deps: Pick<OwnToolsDeps, 'publicUrl'>) => `${deps.publicUrl}/.well-known/oauth-protected-resource${OWN_TOOLS_PATH}`;

/** A tool's name from outside: its organisation's slug first, cut to fit Claude Code's limit like a reply's tools. */
export function outsideName(slug: string, tool: string): string {
  return exposedName(`${slug}__${tool}`);
}

interface Served {
  org: OwnedOrg;
  spec: ToolSpec;
  tools: AgentTools;
}

/** How long a person's tools are kept between requests: listing a maker's MCP server on every request would be slow. */
const KEEP_MS = 60_000;
const kept = new Map<string, { served: Map<string, Served>; at: number }>();

/** Only for tests: forget every person's kept tools. */
export function forgetKeptOwnTools(): void {
  kept.clear();
}

async function servedFor(deps: OwnToolsDeps, userId: string): Promise<Map<string, Served>> {
  const now = Date.now();
  for (const [id, k] of kept) if (now - k.at > KEEP_MS) kept.delete(id);
  const hit = kept.get(userId);
  if (hit) return hit.served;
  const orgs = await deps.store.ownedOrgs(userId);
  let complete = true;
  const each = await Promise.all(
    orgs.map(async (org) => {
      const tools = await deps.toolsOf(org.id).then(readOnly, (e: unknown) => {
        // One organisation's accounts failing to be read leaves its tools out, not the others'.
        log.error('engine.ownTools.tools.read.failed', { org: org.id, error: nameOnly(e) });
        complete = false;
        return NO_TOOLS;
      });
      return { org, tools };
    }),
  );
  const served = new Map<string, Served>();
  for (const { org, tools } of each) for (const spec of tools.specs) served.set(outsideName(org.slug, spec.name), { org, spec, tools });
  if (complete) kept.set(userId, { served, at: now });
  return served;
}

const unauthorized = (deps: OwnToolsDeps) =>
  new Response(JSON.stringify({ error: 'unauthorized', message: 'sign in to Ghostaff first' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json', 'WWW-Authenticate': `Bearer resource_metadata="${metadataUrl(deps)}"` },
  });

/** One request to `/mcp`. */
export async function handleOwnTools(deps: OwnToolsDeps, req: Request): Promise<Response> {
  const token = bearer(req.headers.get('Authorization') ?? undefined);
  const caller = token ? await deps.callerFromToken(token).catch(() => null) : null;
  if (!caller) return unauthorized(deps);
  // No sessions, so no stream to open or end.
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });

  const mcp = new Server({ name: 'ghostaff', version: '1.0.0' }, { capabilities: { tools: {} } });
  mcp.setRequestHandler(ListToolsRequestSchema, async () => {
    const served = await servedFor(deps, caller.userId);
    return {
      tools: [...served].map(([name, s]) => ({
        name,
        description: `${s.org.name}: ${s.spec.description}`,
        inputSchema: s.spec.input_schema,
        annotations: { readOnlyHint: true },
      })),
    };
  });
  mcp.setRequestHandler(CallToolRequestSchema, async (call) => {
    const served = await servedFor(deps, caller.userId);
    const s = served.get(call.params.name);
    if (!s) return { content: [{ type: 'text', text: `No existe la herramienta ${call.params.name}.` }], isError: true };
    try {
      await deps.store.recordCall({ orgId: s.org.id, userId: caller.userId, clientId: caller.clientId, tool: s.spec.name });
    } catch (e) {
      log.error('engine.ownTools.call.record.failed', { org: s.org.id, tool: s.spec.name, error: nameOnly(e) });
      return { content: [{ type: 'text', text: 'Ghostaff no ha podido anotar la llamada, así que no la ha hecho. Prueba otra vez en un momento.' }], isError: true };
    }
    log.info('engine.ownTools.call.started', { org: s.org.id, user: caller.userId, client: caller.clientId, tool: s.spec.name });
    const out = await s.tools.run(s.spec.name, call.params.arguments ?? {}).catch((e: unknown) => {
      // Never what it threw: it could quote a secret.
      log.error('engine.ownTools.call.failed', { org: s.org.id, tool: s.spec.name, error: nameOnly(e) });
      return { content: 'La herramienta ha fallado. Prueba otra vez en un momento.', isError: true };
    });
    return { content: [{ type: 'text', text: out.content }], isError: out.isError };
  });

  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await mcp.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    await mcp.close().catch(() => {});
  }
}

/** The client a Supabase OAuth token was issued to (its `client_id` claim), or null for a token the app signed in with. Reads, never verifies: verify the token first. */
export function oauthClientOf(token: string): string | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { client_id?: unknown };
    return typeof claims.client_id === 'string' && claims.client_id.length > 0 ? claims.client_id : null;
  } catch {
    return null;
  }
}

/** The store over Supabase, as the engine (service role). */
export function supabaseOwnToolsStore(admin: SupabaseClient): OwnToolsStore {
  return {
    async ownedOrgs(userId) {
      const { data, error } = await admin
        .from('memberships')
        .select('org_id, organizations(slug, name)')
        .eq('user_id', userId)
        .eq('role', 'owner')
        .returns<{ org_id: string; organizations: { slug: string; name: string } | null }[]>();
      if (error) throw error;
      return (data ?? []).flatMap((m) => (m.organizations ? [{ id: m.org_id, slug: m.organizations.slug, name: m.organizations.name }] : []));
    },
    async recordCall(call) {
      const { error } = await admin
        .from('outside_tool_calls')
        .insert({ org_id: call.orgId, user_id: call.userId, client_id: call.clientId, tool: call.tool });
      if (error) throw error;
    },
  };
}
