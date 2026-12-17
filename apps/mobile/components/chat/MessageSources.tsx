import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { recordRoute } from '@/components/memory/RecordFolderView';
import { FileText, Icon } from '@/components/icons';
import { usePalette } from '@/lib/theme';

// The record's files an agent's answer comes from (agent-memory.md decision 17, «Pregunta»), checked by the
// engine to exist (recordSources.ts): each opens in Cerebro. Under them, what the record doesn't hold, when it doesn't.

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null);

export function MessageSources({ paths, missing }: { paths: string[]; missing: string | null }) {
  const c = usePalette();
  if (!paths.length && !missing) return null;
  return (
    <View testID="message-sources" className="mt-2">
      {paths.length ? <Text className="text-caption text-muted">Sale de</Text> : null}
      {paths.map((p) => (
        <Pressable
          key={p}
          testID="message-source"
          accessibilityRole="link"
          accessibilityLabel={`Abrir ${p}`}
          onPress={() => router.push(`/cerebro/archivo/${recordRoute(p)}` as never)}
          className="min-h-11 flex-row items-center active:opacity-60"
        >
          <Icon icon={FileText} size={16} color={c.accent} />
          <View className="ml-2 flex-1">
            <Text className="text-[15px] text-accent" numberOfLines={1}>
              {nameOf(p)}
            </Text>
            {folderOf(p) ? (
              <Text className="text-caption text-muted" numberOfLines={1}>
                {folderOf(p)}
              </Text>
            ) : null}
          </View>
        </Pressable>
      ))}
      {missing ? (
        <Text testID="message-source-missing" className="mt-1 text-caption text-muted">
          No está en el registro: {missing}
        </Text>
      ) : null}
    </View>
  );
}
