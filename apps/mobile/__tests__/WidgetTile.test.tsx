import { type AgentRun, arrangeWidgets, type Block, chartsFor, sizesFor, type Widget } from '@ghostaff/shared';
import { render, screen, within as inside } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { type WidgetAround, WidgetAroundProvider } from '@/components/photo/widget/kit';
import { tileAside } from '@/components/photo/widget/WidgetBody';
import { WidgetTile } from '@/components/photo/widget/WidgetTile';

// Every kind, in every chart its data can be drawn as, at every size that chart takes and in each style: drawn, never
// a crash. What each shows is checked where it says something a person reads.

const goal: Block = { kind: 'goal', title: 'Ventas del mes', unit: '€', base: 0, from: '2026-12-01', target: 10000, by: '2026-12-31', points: [['2026-12-01', 0], ['2026-12-10', 4200], ['2026-12-18', 6100]] };
const blocks: Block[] = [
  goal,
  { kind: 'figure', title: 'Caja', value: 12840, unit: '€', change: 0.06, period: 'vs. ayer' },
  { kind: 'series', title: 'Pedidos', unit: null, shape: 'lines', points: [['lun', 12], ['mar', 18], ['mié', 15], ['jue', 22]] },
  { kind: 'headlines', did: 'Revisé las cuentas', found: 'Dos facturas duplicadas', changes: null },
  { kind: 'list', title: 'Pendiente', items: [{ title: 'Llamar al gestor', detail: 'lunes', state: 'planned' }, { title: 'Pagar IVA', detail: null, state: 'done' }] },
  { kind: 'bars', title: 'Por canal', unit: null, bars: [{ label: 'Web', value: 40, marked: true }, { label: 'Tienda', value: 25, marked: false }] },
  { kind: 'table', title: 'Productos', header: ['Producto', 'Ventas'], rows: [['Café', '120'], ['Té', '80']] },
  { kind: 'cohorts', title: 'Retención', unit: '%', period: 'mes', cohorts: [{ label: 'oct', values: [100, 60, 45] }, { label: 'nov', values: [100, 70] }], highlight: 'nov' },
  {
    kind: 'gauges',
    title: 'Hoy',
    gauges: [
      { label: 'Sueño', value: 440, max: 480, text: '7 h 20', unit: null, detail: 'de 8 h', tone: null, color: 'sky' },
      { label: 'Recuperación', value: null, max: 100, text: null, unit: '%', detail: 'faltan 13 noches', tone: null, color: 'teal' },
      { label: 'Esfuerzo', value: 12.4, max: 21, text: null, unit: null, detail: 'ayer', tone: 'good', color: 'violet' },
    ],
  },
  {
    kind: 'readings',
    title: 'Sueño de anoche',
    against: 'frente a tus 30 noches',
    readings: [
      { label: 'Eficiencia', value: '92 %', level: 3, move: null, tone: null },
      { label: 'Pulso en reposo', value: '52', level: null, move: 'down', tone: 'good' },
      { label: 'Despierto', value: '30 min', level: null, move: null, tone: null },
    ],
  },
  { kind: 'spans', title: 'Fases', start: '23:50', lanes: [{ label: 'Despierto', detail: '10 min' }, { label: 'REM', detail: null }, { label: 'Profundo', detail: null }], spans: [{ lane: 0, minutes: 10 }, { lane: 2, minutes: 60 }, { lane: 1, minutes: 50 }] },
];

const widgets = arrangeWidgets(blocks, { order: [], widgets: [] });

