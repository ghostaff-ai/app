import { type AgentPhoto, arrangeWidgets, type Block, blockTitle, describeError, PHOTO_LIMITS, sameRef, type Widget, type WidgetSettings } from '@ghostaff/shared';
import type { WidgetChange, WidgetPatch } from '@ghostaff/shared/record';
import { changeWidgets, movePhotoBlock } from '@ghostaff/shared/services';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CaretDown, CaretRight, Icon, Plus } from '@/components/icons';
import { ProposalView } from '@/components/photo/ProposalView';
import { withChange } from '@/components/photo/widget/grid';
import { WidgetDetail } from '@/components/photo/widget/WidgetDetail';
import { WidgetEditSheet } from '@/components/photo/widget/WidgetEditSheet';
import { NOTHING_AROUND, type WidgetAround, WidgetAroundProvider } from '@/components/photo/widget/kit';
import { WidgetGrid } from '@/components/photo/widget/WidgetGrid';
import type { PageScroll } from '@/components/photo/widget/pageScroll';
import { WidgetBeingMade } from '@/components/photo/WidgetBeingMade';
import { WidgetSheet, type WidgetSheetFor } from '@/components/photo/WidgetSheet';
import { Button, ErrorText } from '@/components/ui';
import { shortTime } from '@/lib/chat';
import { useEngine } from '@/lib/hooks/useConnections';
import { asksAbout, type WidgetAsk } from '@/lib/widgetAsks';

// An agent's widgets, where a person changes them too (agent-photo.md, PR 5; widget-look.md): what it proposes on
// top, with its «Añadir» and «Ahora no»; its widgets on an iOS grid, pinned first, each opened whole with a tap and
// held to ask for a change or put it away; «Editar», where they wobble, move, and are restyled by hand; the ones being
// made; and those put away, folded at the end, to bring back. A change by hand shows at once and is written behind.

