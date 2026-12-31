import type { AgentRun, HeadlinesBlock } from '@ghostaff/shared';
import { View } from 'react-native';
import { Caption, type Ink, insetOf, Label, useAround, type WidgetAround, Words } from '@/components/photo/widget/kit';
import { usePalette } from '@/lib/theme';
import { durationLabel, whenLabel } from '@/lib/widgetWords';

// «Última ejecución» in its tile (widget-content.md): what the agent did, found and changes, a box each, and under
// them its runs before this one, a box each, newest first: a thread of what has happened. The runs come from what
// Ghostaff keeps of each (when, how long, its one sentence, what it asked), not from the photo, so the thread is
// there from the first day. What doesn't fit is cut and counted; a tap opens the widget whole.

const LINES: Array<[label: string, key: 'did' | 'found' | 'changes']> = [
  ['Hizo', 'did'],
  ['Encontró', 'found'],
  ['Cambia', 'changes'],
];

const GAP = 8;
const FOOT = 26;
/** A box's padding and its label, around its words. */
const BOX_FRAME = 34;
const TEXT_LINE = 18;
/** A run before this one, and the gap under it. */
const RUN = 46;
const RUN_GAP = 6;
const SECTION = 18;
/** The line that counts the runs left out. */
const MORE = 18;
/** From this width the three boxes stand side by side. */
const SIDE_BY_SIDE = 400;

/** How many lines a text takes at a size in a width, near enough to leave it room: letters are about half as wide as tall. */
const linesOf = (text: string, fontSize: number, width: number) => Math.max(1, Math.ceil((text.length * fontSize * 0.5) / width));

/** What a run before this one says of itself: its sentence, or that it ended and how. */
const saidOf = (run: AgentRun) => run.headline?.trim() || (run.state === 'failed' ? 'No pudo terminar' : 'Terminó sin dejar resumen');

/** What waits for the person from this agent, in the app's orange wherever it is drawn. */
function WaitingPill({ count }: { count: number }) {
  const c = usePalette();
  return (
    <View testID="widget-waiting" className="rounded-full px-2.5 py-1" style={{ backgroundColor: c.waiting }}>
      <Words className="text-caption font-bold" style={{ color: c.onWaiting }} numberOfLines={1}>
        {count === 1 ? '1 decisión te espera' : `${count} decisiones te esperan`}
      </Words>
    </View>
  );
}

function Box({ label, said, rows, ink, flex }: { label: string; said: string; rows: number; ink: Ink; flex: boolean }) {
  return (
    <View testID="widget-headline-box" className={`rounded-2xl px-3 py-2 ${flex ? 'flex-1' : ''}`} style={{ backgroundColor: insetOf(ink) }}>
      <Label color={ink.accentText}>{label}</Label>
      <Words className="text-footnote" style={{ color: ink.ink, lineHeight: TEXT_LINE }} numberOfLines={rows}>
        {said}
      </Words>
    </View>
  );
}

/** One run before this one: how it ended, when and for how long, its sentence, and what it asked of people. */
function RunBox({ run, ink, now }: { run: AgentRun; ink: Ink; now: Date }) {
  const c = usePalette();
  const failed = run.state === 'failed';
  const took = durationLabel(run.startedAt, run.finishedAt);
  const when = whenLabel(new Date(run.finishedAt ?? run.startedAt), now);
  const asked = run.decisionsOpened > 0 ? (run.decisionsOpened === 1 ? '1 decisión' : `${run.decisionsOpened} decisiones`) : null;
  return (
    <View testID="widget-run" className="flex-row items-center gap-2.5 rounded-2xl px-3" style={{ height: RUN, marginBottom: RUN_GAP, backgroundColor: insetOf(ink) }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ink.filled ? '#FFFFFF' : failed ? c.no : c.ok, opacity: ink.filled && !failed ? 0.6 : 1 }} />
      <View className="flex-1">
        <Words className="text-caption" style={{ color: ink.muted }} numberOfLines={1}>
          {took ? `${when} · ${took}` : when}
        </Words>
        <Words className="text-footnote font-semibold" style={{ color: ink.ink }} numberOfLines={1}>
          {saidOf(run)}
        </Words>
      </View>
      {failed ? (
        <Words className="text-caption font-bold" style={{ color: ink.filled ? ink.ink : c.late }} numberOfLines={1}>
          falló
        </Words>
      ) : asked ? (
        <View className="rounded-full px-2 py-0.5" style={{ backgroundColor: ink.filled ? 'rgba(255,255,255,0.22)' : `${c.waiting}26` }}>
          <Words className="text-caption font-bold" style={{ color: ink.filled ? ink.ink : c.waitingText }} numberOfLines={1}>
            {asked}
          </Words>
        </View>
      ) : null}
    </View>
  );
}

