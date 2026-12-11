import type { AccountConnectResult } from '@ghostaff/shared';
import { finishBankConnect, startBankConnect } from '@ghostaff/shared/services';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import { openAuthWindow } from '../authWindow';
import { success } from '../haptics';
import { appLink } from '../url';
import { useConnections, useEngine } from './useConnections';

// Connecting a bank by signing in there (docs/plans/ongoing/personal-finance.md), from Conexiones › Banco and from
// an agent's card in a chat, built as useAccountConnect is: the engine sends the browser back to `returnPath` in the
// app with the bank's `state` and `code`, which we hand back to finish the connect signed in, or with how it ended
// (?result=denied|failed). Closing the bank's page says nothing (null), as with every other account.
// The engine's refusals (outside the preview, no Enable Banking app) are thrown, for bankErrorMessage.

export function useBankConnect(orgId: string | null) {
  const engine = useEngine();
  const { reload } = useConnections(orgId);
  /** The bank being connected, by its name. */
  const [busy, setBusy] = useState<string | null>(null);

  const connect = useCallback(
    async (bank: string, returnPath: string): Promise<AccountConnectResult | null> => {
      if (!engine || !orgId) return null;
      // On the web, before the first await: a window opened later is blocked.
      const signInWindow = openAuthWindow();
      setBusy(bank);
      try {
        const returnTo = appLink(returnPath);
        const { url } = await startBankConnect(engine, { orgId, bank, returnTo });
        const res = await WebBrowser.openAuthSessionAsync(url, returnTo, signInWindow.options);
        let result: AccountConnectResult | null = null; // they closed the bank's page
        if (res.type === 'success') {
          const q = Linking.parse(res.url).queryParams ?? {};
          result =
            typeof q.state === 'string' && typeof q.code === 'string'
              ? await finishBankConnect(engine, { state: q.state, code: q.code })
              : q.result === 'denied'
                ? 'denied'
                : 'failed';
        }
        if (result === 'ok') success();
        return result;
      } catch (e) {
        signInWindow.close();
        throw e;
      } finally {
        // Every screen showing connections reads them again, a finish that failed on the way back included: the
        // engine may have kept the bank before the answer was lost.
        await reload();
        setBusy(null);
      }
    },
    [engine, orgId, reload],
  );

  return { connect, busy, ready: !!engine && !!orgId };
}