describe('a widget’s tile', () => {
  for (const w of widgets) {
    for (const chart of chartsFor(w.block.kind)) {
      for (const size of sizesFor(w.block.kind, chart)) {
        it(`draws ${w.block.kind} as ${chart}, ${size}`, async () => {
          for (const style of ['plain', 'tint', 'fill'] as const) {
            const it: Widget = { ...w, chart, size, style };
            await render(<WidgetTile widget={it} width={size === 'small' ? 160 : 340} height={size === 'large' ? 340 : 160} />);
            expect(screen.getByText(w.name)).toBeOnTheScreen();
          }
        });
      }
    }
  }

  it('a ring says its value as given, and a dash while there is none, never a 0', async () => {
    const hoy = widgets.find((w) => w.block.kind === 'gauges')!;
    await render(<WidgetTile widget={{ ...hoy, size: 'medium' }} width={340} height={160} />);
    expect(screen.getByText('7 h 20')).toBeOnTheScreen();
    expect(screen.getByText('12,4')).toBeOnTheScreen();
    expect(screen.getByText('—')).toBeOnTheScreen();
    expect(screen.getByText('faltan 13 noches')).toBeOnTheScreen();
    expect(screen.getByLabelText('Recuperación: sin datos, faltan 13 noches')).toBeOnTheScreen();
  });

  it('a row says how it moved and whether that is good to a screen reader', async () => {
    const rows = widgets.find((w) => w.block.kind === 'readings')!;
    await render(<WidgetTile widget={{ ...rows, size: 'medium' }} width={340} height={160} />);
    expect(screen.getByLabelText('Pulso en reposo: 52, baja, bien')).toBeOnTheScreen();
    expect(screen.getByLabelText('Eficiencia: 92 %, nivel bueno')).toBeOnTheScreen();
  });

  it('stages say when the stretch starts and ends, past midnight', async () => {
    const night = widgets.find((w) => w.block.kind === 'spans')!;
    await render(<WidgetTile widget={{ ...night, size: 'large' }} width={340} height={340} />);
    expect(screen.getByText('23:50')).toBeOnTheScreen();
    expect(screen.getByText('01:50')).toBeOnTheScreen();
  });

  it('says where a goal is and whether it is on its way', async () => {
    const first = widgets[0]!;
    expect(first.block.kind).toBe('goal');
    await render(<WidgetTile widget={{ ...first, chart: 'ring', size: 'medium' }} width={340} height={160} />);
    expect(screen.getByText('61%')).toBeOnTheScreen();
    expect(screen.getByText(/6100 €|6\.100 €/)).toBeOnTheScreen();
  });

  it('shows the title people gave it and whether it is pinned', async () => {
    await render(<WidgetTile widget={{ ...widgets[1]!, name: 'Lo que hay en caja', pinned: true }} width={160} height={160} />);
    expect(screen.getByText('Lo que hay en caja')).toBeOnTheScreen();
    expect(screen.getByText('▲ 6 % vs. ayer')).toBeOnTheScreen();
  });
});

/** The words inside a node, in order. */
const within2 = (node: Parameters<typeof inside>[0]): string[] => inside(node).getAllByText(/./).map((t) => String(t.props.children));

