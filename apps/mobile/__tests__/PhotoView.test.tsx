import type { AgentPhoto, Block } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { BlockView, formatNumber, highlightedCohort, PhotoView, photoRows } from '@/components/photo/PhotoView';

const goal: Block = {
  kind: 'goal',
  title: 'Vuelven a la semana siguiente',
  unit: '%',
  base: 22,
  from: '2026-09-01',
  target: 40,
  by: '2027-03-31',
  points: [
    ['2026-09-01', 22],
    ['2026-11-24', 24],
  ],
};
const figure = (title: string, value: number, change: number | null = null): Block => ({ kind: 'figure', title, value, unit: null, change, period: 'semana' });

const photo = (blocks: Block[], extra: Partial<AgentPhoto> = {}): AgentPhoto => ({
  agentId: 'a',
  blocks,
  proposal: null,
  archived: [],
  skipped: [],
  updatedAt: '2026-11-27T08:12:00Z',
  error: null,
  settings: { order: [], widgets: [] },
  ...extra,
});

describe('PhotoView', () => {
  it('draws each block with the app’s own pieces', async () => {
    await render(
      <PhotoView
        agentName="Producto"
        photo={photo([
          goal,
          figure('Jugadores activos', 1284, 0.06),
          figure('Partidas', 3910, -0.02),
          { kind: 'series', title: 'Altas', unit: null, shape: 'bars', points: [['2026-11-03', 3], ['2026-11-10', 5]] },
          { kind: 'headlines', did: 'Cuadró noviembre.', found: null, changes: 'Reclama cada mes.' },
          { kind: 'list', title: 'Esta semana', items: [{ title: 'Reel', detail: 'Mañana', state: 'waiting' }] },
        ])}
      />,
    );
    expect(screen.getByText('Vuelven a la semana siguiente')).toBeOnTheScreen();
    expect(screen.getByText('Por debajo del camino')).toBeOnTheScreen();
    expect(screen.getByText('1284')).toBeOnTheScreen();
    expect(screen.getByText(/↑ 6 % semana/)).toBeOnTheScreen();
    expect(screen.getByText(/↓ 2 % semana/)).toBeOnTheScreen();
    expect(screen.getByText('Altas')).toBeOnTheScreen();
    expect(screen.getByText('Cuadró noviembre.')).toBeOnTheScreen();
    expect(screen.queryByText('Encontró')).toBeNull();
    expect(screen.getByText('Te espera')).toBeOnTheScreen();
  });

  it('draws whatever the agent writes as plain text', async () => {
    await render(<PhotoView agentName="X" photo={photo([figure('<b>hola</b>', 1)])} />);
    expect(screen.getByText('<b>hola</b>')).toBeOnTheScreen();
  });

  it('says when blocks could not be drawn, and when its last file could not be read', async () => {
    await render(<PhotoView agentName="Producto" photo={photo([figure('A', 1)], { skipped: [{ index: 1, reason: 'x' }], error: 'no es YAML válido' })} />);
    expect(screen.getByText(/Un widget no se puede dibujar/)).toBeOnTheScreen();
    expect(screen.getByText(/no es YAML válido/)).toBeOnTheScreen();
  });

  it('doesn’t count a proposal it couldn’t draw as a block missing from the photo', async () => {
    await render(<PhotoView agentName="Redes" photo={photo([figure('A', 1)], { skipped: [{ index: -1, reason: 'la propuesta: x' }] })} />);
    expect(screen.queryByText(/no se puede dibujar/)).toBeNull();
  });
});

type Node = { type: string; props: Record<string, unknown>; children: Array<Node | string> | null };

/** Every node of a rendered tree, the drawing's included. */
const nodes = (tree: unknown): Node[] => {
  const all: Node[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    all.push(n as Node);
    (n as Node).children?.forEach(walk);
  };
  walk(tree);
  return all;
};

