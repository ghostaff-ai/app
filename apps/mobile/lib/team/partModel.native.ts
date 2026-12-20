import type { GhostPart } from '@ghostaff/shared';
import { ghostPartUrl } from '@ghostaff/shared/services';
import { Directory, File, Paths } from 'expo-file-system';
import { supabase } from '../supabase';

// Where a worn part's model is read from on a phone (ghost-creator.md): downloaded from the public bucket the first
// time it is worn and kept in the app's cache, so it is fetched once. The file's name changes with its content, so a
// kept copy is never stale; the system may clear the cache, and then it is downloaded again. A download goes to a
// side name first and takes the model's name only once it is whole (its size is the one public.ghost_parts gives), so
// a download cut halfway is never read as the part.

const folder = () => new Directory(Paths.cache, 'ghost-parts');

export async function partModelUri(part: GhostPart): Promise<string> {
  const dir = folder();
  const kept = new File(dir, part.model);
  if (kept.exists && kept.size === part.bytes) return kept.uri;
  dir.create({ intermediates: true, idempotent: true });
  const partial = new File(dir, `${part.model}.download`);
  const got = await File.downloadFileAsync(ghostPartUrl(supabase, part), partial, { idempotent: true });
  const size = got.size;
  if (size !== part.bytes) {
    got.delete();
    throw new Error(`the ${part.part} model came cut: ${size} of ${part.bytes} bytes`);
  }
  if (kept.exists) kept.delete();
  got.move(kept);
  return kept.uri;
}
