import { arrangeWidgets, type Block, type Widget } from '@ghostaff/shared';
import { act, render, screen } from '@testing-library/react-native';
import { WidgetGrid } from '@/components/photo/widget/WidgetGrid';
import { finger } from '@/test/touches';

jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => {}), selectionAsync: jest.fn(async () => {}), ImpactFeedbackStyle: { Light: 'light' } }));

// 352 wide, two columns: a small widget is 170, and the next starts 182 further.
const STEP = 182;
const figure = (title: string, pinned = false): Block => ({ kind: 'figure', title, value: 1, unit: null, change: null, period: null, look: { size: 'small', pinned } });
const four = arrangeWidgets(['A', 'B', 'C', 'D'].map((t) => figure(t)));

const onEdit = jest.fn();
const onReorder = jest.fn();
const onDragging = jest.fn();
const names = (list: Widget[]) => list.map((w) => w.name).join('');

async function draw(widgets = four, page?: Parameters<typeof WidgetGrid>[0]['page']) {
  await render(
    <WidgetGrid widgets={widgets} editing changing={() => false} onOpen={jest.fn()} onEdit={onEdit} onRemove={jest.fn()} onReorder={onReorder} onDragging={onDragging} page={page} />,
  );
  // Called, not fired: fireEvent takes a PanResponder's «no» for a disabled view (test/touches.ts).
  await act(async () => screen.getByTestId('widget-grid').props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 352, height: 352 } } }));
}

/** A finger down on the widget at `index`, told as the responder system does: the grid, the widget, then who takes it. */
async function touch(index: number) {
  const grid = screen.getByTestId('widget-grid');
  await act(async () => {
    grid.props.onStartShouldSetResponderCapture({ nativeEvent: { touches: [{}] }, touchHistory: { numberActiveTouches: 1, touchBank: [], mostRecentTimeStamp: 0, indexOfSingleActiveTouch: 0 } });
    screen.getAllByTestId('widget-slot')[index]!.props.onStartShouldSetResponderCapture();
  });
  return finger(grid);
}

beforeEach(() => jest.clearAllMocks());

describe('a widget in edit mode', () => {
  it('follows the finger at once, with no hold first', async () => {
    await draw();
    const f = await touch(0);
    await f.to(20, 60);
    await f.to(STEP, STEP);
    await f.up();
    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(names(onReorder.mock.calls[0][0])).toBe('BCDA');
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('a tap edits it, a trembling one too', async () => {
    await draw();
    const f = await touch(1);
    await f.to(3, 4);
    await f.up();
    expect(names([onEdit.mock.calls[0][0]])).toBe('B');
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('dropped where it was, nothing changes', async () => {
    await draw();
    const f = await touch(0);
    await f.to(STEP, 0);
    await f.to(10, 10);
    await f.up();
    expect(onReorder).not.toHaveBeenCalled();
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('one that isn’t pinned stops after the pinned ones', async () => {
    await draw(arrangeWidgets([figure('P', true), figure('B'), figure('C')]));
    const f = await touch(2);
    await f.to(0, -STEP);
    await f.up();
    expect(names(onReorder.mock.calls[0][0])).toBe('PCB');
  });

  it('keeps the touch to itself, and a touch on no widget is the page’s', async () => {
    await draw();
    const grid = screen.getByTestId('widget-grid');
    const history = { nativeEvent: { touches: [{}] }, touchHistory: { numberActiveTouches: 1, touchBank: [], mostRecentTimeStamp: 0, indexOfSingleActiveTouch: 0 } };
    grid.props.onStartShouldSetResponderCapture(history);
    expect(grid.props.onStartShouldSetResponder(history)).toBe(false);
    screen.getAllByTestId('widget-slot')[0]!.props.onStartShouldSetResponderCapture();
    expect(grid.props.onStartShouldSetResponder(history)).toBe(true);
    expect(grid.props.onResponderTerminationRequest(history)).toBe(false);
  });

  it('holds the page still from the touch to the drop, before the page can take the swipe', async () => {
    await draw();
    const f = await touch(0);
    expect(onDragging.mock.calls).toEqual([[true]]);
    await f.up();
    expect(onDragging.mock.calls).toEqual([[true], [false]]);
  });

  it('a touch the phone takes away puts it back', async () => {
    await draw();
    const f = await touch(0);
    await f.to(STEP, STEP);
    await act(async () => screen.getByTestId('widget-grid').props.onResponderTerminate({ nativeEvent: {}, touchHistory: { numberActiveTouches: 0, touchBank: [], mostRecentTimeStamp: 0, indexOfSingleActiveTouch: 0 } }));
    expect(onReorder).not.toHaveBeenCalled();
    expect(onDragging).toHaveBeenLastCalledWith(false);
  });

  it('done with another finger mid-drag, the page scrolls again', async () => {
    await draw();
    const f = await touch(0);
    await f.to(STEP, STEP);
    await screen.rerender(<WidgetGrid widgets={four} editing={false} changing={() => false} onOpen={jest.fn()} onEdit={onEdit} onRemove={jest.fn()} onReorder={onReorder} onDragging={onDragging} />);
    expect(onDragging).toHaveBeenLastCalledWith(false);
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('counts what the page moved under it', async () => {
    let offset = 40;
    await draw(four, { offset: () => offset, view: (then) => then({ top: -5000, bottom: 5000 }), scrollBy: jest.fn() });
    const f = await touch(0);
    await f.to(10, 0);
    offset += STEP;
    await f.to(11, 0);
    await f.up();
    expect(names(onReorder.mock.calls[0][0])).toBe('BCAD');
  });
});
