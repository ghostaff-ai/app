import { type RecordEntry, recordSize } from '@ghostaff/shared';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { FileText, FolderSimple, WarningCircle } from '@/components/icons';
import { Button, EmptyState, ListRow, Loading, Notice, RowIcon, ScreenTitle } from '@/components/ui';
import { memoryDay, useRecordFolder } from '@/lib/hooks/useMemory';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePullRefresh } from '@/lib/hooks/usePullRefresh';

// A folder of the whole record, read-only (agent-memory.md decisions 10 and 13): its subfolders, then
// its files, as the agents read them. A folder opens the next level; a file opens on its own screen.

/** A record path as a route: each segment encoded, the slashes kept. */
export const recordRoute = (path: string) => path.split('/').map(encodeURIComponent).join('/');

const describe = (e: RecordEntry) =>
  e.folder ? `${e.files.toLocaleString('es-ES')} ${e.files === 1 ? 'archivo' : 'archivos'} · ${memoryDay(e.updatedAt)}` : `${memoryDay(e.updatedAt)} · ${recordSize(e.size)}`;

export function RecordFolderView({ folder }: { folder: string | null }): ReactNode {
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const { entries, loading, error, reload } = useRecordFolder(active?.id ?? null, folder);
  const pull = usePullRefresh(reload);
  const title = folder ? folder.slice(0, -1).split('/').pop()! : 'Todos los archivos';

  if (folder === null) return <Notice icon={WarningCircle} title="Esta carpeta no está en el registro" />;
  if (loading && entries.length === 0) return <Loading />;
  if (error)
    return <Notice icon={WarningCircle} title="No hemos podido abrir la carpeta" body={error} action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />} />;

  return (
    <FlatList<RecordEntry>
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 20,
        paddingBottom: 40,
        paddingTop: desktop ? 40 : 12,
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      contentInsetAdjustmentBehavior="automatic"
      data={entries}
      keyExtractor={(e) => `${e.folder ? 'd' : 'f'}:${e.name}`}
      refreshControl={<RefreshControl {...pull} />}
      ListHeaderComponent={
        <View className="mb-3">
          <ScreenTitle subtitle={folder ? folder.slice(0, -1).split('/').join(' › ') : 'Lo que leen los agentes, solo para mirar'}>{title}</ScreenTitle>
        </View>
      }
      ListEmptyComponent={<EmptyState icon={FolderSimple} title="Aquí no hay nada" body="Lo que los agentes y las personas guardan en el registro aparecerá aquí." />}
      renderItem={({ item }) => (
        <ListRow
          leading={<RowIcon icon={item.folder ? FolderSimple : FileText} />}
          title={item.name}
          subtitle={describe(item)}
          chevron
          onPress={() => router.push((item.folder ? `/cerebro/archivos/${recordRoute(`${folder}${item.name}`)}` : `/cerebro/archivo/${recordRoute(`${folder}${item.name}`)}`) as never)}
        />
      )}
    />
  );
}
