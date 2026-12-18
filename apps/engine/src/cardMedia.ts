// The videos and pictures on a card, played inside the app (docs/plans/ongoing/card-media.md): a decision's or
// a tray item's `medios`. Nothing is copied into Ghostaff. A file stays in the organisation's own bucket, and the
// engine signs a link to it that ends in an hour, as the organisation's own Google Cloud account: a file that
// account can't read stays closed, whatever address an agent wrote. Who may ask is the database's answer: the
// card is read as the person, under its row's own policy. An Instagram post needs no link.

import { createHash } from 'node:crypto';
import { bucketObject, ownImageName, playableMedia } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CloudAccountDeps } from './cloudAccounts';
import { Refusal } from './connections';
import { isUuid } from './files';

/** How long a link opens: enough to watch on, little enough that one passed on soon stops. */
export const LINK_SECONDS = 3600;

export interface CardMediaDeps {
  /** The database as the signed-in person, row-level security included. */
  asPerson(accessToken: string): SupabaseClient;
  /** The organisations' Google Cloud accounts; null when off. */
  cloud: CloudAccountDeps | null;
  /**
   * A link to the newest image named `name` that the agent `agentSlug` posted in its chats (an `imagen:` address,
   * agent-images.md); null when there is none. Kept in Ghostaff's own bucket, so it needs no Google Cloud account.
   */
  ownImage?(orgId: string, agentSlug: string, name: string): Promise<string | null>;
  now?(): Date;
}

/** A file's address as the card has it, and the link that opens it now. */
export interface MediaLink {
  url: string;
  link: string;
}

const CARDS = {
  decision: { table: 'decisions', column: 'media' },
  'tray-item': { table: 'tray_items', column: 'content' },
} as const;

/** The links of every file on one card, for a person who sees it. */
export async function cardMediaLinks(deps: CardMediaDeps, accessToken: string, card: string, id: string): Promise<{ links: MediaLink[] }> {
  const at = card === 'decision' || card === 'tray-item' ? CARDS[card] : null;
  if (!at || !isUuid(id)) throw new Refusal(400, 'bad_request', 'card must be decision or tray-item, with its id');
  const { data, error } = await deps
    .asPerson(accessToken)
    .from(at.table)
    .select(`org_id, ${card === 'decision' ? 'agent:proposed_by, ' : ''}value:${at.column}`)
    .eq('id', id)
    .maybeSingle<{ org_id: string; agent?: string; value: unknown }>();
  if (error) throw error;
  if (!data) throw new Refusal(404, 'not_found', 'card not found');
  const media = playableMedia(at.column === 'content' ? (data.value as { media?: unknown } | null)?.media : data.value);
  // An agent's own image is a decision's only: a tray item's agent is not on its row. Left without a link, it shows as not opened.
  const own = media.flatMap((m) => {
    const name = m.kind === 'image' ? ownImageName(m.url) : null;
    return name && data.agent ? [{ url: m.url, name, agent: data.agent }] : [];
  });
  const files = media.filter((m) => m.kind !== 'instagram' && bucketObject(m.url));
  const ownLinks = deps.ownImage
    ? (await Promise.all(own.map(async (m) => ({ url: m.url, link: await deps.ownImage!(data.org_id, m.agent, m.name) })))).filter((l): l is MediaLink => l.link !== null)
    : [];
  if (!files.length) return { links: ownLinks };
  const account = deps.cloud && (await deps.cloud.store.get({ orgId: data.org_id, agentId: null }));
  if (!deps.cloud || !account) throw new Refusal(409, 'no_cloud_account', 'the organisation has no Google Cloud account connected');
  const cloud = deps.cloud;
  const now = deps.now?.() ?? new Date();
  return { links: [...ownLinks, ...(await Promise.all(files.map(async (m) => ({ url: m.url, link: await signedLink(cloud, account.email, m.url, now) }))))] };
}

const hex = (s: string) => createHash('sha256').update(s).digest('hex');
/** As Google canonicalises: everything but letters, digits and `-_.~` escaped. */
const escaped = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * A V4 signed URL for a `gs://` address, signed by Google as `email` (IAM signBlob: no key exists).
 * https://cloud.google.com/storage/docs/authentication/signatures
 */
export async function signedLink(cloud: Pick<CloudAccountDeps, 'call'>, email: string, address: string, now: Date): Promise<string> {
  const at = bucketObject(address);
  if (!at) throw new Error('not a gs:// address');
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const scope = `${stamp.slice(0, 8)}/auto/storage/goog4_request`;
  const path = `/${at.bucket}/${at.object.split('/').map(escaped).join('/')}`;
  const query = [
    ['X-Goog-Algorithm', 'GOOG4-RSA-SHA256'],
    ['X-Goog-Credential', `${email}/${scope}`],
    ['X-Goog-Date', stamp],
    ['X-Goog-Expires', String(LINK_SECONDS)],
    ['X-Goog-SignedHeaders', 'host'],
  ]
    .map(([k, v]) => `${k}=${escaped(v!)}`)
    .join('&');
  const request = ['GET', path, query, 'host:storage.googleapis.com\n', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['GOOG4-RSA-SHA256', stamp, scope, hex(request)].join('\n');
  const res = await cloud.call('POST', `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${email}:signBlob`, {
    payload: Buffer.from(toSign).toString('base64'),
  });
  if (res.status === 403 || res.status === 404) throw new Refusal(503, 'media_not_ready', `no signature as ${email}: ${res.status}`);
  const signed = (res.data as { signedBlob?: string } | null)?.signedBlob;
  if (res.status !== 200 || !signed) throw new Error(`no signature as the organisation's account: ${res.status}`);
  return `https://storage.googleapis.com${path}?${query}&X-Goog-Signature=${Buffer.from(signed, 'base64').toString('hex')}`;
}