// What a widget tells beyond its first shape (widget-content.md).
describe('a tile with more to tell', () => {
  const tile = (block: Block, look: Partial<Widget> = {}) => ({ ...arrangeWidgets([block], { order: [], widgets: [] })[0]!, ...look });
  const run = (id: string, state: 'done' | 'failed', startedAt: string, finishedAt: string): AgentRun => ({ id, state, startedAt, finishedAt }) as AgentRun;
  const now = new Date(2026, 11, 30, 22, 15);
  const morning = new Date(2026, 11, 30, 7, 38).toISOString();
  const morningEnd = new Date(2026, 11, 30, 7, 42).toISOString();
  const around: WidgetAround = { runs: [run('r3', 'done', morning, morningEnd), run('r2', 'failed', morning, morningEnd), run('r1', 'done', morning, morningEnd)], waiting: 1, nextRun: new Date(2026, 11, 31, 7, 30) };
  const headlines: Block = {
    kind: 'headlines',
    headline: 'El vídeo de mus a ciegas triplica al resto',
    stats: [{ value: '12', label: 'vídeos revisados', tone: null }, { value: '+18 %', label: 'alcance', tone: 'good' }],
    did: 'Revisó TikTok',
    found: 'Triplica al resto',
    changes: 'Dobla los clips a ciegas',
  };
  const within = (ui: ReactElement, a: WidgetAround = around) => render(<WidgetAroundProvider value={a}>{ui}</WidgetAroundProvider>);

  beforeEach(() => jest.useFakeTimers({ now, doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick'] }));
  afterEach(() => jest.useRealTimers());

  it('names the last run by what it is, with when it ended and how long it took', async () => {
    const w = tile(headlines, { size: 'large' });
    expect(w.name).toBe('Última ejecución');
    expect(tileAside(w, around, now)).toBe('hoy 07:42 · 4 min');
    expect(tileAside(w, { ...around, runs: [] }, now)).toBeNull();
    // One that failed since is said: the tile below tells of an earlier run.
    expect(tileAside(w, { ...around, runs: [run('r4', 'failed', morning, morningEnd), ...around.runs] }, now)).toBe('falló hoy 07:42');
  });

  const before = [
    { ...run('r2', 'failed', morning, morningEnd), headline: null, decisionsOpened: 0 },
    { ...run('r1', 'done', morning, morningEnd), headline: 'Publicó tres clips', decisionsOpened: 2 },
  ] as AgentRun[];
  const withBefore: WidgetAround = { ...around, runs: [around.runs[0]!, ...before] };
  const boxes = () => screen.getAllByTestId('widget-headline-box').map((b) => within2(b));
  const runsShown = () => screen.queryAllByTestId('widget-run').map((r) => within2(r));

  it('draws the last run large and wide: its headline, a box for each line side by side, the runs before it and what waits', async () => {
    await within(<WidgetTile widget={tile(headlines, { size: 'large' })} width={640} height={520} />, withBefore);
    expect(screen.getByTestId('widget-headline')).toHaveTextContent('El vídeo de mus a ciegas triplica al resto');
    expect(boxes()).toEqual([['Hizo', 'Revisó TikTok'], ['Encontró', 'Triplica al resto'], ['Cambia', 'Dobla los clips a ciegas']]);
    // The newest run is the one the tile tells: the thread is of the two before it, each by what Ghostaff keeps of it.
    expect(runsShown()).toEqual([['hoy 07:42 · 4 min', 'No pudo terminar', 'falló'], ['hoy 07:42 · 4 min', 'Publicó tres clips', '2 decisiones']]);
    expect(screen.getByText('1 decisión te espera')).toBeOnTheScreen();
    expect(screen.getByText('próxima mañana 07:30')).toBeOnTheScreen();
    expect(screen.getByTestId('widget-aside')).toHaveTextContent('hoy 07:42 · 4 min');
  });

  // A phone's tiles (353 wide): a box a third of that wide can't be read, so they stand one over another, those that fit.
  it('draws the last run large on a phone: under the headline the boxes that fit, what was found giving way, and a run before', async () => {
    await within(<WidgetTile widget={tile(headlines, { size: 'large' })} width={353} height={353} />, withBefore);
    expect(boxes()).toEqual([['Hizo', 'Revisó TikTok'], ['Cambia', 'Dobla los clips a ciegas']]);
    expect(runsShown()).toEqual([['hoy 07:42 · 4 min', 'No pudo terminar', 'falló']]);
    expect(screen.getByText('1 decisión te espera')).toBeOnTheScreen();
  });

  it('draws the last run in a row on a phone: one box that reads, never three that don’t', async () => {
    await within(<WidgetTile widget={tile(headlines, { size: 'medium' })} width={353} height={169} />);
    expect(screen.getByTestId('widget-headline')).toBeOnTheScreen();
    expect(boxes()).toEqual([['Hizo', 'Revisó TikTok']]);
    expect(runsShown()).toEqual([]);
    await within(<WidgetTile widget={tile({ kind: 'headlines', did: 'Revisó TikTok', found: 'Triplica', changes: 'Dobla' }, { size: 'medium' })} width={640} height={169} />);
    // With the width for it, the three side by side.
    expect(boxes().map((b) => b[0])).toEqual(['Hizo', 'Encontró', 'Cambia']);
  });

  it('tells in the thread a run that failed after the one its words are of, and not that one twice', async () => {
    const failedLast = [{ ...run('r4', 'failed', morning, morningEnd), headline: null, decisionsOpened: 0 }, { ...run('r3', 'done', morning, morningEnd), headline: 'La que cuenta', decisionsOpened: 0 }] as AgentRun[];
    await within(<WidgetTile widget={tile({ kind: 'headlines', did: 'Revisó', found: null, changes: null }, { size: 'large' })} width={353} height={353} />, { ...around, runs: failedLast });
    expect(runsShown()).toEqual([['hoy 07:42 · 4 min', 'No pudo terminar', 'falló']]);
  });

  it('counts the runs that don’t fit under those that do, and says of one without a sentence that it left none', async () => {
    const many = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ ...run(`r${i}`, 'done', morning, morningEnd), headline: i === 1 ? null : `Ejecución ${i}`, decisionsOpened: i === 2 ? 1 : 0 })) as AgentRun[];
    await within(<WidgetTile widget={tile({ kind: 'headlines', did: 'Revisó', found: null, changes: null }, { size: 'large' })} width={353} height={353} />, { ...around, waiting: 0, nextRun: null, runs: many });
    const shown = runsShown();
    expect(shown.length).toBeGreaterThan(1);
    expect(shown.length).toBeLessThan(6);
    expect(shown[0]).toEqual(['hoy 07:42 · 4 min', 'Terminó sin dejar resumen']);
    expect(shown[1]).toEqual(['hoy 07:42 · 4 min', 'Ejecución 2', '1 decisión']);
    expect(screen.getByText(`y ${6 - shown.length} más`)).toBeOnTheScreen();
  });

  it('says nothing of runs or of what waits where the page gave none', async () => {
    await render(<WidgetTile widget={tile(headlines, { size: 'large' })} width={350} height={350} />);
    expect(screen.queryByTestId('widget-waiting')).toBeNull();
    expect(screen.queryByTestId('widget-run')).toBeNull();
    expect(screen.queryByTestId('widget-aside')).toBeNull();
  });

  const list: Block = {
    kind: 'list',
    title: 'Pendientes',
    items: [
      { title: 'Calendario de enero', detail: null, state: 'planned', due: '2027-01-03' },
      { title: 'Pagar IVA', detail: null, state: 'done' },
      { title: 'Aprobar presupuesto', detail: 'desde ayer', state: 'waiting', by: 'Captación', due: '2026-12-30' },
      { title: 'Responder a los creadores', detail: null, state: 'planned', due: '2026-12-28' },
      { title: 'Grabar clips', detail: 'en casa', state: null, progress: [3, 5], by: 'Contenido' },
    ],
  };

  it('draws a list large: what is done, what waits set apart with who asks, and what is late first and said so', async () => {
    await within(<WidgetTile widget={tile(list, { size: 'large' })} width={350} height={350} />);
    expect(screen.getByTestId('widget-aside')).toHaveTextContent('1 de 5');
    expect(screen.getByLabelText('1 de 5')).toBeOnTheScreen();
    expect(within2(screen.getByTestId('widget-list-waiting'))).toEqual(['Aprobar presupuesto', 'Lo pide Captación · desde ayer', 'hoy']);
    expect(screen.getAllByTestId('widget-list-row').map((r) => within2(r)[0])).toEqual(['Responder a los creadores', 'Calendario de enero', 'Grabar clips']);
    expect(screen.getByTestId('widget-late')).toHaveTextContent('vencida 28 dic');
    expect(screen.getByText('dom 3')).toBeOnTheScreen();
    expect(screen.getByLabelText('3 de 5')).toBeOnTheScreen();
    expect(screen.getByText('1 hecha')).toBeOnTheScreen();
    expect(screen.queryByText('Pagar IVA')).toBeNull();
    // Large, each thing is a box with who asks and its detail under its title.
    expect(within2(screen.getAllByTestId('widget-list-row')[2]!)).toEqual(['Grabar clips', 'Lo pide Contenido · en casa']);
  });

  it('draws a list in a row with what waits first, and counts what doesn’t fit', async () => {
    await within(<WidgetTile widget={tile(list, { size: 'medium' })} width={353} height={169} />);
    const rows = screen.getAllByTestId('widget-list-row').map((r) => within2(r)[0]);
    expect(rows[0]).toBe('Aprobar presupuesto');
    expect(screen.getByText('hoy')).toBeOnTheScreen();
    // A phone's row has room for two boxes and the line that counts the rest, which is not a box.
    expect(rows).toHaveLength(2);
    expect(screen.getByText('y 2 más')).toBeOnTheScreen();
    // In a row a box is one line: the detail beside the title, never under it.
    expect(screen.queryByText('Lo pide Contenido · en casa')).toBeNull();
  });

  it('draws where a goal ends at this pace, and with room what it gains a day against what it needs', async () => {
    const g: Block = { ...goal, points: [['2026-12-01', 0], ['2026-12-11', 2000]] };
    await render(<WidgetTile widget={tile(g, { size: 'large', chart: 'path' })} width={350} height={350} />);
    expect(screen.getByTestId('widget-forecast')).toBeOnTheScreen();
    expect(screen.getByText('200/día')).toBeOnTheScreen();
    expect(screen.getByText('400/día')).toBeOnTheScreen();
    expect(screen.getByText(/^6\.?000 €$/)).toBeOnTheScreen();
    await render(<WidgetTile widget={tile(g, { size: 'medium', chart: 'path' })} width={350} height={169} />);
    expect(screen.getByTestId('widget-forecast')).toBeOnTheScreen();
    expect(screen.queryByText('ritmo actual')).toBeNull();
  });

  it('draws a figure’s history under it and a series’ period before behind it', async () => {
    await render(<WidgetTile widget={tile({ kind: 'figure', title: 'Seguidores', value: 24800, unit: null, change: 0.06, period: null, points: [['lun', 1], ['mar', 3], ['mié', 2]] })} width={160} height={160} />);
    expect(screen.getByTestId('widget-history')).toBeOnTheScreen();
    await render(<WidgetTile widget={tile({ kind: 'series', title: 'Ingresos', unit: '€', shape: 'lines', points: [['L', 100], ['M', 120]], previous: [90, 100] })} width={350} height={169} />);
    expect(screen.getByTestId('widget-previous')).toBeOnTheScreen();
    expect(screen.getByText('▲ 20 %')).toBeOnTheScreen();
    expect(screen.getByText('antes 100 €')).toBeOnTheScreen();
  });

  it('says a marked bar’s value over it, with where the mean falls', async () => {
    const bars: Block = { kind: 'bars', title: 'Mejor hora', unit: 'k', bars: [{ label: '19', value: 2, marked: false }, { label: '21', value: 4.2, marked: true }, { label: '23', value: 1, marked: false }] };
    await render(<WidgetTile widget={tile(bars)} width={350} height={169} />);
    expect(screen.getByText('4,2 k')).toBeOnTheScreen();
    expect(screen.getByTestId('widget-average')).toBeOnTheScreen();
  });

  it('draws a table with a column to measure by as a ranking, with how each row moved', async () => {
    const table: Block = { kind: 'table', title: 'Vídeos', header: ['Vídeo', 'Vistas', 'Cambio'], rows: [['Mus a ciegas', '41200', '+212 %'], ['Señas', '11000', '-3 %']], measure: { column: 1, values: [41200, 11000] }, delta: { column: 2, values: [2.12, -0.03] } };
    await render(<WidgetTile widget={tile(table)} width={350} height={169} />);
    expect(screen.getAllByTestId('widget-ranking-row')).toHaveLength(2);
    expect(screen.getByText('▲ 212 %')).toBeOnTheScreen();
    expect(screen.getByText('▼ 3 %')).toBeOnTheScreen();
    expect(screen.getByTestId('widget-aside')).toHaveTextContent('Vistas');
    // A column that doesn't match its rows is not drawn from: the table as it is.
    await render(<WidgetTile widget={tile({ ...table, title: 'Otra', measure: { column: 1, values: [1] } })} width={350} height={169} />);
    expect(screen.queryByTestId('widget-ranking-row')).toBeNull();
    expect(screen.getByText('Cambio')).toBeOnTheScreen();
  });

  it('writes each number in a heat map with room for it, and what the cohorts say beside their name', async () => {
    const cohorts: Block = { kind: 'cohorts', title: 'Retención', unit: '%', period: 'mes', cohorts: [{ label: 'oct', values: [100, 60, 45] }, { label: 'nov', values: [100, 70] }], highlight: 'nov', note: 'nov aguanta mejor' };
    await render(<WidgetTile widget={tile(cohorts, { chart: 'heatmap' })} width={350} height={169} />);
    expect(screen.getAllByTestId('widget-cohort-value').map((n) => n.props.children)).toEqual(['100', '60', '45', '100', '70']);
    expect(screen.getByTestId('widget-aside')).toHaveTextContent('nov aguanta mejor');
  });

  it('gives the three lines the room there is when no headline stands above them', async () => {
    const long = 'Revisó las cuentas de todo el trimestre, una por una, y las cruzó con el banco hasta que cuadraron';
    await render(<WidgetTile widget={tile({ kind: 'headlines', did: long, found: 'Dos facturas duplicadas', changes: null }, { size: 'large' })} width={350} height={350} />);
    expect(screen.getByText(long).props.numberOfLines).toBeGreaterThan(2);
  });

  it('never calls late what is done, and says when what waits is due', async () => {
    const done: Block = { kind: 'list', title: 'Hecho', items: [{ title: 'Pagar IVA', detail: null, state: 'done', due: '2026-12-20' }, { title: 'Firmar', detail: null, state: 'waiting', due: '2026-12-28' }] };
    await render(<WidgetTile widget={tile({ ...done, items: [done.items[0]!] }, { size: 'medium' })} width={350} height={169} />);
    expect(screen.getByText('Pagar IVA')).toBeOnTheScreen();
    expect(screen.queryByTestId('widget-late')).toBeNull();
    await render(<WidgetTile widget={tile(done, { size: 'medium' })} width={350} height={169} />);
    expect(screen.getByTestId('widget-late')).toHaveTextContent('vencida 28 dic');
  });

  it('keeps a goal’s path on its own scale when the forecast runs far past the target, and never asks for less than nothing', async () => {
    const g: Block = { ...goal, base: 1000, target: 2000, by: '2027-06-30', points: [['2026-12-01', 1000], ['2026-12-02', 2400]] };
    await render(<WidgetTile widget={tile(g, { size: 'large', chart: 'path' })} width={350} height={350} />);
    const line = screen.getByTestId('widget-forecast');
    expect(line.props.y2).toBeGreaterThanOrEqual(0);
    expect(screen.getByText('0/día')).toBeOnTheScreen();
  });

  it('ranks a table by its figure, whatever order its rows came in', async () => {
    const table: Block = { kind: 'table', title: 'Vídeos', header: ['Vídeo', 'Vistas'], rows: [['Señas', '11000'], ['Mus a ciegas', '41200']], measure: { column: 1, values: [11000, 41200] } };
    await render(<WidgetTile widget={tile(table)} width={350} height={169} />);
    expect(screen.getAllByTestId('widget-ranking-row').map((r) => within2(r)[1])).toEqual(['Mus a ciegas', 'Señas']);
  });
});
