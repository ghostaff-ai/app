import type { AgentRun, HeadlinesBlock, HeadlineStat } from '@ghostaff/shared';
import { View } from 'react-native';
import { type Ink, insetOf, Label, StatCell, useAround, type WidgetAround, Words } from '@/components/photo/widget/kit';
import { usePalette } from '@/lib/theme';
import { whenLabel } from '@/lib/widgetWords';

// «Última ejecución» in its tile (widget-content.md): the one thing to know in large words, what the run did in
// numbers, its three lines, and around them what Ghostaff knows by itself: what waits for you from this agent, how
// its last runs went and when it starts again. A photo written before the headline existed draws its three lines.

const LINES: Array<[label: string, key: 'did' | 'found' | 'changes']> = [
  ['Hizo', 'did'],
  ['Encontró', 'found'],
  ['Cambia', 'changes'],
];

/** How many lines a text takes at a size in a width, near enough to leave it room: letters are about half as wide as tall. */
const linesOf = (text: string, fontSize: number, width: number) => Math.max(1, Math.ceil((text.length * fontSize * 0.5) / width));

function useStatColor(ink: Ink) {
  const c = usePalette();
  return (tone: HeadlineStat['tone']) => (ink.filled || !tone ? ink.ink : tone === 'good' ? c.okText : tone === 'watch' ? c.waitingText : ink.ink);
}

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

/** The agent's last runs, oldest first: a dot for each that went well, a taller mark for each that failed. */
function RunMarks({ runs, ink }: { runs: AgentRun[]; ink: Ink }) {
  const c = usePalette();
  const failed = runs.filter((r) => r.state === 'failed').length;
  const said = failed === 0 ? `Sus últimas ${runs.length} ejecuciones fueron bien` : `De sus últimas ${runs.length} ejecuciones, ${failed === 1 ? 'una falló' : `${failed} fallaron`}`;
  return (
    <View testID="widget-run-marks" accessible accessibilityLabel={said} className="flex-row items-center" style={{ gap: 3 }}>
      {[...runs].reverse().map((r) =>
        r.state === 'failed' ? (
          <View
            key={r.id}
            style={{
              width: 6,
              height: 12,
              borderRadius: 3,
              backgroundColor: ink.filled ? '#FFFFFF' : c.no,
            }}
          />
        ) : (
          <View
            key={r.id}
            style={{
              width: 6,
              height: 6,
              borderRadius: 3,
              backgroundColor: ink.accent,
              opacity: ink.filled ? 0.6 : 0.5,
            }}
          />
        ),
      )}
    </View>
  );
}

function Foot({ around, ink, now }: { around: WidgetAround; ink: Ink; now: Date }) {
  const marks = around.runs.length > 1 ? <RunMarks runs={around.runs} ink={ink} /> : null;
  const next = around.nextRun ? (
    <Words className="shrink text-caption" style={{ color: ink.muted }} numberOfLines={1}>
      {`próxima ${whenLabel(around.nextRun, now)}`}
    </Words>
  ) : null;
  if (!around.waiting && !marks && !next) return null;
  return (
    <View className="flex-row items-center justify-between gap-2" style={{ height: FOOT }}>
      {around.waiting ? <WaitingPill count={around.waiting} /> : marks}
      <View className="shrink flex-row items-center gap-2">
        {around.waiting ? marks : null}
        {next}
      </View>
    </View>
  );
}

const FOOT = 26;
const STATS = 52;
const LINE = 38;
const GAP = 10;

