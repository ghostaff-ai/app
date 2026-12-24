import { type Collection, type CollectionItem, filterValues, passesFilters } from '@ghostaff/shared';
import { useMemo, useState } from 'react';
import { Linking, Modal, Pressable, Text, View } from 'react-native';
import { SideScroll } from '@/components/SideScroll';
import { ModalTouch } from '@/components/ModalTouch';
import { Chip, ErrorText, Pill } from '@/components/ui';
import type { CollectionMoveDone, useCollections } from '@/lib/hooks/useCollections';

// One of an agent's collections on its desk (sede-and-trays.md, decision 6): on a desktop a board, a
// column per stage with its count; on a phone the stages in a row with their counts and the chosen
// stage's items under it. The filters the agent declared narrow both. A tap on an item opens «Mover
// a…» for whoever may talk to the agent (and its link, for anyone).

/** How many items a stage shows before «Ver más»: a collection may hold a thousand. */
const PAGE = 30;

const capitalised = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Every collection of an agent, as its desk draws them, with what went wrong reading or moving. */
export function AgentCollections({ state, board, canMove }: { state: ReturnType<typeof useCollections>; board: boolean; canMove: boolean }) {
  return (
    <>
      {state.collections.map((col) => (
        <CollectionView
          key={col.id}
          collection={col}
          board={board}
          canMove={canMove}
          last={state.last?.collectionId === col.id ? state.last : null}
          onMove={(item, to) => void state.move(col.id, item, to)}
          onUndo={() => void state.undo()}
        />
      ))}
      <ErrorText>{state.moveError ?? state.error}</ErrorText>
    </>
  );
}

