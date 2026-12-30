import type { ListBlock, ListItem } from '@ghostaff/shared';
import { View } from 'react-native';
import { Segments } from '@/components/photo/widget/charts';
import { Caption, type Ink, insetOf, Label, Words } from '@/components/photo/widget/kit';
import { todayIso } from '@/lib/format';
import { usePalette } from '@/lib/theme';
import { dueChip, tellList } from '@/lib/widgetWords';

// A list in its tile (widget-content.md): how much of it is done, what waits for a person set apart on top, and what
// is left by the day it is due, with what is late said in red. What doesn't fit is counted, a tap shows it all.

const ROW = 30;
const WAITING_ROW = 48;
const SECTION = 20;
const BAR = 14;
const FOOT = 20;

/** What an item is, at its left: a ring to tick, a cross where it failed. */
function Mark({ item, ink }: { item: ListItem; ink: Ink }) {
  const c = usePalette();
  const failed = item.state === 'failed';
  const done = item.state === 'done';
  const color = failed && !ink.filled ? c.no : ink.accent;
  return (
    <View
      className="items-center justify-center"
      style={{
        width: 16,
        height: 16,
        borderRadius: 5,
        borderWidth: 1.8,
        borderColor: color,
        backgroundColor: done ? color : 'transparent',
        opacity: done ? 0.45 : 1,
      }}
    >
      {failed ? (
        <View
          style={{
            width: 8,
            height: 1.8,
            borderRadius: 1,
            backgroundColor: color,
          }}
        />
      ) : null}
    </View>
  );
}

function Due({ item, ink, today }: { item: ListItem; ink: Ink; today: string }) {
  const c = usePalette();
  // What is done is never late.
  if (!item.due || item.state === 'done') return null;
  const due = dueChip(item.due, today);
  if (due.late) {
    return (
      <Words testID="widget-late" className="text-caption font-bold" style={{ color: ink.filled ? ink.ink : c.late }} numberOfLines={1}>
        {due.text}
      </Words>
    );
  }
  return (
    <View className="rounded-lg px-1.5 py-0.5" style={{ backgroundColor: insetOf(ink) }}>
      <Words className="text-caption font-semibold" style={{ color: ink.ink }} numberOfLines={1}>
        {due.text}
      </Words>
    </View>
  );
}

function Row({ item, ink, today, line }: { item: ListItem; ink: Ink; today: string; line: boolean }) {
  const c = usePalette();
  const waiting = item.state === 'waiting';
  return (
    <View
      testID="widget-list-row"
      className="flex-row items-center gap-2.5"
      style={{
        height: ROW,
        borderTopWidth: line ? 0.5 : 0,
        borderColor: ink.track,
      }}
    >
      {waiting ? (
        <View
          style={{
            width: 16,
            height: 16,
            borderRadius: 8,
            borderWidth: 2,
            borderColor: c.waiting,
          }}
        />
      ) : (
        <Mark item={item} ink={ink} />
      )}
      <Words
        className="flex-1 text-[15px]"
        style={{
          color: ink.ink,
          opacity: item.state === 'done' && !ink.filled ? 0.7 : 1,
          textDecorationLine: item.state === 'done' ? 'line-through' : 'none',
        }}
        numberOfLines={1}
      >
        {item.title}
      </Words>
      {item.progress ? <Segments done={item.progress[0]} total={item.progress[1]} ink={ink} width={Math.min(44, item.progress[1] * 9)} /> : null}
      {item.due && item.state !== 'done' ? (
        <Due item={item} ink={ink} today={today} />
      ) : waiting ? (
        <Words className="text-caption font-bold" style={{ color: ink.filled ? ink.ink : c.waitingText }} numberOfLines={1}>
          te espera
        </Words>
      ) : item.detail ? (
        <Words className="max-w-[40%] text-caption" style={{ color: ink.muted }} numberOfLines={1}>
          {item.detail}
        </Words>
      ) : null}
    </View>
  );
}

