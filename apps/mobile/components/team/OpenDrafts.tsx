import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Image, Pressable, View } from 'react-native';
import { partsLine } from '@/components/team/DraftCard';
import { Icon, X } from '@/components/icons';
import { ErrorText, ListRow, ListSection } from '@/components/ui';
import { useOpenDrafts } from '@/lib/hooks/useAgentDraft';
import { GHOSTS } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// The agents left half made in «Nuevo agente» (agent-builder.md): one quiet row each in Equipo,
// for its owners. A tap goes back to the conversation; the cross discards it (its conversation stays).

export function OpenDrafts({ orgId, owner }: { orgId: string; owner: boolean }) {
  const c = usePalette();
  const { items, error, discard, reload } = useOpenDrafts(orgId, owner);
  // Back from «Nuevo agente»: a draft may have started, or a new one been left.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  if (!owner || (items.length === 0 && !error)) return null;
  return (
    <ListSection>
      {items.map((d) => {
        const name = d.name?.trim() || 'Agente a medio crear';
        return (
          <ListRow
            key={d.id}
            testID="open-draft"
            accessibilityLabel={`${name}, a medio crear`}
            leading={<Image source={GHOSTS[d.ghost].picture} style={{ width: 40, height: 40, opacity: 0.6 }} resizeMode="contain" />}
            title={name}
            subtitle={d.name ? `A medio crear · ${partsLine(d)}` : partsLine(d)}
            onPress={() => router.push(`/nuevo-agente?draft=${d.id}`)}
            controls={
              <Pressable
                testID="discard-draft"
                accessibilityRole="button"
                accessibilityLabel={`Descartar ${name}`}
                onPress={() => void discard(d.id)}
                hitSlop={6}
                className="min-h-11 min-w-11 items-center justify-center active:opacity-60"
              >
                <Icon icon={X} size={18} color={c.muted} />
              </Pressable>
            }
          />
        );
      })}
      {error ? (
        <View className="px-4 pb-2">
          <ErrorText>{error}</ErrorText>
        </View>
      ) : null}
    </ListSection>
  );
}
