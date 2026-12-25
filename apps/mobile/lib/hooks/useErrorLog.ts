import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { errorsAt, noteError, sendErrorsTo } from '../errorLog';
import { useEngine } from './useConnections';

/** Says to the error log where the person is and whom to send as. Once, inside the sign-in. */
export function useErrorLog(): void {
  const engine = useEngine();
  const path = usePathname();
  useEffect(() => errorsAt(path), [path]);
  useEffect(() => sendErrorsTo(engine), [engine]);
}

/** Notes that a screen had nothing to show («No encontramos este agente»), once each time it says so. */
export function useDeadEnd(what: string | false): void {
  useEffect(() => {
    if (what) noteError('dead_end', what);
  }, [what]);
}
