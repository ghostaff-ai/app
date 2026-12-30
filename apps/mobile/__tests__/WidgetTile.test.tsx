import { arrangeWidgets, type Block, chartsFor, sizesFor, type Widget } from '@ghostaff/shared';
import { render, screen } from '@testing-library/react-native';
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
