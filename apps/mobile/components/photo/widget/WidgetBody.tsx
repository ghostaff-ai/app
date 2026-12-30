import type { Widget } from '@ghostaff/shared';
import { BarsBody, CohortsBody, FigureBody, SeriesBody, TableBody } from '@/components/photo/widget/DataBody';
import { GoalBody } from '@/components/photo/widget/GoalBody';
import { HeadlinesBody } from '@/components/photo/widget/HeadlinesBody';
import type { Ink, WidgetAround } from '@/components/photo/widget/kit';
import { ListBody } from '@/components/photo/widget/ListBody';
import { GaugesChart, ReadingsChart, SpansChart } from '@/components/photo/widget/PanelCharts';
import { durationLabel, tellList, whenLabel } from '@/lib/widgetWords';

// What a widget shows inside its tile (widget-look.md, widget-content.md): each kind drawn as the chart chosen for it,
// in the room its size gives, in the tile's own colours. What doesn't fit is cut, never squeezed: a tap opens the whole
// widget. Each kind's drawing is in a file of its own beside this one.

export { type Ink, TILE_TEXT_GROWTH } from '@/components/photo/widget/kit';

/**
 * What a tile says beside its name, in a few words: when its agent last worked and for how long, how much of a list is done, what a table of cohorts says. Null for a kind with nothing to add there.
 */
export function tileAside(widget: Widget, around: WidgetAround, now: Date = new Date()): string | null {
  const b = widget.block;
  switch (b.kind) {
    case 'headlines': {
      const last = around.runs[0];
      if (!last) return null;
      const took = durationLabel(last.startedAt, last.finishedAt);
      const when = whenLabel(new Date(last.finishedAt ?? last.startedAt), now);
      // What the tile tells is of its last run that went well: one that failed since is said, not passed off as it.
      if (last.state === 'failed') return `falló ${when}`;
      return took ? `${when} · ${took}` : when;
    }
    case 'list': {
      const told = tellList(b.items);
      return told.done > 0 ? `${told.done} de ${told.total}` : null;
    }
    case 'cohorts':
      return b.note ?? null;
    case 'table':
      return b.measure ? (b.header[b.measure.column] ?? null) : null;
    // A marked bar says its value over its own column.
    case 'bars':
    case 'figure':
    case 'series':
    case 'goal':
    case 'gauges':
    case 'readings':
    case 'spans':
      return null;
  }
}

/** The inside of a tile, below its name: `width` × `height` of room. */
export function WidgetBody({ widget, width, height, ink }: { widget: Widget; width: number; height: number; ink: Ink }) {
  const small = widget.size === 'small';
  const large = widget.size === 'large';
  const { block: b, chart } = widget;
  if (width <= 0 || height <= 0) return null;
  switch (b.kind) {
    case 'goal':
      return <GoalBody b={b} chart={chart} width={width} height={height} ink={ink} size={widget.size} />;
    case 'figure':
      return <FigureBody b={b} width={width} height={height} ink={ink} small={small} />;
    case 'series':
      return <SeriesBody b={b} chart={chart} width={width} height={height} ink={ink} small={small} />;
    case 'bars':
      return <BarsBody b={b} chart={chart} width={width} height={height} ink={ink} />;
    case 'cohorts':
      return <CohortsBody b={b} chart={chart} width={width} height={height} ink={ink} />;
    case 'table':
      return <TableBody b={b} width={width} height={height} ink={ink} />;
    case 'list':
      return <ListBody b={b} height={height} ink={ink} large={large} />;
    case 'headlines':
      return <HeadlinesBody b={b} width={width} height={height} ink={ink} large={large} />;
    case 'gauges':
      return <GaugesChart b={b} width={width} height={height} ink={ink} />;
    case 'readings':
      return <ReadingsChart b={b} height={height} ink={ink} />;
    case 'spans':
      return <SpansChart b={b} width={width} height={height} ink={ink} />;
  }
}
