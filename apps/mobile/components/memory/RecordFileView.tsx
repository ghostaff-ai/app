import { recordSize } from '@ghostaff/shared';
import type { ReactNode } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { Markdown } from '@/components/chat/Markdown';
import { FileText, WarningCircle } from '@/components/icons';
import { Button, Loading, Notice, ScreenTitle } from '@/components/ui';
import { memoryDay, useRecordFile } from '@/lib/hooks/useMemory';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// One file of the whole record, read-only (agent-memory.md decisions 10 and 13): Markdown drawn as the
// chat draws it, any other text as it is, and a file kept without its text (a binary, or over 1 MB)
// only named, with its size. Correcting happens on the memory's own notes, or by asking the main agent.

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, monospace' });

export function RecordFileView({ path }: { path: string | null }): ReactNode {
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const { file, loading, error, reload } = useRecordFile(active?.id ?? null, path);

  if (!path) return <Notice icon={WarningCircle} title="Este archivo no está en el registro" />;
  if (loading && !file) return <Loading />;
  if (error)
    return <Notice icon={WarningCircle} title="No hemos podido abrir el archivo" body={error} action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />} />;
  if (!file) return <Notice icon={WarningCircle} title="Este archivo ya no está" body="Puede que lo hayan movido o borrado del registro." />;

  const cut = path.lastIndexOf('/');
  const name = path.slice(cut + 1);
  const where = cut === -1 ? null : path.slice(0, cut).split('/').join(' › ');
  const meta = [where, memoryDay(file.updatedAt), file.updatedBy, recordSize(file.size)].filter(Boolean).join(' · ');

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{ paddingHorizontal: desktop ? 40 : 20, paddingBottom: 40, paddingTop: desktop ? 40 : 12, maxWidth: DESKTOP_CONTENT_MAX_WIDTH, width: '100%', alignSelf: 'center' }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <ScreenTitle subtitle={meta}>{name}</ScreenTitle>
      {file.content === null ? (
        <Notice icon={FileText} title="Este archivo no se puede ver aquí" body={`Es un archivo de ${recordSize(file.size)} que no es texto, o es demasiado grande. Los agentes sí lo tienen.`} />
      ) : /\.md$/i.test(name) ? (
        <View className="mt-4">
          <Markdown text={file.content} names={[]} />
        </View>
      ) : (
        <ScrollView horizontal className="mt-4 rounded-2xl bg-card" contentContainerStyle={{ padding: 16 }}>
          <Text selectable className="text-footnote text-ink" style={{ fontFamily: MONO }}>
            {file.content}
          </Text>
        </ScrollView>
      )}
    </ScrollView>
  );
}
