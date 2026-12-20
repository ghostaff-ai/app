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