export function HeadlinesBody({ b, width, height, ink, large, now = new Date() }: { b: HeadlinesBlock; width: number; height: number; ink: Ink; large: boolean; now?: Date }) {
  const around = useAround();
  const statColor = useStatColor(ink);
  const c = usePalette();
  const stats = b.stats ?? [];
  const lines = LINES.map(([label, key]) => [label, b[key]] as const).filter((l): l is readonly [string, string] => !!l[1]);

  if (!large) {
    // A whole row of the grid: the headline and, under it, what fits of its numbers and what waits.
    if (!b.headline) return <PlainLines lines={lines} height={height} ink={ink} />;
    const chips = stats.slice(0, around.waiting ? 1 : 2);
    return (
      <View className="flex-1 justify-between">
        <Words testID="widget-headline" className="font-display text-[16px] leading-[21px]" style={{ color: ink.ink, letterSpacing: -0.2 }} numberOfLines={chips.length || around.waiting ? 3 : 4}>
          {b.headline}
        </Words>
        {chips.length || around.waiting ? (
          <View className="flex-row items-center gap-1.5">
            {chips.map((s, i) => (
              <View key={i} className="shrink rounded-lg px-2 py-1" style={{ backgroundColor: insetOf(ink) }}>
                <Words className="text-caption font-semibold" style={{ color: statColor(s.tone) }} numberOfLines={1}>
                  {`${s.value} ${s.label}`}
                </Words>
              </View>
            ))}
            {around.waiting ? (
              <View className="ml-auto rounded-full px-2.5 py-1" style={{ backgroundColor: c.waiting }}>
                <Words testID="widget-waiting" className="text-caption font-bold" style={{ color: c.onWaiting }} numberOfLines={1}>
                  {`${around.waiting} te ${around.waiting === 1 ? 'espera' : 'esperan'}`}
                </Words>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  }

  const foot = <Foot around={around} ink={ink} now={now} />;
  const hasFoot = !!(around.waiting || around.runs.length > 1 || around.nextRun);
  let room = height - (hasFoot ? FOOT + GAP : 0);
  const headlineLines = b.headline ? Math.min(3, linesOf(b.headline, 20, width)) : 0;
  if (b.headline) room -= headlineLines * 24 + GAP;
  if (stats.length) room -= STATS + GAP;
  // The headline is what was found, said better: its line gives way first when they don't all fit.
  const fit = Math.max(0, Math.floor(room / LINE));
  const shown = lines.length <= fit ? lines : (b.headline ? lines.filter(([label]) => label !== 'Encontró') : lines).slice(0, fit);
  // With no headline above them the lines are what there is to read: each takes the rows the tile leaves it.
  const rowsEach = b.headline || !shown.length ? 1 : Math.max(1, Math.floor((room / shown.length - 20) / 18));
  return (
    <View className="flex-1" style={{ gap: GAP }}>
      {b.headline ? (
        <Words testID="widget-headline" className="font-display text-[20px] leading-6" style={{ color: ink.ink, letterSpacing: -0.3 }} numberOfLines={3}>
          {b.headline}
        </Words>
      ) : null}
      {stats.length ? (
        <View className="flex-row gap-2" style={{ height: STATS }}>
          {stats.map((s, i) => (
            <StatCell key={i} ink={ink} value={s.value} label={s.label} color={statColor(s.tone)} />
          ))}
        </View>
      ) : null}
      <View className="flex-1 justify-center" style={{ gap: 6 }}>
        {shown.map(([label, said]) => (
          <View key={label} className="flex-row items-start gap-2.5">
            <View className="mt-1 h-2 w-2 rounded-full" style={{ backgroundColor: ink.accent }} />
            <View className="flex-1">
              <Label color={ink.accentText}>{label}</Label>
              <Words className="text-footnote" style={{ color: ink.ink }} numberOfLines={rowsEach}>
                {said}
              </Words>
            </View>
          </View>
        ))}
      </View>
      {foot}
    </View>
  );
}

/** The three lines alone, each as many rows as the tile leaves it. */
function PlainLines({ lines, height, ink }: { lines: ReadonlyArray<readonly [string, string]>; height: number; ink: Ink }) {
  const rows = Math.max(1, Math.floor(height / Math.max(1, lines.length) / 19) - 1);
  return (
    <View className="flex-1 justify-center gap-2">
      {lines.map(([label, said]) => (
        <View key={label}>
          <Label color={ink.accentText}>{label}</Label>
          <Words className="text-footnote" style={{ color: ink.ink }} numberOfLines={rows}>
            {said}
          </Words>
        </View>
      ))}
    </View>
  );
}
