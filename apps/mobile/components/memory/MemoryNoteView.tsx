import { describeError, documentLinks, memoryTitle } from '@ghostaff/shared';
import { editMemoryNote, type MemoryNote } from '@ghostaff/shared/services';
import { type ReactNode, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Markdown } from '@/components/chat/Markdown';
import { Brain, FileText, WarningCircle } from '@/components/icons';
import { MemoryHistory } from '@/components/memory/MemoryHistory';
import { Button, ErrorText, Field, Loading, Notice } from '@/components/ui';
import { useEngine } from '@/lib/hooks/useConnections';
import { memoryDay, type MemorySource, useMemory } from '@/lib/hooks/useMemory';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { openFile } from '@/lib/openFile';

// One file of a store of the memory: what a reply links to and what the store's list opens. Whoever
// may see the store reads it and its «Historial»; an owner corrects it, forgets it and brings back an
// older version (agent-memory.md decision 5), each one commit on the record made by the engine. A
// note that files something sent in the chat links its original, and «Ver documento» opens it
// (direccion-files-everything.md).

export function MemoryNoteView(props: {
  source: MemorySource | null;
  /** The file inside the store; null when the link pointed outside it. */
  path: string | null;
  /** Back to the store's list. */
  back: { label: string; onPress: () => void };
  /** An owner of the store's organisation: corrects, forgets and restores. */
  canEdit?: boolean;
}): ReactNode {
  const desktop = useIsDesktop();
  const engine = useEngine();
  const { note, loading, error, reload } = useMemory(props.source, props.path);
  const [mode, setMode] = useState<'read' | 'edit' | 'forget'>('read');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  /** What was just forgotten, for «Deshacer». */
  const [forgotten, setForgotten] = useState<MemoryNote | null>(null);
  const toStore = <Button label={props.back.label} variant="secondary" onPress={props.back.onPress} />;

  /** Writes `content` (null forgets) over the file as it was read, then reads it again from the record's copy. */
  const write = async (from: MemoryNote | null, content: string | null): Promise<void> => {
    if (!engine || !props.source || !props.path) throw new Error('Sin conexión con el servidor.');
    await editMemoryNote(engine, props.source, props.path, content, from?.sha ?? null);
    await reload();
  };
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailed(null);
    try {
      await work();
      setMode('read');
    } catch (e) {
      setFailed(describeError(e).text);
    } finally {
      setBusy(false);
    }
  };

  if (!props.path) return <Notice icon={WarningCircle} title="Este enlace no lleva a la memoria" action={toStore} />;
  if (loading && !note) return <Loading />;
  if (error) return <Notice icon={WarningCircle} title="No hemos podido abrirlo" body={error} action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />} />;
  if (!note && forgotten) {
    return (
      <Notice
        icon={Brain}
        title="Olvidado"
        body={failed ?? 'Ningún agente lo leerá más. Queda en el historial del registro.'}
        action={
          <View className="gap-2">
            <Button label="Deshacer" variant="secondary" busy={busy} onPress={() =>
                void act(async () => {
                  await write(null, forgotten.content);
                  setForgotten(null);
                })
              } />
            {toStore}
          </View>
        }
      />
    );
  }
  if (!note) return <Notice icon={Brain} title="Ya no está en la memoria" body="Puede que lo hayan movido o juntado con otro." action={toStore} />;

  const heading = /^#\s/.test(note.content.trimStart());
  const folder = note.path.includes('/') ? memoryTitle(note.path.slice(0, note.path.lastIndexOf('/'))) : '';
  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{ paddingHorizontal: desktop ? 40 : 20, paddingTop: desktop ? 40 : 16, paddingBottom: 48, maxWidth: DESKTOP_CONTENT_MAX_WIDTH, width: '100%', alignSelf: 'center' }}
      contentInsetAdjustmentBehavior="automatic"
    >
      {/* A note usually opens with its own heading; one that doesn't gets its name as the title. */}
      {heading ? null : (
        <Text accessibilityRole="header" className="font-display text-title text-ink">
          {memoryTitle(note.path)}
        </Text>
      )}
      <Text className={heading ? 'text-sm text-muted' : 'mt-1 text-sm text-muted'}>{[folder, memoryDay(note.updatedAt), note.updatedBy].filter(Boolean).join(' · ')}</Text>
      {mode === 'edit' ? (
        <View>
          <Field label="Texto" multiline value={draft} onChangeText={setDraft} autoFocus testID="memory-edit-text" />
          <View className="mt-4 flex-row gap-2">
            <Button label="Guardar" size="small" busy={busy} disabled={!draft.trim() || draft === note.content} onPress={() => void act(() => write(note, draft))} />
            <Button label="Cancelar" variant="secondary" size="small" disabled={busy} onPress={() => (setMode('read'), setFailed(null))} />
          </View>
          <ErrorText>{failed}</ErrorText>
        </View>
      ) : (
        <>
          <Originals content={note.content} />
          <View className={heading ? 'mt-3' : 'mt-5'}>
            <Markdown text={note.content} names={[]} />
          </View>
          {props.canEdit && mode === 'read' ? (
            <View className="mt-6 flex-row gap-2">
              <Button label="Corregir" variant="secondary" size="small" onPress={() => (setDraft(note.content), setFailed(null), setMode('edit'))} />
              <Button label="Olvidar" variant="plain" size="small" onPress={() => (setFailed(null), setMode('forget'))} />
            </View>
          ) : null}
          {mode === 'forget' ? (
            <View className="mt-6 rounded-2xl bg-card px-4 py-4" testID="memory-forget-confirm">
              <Text className="text-base leading-[22px] text-ink">Ningún agente lo leerá más. Queda en el historial del registro.</Text>
              <View className="mt-3 flex-row gap-2">
                <Button label="Olvidar" variant="danger" size="small" busy={busy} onPress={() =>
                    void act(async () => {
                      // Before the write: once it reads back, the note is gone and «Deshacer» needs its text.
                      setForgotten(note);
                      try {
                        await write(note, null);
                      } catch (e) {
                        setForgotten(null);
                        throw e;
                      }
                    })
                  } />
                <Button label="Cancelar" variant="secondary" size="small" disabled={busy} onPress={() => (setMode('read'), setFailed(null))} />
              </View>
              <ErrorText>{failed}</ErrorText>
            </View>
          ) : null}
          {props.source ? (
            <MemoryHistory key={note.sha} source={props.source} path={note.path} onRestore={props.canEdit ? (content) => write(note, content) : undefined} />
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

/** «Ver documento» for each file the note links («Ver factura.pdf» when there are several), and what went wrong opening one. */
function Originals({ content }: { content: string }): ReactNode {
  const files = documentLinks(content);
  const [opening, setOpening] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  if (!files.length) return null;
  const open = (path: string) => {
    setOpening(path);
    setFailed(false);
    openFile(path, path.slice(path.lastIndexOf('/') + 1))
      .catch(() => setFailed(true))
      .finally(() => setOpening(null));
  };
  return (
    <View className="mt-4">
      <View className="flex-row flex-wrap gap-2">
        {files.map((f) => (
          <Button
            key={f.path}
            label={files.length === 1 ? 'Ver documento' : `Ver ${f.name}`}
            variant="secondary"
            size="small"
            icon={FileText}
            busy={opening === f.path}
            onPress={() => open(f.path)}
          />
        ))}
      </View>
      {failed ? <ErrorText>No hemos podido abrir el documento. Puede que lo hayan borrado del chat donde se envió.</ErrorText> : null}
    </View>
  );
}
