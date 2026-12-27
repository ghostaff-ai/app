import type { EngineAccess } from '@ghostaff/shared/services';
import { markThreadRead, sendPushes } from '@ghostaff/shared/services';
import { supabase } from '../supabase';
import { registeredToken } from './registeredToken';

/**
 * Marks the chat read, and has its push taken off the person's other phones, if one may be there. This phone took its
 * own away on opening the chat (PushProvider), so it says which one it is. Never throws: the next message or visit
 * marks it again, and the engine's next round sends what this didn't.
 */
export async function markChatRead(engine: EngineAccess | null, threadId: string): Promise<void> {
  try {
    const elsewhere = await markThreadRead(supabase, threadId, await registeredToken());
    if (elsewhere && engine) await sendPushes(engine);
  } catch {
    // Nothing to repair here: see above.
  }
}