describe('the blocks added for a photo, a decision and a message (sede-and-trays.md, PR 4)', () => {
  const cohorts: Block = {
    kind: 'cohorts',
    title: 'Siguen jugando, por mes de alta',
    unit: '%',
    period: 'mes',
    cohorts: [
      { label: 'oct 2026', values: [100, 41, 33, 30] },
      { label: 'nov 2026', values: [100, 48, 39] },
      { label: 'dic 2026', values: [100] },
    ],
    highlight: 'nov 2026',
  };

  it('draws cohorts as a line each, the highlighted one named with where it is now', async () => {
    await render(<BlockView block={cohorts} />);
    expect(screen.getByText('Siguen jugando, por mes de alta')).toBeOnTheScreen();
    expect(screen.getByText('39 %')).toBeOnTheScreen();
    expect(screen.getByText('nov 2026, mes 2')).toBeOnTheScreen();
    expect(screen.getByLabelText('Siguen jugando, por mes de alta. oct 2026, mes 3: 30 %; nov 2026, mes 2: 39 %; dic 2026, mes 0: 100 %')).toBeOnTheScreen();
    // Once laid out: the labels at the ends of the highlighted and the oldest, and the axis.
    await fireEvent(screen.getByTestId('block-cohorts-chart'), 'layout', { nativeEvent: { layout: { width: 320 } } });
    const svg = nodes(screen.toJSON());
    expect(svg.filter((n) => n.type === 'RNSVGTSpan').map((n) => n.props.content)).toEqual(['oct 2026', 'nov 2026', 'mes 0', 'mes 3']);
    // One line each, the highlighted one last (on top) and in the accent; the rest muted.
    const lines = svg.filter((n) => n.type === 'RNSVGPath').map((n) => n.props);
    expect(lines.map((l) => l.strokeOpacity)).toEqual([0.4, 0.4, 1]);
    // Two numbers a point: four periods, one, three.
    expect(lines.map((l) => String(l.d).split(' ').length / 2)).toEqual([4, 1, 3]);
    // A cohort of one period is a dot, not an invisible line; the highlighted one has its dot where it is now.
    expect(svg.filter((n) => n.type === 'RNSVGCircle')).toHaveLength(2);
  });

  it('draws cohorts of a single period, and flat ones, without an axis end or a crash', async () => {
    const young: Block = { ...cohorts, period: null, cohorts: [{ label: 'a', values: [5] }, { label: 'b', values: [5] }], highlight: null };
    await render(<BlockView block={young} />);
    await fireEvent(screen.getByTestId('block-cohorts-chart'), 'layout', { nativeEvent: { layout: { width: 320 } } });
    const svg = nodes(screen.toJSON());
    expect(svg.filter((n) => n.type === 'RNSVGTSpan').map((n) => n.props.content)).toEqual(['a', 'b', '0']);
  });

  it('highlights the newest cohort when none is named', () => {
    expect(highlightedCohort({ ...cohorts, highlight: null }).label).toBe('dic 2026');
    expect(highlightedCohort(cohorts).label).toBe('nov 2026');
  });

  it('a photo draws bars and a table too, and nothing for a kind it doesn’t know', async () => {
    await render(
      <PhotoView
        agentName="Comercial"
        photo={photo([
          { kind: 'bars', title: 'Por provincia', unit: null, bars: [{ label: 'Madrid', value: 3, marked: false }, { label: 'Álava', value: 2, marked: true }] },
          { kind: 'table', title: 'Torneos', header: ['Sitio', 'Jugados'], rows: [['Bar Pepe', '4']] },
          { kind: 'embudo', title: 'Ventas' } as unknown as Block,
        ])}
      />,
    );
    expect(screen.getByLabelText('Álava: 2, la resaltada')).toBeOnTheScreen();
    expect(screen.getByLabelText('Sitio: Bar Pepe, Jugados: 4')).toBeOnTheScreen();
    expect(screen.queryByText('Ventas')).toBeNull();
  });
});

describe('what a block may say beyond its first shape (widget-content.md)', () => {
  it('writes the headline and its figures over the three lines, and under each item who asks, how far it is and its day', async () => {
    await render(<BlockView block={{ kind: 'headlines', did: 'Revisó', found: null, changes: null, headline: 'Todo cuadra', stats: [{ value: '12', label: 'facturas', tone: 'good' }] }} />);
    expect(screen.getByText('Todo cuadra')).toBeOnTheScreen();
    expect(screen.getByText('12')).toBeOnTheScreen();
    expect(screen.getByText('facturas')).toBeOnTheScreen();
    await render(<BlockView block={{ kind: 'list', title: 'Pendientes', items: [{ title: 'Grabar', detail: 'en casa', state: null, by: 'Captación', progress: [3, 5], due: '2026-12-28' }] }} />);
    expect(screen.getByText('en casa · Lo pide Captación · 3 de 5 · 28 dic')).toBeOnTheScreen();
  });
});

describe('photoRows', () => {
  it('puts figures two to a row and every other block on its own', () => {
    const rows = photoRows([figure('a', 1), figure('b', 2), figure('c', 3), goal]);
    expect(rows.map((r) => (r.kind === 'figures' ? r.figures.length : r.block.kind))).toEqual([2, 1, 'goal']);
  });
});

describe('formatNumber', () => {
  it('writes numbers the Spanish way', () => {
    expect(formatNumber(31.5)).toBe('31,5');
    expect(formatNumber(12840.4)).toBe('12.840');
    expect(formatNumber(2.5)).toBe('2,5');
  });
});
