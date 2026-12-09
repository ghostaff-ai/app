// A person correcting, forgetting and restoring a file of a memory store from the app, and its history
// (docs/plans/ongoing/agent-memory.md, «The screens» and decision 5). The stores are folders of the
// record (memory.ts); an edit is one commit on the record's head, made only if the file is still the
// blob the person read, then its file in the record's copy, as a memory tool's write is.
//
// Owners edit the organisation's store and every agent's; whoever may see a store reads its history
// (app.ts checks both). Forgetting removes the file from the head: git keeps it in the history, so
// «Deshacer» is a commit that writes it back. History is git's: the commits that touched the file.

import { MAX_MEMORY_CHARS, MAX_MEMORY_FILES, memoryPath } from '@ghostaff/shared';
import { gitBlobSha, type MemoryDeps, type MemoryPlace, placeDir } from './memory';
import type { RecordRepo } from './recordSync';

/** An edit the record refuses, in words for the person: 409 when the file changed meanwhile, 400 otherwise. */
export class MemoryEditRefusal extends Error {
  constructor(
    readonly status: 400 | 409,
    readonly code: 'bad_request' | 'changed' | 'too_long' | 'store_full',
    message: string,
  ) {
    super(message);
  }
}

/** One version of a file: the commit that made it, when, and who signed it. */
export interface MemoryVersion {
  commit: string;
  at: string;
  by: string | null;
}

/** The most versions of a file the app is shown. */
export const MAX_HISTORY = 30;

const COMMIT = /^[0-9a-f]{7,64}$/i;

/** A path inside a store as the app sends it: what memoryPath keeps unchanged, or a refusal. */
function insidePath(raw: unknown): string {
  if (typeof raw !== 'string' || memoryPath(raw) !== raw) throw new MemoryEditRefusal(400, 'bad_request', 'path must be a .md file inside the store');
  return raw;
}

/** What a commit signs in its message, `memoria: <verb> <path> (<who>)`; null when it signs nothing. */
export function signatureOf(message: string): string | null {
  const line = message.split('\n')[0]!.trimEnd();
  if (!line.startsWith('memoria: ') || !line.endsWith(')')) return null;
  let depth = 0;
  for (let i = line.length - 1; i >= 0; i--) {
    if (line[i] === ')') depth++;
    else if (line[i] === '(' && --depth === 0) return line[i - 1] === ' ' ? line.slice(i + 1, -1).trim() || null : null;
  }
  return null;
}

/**
 * Writes `content` at `path` in the store, or forgets the file (`content` null), as one commit signed
 * by the person, only if the file at the record's head is still `base` (its blob; null for no file).
 * Returns the new blob, null once forgotten.
 */
export async function editMemory(
  deps: MemoryDeps,
  repo: RecordRepo,
  ctx: { orgId: string; place: MemoryPlace; userId: string },
  edit: { path: unknown; content: unknown; base: unknown },
): Promise<{ sha: string | null }> {
  const path = insidePath(edit.path);
  // Both said outright: a body that leaves `content` out must not read as «Olvidar».
  if (edit.content !== null && typeof edit.content !== 'string') throw new MemoryEditRefusal(400, 'bad_request', 'content must be text, or null to forget');
  if (edit.base !== null && (typeof edit.base !== 'string' || !/^[0-9a-f]{40}$/i.test(edit.base))) throw new MemoryEditRefusal(400, 'bad_request', 'base must be the blob read, or null');
  const base = edit.base as string | null;
  let next: string | null = null;
  if (typeof edit.content === 'string') {
    if (!edit.content.trim()) throw new MemoryEditRefusal(400, 'bad_request', 'Un recuerdo no puede quedar vacío: para quitarlo, olvídalo.');
    next = edit.content.endsWith('\n') ? edit.content : `${edit.content}\n`;
    if (next.length > MAX_MEMORY_CHARS) throw new MemoryEditRefusal(400, 'too_long', `Tiene ${next.length} caracteres y el máximo es ${MAX_MEMORY_CHARS}: acórtalo.`);
  }
  if (next !== null && base === null && (await deps.store.memoryIndex(ctx.orgId, ctx.place)).length >= MAX_MEMORY_FILES) {
    throw new MemoryEditRefusal(400, 'store_full', `Esta memoria ya tiene ${MAX_MEMORY_FILES} recuerdos: olvida alguno antes.`);
  }

  const full = `${placeDir(ctx.place)}/${path}`;
  const shown = ctx.place.agentId === null ? path : `agentes/${ctx.place.slug}/${path}`;
  const by = (await deps.memberName(ctx.orgId, ctx.userId).catch(() => null)) ?? 'Una persona';
  const verb = next === null ? 'olvidado' : base === null ? 'recuperado' : 'corregido';
  for (let attempt = 0; attempt < 2; attempt++) {
    const head = await repo.head();
    const current = await repo.file(full, head.sha);
    if ((current === null ? null : gitBlobSha(current)) !== base) {
      throw new MemoryEditRefusal(409, 'changed', 'Ha cambiado mientras lo mirabas. Vuelve a abrirlo y mira cómo está ahora.');
    }
    if (current === next) return { sha: base };
    if (await repo.commit(head, [{ path: full, content: next }], `memoria: ${verb} ${shown} (${by})`)) {
      if (next === null) {
        await deps.store.forgetMemory(ctx.orgId, ctx.place, path);
        return { sha: null };
      }
      const sha = gitBlobSha(next);
      await deps.store.saveMemory(ctx.orgId, ctx.place, [{ path, content: next, sha, updatedBy: by }]);
      return { sha };
    }
  }
  throw new MemoryEditRefusal(409, 'changed', 'El registro ha cambiado mientras guardábamos. Inténtalo otra vez.');
}

/** The commits that touched a file of the store, the latest first: who signed each and when. */
export async function memoryHistory(repo: RecordRepo, place: MemoryPlace, rawPath: unknown): Promise<MemoryVersion[]> {
  const path = insidePath(rawPath);
  const head = await repo.head();
  const commits = await repo.history(`${placeDir(place)}/${path}`, head.sha, MAX_HISTORY);
  return commits.map((c) => ({ commit: c.sha, at: c.date, by: signatureOf(c.message) ?? c.author }));
}

/** The file as one commit left it; null when that commit forgot it. */
export async function memoryVersion(repo: RecordRepo, place: MemoryPlace, rawPath: unknown, commit: unknown): Promise<{ content: string | null }> {
  const path = insidePath(rawPath);
  if (typeof commit !== 'string' || !COMMIT.test(commit)) throw new MemoryEditRefusal(400, 'bad_request', 'commit must be a commit sha');
  return { content: await repo.file(`${placeDir(place)}/${path}`, commit) };
}
