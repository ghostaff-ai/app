import { describeError } from '@ghostaff/shared';
import { exportAddress } from '@ghostaff/shared/services';
import { useState } from 'react';
import { Linking } from 'react-native';
import { DownloadSimple } from '@/components/icons';
import { Button, ErrorText, ListRow, RowIcon } from '@/components/ui';
import { engineUrl, exportsReady } from '@/lib/env';
import { supabase } from '@/lib/supabase';

// «Descargar todo» (leave-and-export.md): everything a space has, in one ZIP the browser downloads.
// Only where the environment offers it (`exportsReady`, lib/env.ts).

function useExport(orgId: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await Linking.openURL(await exportAddress(supabase, engineUrl, orgId));
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, download: () => void download() };
}

/** As a row of a list. The list asks `exportsReady` first: a row that draws nothing would still count as its first. */
export function ExportRow({ orgId }: { orgId: string }) {
  const { busy, error, download } = useExport(orgId);
  return (
    <ListRow
      testID="export-all"
      leading={<RowIcon icon={DownloadSimple} />}
      title="Descargar todo"
      subtitle={error ?? (busy ? 'Preparándolo…' : 'Los chats, los archivos y la memoria, en un ZIP')}
      onPress={download}
    />
  );
}

/** As a quiet button, under a screen's main one. */
export function ExportButton({ orgId }: { orgId: string }) {
  const { busy, error, download } = useExport(orgId);
  if (!exportsReady) return null;
  return (
    <>
      <Button testID="export-all" label="Descargar todo" variant="plain" busy={busy} onPress={download} />
      <ErrorText>{error}</ErrorText>
    </>
  );
}
