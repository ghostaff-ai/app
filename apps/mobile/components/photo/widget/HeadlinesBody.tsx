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
/** The least a box is wide for its words to read when they stand side by side. */
const READABLE_BOX = 120;

/** How many lines a text takes at a size in a width, near enough to leave it room: letters are about half as wide as tall. */
const linesOf = (text: string, fontSize: number, width: number) => Math.max(1, Math.ceil((text.length * fontSize * 0.5) / width));

/** What a run before this one says of itself: its sentence, or that it ended and how. */
export const saidOf = (run: AgentRun) => run.headline?.trim() || (run.state === 'failed' ? 'No pudo terminar' : 'Terminó sin dejar resumen');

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

/** The runs before the one the tile tells: all but the newest that went well, which is the one its words are of. */
export function runsBefore(runs: AgentRun[]): AgentRun[] {
  const told = runs.findIndex((r) => r.state === 'done');
  return runs.filter((_, i) => i !== told);
}

/** Which of the lines a tile with room for `count` boxes keeps: under a headline, which already says what was found, that one goes first. */
function kept<T extends readonly [string, string]>(lines: T[], count: number, headline: boolean): T[] {
  if (count >= lines.length) return lines;
  const order = headline ? ['Hizo', 'Cambia', 'Encontró'] : ['Hizo', 'Encontró', 'Cambia'];
  const keep = new Set(order.filter((label) => lines.some((l) => l[0] === label)).slice(0, count));
  return lines.filter((l) => keep.has(l[0]));
}

export function HeadlinesBody({ b, width, height, ink, large, now = new Date() }: { b: HeadlinesBlock; width: number; height: number; ink: Ink; large: boolean; now?: Date }) {
  const around = useAround();
  const all = LINES.map(([label, key]) => [label, b[key]] as const).filter((l): l is readonly [string, string] => !!l[1]);
  const before = runsBefore(around.runs);
  const hasFoot = large && !!(around.waiting || around.nextRun);

  let room = height - (hasFoot ? FOOT + GAP : 0);
  const headlineSize = large ? 20 : 16;
  const headlineLine = large ? 24 : 21;
  // Side by side only where each box is wide enough to read; otherwise one over another, as many as fit.
  const side = all.length > 1 && (width - (all.length - 1) * GAP) / all.length >= READABLE_BOX;
  const stackedAt = (count: number, rows: number) => (count ? count * (BOX_FRAME + rows * TEXT_LINE) + (count - 1) * GAP : 0);
  const headlineWants = b.headline ? linesOf(b.headline, headlineSize, width) : 0;
  let headlineRows = Math.min(2, headlineWants);
  const afterHeadline = () => room - (headlineRows ? headlineRows * headlineLine + GAP : 0);
  // One over another: as many boxes as fit at two lines each, or at one where not even one fits at two.
  const stackedFit = (rows: number) => Math.max(0, Math.min(all.length, Math.floor((afterHeadline() + GAP) / (BOX_FRAME + rows * TEXT_LINE + GAP))));
  const count = side ? all.length : stackedFit(2) || stackedFit(1);
  const lines = kept(all, count, !!b.headline);
  const n = lines.length;
  // With no box under it, the headline is what there is to read.
  if (!n) headlineRows = Math.min(Math.max(1, Math.floor(room / headlineLine)), headlineWants);
  room = afterHeadline();

  const boxesAt = (rows: number) => (n === 0 ? 0 : side ? BOX_FRAME + rows * TEXT_LINE : stackedAt(n, rows));
  // What the longest of the lines needs to be read whole, in the width a box has.
  const boxWidth = (side ? (width - (n - 1) * GAP) / n : width) - 24;
  const needed = Math.max(1, ...lines.map(([, said]) => linesOf(said, 14, boxWidth)));
  // The boxes first, at a size that reads and no taller than their words; the runs before take what is left, a whole box each.
  const least = side ? 4 : boxesAt(2) <= room ? 2 : 1;
  const settled = Math.min(needed, least);
  const forRuns = room - boxesAt(settled) - (n ? GAP : 0) - SECTION;
  const fitting = (space: number) => Math.max(0, Math.min(before.length, Math.floor(space / (RUN + RUN_GAP))));
  // Those that fit; when some are left out, their count takes a line of its own under the last.
  const whole = fitting(forRuns);
  const counted = whole < before.length ? fitting(forRuns - MORE) : whole;
  // Where the count would cost the only run there is room for, the run stays and the count goes.
  const shown = counted || whole;
  const hidden = counted > 0 ? before.length - shown : 0;
  const runsHeight = shown ? SECTION + shown * (RUN + RUN_GAP) + (hidden ? MORE : 0) + GAP : 0;
  const forBoxes = room - runsHeight;
  // With every run shown and room to spare, the boxes grow to their words, never past them.
  const most = n === 0 ? 0 : Math.max(1, Math.floor(side ? (forBoxes - BOX_FRAME) / TEXT_LINE : ((forBoxes - (n - 1) * GAP) / n - BOX_FRAME) / TEXT_LINE));
  const rows = Math.min(most, Math.max(settled, needed));

  return (
    <View className="flex-1" style={{ gap: GAP }}>
      {b.headline ? (
        <Words testID="widget-headline" className="font-display" style={{ color: ink.ink, fontSize: headlineSize, lineHeight: headlineLine, letterSpacing: -0.3 }} numberOfLines={headlineRows}>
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
      {hasFoot ? (
        <View style={{ marginTop: 'auto' }}>
          <Foot around={around} ink={ink} now={now} />
        </View>
      ) : null}
    </View>
  );
}