function Foot({ around, ink, now }: { around: WidgetAround; ink: Ink; now: Date }) {
  return (
    <View className="flex-row items-center justify-between gap-2" style={{ height: FOOT }}>
      {around.waiting ? <WaitingPill count={around.waiting} /> : <View />}
      {around.nextRun ? (
        <Words className="shrink text-caption" style={{ color: ink.muted }} numberOfLines={1}>
          {`próxima ${whenLabel(around.nextRun, now)}`}
        </Words>
      ) : null}
    </View>
  );
}

export function HeadlinesBody({ b, width, height, ink, large, now = new Date() }: { b: HeadlinesBlock; width: number; height: number; ink: Ink; large: boolean; now?: Date }) {
  const around = useAround();
  const lines = LINES.map(([label, key]) => [label, b[key]] as const).filter((l): l is readonly [string, string] => !!l[1]);
  // The newest run is the one the tile's name stands beside: the thread is of those before it.
  const before = around.runs.slice(1);
  const hasFoot = large && !!(around.waiting || around.nextRun);

  let room = height - (hasFoot ? FOOT + GAP : 0);
  const headlineSize = large ? 20 : 16;
  const headlineLine = large ? 24 : 21;
  const headlineRows = b.headline ? Math.min(2, linesOf(b.headline, headlineSize, width)) : 0;
  if (b.headline) room -= headlineRows * headlineLine + GAP;

  const n = lines.length;
  const stackedAt = (rows: number) => n * (BOX_FRAME + rows * TEXT_LINE) + (n - 1) * GAP;
  // Side by side where there is width for it, and where one over another they wouldn't fit even at a line each.
  const side = n > 1 && (width >= SIDE_BY_SIDE || stackedAt(1) > room);
  const boxesAt = (rows: number) => (n === 0 ? 0 : side ? BOX_FRAME + rows * TEXT_LINE : stackedAt(rows));
  // What the longest of the lines needs to be read whole, in the width a box has.
  const boxWidth = (side ? (width - (n - 1) * GAP) / n : width) - 24;
  const needed = Math.max(1, ...lines.map(([, said]) => linesOf(said, 14, boxWidth)));
  // The boxes first, at a size that reads and no taller than their words; the runs before take what is left, a whole box each.
  const settled = Math.min(needed, side ? 4 : 2);
  const forRuns = room - boxesAt(settled) - (n ? GAP : 0) - SECTION;
  const fitting = (room: number) => Math.max(0, Math.min(before.length, Math.floor((room + RUN_GAP) / (RUN + RUN_GAP))));
  // Those that fit; when some are left out, their count takes a line of its own under the last.
  const all = fitting(forRuns);
  const shown = before.length && all < before.length ? fitting(forRuns - MORE) : all;
  const hidden = shown > 0 ? before.length - shown : 0;
  const runsHeight = shown ? SECTION + shown * (RUN + RUN_GAP) + (hidden ? MORE : 0) + GAP : 0;
  const forBoxes = room - runsHeight;
  // With every run shown and room to spare, the boxes grow to their words, never past them.
  const most = n === 0 ? 0 : Math.max(1, Math.floor(side ? (forBoxes - BOX_FRAME) / TEXT_LINE : ((forBoxes - (n - 1) * GAP) / n - BOX_FRAME) / TEXT_LINE));
  const rows = Math.min(most, Math.max(settled, needed));

  return (
    <View className="flex-1" style={{ gap: GAP }}>
      {b.headline ? (
        <Words testID="widget-headline" className="font-display" style={{ color: ink.ink, fontSize: headlineSize, lineHeight: headlineLine, letterSpacing: -0.3 }} numberOfLines={2}>
          {b.headline}
        </Words>
      ) : null}
      {n ? (
        <View className={side ? 'flex-row' : ''} style={{ gap: GAP }}>
          {lines.map(([label, said]) => (
            <Box key={label} label={label} said={said} rows={rows} ink={ink} flex={side} />
          ))}
        </View>
      ) : null}
      {shown ? (
        <View>
          <View style={{ height: SECTION }}>
            <Label color={ink.muted}>Antes</Label>
          </View>
          {before.slice(0, shown).map((r) => (
            <RunBox key={r.id} run={r} ink={ink} now={now} />
          ))}
          {hidden ? <Caption ink={ink}>{hidden === 1 ? 'y 1 más' : `y ${hidden} más`}</Caption> : null}
        </View>
      ) : null}
      <View className="flex-1" />
      {hasFoot ? <Foot around={around} ink={ink} now={now} /> : null}
    </View>
  );
}
