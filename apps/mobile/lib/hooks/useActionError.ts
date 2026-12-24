import { saysNoConnection } from '@ghostaff/shared';
import { useState } from 'react';
import { useOnBack } from '../connection';

/** What went wrong with something the person did on a screen. That there was no connection is forgotten once it is back. */
export function useActionError() {
  const state = useState<string | null>(null);
  const [, setError] = state;
  useOnBack(() => setError((e) => (e && saysNoConnection(e) ? null : e)));
  return state;
}
