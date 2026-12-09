import { describeError } from '@ghostaff/shared';
import { type MemorySource, type MemoryVersion, memoryHistory, memoryVersion } from '@ghostaff/shared/services';
import { type ReactNode, useState } from 'react';
import { Text, View } from 'react-native';
import { Markdown } from '@/components/chat/Markdown';
import { Button, ErrorText, ListRow, ListSection } from '@/components/ui';
import { useEngine } from '@/lib/hooks/useConnections';
import { memoryDay } from '@/lib/hooks/useMemory';

// «Historial» under a file of the memory (agent-memory.md, «The screens»): folded, its versions from
// the record's history, the latest first. One opens to read it; an owner brings it back with «Volver
// a esta versión», a new commit with that text (the parent does it, as it does a correction).

export function MemoryHistory(props: {
  source: MemorySource;
  path: string;
  /** Owners only: brings this text back; rejects with what went wrong. */
  onRestore?: (content: string) => Promise<void>;
}): ReactNode {
  const engine = useEngine();
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<MemoryVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<{ version: MemoryVersion; content: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const unfold = async () => {
    setOpen(true);
    if (!engine || versions) return;
    setError(null);
    try {
      setVersions(await memoryHistory(engine, props.source, props.path));
    } catch (e) {
      setError(describeError(e).text);
    }
  };

  const show = async (version: MemoryVersion) => {
    if (!engine) return;
    setBusy(version.commit);
    setError(null);
    try {
      setShown({ version, content: await memoryVersion(engine, props.source, props.path, version.commit) });
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setBusy(null);
    }
  };

  const restore = async (content: string) => {
    if (!props.onRestore) return;
    setBusy('restore');
    setError(null);
    try {
      await props.onRestore(content);
      setShown(null);
      setVersions(null);
      setOpen(false);
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setBusy(null);
    }
  };

  if (!open) {
    return (
      <ListSection>
        <ListRow title="Historial" chevron onPress={() => void unfold()} testID="memory-history" />
      </ListSection>
    );
  }

  if (shown) {
    const when = [memoryDay(shown.version.at), shown.version.by].filter(Boolean).join(' · ');
    return (
      <View className="mt-7 rounded-2xl bg-card px-4 py-4" testID="memory-version">
        <Text className="text-sm text-muted">Versión del {when}</Text>
        {shown.content === null ? (
          <Text className="mt-2 text-base text-ink">En esta versión se olvidó.</Text>
        ) : (
          <View className="mt-2">
            <Markdown text={shown.content} names={[]} />
          </View>
        )}
        <View className="mt-4 flex-row flex-wrap gap-2">
          {props.onRestore && shown.content !== null ? (
            <Button label="Volver a esta versión" size="small" busy={busy === 'restore'} onPress={() => void restore(shown.content!)} />
          ) : null}
          <Button label="Ver el historial" variant="secondary" size="small" disabled={busy === 'restore'} onPress={() => setShown(null)} />
        </View>
        <ErrorText>{error}</ErrorText>
      </View>
    );
  }

  return (
    <View>
      <ListSection header="Historial">
        {versions === null && !error ? <ListRow title="Cargando…" /> : null}
        {(versions ?? []).map((v, i) => (
          <ListRow
            key={v.commit}
            title={i === 0 ? `${memoryDay(v.at)} · la de ahora` : memoryDay(v.at)}
            subtitle={v.by ?? undefined}
            chevron
            onPress={busy ? undefined : () => void show(v)}
          />
        ))}
        {versions?.length === 0 ? <ListRow title="Sin cambios guardados todavía" /> : null}
      </ListSection>
      <ErrorText>{error}</ErrorText>
    </View>
  );
}
