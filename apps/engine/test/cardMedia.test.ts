import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { type CardMediaDeps, cardMediaLinks, signedLink } from '../src/cardMedia';
import type { CloudAccountDeps, CloudIdentity, GoogleCall } from '../src/cloudAccounts';
import { MemoryVault } from '../src/vault';

const ORG = '7f3a9c1e-1234-4abc-8def-0123456789ab';
const CARD = '20000000-0000-4000-8000-000000000001';
const EMAIL = 'org-7f3a9c1e12344abc8def0123@ghostaff-tenants-beta.iam.gserviceaccount.com';
const NOW = new Date('2026-12-12T10:00:00.000Z');

/** The database as a person: the rows they see, by table. What row-level security hides isn't in it. */
const seen = (rows: Record<string, { org_id: string; agent?: string; value: unknown } | undefined>, tokens: string[] = []) => (token: string) => {
  tokens.push(token);
  return { from: (table: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: rows[table] ?? null, error: null }) }) }) }) } as unknown as SupabaseClient;
};

function cloud(status = 200, account: string | null = EMAIL) {
  const calls: { url: string; body: unknown }[] = [];
  const call: GoogleCall = async (_m, url, body) => {
    calls.push({ url, body });
    return { status, data: status === 200 ? { signedBlob: Buffer.from('firma').toString('base64') } : {} };
  };
  const deps = { call, store: { get: async (w: CloudIdentity) => (w.orgId === ORG && w.agentId === null && account ? { email: account, uniqueId: '1' } : null), put: async () => {} } } as unknown as CloudAccountDeps;
  return { deps, calls };
}

const deps = (over: Partial<CardMediaDeps>): CardMediaDeps => ({ asPerson: seen({}), cloud: cloud().deps, now: () => NOW, ...over });
const VIDEO = { kind: 'video', url: 'gs://org-reels/videos/a b(1).mp4' };
const REEL = { kind: 'instagram', url: 'https://www.instagram.com/reel/DfqkDKXRWe5/' };

describe('cardMediaLinks', () => {
  it('signs each file as the organisation’s own account, reading the card as the person', async () => {
    const g = cloud();
    const tokens: string[] = [];
    const { links } = await cardMediaLinks(deps({ asPerson: seen({ decisions: { org_id: ORG, value: [VIDEO, REEL] } }, tokens), cloud: g.deps }), 'ana', 'decision', CARD);
    expect(tokens).toEqual(['ana']);
    expect(links).toHaveLength(1);
    expect(links[0]!.url).toBe(VIDEO.url);
    expect(links[0]!.link).toMatch(/^https:\/\/storage\.googleapis\.com\/org-reels\/videos\/a%20b%281%29\.mp4\?X-Goog-Algorithm=GOOG4-RSA-SHA256&/);
    expect(links[0]!.link).toContain(`&X-Goog-Expires=3600&`);
    expect(links[0]!.link.endsWith(`&X-Goog-Signature=${Buffer.from('firma').toString('hex')}`)).toBe(true);
    expect(g.calls.map((c) => c.url)).toEqual([`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${EMAIL}:signBlob`]);
  });

  it('links the decision agent’s own image (imagen:) without Google, and leaves one it can’t find unopened', async () => {
    const g = cloud(200, null);
    const asked: string[] = [];
    const ownImage = async (orgId: string, slug: string, name: string) => (asked.push(`${orgId}:${slug}:${name}`), name === 'Portada.png' ? 'https://supabase/portada' : null);
    const media = [
      { kind: 'image', url: 'imagen:Portada.png' },
      { kind: 'image', url: 'imagen:Otra.png' },
    ];
    const { links } = await cardMediaLinks(deps({ asPerson: seen({ decisions: { org_id: ORG, agent: 'productor', value: media } }), cloud: g.deps, ownImage }), 'ana', 'decision', CARD);
    expect(links).toEqual([{ url: 'imagen:Portada.png', link: 'https://supabase/portada' }]);
    expect(asked).toEqual([`${ORG}:productor:Portada.png`, `${ORG}:productor:Otra.png`]);
    expect(g.calls).toEqual([]);
    // A tray item names no agent: its own image stays unopened.
    const tray = await cardMediaLinks(deps({ asPerson: seen({ tray_items: { org_id: ORG, value: { media } } }), ownImage }), 't', 'tray-item', CARD);
    expect(tray).toEqual({ links: [] });
  });

  it('reads a tray item’s from its content, and asks Google nothing for Instagram alone', async () => {
    const g = cloud();
    const at = (media: unknown) => deps({ asPerson: seen({ tray_items: { org_id: ORG, value: { title: 'x', media } } }), cloud: g.deps });
    expect(await cardMediaLinks(at([REEL]), 't', 'tray-item', CARD)).toEqual({ links: [] });
    expect(g.calls).toEqual([]);
    expect((await cardMediaLinks(at([VIDEO]), 't', 'tray-item', CARD)).links).toHaveLength(1);
  });

  it('is nothing to who does not see the card, and says why it can’t sign', async () => {
    const rows = seen({ decisions: { org_id: ORG, value: [VIDEO] } });
    await expect(cardMediaLinks(deps({}), 'zoe', 'decision', CARD)).rejects.toMatchObject({ status: 404 });
    await expect(cardMediaLinks(deps({}), 'ana', 'agents', CARD)).rejects.toMatchObject({ status: 400 });
    await expect(cardMediaLinks(deps({}), 'ana', 'decision', '1 or 1=1')).rejects.toMatchObject({ status: 400 });
    await expect(cardMediaLinks(deps({ asPerson: rows, cloud: cloud(200, null).deps }), 'ana', 'decision', CARD)).rejects.toMatchObject({ status: 409, code: 'no_cloud_account' });
    await expect(cardMediaLinks(deps({ asPerson: rows, cloud: null }), 'ana', 'decision', CARD)).rejects.toMatchObject({ status: 409 });
    await expect(cardMediaLinks(deps({ asPerson: rows, cloud: cloud(403).deps }), 'ana', 'decision', CARD)).rejects.toMatchObject({ status: 503 });
  });
});

it('signs the request Google checks: method, path, query and host', async () => {
  const g = cloud();
  const link = new URL(await signedLink(g.deps, EMAIL, 'gs://org-reels/v.mp4', NOW));
  const query = link.search.slice(1).split('&X-Goog-Signature=')[0]!;
  const request = `GET\n/org-reels/v.mp4\n${query}\nhost:storage.googleapis.com\n\nhost\nUNSIGNED-PAYLOAD`;
  const signed = Buffer.from((g.calls[0]!.body as { payload: string }).payload, 'base64').toString();
  expect(signed).toBe(`GOOG4-RSA-SHA256\n20261212T100000Z\n20261212/auto/storage/goog4_request\n${createHash('sha256').update(request).digest('hex')}`);
});

it('GET /cards/:kind/:id/media is for a signed-in person', async () => {
  const app = createApp({
    store: {} as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async (t: string) => (t === 'ana' ? 'ana' : null),
    accounts: {} as never,
    actions: {} as never,
    cardMedia: deps({ asPerson: seen({ decisions: { org_id: ORG, value: [VIDEO] } }) }),
  } as unknown as Parameters<typeof createApp>[0]);
  const get = (token?: string) => app.request(`/cards/decision/${CARD}/media`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  expect((await get()).status).toBe(401);
  const res = await get('ana');
  expect(res.status).toBe(200);
  expect(((await res.json()) as { links: unknown[] }).links).toHaveLength(1);
});
