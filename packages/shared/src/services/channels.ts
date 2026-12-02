// Ghostaff in WhatsApp and Instagram (docs/plans/ongoing/whatsapp-instagram-channels.md): a person links
// their own WhatsApp or Instagram once, with a code the app hands them, sent from it to Ghostaff's number
// or account. The app writes the code into the message (WhatsApp) or copies it (Instagram's DM links take
// no text); the engine reads it back with `linkCodeIn`, so both sides keep one wording, here.

import type { SupabaseClient } from '@supabase/supabase-js';

export type Channel = 'whatsapp' | 'instagram';

export interface ChannelLink {
  channel: Channel;
  /** The phone in E.164 («+34600111222»), or the Instagram-scoped id. */
  externalId: string;
  /** Where what they send goes; null is their own default, the personal space. */
  spaceId: string | null;
  linkedAt: string;
}

/** The person's own links: at most one per channel. */
export async function listMyChannelLinks(client: SupabaseClient): Promise<ChannelLink[]> {
  const { data, error } = await client
    .from('channel_links')
    .select('channel, external_id, space_id, linked_at')
    .order('channel')
    .returns<{ channel: Channel; external_id: string; space_id: string | null; linked_at: string }[]>();
  if (error) throw error;
  return (data ?? []).map((r) => ({ channel: r.channel, externalId: r.external_id, spaceId: r.space_id, linkedAt: r.linked_at }));
}

/** A one-time code for the caller, valid 15 minutes; it replaces their previous one for that channel. */
export async function startChannelLink(client: SupabaseClient, channel: Channel): Promise<string> {
  const { data, error } = await client.rpc('start_channel_link', { channel });
  if (error) throw error;
  if (typeof data !== 'string') throw new Error('start_channel_link returned no code');
  return data;
}

/** Disconnects the caller's WhatsApp or Instagram. */
export async function removeChannelLink(client: SupabaseClient, channel: Channel): Promise<void> {
  const { error } = await client.rpc('remove_channel_link', { channel });
  if (error) throw error;
}

/** The message the person sends to link: «Hola Ghostaff, vincular K7M2QX». */
export const linkMessage = (code: string) => `Hola Ghostaff, vincular ${code}`;

/**
 * The code in a message that is only a request to link («Hola Ghostaff, vincular K7M2QX», or typed as
 * «vincular k7m2qx»), upper-cased; null for anything else, so a forwarded «hay que vincular cuenta nueva»
 * is kept as text.
 */
export function linkCodeIn(text: string): string | null {
  const m = /^(?:hola\s+ghostaff\s*[,.!]?\s*)?vincular\s+([a-z2-9]{6})\s*[.!]?$/i.exec(text.trim());
  return m ? m[1]!.toUpperCase() : null;
}

/** WhatsApp opened on Ghostaff's number with the linking message written: the person only presses send. */
export function whatsappLinkUrl(number: string, code: string): string {
  const digits = number.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(linkMessage(code))}`;
}

/** A DM to Ghostaff's Instagram account opened: the person pastes the linking message there and sends it. */
export function instagramLinkUrl(username: string): string {
  return `https://ig.me/m/${encodeURIComponent(username.replace(/^@/, ''))}`;
}
