import { memoryTitle } from '@ghostaff/shared';
import type { MemoryEntry } from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { Brain, WarningCircle } from '@/components/icons';
import { Button, EmptyState, ListRow, Loading, Notice, ScreenTitle } from '@/components/ui';
import { stillUnknown } from '@/lib/cache';
import { memoryDay, type MemorySource, useMemories } from '@/lib/hooks/useMemory';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { usePullRefresh } from '@/lib/hooks/usePullRefresh';

// A store of the memory as a list, the latest changed first: the organisation's («Memoria de la
// empresa») and each agent's own («Memoria de Finanzas»). A file opens on its own screen, where an
// owner corrects or forgets it.

export function MemoryList(props: {
  source: MemorySource | null;
  title: string;
  subtitle: string;
  empty: { title: string; body: string };
  /** Space above the title, for a screen under the tab bar's header. */
  top?: number;
  onOpen: (path: string) => void;
}): ReactNode {
  const desktop = useIsDesktop();
  const { notes, reload, ...read } = useMemories(props.source);
  const pull = usePullRefresh(reload);

  useFocusEffect(useCallback(() => void reload(), [reload]));

  if (notes.length === 0 && stillUnknown(read)) return <Loading />;
  if (read.error)
    return <Notice icon={WarningCircle} title="No hemos podido cargar la memoria" body={read.error} action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />} />;

  return (
    <FlatList<MemoryEntry>
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 20,
        paddingBottom: 40,
        paddingTop: (desktop ? 40 : 12) + (props.top ?? 0),
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      contentInsetAdjustmentBehavior="automatic"
      data={notes}
      keyExtractor={(n) => n.path}
      refreshControl={<RefreshControl {...pull} />}
      ListHeaderComponent={
        <View className="mb-3">
          <ScreenTitle subtitle={props.subtitle}>{props.title}</ScreenTitle>
        </View>
      }
      ListEmptyComponent={<EmptyState icon={Brain} title={props.empty.title} body={props.empty.body} />}
      renderItem={({ item }) => (
        <ListRow
          title={memoryTitle(item.path)}
          subtitle={item.updatedBy ? `${memoryDay(item.updatedAt)} · ${item.updatedBy}` : memoryDay(item.updatedAt)}
          chevron
          onPress={() => props.onOpen(item.path)}
        />
      )}
    />
  );
}
