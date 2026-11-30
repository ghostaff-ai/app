import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { listShareTargets } from '../src/services';

// Where the share sheet sends things (share-sheet.md).

const PERSONAL = 'org-personal';
const ACME = 'org-acme';
const OTHER = 'org-other';

/** A real supabase-js client answering each table or function from `answers`, recording what it asked. */
function fakeClient(answers: Record<string, (url: URL, body: unknown) => unknown>) {
  const asked: URL[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    asked.push(url);
    const name = url.pathname.replace(/^\/rest\/v1\/(rpc\/)?/, '');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    return new Response(JSON.stringify(answers[name]!(url, body)), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { client: createClient('http://supabase.test', 'anon-key', { global: { fetch }, auth: { persistSession: false } }), asked };
}

const membership = (id: string, name: string, kind: 'personal' | 'company') => ({ role: 'owner', display_name: 'Jaime', organizations: { id, slug: id, name, kind, logo_path: null } });

describe('listShareTargets', () => {
  it('lists each space with its main agent, personal first, only where the person may talk to it', async () => {
    const { client, asked } = fakeClient({
      memberships: () => [membership(ACME, 'Acme', 'company'), membership(OTHER, 'Otra', 'company'), membership(PERSONAL, 'Personal', 'personal')],
      agents: () => [
        { id: 'a-personal', org_id: PERSONAL, name: 'Dirección' },
        { id: 'a-acme', org_id: ACME, name: 'Dirección' },
        { id: 'a-other', org_id: OTHER, name: 'Dirección' },
      ],
      my_agent_levels: (_url, body) => {
        const org = (body as { target_org: string }).target_org;
        return [{ agent_id: `a-${org.slice(4)}`, level: org === OTHER ? 'read' : 'talk' }];
      },
    });
    expect(await listShareTargets(client, 'user-1')).toEqual([
      { orgId: PERSONAL, orgName: 'Personal', kind: 'personal', agentId: 'a-personal', agentName: 'Dirección' },
      { orgId: ACME, orgName: 'Acme', kind: 'company', agentId: 'a-acme', agentName: 'Dirección' },
    ]);
    const agents = asked.find((u) => u.pathname === '/rest/v1/agents')!;
    expect(agents.searchParams.get('is_main')).toBe('eq.true');
  });

  it('asks nothing more when the person has no space', async () => {
    const { client, asked } = fakeClient({ memberships: () => [] });
    expect(await listShareTargets(client, 'user-1')).toEqual([]);
    expect(asked).toHaveLength(1);
  });
});
