import { MAX_MEMORY_CHARS, memoryTitle } from '@ghostaff/shared';
import type { MemoryNote } from '@ghostaff/shared/services';
import * as WebBrowser from 'expo-web-browser';
import type { ReactNode } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { Markdown } from '@/components/chat/Markdown';
import { Brain, Icon, WarningCircle } from '@/components/icons';
import { Button, Loading, Notice } from '@/components/ui';
import { memoryDay, type MemorySource, useMemory } from '@/lib/hooks/useMemory';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { usePalette } from '@/lib/theme';

// One file of a store of the memory: what a reply links to and what the store's list opens.
// Read-only here; correcting and forgetting are agent-memory.md's.

export function MemoryNoteView(props: {
  source: MemorySource | null;
  /** The file inside the store; null when the link pointed outside it. */
  path: string | null;
  /** Back to the store's list. */
  back: { label: string; onPress: () => void };
}): ReactNode {
  const desktop = useIsDesktop();
  const { note, loading, error, reload } = useMemory(props.source, props.path);
  const toStore = <Button label={props.back.label} variant="secondary" onPress={props.back.onPress} />;

  if (!props.path) return <Notice icon={WarningCircle} title="Este enlace no lleva a la memoria" action={toStore} />;
  if (loading && !note) return <Loading />;
  if (error) return <Notice icon={WarningCircle} title="No hemos podido abrirlo" body={error} action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />} />;
  if (!note) return <Notice icon={Brain} title="Ya no está en la memoria" body="Puede que lo hayan movido o juntado con otro." action={toStore} />;

  // A note usually opens with its own heading; one that doesn't gets its name as the title, and so
  // does one too long to read, whose notice comes before the older version it keeps.
  const titled = !!note.tooLong || !/^#\s/.test(note.content.trimStart());
  const folder = note.path.includes('/') ? memoryTitle(note.path.slice(0, note.path.lastIndexOf('/'))) : '';
  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{ paddingHorizontal: desktop ? 40 : 20, paddingTop: desktop ? 40 : 16, paddingBottom: 48, maxWidth: DESKTOP_CONTENT_MAX_WIDTH, width: '100%', alignSelf: 'center' }}
      contentInsetAdjustmentBehavior="automatic"
    >
      {titled ? (
        <Text accessibilityRole="header" className="font-display text-title text-ink">
          {memoryTitle(note.path)}
        </Text>
      ) : null}
      {note.tooLong ? <TooLong note={note} /> : null}
      {/* A note that never fitted has no older version to show. */}
      {note.content || !note.tooLong ? (
        <>
          <Text className={note.tooLong ? 'mt-5 text-sm text-muted' : titled ? 'mt-1 text-sm text-muted' : 'text-sm text-muted'}>
            {[note.tooLong ? 'Versión anterior' : null, folder, memoryDay(note.updatedAt), note.updatedBy].filter(Boolean).join(' · ')}
          </Text>
          <View className={titled ? 'mt-5' : 'mt-3'}>
            <Markdown text={note.content} names={[]} />
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

/**
 * Why no agent reads this note and how to fix it (memory-note-over-limit.md): it is over the limit in
 * the record. On a GitHub record the person can split it there; ours has no door for people yet.
 */
function TooLong({ note }: { note: MemoryNote }): ReactNode {
  const c = usePalette();
  const url = note.recordUrl ?? null;
  const open = () => {
    if (!url) return;
    if (Platform.OS === 'web') window.open(url, '_blank', 'noopener');
    else void WebBrowser.openBrowserAsync(url);
  };
  return (
    <View testID="too-long" className="mt-4 flex-row items-start rounded-2xl bg-card px-4 py-3.5">
      <View className="mt-0.5">
        <Icon icon={WarningCircle} size={20} color={c.waiting} />
      </View>
      <View className="ml-2.5 flex-1">
        <Text className="text-base font-semibold text-ink">Los agentes no la leen</Text>
        <Text className="mt-1 text-footnote text-muted">
          Tiene {note.tooLong!.toLocaleString('es-ES')} caracteres y el máximo es {MAX_MEMORY_CHARS.toLocaleString('es-ES')}. Pártela en notas más cortas: deja esta como índice
          y pasa sus secciones a una carpeta con su nombre.{note.content ? ' Debajo, la última versión que cabía.' : ''}
        </Text>
        {url ? (
          <View className="mt-3 self-start">
            <Button label="Abrir en GitHub" variant="secondary" onPress={open} />
          </View>
        ) : null}
      </View>
    </View>
  );
}
