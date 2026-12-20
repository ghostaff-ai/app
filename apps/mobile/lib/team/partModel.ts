import type { GhostPart } from '@ghostaff/shared';
import { ghostPartUrl } from '@ghostaff/shared/services';
import { supabase } from '../supabase';

// Where a worn part's model is read from (ghost-creator.md). On the web, straight from the public bucket: the file's
// name changes with its content, so the browser's own cache keeps it and never serves a stale one. Phones keep a copy
// on the phone (partModel.native.ts).

export async function partModelUri(part: GhostPart): Promise<string> {
  return ghostPartUrl(supabase, part);
}
