// A company's logo (Álvaro, 2026-11-28): in the private bucket `avatars` at
// orgs/<org>/<random>.<ext> (supabase/migrations/20261129200000_organization_
// name_and_logo.sql), beside the profile photos. It comes from the app (an
// owner picks a photo in Empresa → «Nombre y logo») or from a photo sent in a
// chat, when an owner approves Secretaría's proposal (settings_set_logo). Either
// way the engine stores the bytes and the owner's own session points the
// company at them, through set_organization_logo, so the database checks the
// owner exactly as for any other setting; the one before goes.

import { randomUUID } from 'node:crypto';
import { type DocumentPart, isDocumentPart, type MessagePart } from '@ghostaff/shared';
import { type LogoAccess, SettingError } from '@ghostaff/shared/services';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AVATARS_BUCKET } from './avatars';
import { FILES_BUCKET } from './files';
import { Refusal } from './connections';
import { readAtMost } from './transcribe';

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export interface LogoStore {
  put(path: string, bytes: Uint8Array, mediaType: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Points the company at `path` (null: none) as the person `person` is signed in as; returns the path it had. */
  setPath(person: SupabaseClient, orgId: string, path: string | null): Promise<string | null>;
  /** The photos people sent in a conversation, newest first. */
  threadPhotos(threadId: string): Promise<DocumentPart[]>;
  /** A chat file's bytes. */
  readFile(path: string): Promise<Uint8Array>;
}

/** The database's refusals in the engine's words. */
function refused(e: unknown): never {
  const code = (e as { code?: unknown })?.code;
  if (code === '42501') throw new Refusal(403, 'not_owner', 'only an owner changes the logo');
  if (code === '22023') throw new Refusal(409, 'not_a_company', 'only a company has a logo');
  throw e;
}

/** Stores the bytes as the company's logo, as `person`; the one before goes. The database's refusal comes through as it is. */
async function useBytes(store: LogoStore, person: SupabaseClient, orgId: string, bytes: Uint8Array, mediaType: string): Promise<string> {
  const ext = TYPES[mediaType];
  if (!ext) throw new Refusal(415, 'unsupported', 'a logo must be JPEG, PNG or WebP');
  if (bytes.byteLength === 0) throw new Refusal(400, 'bad_request', 'no logo');
  if (bytes.byteLength > MAX_BYTES) throw new Refusal(413, 'too_large', 'logo over 5 MB');
  const path = `orgs/${orgId}/${randomUUID()}.${ext}`;
  await store.put(path, bytes, mediaType);
  const before = await store.setPath(person, orgId, path).catch(async (e: unknown) => {
    await store.remove(path).catch(() => {});
    throw e;
  });
  if (before && before !== path) await store.remove(before).catch(() => {});
  return path;
}

/** The logo an owner sends from the app. */
export async function setLogo(
  store: LogoStore | undefined,
  person: SupabaseClient,
  orgId: string,
  file: { contentType: string | undefined; contentLength: string | undefined; body: ReadableStream<Uint8Array> | null },
): Promise<{ logoPath: string }> {
  if (!store) throw new Refusal(503, 'logos_off', 'logos are not configured on this engine');
  const mediaType = (file.contentType ?? '').split(';')[0]!.trim().toLowerCase();
  if (!TYPES[mediaType]) throw new Refusal(415, 'unsupported', 'a logo must be JPEG, PNG or WebP');
  if (Number(file.contentLength) > MAX_BYTES) throw new Refusal(413, 'too_large', 'logo over 5 MB');
  const bytes = await readAtMost(file.body, MAX_BYTES, () => new Refusal(413, 'too_large', 'logo over 5 MB'));
  return { logoPath: await useBytes(store, person, orgId, bytes, mediaType).catch(refused) };
}

async function dropLogo(store: LogoStore, person: SupabaseClient, orgId: string): Promise<void> {
  const before = await store.setPath(person, orgId, null);
  if (before) await store.remove(before).catch(() => {});
}

/** Takes the company's logo away: its initial again. */
export async function removeLogo(store: LogoStore | undefined, person: SupabaseClient, orgId: string): Promise<{ logoPath: null }> {
  if (!store) throw new Refusal(503, 'logos_off', 'logos are not configured on this engine');
  await dropLogo(store, person, orgId).catch(refused);
  return { logoPath: null };
}

/** A photo that can be a logo: an image of the organisation's, small enough. */
const usable = (orgId: string) => (p: DocumentPart) => !!TYPES[p.mediaType] && p.size <= MAX_BYTES && p.path.startsWith(`${orgId}/`);

/** The logo as a settings tool reaches it: the photos of one conversation, acting as `person` (settings.ts, actions.ts). */
export function logoAccess(store: LogoStore, person: SupabaseClient, orgId: string, threadId: string): LogoAccess {
  const photos = async () => (await store.threadPhotos(threadId)).filter(usable(orgId));
  return {
    photos: async () => [...new Set((await photos()).map((p) => p.name))],
    async use(name) {
      const photo = (await photos()).find((p) => p.name === name);
      if (!photo) throw new SettingError('No veo esa foto en esta conversación.');
      await useBytes(store, person, orgId, await store.readFile(photo.path), photo.mediaType);
    },
    remove: () => dropLogo(store, person, orgId),
  };
}

/** How far back a conversation is looked through for a photo. */
const PHOTO_MESSAGES = 200;

export function supabaseLogoStore(admin: SupabaseClient): LogoStore {
  const logos = () => admin.storage.from(AVATARS_BUCKET);
  return {
    async put(path, bytes, mediaType) {
      const { error } = await logos().upload(path, bytes, { contentType: mediaType, upsert: false });
      if (error) throw error;
    },
    async remove(path) {
      const { error } = await logos().remove([path]);
      if (error) throw error;
    },
    async setPath(person, orgId, path) {
      const { data, error } = await person.rpc('set_organization_logo', { target: orgId, new_path: path });
      if (error) throw error;
      return (data as string | null) ?? null;
    },
    async threadPhotos(threadId) {
      const { data, error } = await admin
        .from('messages')
        .select('parts')
        .eq('thread_id', threadId)
        .eq('author_kind', 'person')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(PHOTO_MESSAGES);
      if (error) throw error;
      return ((data ?? []) as Array<{ parts: MessagePart[] | null }>).flatMap((m) => (m.parts ?? []).filter(isDocumentPart));
    },
    async readFile(path) {
      const { data, error } = await admin.storage.from(FILES_BUCKET).download(path);
      if (error || !data) throw error ?? new Error('file missing');
      return new Uint8Array(await data.arrayBuffer());
    },
  };
}