export function CollectionView({
  collection,
  board,
  canMove,
  last,
  onMove,
  onUndo,
}: {
  collection: Collection;
  /** A board by stage (a desktop), else the stages and one list (a phone). */
  board: boolean;
  /** Whoever may talk to the agent moves its items. */
  canMove: boolean;
  /** The last move made here, while «Deshacer» can take it back. */
  last: CollectionMoveDone | null;
  onMove: (item: CollectionItem, to: string) => void;
  onUndo: () => void;
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [stage, setStage] = useState(collection.stages[0]!.id);
  const [open, setOpen] = useState<CollectionItem | null>(null);
  const shown = useMemo(() => collection.items.filter((i) => passesFilters(i, chosen)), [collection.items, chosen]);
  const byStage = useMemo(() => {
    const m = new Map<string, CollectionItem[]>(collection.stages.map((s) => [s.id, []]));
    for (const i of shown) m.get(i.stage)?.push(i);
    return m;
  }, [collection.stages, shown]);
  const filters = collection.filters.map((k) => ({ key: k, values: filterValues(collection.items, k) })).filter((f) => f.values.length > 1);
  const stageName = (id: string) => collection.stages.find((s) => s.id === id)?.name ?? id;
  const current = collection.stages.some((s) => s.id === stage) ? stage : collection.stages[0]!.id;
  const tappable = (i: CollectionItem) => canMove || !!i.content.link;

  return (
    <View testID={`collection-${collection.name}`} className="mt-6">
      <Text className="ml-1 text-[17px] font-semibold text-ink">{collection.title}</Text>
      {collection.explanation ? <Text className="ml-1 mt-0.5 text-footnote text-muted">{collection.explanation}</Text> : null}

      {filters.map((f) => (
        <SideScroll key={f.key} showsHorizontalScrollIndicator={false} className="mt-3" contentContainerClassName="items-center gap-2 px-1" accessibilityRole="radiogroup" accessibilityLabel={capitalised(f.key)}>
          <Text className="mr-1 text-footnote text-muted">{capitalised(f.key)}</Text>
          {f.values.map((v) => (
            <Chip
              key={v}
              testID={`filter-${f.key}-${v}`}
              label={v}
              on={chosen[f.key] === v}
              onPress={() =>
                setChosen((c) => {
                  const next = { ...c };
                  if (next[f.key] === v) delete next[f.key];
                  else next[f.key] = v;
                  return next;
                })
              }
            />
          ))}
        </SideScroll>
      ))}

      {board ? (
        <SideScroll showsHorizontalScrollIndicator className="mt-3" contentContainerClassName="gap-3 pb-2">
          {collection.stages.map((s) => (
            <View key={s.id} testID={`column-${s.id}`} className="w-64 rounded-2xl bg-sunk p-2">
              <StageHeader name={s.name} count={byStage.get(s.id)!.length} explanation={s.explanation} />
              <Items items={byStage.get(s.id)!} tappable={tappable} onOpen={setOpen} />
            </View>
          ))}
        </SideScroll>
      ) : (
        <>
          <SideScroll showsHorizontalScrollIndicator={false} className="mt-3" contentContainerClassName="gap-2 px-1" accessibilityRole="radiogroup" accessibilityLabel="Fase">
            {collection.stages.map((s) => (
              <Chip key={s.id} testID={`stage-${s.id}`} label={`${s.name} · ${byStage.get(s.id)!.length}`} on={s.id === current} onPress={() => setStage(s.id)} />
            ))}
          </SideScroll>
          <View className="mt-3">
            <Items key={current} items={byStage.get(current)!} tappable={tappable} onOpen={setOpen} empty="Nada en esta fase." />
          </View>
        </>
      )}

      {last ? (
        <View testID="collection-moved" className="mt-3 flex-row items-center rounded-2xl bg-card px-4 py-2.5">
          <Text className="flex-1 text-footnote text-ink" numberOfLines={2}>
            {last.item.content.title} pasa a {stageName(last.to)}
          </Text>
          <Pressable testID="collection-undo" accessibilityRole="button" onPress={onUndo} hitSlop={8} className="min-h-9 justify-center pl-3 active:opacity-60">
            <Text className="text-footnote font-semibold text-accent">Deshacer</Text>
          </Pressable>
        </View>
      ) : null}

      <MoveSheet
        item={open}
        collection={collection}
        canMove={canMove}
        onClose={() => setOpen(null)}
        onMove={(item, to) => {
          setOpen(null);
          onMove(item, to);
        }}
      />
    </View>
  );
}

function StageHeader({ name, count, explanation }: { name: string; count: number; explanation: string | null }) {
  return (
    <View className="mb-2 px-1.5 pt-1">
      <View className="flex-row items-center">
        <Text className="flex-1 text-footnote font-semibold text-ink" numberOfLines={1}>
          {name}
        </Text>
        <Text className="text-footnote text-muted">{count}</Text>
      </View>
      {explanation ? (
        <Text className="mt-0.5 text-caption text-muted" numberOfLines={2}>
          {explanation}
        </Text>
      ) : null}
    </View>
  );
}

function Items({ items, tappable, onOpen, empty }: { items: CollectionItem[]; tappable: (i: CollectionItem) => boolean; onOpen: (i: CollectionItem) => void; empty?: string }) {
  const [shown, setShown] = useState(PAGE);
  if (!items.length) return empty ? <Text className="ml-1 text-footnote text-muted">{empty}</Text> : null;
  const rest = items.length - shown;
  return (
    <View className="gap-2">
      {items.slice(0, shown).map((i) => (
        <ItemCard key={i.id} item={i} onPress={tappable(i) ? () => onOpen(i) : undefined} />
      ))}
      {rest > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setShown((n) => n + PAGE)} className="min-h-10 items-center justify-center active:opacity-60">
          <Text className="text-footnote font-semibold text-accent">Ver {Math.min(rest, PAGE)} más</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function ItemCard({ item, onPress }: { item: CollectionItem; onPress?: () => void }) {
  const c = item.content;
  const who = item.move ? (item.move.byName ?? 'Alguien') : (c.moved?.by ?? null);
  return (
    <Pressable
      testID={`collection-item-${item.itemId}`}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityHint={onPress ? 'Mover a otra fase' : undefined}
      disabled={!onPress}
      onPress={onPress}
      className="rounded-2xl bg-card px-3.5 py-3 active:opacity-80"
    >
      <Text className="text-base font-semibold leading-[21px] text-ink">{c.title}</Text>
      {c.detail ? <Text className="mt-0.5 text-footnote text-muted">{c.detail}</Text> : null}
      {c.figure ? <Text className="mt-1 text-footnote font-medium text-ink">{c.figure}</Text> : null}
      {c.tags.length ? (
        <View className="mt-2 flex-row flex-wrap gap-1.5">
          {c.tags.map((t) => (
            <Pill key={t} label={t} />
          ))}
        </View>
      ) : null}
      {who ? <Text className="mt-1.5 text-caption text-muted">{item.move && !item.move.writtenBack ? `Lo ha movido ${who}` : `Lo movió ${who}`}</Text> : null}
    </Pressable>
  );
}

function MoveSheet({
  item,
  collection,
  canMove,
  onClose,
  onMove,
}: {
  item: CollectionItem | null;
  collection: Collection;
  canMove: boolean;
  onClose: () => void;
  onMove: (item: CollectionItem, to: string) => void;
}) {
  const link = item?.content.link ?? null;
  return (
    <Modal visible={!!item} transparent animationType="fade" onRequestClose={onClose}>
      <ModalTouch>
        <Pressable accessibilityLabel="Cerrar" onPress={onClose} className="flex-1 items-center justify-end bg-black/40 px-4 pb-8 md:justify-center">
          {item ? (
            <Pressable testID="collection-move-sheet" onPress={() => {}} className="w-full max-w-sm rounded-3xl bg-raised p-2">
              <Text className="px-3 pb-1 pt-2 text-footnote text-ink" numberOfLines={2}>
                {item.content.title}
              </Text>
              {canMove ? (
                <>
                  <Text className="px-3 pb-1 pt-2 text-footnote font-semibold text-ink">Mover a…</Text>
                  {collection.stages
                    .filter((s) => s.id !== item.stage)
                    .map((s) => (
                      <Pressable key={s.id} testID={`move-to-${s.id}`} accessibilityRole="button" onPress={() => onMove(item, s.id)} className="min-h-11 justify-center rounded-xl px-3 active:bg-sunk">
                        <Text className="text-base text-ink">{s.name}</Text>
                      </Pressable>
                    ))}
                </>
              ) : null}
              {link ? (
                <Pressable
                  testID="collection-open-link"
                  accessibilityRole="link"
                  accessibilityHint={link}
                  onPress={() => {
                    onClose();
                    void Linking.openURL(link);
                  }}
                  className="min-h-11 justify-center rounded-xl px-3 active:bg-sunk"
                >
                  <Text className="text-base text-accent">Abrir enlace</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" onPress={onClose} className="mt-1 min-h-11 items-center justify-center rounded-xl active:bg-sunk">
                <Text className="text-base font-semibold text-ink">Cancelar</Text>
              </Pressable>
            </Pressable>
          ) : null}
        </Pressable>
      </ModalTouch>
    </Modal>
  );
}
