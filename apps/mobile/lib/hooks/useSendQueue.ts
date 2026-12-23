import { useEffect } from 'react';
import { useAuth } from '../auth/AuthContext';
import { startSendQueue } from '../sendQueue';
import { useEngine } from './useConnections';

/** Sends what the signed-in person has waiting, while the app is open. Mounted once, in the signed-in layout. */
export function useSendQueue(): void {
  const engine = useEngine();
  const me = useAuth().session?.user.id;
  useEffect(() => (me && engine ? startSendQueue(me, engine) : undefined), [me, engine]);
}