export function Widgets({
  photo,
  agentId,
  agentName,
  canEdit,
  asks,
  onAsk,
  onAnswer,
  answering,
  answerError,
  onChanged,
  onMoved,
  onEdited,
  onDragging,
  page,
  around,
}: {
  photo: AgentPhoto | null;
  agentId: string;
  agentName: string;
  /** Whether the person may talk to the agent, which is what changing its widgets takes. */
  canEdit: boolean;
  /** What it has been asked for and is still making. */
  asks: WidgetAsk[];
  onAsk: (title: string | null, words: string) => Promise<void>;
  onAnswer: (answer: 'add' | 'decline') => void;
  answering: boolean;
  answerError: string | null;
  /** A widget was put away, brought back or changed by hand: read the photo again. */
  onChanged: () => Promise<void>;
  /** The same, said once it is done, to count it. */
  onMoved?: (move: 'archive' | 'restore') => void;
  /** A change by hand, once written, to count it. */
  onEdited?: (what: WidgetChange['op']) => void;
  /** A finger is on one in edit mode: the page around should hold still. */
  onDragging?: (dragging: boolean) => void;
  /** The page around, which moves under one carried to its edge. */
  page?: PageScroll;
  /** What the page knows that a widget tells: its agent's runs, what waits from it, when it next starts. */
  around?: WidgetAround;
}) {
  const engine = useEngine();
  const [sheet, setSheet] = useState<WidgetSheetFor | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [detail, setDetail] = useState<Widget | null>(null);
  const [editingOne, setEditingOne] = useState<Widget | null>(null);
  // The changes by hand still being written, shown over the photo until it is read again with each (or the engine
  // refuses it). They are written one at a time, so that several made quickly are saved in the order they were made.
  const [pending, setPending] = useState<Array<{ agentId: string; change: WidgetChange }>>([]);
  const writing = useRef<Promise<void>>(Promise.resolve());
  const blocks = photo?.blocks ?? [];
  const archived = photo?.archived ?? [];
  const proposal = photo?.proposal ?? null;
  const making = asks.filter((a) => a.title === null);
  const full = blocks.length >= PHOTO_LIMITS.blocks;
  const saved = photo?.settings;
  const widgets = useMemo(() => {
    const settings = pending.filter((p) => p.agentId === agentId).reduce<WidgetSettings>((s, p) => withChange(s, p.change), saved ?? { order: [], widgets: [] });
    return arrangeWidgets(blocks, settings);
  }, [blocks, saved, pending, agentId]);
  const pinned = widgets.filter((w) => w.pinned).length;
  useEffect(() => {
    if (!blocks.length) setEditing(false);
  }, [blocks.length]);

  const move = async (block: Block, to: 'archive' | 'restore') => {
    if (!engine) throw new Error('No hay conexión con Ghostaff.');
    await movePhotoBlock(engine, agentId, block, to);
    onMoved?.(to);
    await onChanged();
  };
  const restore = async (block: Block) => {
    setRestoring(true);
    setError(null);
    try {
      await move(block, 'restore');
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setRestoring(false);
    }
  };
  /** A change by hand: shown at once, written by the engine, put back with why if it refuses. */
  const change = async (c: WidgetChange) => {
    if (!engine) throw new Error('No hay conexión con Ghostaff.');
    const mine = { agentId, change: c };
    setPending((all) => [...all, mine]);
    const write = async () => {
      try {
        await changeWidgets(engine, agentId, c).catch((e: unknown) => {
          throw new Error(describeError(e).text);
        });
        onEdited?.(c.op);
        await onChanged();
      } finally {
        // Read again, or refused: what the photo says is what shows, even when it says the same as before the change.
        setPending((all) => all.filter((p) => p !== mine));
      }
    };
    const written = writing.current.then(write);
    // One refused is told to who made it, and doesn't stop the next.
    writing.current = written.catch(() => undefined);
    await written;
  };
  const quietly = (c: WidgetChange) =>
    void change(c).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  const widgetOf = (block: Block) => widgets.find((w) => sameRef(w.ref, { title: blockTitle(block), kind: block.kind })) ?? null;
  const archive = (w: Widget) =>
    void move(w.block, 'archive').catch((e: unknown) => setError(describeError(e).text));
  const changingOf = (w: Widget) => asks.some((a) => asksAbout(a, w.ref.title));
  const skipped = photo?.skipped.filter((s) => s.index >= 0).length ?? 0;

  return (
    <View testID="agent-widgets" className="mt-4">
      <View className="mb-2 min-h-11 flex-row items-center justify-between">
        <Text accessibilityRole="header" className="ml-1 font-display text-title3 text-ink">
          Widgets
        </Text>
        {canEdit ? (
          <View className="flex-row items-center gap-2">
            {blocks.length ? (
              <Pressable
                testID="widgets-edit"
                accessibilityRole="button"
                onPress={() => setEditing((v) => !v)}
                className={`h-9 justify-center rounded-full px-4 active:opacity-60 ${editing ? 'bg-accent' : 'bg-card'}`}
              >
                <Text className={`text-[15px] font-semibold ${editing ? 'text-on-accent' : 'text-ink'}`}>{editing ? 'Listo' : 'Editar'}</Text>
              </Pressable>
            ) : null}
            {editing ? null : (
              <Pressable
                testID="widget-new"
                accessibilityRole="button"
                accessibilityLabel="Nuevo widget"
                disabled={full}
                accessibilityState={{ disabled: full }}
                onPress={() => setSheet({ kind: 'create' })}
                className={`h-11 w-11 items-center justify-center rounded-full bg-card active:opacity-60 ${full ? 'opacity-40' : ''}`}
              >
                <Icon icon={Plus} size={22} />
              </Pressable>
            )}
          </View>
        ) : null}
      </View>

      {proposal && !editing ? (
        <View className="mb-4">
          <ProposalView proposal={proposal} agentName={agentName} canAnswer={canEdit} busy={answering} error={answerError} onAnswer={onAnswer} />
        </View>
      ) : null}
      {making.map((a) => (
        <WidgetBeingMade key={a.id} agentName={agentName} words={a.words} />
      ))}
      {editing ? <Text className="mb-3 ml-1 text-footnote text-muted">Toca uno para cambiar cómo se ve. Arrástralo para moverlo.</Text> : null}
      {widgets.length ? (
        <WidgetAroundProvider value={around ?? NOTHING_AROUND}>
          <WidgetGrid
            widgets={widgets}
            editing={editing}
            changing={changingOf}
            onOpen={setDetail}
            onHold={canEdit ? (w) => setSheet({ kind: 'menu', block: w.block }) : undefined}
            onEdit={setEditingOne}
            onRemove={archive}
            onReorder={(order) => quietly({ op: 'order', order: order.map((w) => w.ref) })}
            onDragging={onDragging}
            page={page}
          />
        </WidgetAroundProvider>
      ) : !proposal && !making.length && !photo?.error ? (
        <View className="items-center rounded-2xl bg-card px-5 py-6">
          <Text className="text-center text-base text-muted">{canEdit ? `Dile a ${agentName} qué quieres tener siempre a la vista.` : `${agentName} aún no tiene widgets.`}</Text>
          {canEdit ? (
            <View className="mt-3">
              <Button label="Crear un widget" size="small" variant="secondary" onPress={() => setSheet({ kind: 'create' })} />
            </View>
          ) : null}
        </View>
      ) : null}
      {photo && blocks.length ? (
        <Text className="ml-1 mt-3 text-caption text-muted">
          Actualizados por {agentName}, {shortTime(photo.updatedAt)}.
          {skipped ? ` ${skipped === 1 ? 'Un widget no se puede' : `${skipped} widgets no se pueden`} dibujar.` : ''}
        </Text>
      ) : null}
      {photo?.error ? <Text className="ml-1 mt-1 text-caption text-muted">No he podido leer su última versión: {photo.error}</Text> : null}
      {canEdit && full ? <Text className="ml-1 mt-1 text-caption text-muted">Ya hay {PHOTO_LIMITS.blocks}, el máximo: archiva uno para crear otro.</Text> : null}

      {canEdit && archived.length ? (
        <View className="mt-4">
          <Pressable
            testID="widgets-archived"
            accessibilityRole="button"
            accessibilityState={{ expanded: showArchived }}
            onPress={() => setShowArchived((v) => !v)}
            className="min-h-11 flex-row items-center px-1 active:opacity-60"
          >
            <Icon icon={showArchived ? CaretDown : CaretRight} size={16} />
            <Text className="ml-2 text-footnote text-muted">Archivados ({archived.length})</Text>
          </Pressable>
          {showArchived
            ? archived.map((b, i) => (
                <View key={i} className="min-h-12 flex-row items-center justify-between border-t border-line px-1 py-1">
                  <Text className="mr-3 flex-1 text-base text-ink" numberOfLines={2}>
                    {blockTitle(b)}
                  </Text>
                  <Button label="Recuperar" size="small" variant="plain" disabled={restoring || full} onPress={() => void restore(b)} />
                </View>
              ))
            : null}
        </View>
      ) : null}
      <ErrorText>{error}</ErrorText>
      <WidgetSheet
        open={sheet}
        agentName={agentName}
        onAsk={onAsk}
        onArchive={(b) => move(b, 'archive')}
        onChange={setSheet}
        onEdit={(b) => setEditingOne(widgetOf(b))}
        onClose={() => setSheet(null)}
      />
      <WidgetDetail
        widget={detail}
        runs={around?.runs}
        onEdit={
          canEdit
            ? (w) => {
                setDetail(null);
                setEditingOne(w);
              }
            : undefined
        }
        onAskChange={
          canEdit
            ? (w) => {
                setDetail(null);
                setSheet({ kind: 'change', block: w.block });
              }
            : undefined
        }
        onArchive={
          canEdit
            ? (w) => {
                setDetail(null);
                archive(w);
              }
            : undefined
        }
        onClose={() => setDetail(null)}
      />
      <WidgetEditSheet
        widget={editingOne}
        pinnedCount={pinned}
        agentName={agentName}
        onSave={(w, patch: WidgetPatch) => change({ op: 'look', ref: w.ref, patch })}
        onReset={(w) => change({ op: 'reset', ref: w.ref })}
        onAskAgent={(w) => {
          setEditingOne(null);
          setSheet({ kind: 'change', block: w.block });
        }}
        onClose={() => setEditingOne(null)}
      />
    </View>
  );
}