/** What waits for a person, set apart: who asks for it under its title. */
function WaitingRow({ item, ink, today }: { item: ListItem; ink: Ink; today: string }) {
  const c = usePalette();
  const under = [item.by ? `Lo pide ${item.by}` : null, item.detail].filter(Boolean).join(' · ');
  return (
    <View
      testID="widget-list-waiting"
      className="flex-row items-center gap-2.5 rounded-2xl px-3"
      style={{
        height: WAITING_ROW - 4,
        marginBottom: 4,
        backgroundColor: ink.filled ? 'rgba(0,0,0,0.18)' : `${c.waiting}1F`,
      }}
    >
      <View
        style={{
          width: 16,
          height: 16,
          borderRadius: 8,
          borderWidth: 2,
          borderColor: c.waiting,
        }}
      />
      <View className="flex-1">
        <Words className="text-[15px] font-semibold" style={{ color: ink.ink }} numberOfLines={1}>
          {item.title}
        </Words>
        {under ? (
          <Words className="text-caption" style={{ color: ink.muted }} numberOfLines={1}>
            {under}
          </Words>
        ) : null}
      </View>
      <Due item={item} ink={ink} today={today} />
    </View>
  );
}

export function ListBody({ b, height, ink, large, today = todayIso() }: { b: ListBlock; height: number; ink: Ink; large: boolean; today?: string }) {
  const c = usePalette();
  const told = tellList(b.items);
  // A list the agent keeps no state of is its items, in its order: nothing to count.
  const counted = told.done > 0;
  const bar = counted ? <Segments done={told.done} total={told.total} ink={ink} /> : null;
  const left = [...told.waiting, ...told.open];
  // With nothing left, what was done is what there is to show.
  const rows = left.length ? left : b.items;

  if (!large) {
    const fit = Math.max(1, Math.floor((height - (counted ? BAR : 0)) / ROW));
    const more = rows.length - fit;
    const shown = rows.slice(0, more > 0 ? Math.max(1, fit - 1) : fit);
    return (
      <View className="flex-1">
        {bar ? <View style={{ height: BAR }}>{bar}</View> : null}
        <View className="flex-1 justify-center">
          {shown.map((it, i) => (
            <Row key={i} item={it} ink={ink} today={today} line={i > 0} />
          ))}
          {more > 0 ? <Caption ink={ink}>{`y ${rows.length - shown.length} más`}</Caption> : null}
        </View>
      </View>
    );
  }

  let room = height - (counted ? BAR + FOOT : 0);
  const waiting = told.waiting.slice(0, 2);
  if (waiting.length) room -= SECTION + waiting.length * WAITING_ROW;
  const rest = left.length ? [...told.waiting.slice(2), ...told.open] : b.items;
  const titled = waiting.length > 0 && rest.length > 0;
  if (titled) room -= SECTION;
  const fit = Math.max(0, Math.floor(room / ROW));
  const more = rest.length - fit;
  const shown = rest.slice(0, more > 0 ? Math.max(0, fit - 1) : fit);
  const hidden = rest.length - shown.length;
  return (
    <View className="flex-1">
      {bar ? <View style={{ height: BAR }}>{bar}</View> : null}
      {waiting.length ? (
        <>
          <View style={{ height: SECTION, justifyContent: 'center' }}>
            <Label color={ink.filled ? ink.ink : c.waitingText}>Te espera</Label>
          </View>
          {waiting.map((it, i) => (
            <WaitingRow key={i} item={it} ink={ink} today={today} />
          ))}
        </>
      ) : null}
      {titled ? (
        <View style={{ height: SECTION, justifyContent: 'center' }}>
          <Label color={ink.muted}>Pendiente</Label>
        </View>
      ) : null}
      <View className="flex-1">
        {shown.map((it, i) => (
          <Row key={i} item={it} ink={ink} today={today} line={i > 0} />
        ))}
        {hidden > 0 ? <Caption ink={ink}>{`y ${hidden} más`}</Caption> : null}
      </View>
      {counted ? (
        <View style={{ height: FOOT, justifyContent: 'flex-end' }}>
          <Caption ink={ink}>{told.done === 1 ? '1 hecha' : `${told.done} hechas`}</Caption>
        </View>
      ) : null}
    </View>
  );
}
