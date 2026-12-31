import type { AgentRun, AgentPhoto, Block } from '@ghostaff/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { EngineError } from '@ghostaff/shared/services';
import { useState } from 'react';
import { Widgets } from '@/components/photo/Widgets';
import { finger } from '@/test/touches';

const mockMove = jest.fn(async (..._: unknown[]) => {});
const mockChange = jest.fn(async (..._: unknown[]) => {});
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'e' }) }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ movePhotoBlock: (...a: unknown[]) => mockMove(...a), changeWidgets: (...a: unknown[]) => mockChange(...a) }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => {}), selectionAsync: jest.fn(async () => {}), ImpactFeedbackStyle: { Light: 'light' } }));

const figure = (title: string): Block => ({ kind: 'figure', title, value: 1, unit: null, change: null, period: null });
const photo = (over: Partial<AgentPhoto> = {}): AgentPhoto => ({ agentId: 'a', blocks: [figure('Saldo')], proposal: null, archived: [], skipped: [], updatedAt: '2026-12-17T08:00:00Z', error: null, settings: { order: [], widgets: [] }, ...over });

const onAsk = jest.fn(async () => {});
const onAnswer = jest.fn();
const onMoved = jest.fn();
const onChanged = jest.fn(async () => {});
const onEdited = jest.fn();
const draw = (over: Partial<Parameters<typeof Widgets>[0]> = {}) =>
  render(<Widgets photo={photo()} agentId="a" agentName="Cuentas" canEdit asks={[]} onAsk={onAsk} onAnswer={onAnswer} answering={false} answerError={null} onChanged={onChanged} onMoved={onMoved} onEdited={onEdited} {...over} />);

beforeEach(() => jest.clearAllMocks());

describe('an agent’s widgets', () => {
  it('a held one is put away, and the photo read again', async () => {
    await draw();
    await fireEvent(screen.getByTestId('widget'), 'longPress');
    await fireEvent.press(screen.getByTestId('widget-archive'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(mockMove).toHaveBeenCalledWith({ url: 'e' }, 'a', figure('Saldo'), 'archive');
    expect(onMoved).toHaveBeenCalledWith('archive');
    await waitFor(() => expect(screen.queryByTestId('widget-sheet')).toBeNull());
  });

  it('a refused one says why and stays open', async () => {
    mockMove.mockRejectedValueOnce(new Error('El registro ha cambiado'));
    await draw();
    await fireEvent(screen.getByTestId('widget'), 'longPress');
    await fireEvent.press(screen.getByTestId('widget-archive'));
    await waitFor(() => expect(screen.getByTestId('widget-archive')).not.toHaveTextContent(/Archivando/));
    expect(screen.getByTestId('widget-sheet')).toBeOnTheScreen();
    expect(onChanged).not.toHaveBeenCalled();
    expect(onMoved).not.toHaveBeenCalled();
  });

  it('a held one is asked to change, in the person’s words', async () => {
    await draw();
    await fireEvent(screen.getByTestId('widget'), 'longPress');
    await fireEvent.press(screen.getByTestId('widget-change'));
    await fireEvent.changeText(screen.getByTestId('widget-words'), 'en miles');
    await fireEvent.press(screen.getByTestId('widget-send'));
    expect(onAsk).toHaveBeenCalledWith('Saldo', 'en miles');
  });

  it('«+» asks for a new one, which shows being made', async () => {
    await draw({ asks: [{ id: 'm', title: null, words: 'altas por semana' }] });
    expect(screen.getByTestId('widget-being-made')).toHaveTextContent(/altas por semana/);
    // Bars with no colour or width of their own would be there and not be seen.
    for (const bar of screen.getAllByTestId('bar')) expect(bar).toHaveStyle({ flex: 1, backgroundColor: expect.any(String) });
    await fireEvent.press(screen.getByTestId('widget-new'));
    await fireEvent.changeText(screen.getByTestId('widget-words'), 'bajas');
    await fireEvent.press(screen.getByTestId('widget-send'));
    expect(onAsk).toHaveBeenCalledWith(null, 'bajas');
  });

  it('a proposal is answered right there', async () => {
    await draw({ photo: photo({ blocks: [], proposal: { title: 'Cobros', why: 'Para ver quién debe.', block: figure('Cobros') } }) });
    await fireEvent.press(screen.getByTestId('proposal-add'));
    expect(onAnswer).toHaveBeenCalledWith('add');
  });

  it('those put away are folded at the end, and come back', async () => {
    await draw({ photo: photo({ archived: [figure('Viejo')] }) });
    expect(screen.queryByText('Viejo')).toBeNull();
    await fireEvent.press(screen.getByTestId('widgets-archived'));
    await fireEvent.press(screen.getByText('Recuperar'));
    await waitFor(() => expect(mockMove).toHaveBeenCalledWith({ url: 'e' }, 'a', figure('Viejo'), 'restore'));
  });

  it('who only reads sees them and changes nothing', async () => {
    await draw({ canEdit: false, photo: photo({ archived: [figure('Viejo')] }) });
    expect(screen.getByText('Saldo')).toBeOnTheScreen();
    for (const id of ['widget-new', 'widgets-edit', 'widgets-archived']) expect(screen.queryByTestId(id)).toBeNull();
    // A tap opens it whole, to read: nothing in it to change.
    await fireEvent(screen.getByTestId('widget'), 'longPress');
    expect(screen.queryByTestId('widget-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('widget'));
    expect(screen.getByTestId('widget-detail')).toBeOnTheScreen();
    expect(screen.queryByTestId('widget-detail-edit')).toBeNull();
  });

  it('opened whole, the last run shows every run before the one it tells, where its tile shows those that fit', async () => {
    const run = (id: string, state: string, headline: string | null) => ({ id, state, headline, decisionsOpened: id === 'r1' ? 2 : 0, startedAt: '2026-12-17T07:00:00Z', finishedAt: '2026-12-17T07:04:00Z' });
    const runs = [run('r5', 'failed', null), run('r4', 'done', 'La que cuenta'), run('r3', 'done', 'Midió'), run('r2', 'done', null), run('r1', 'done', 'Publicó')] as unknown as AgentRun[];
    await draw({ photo: photo({ blocks: [{ kind: 'headlines', did: 'Revisó', found: null, changes: null }] }), around: { runs, waiting: 0, nextRun: null } });
    await fireEvent.press(screen.getByTestId('widget'));
    const said = screen.getAllByTestId('widget-detail-run').map((r) => within(r).getAllByText(/./).map((t) => String(t.props.children)).slice(1));
    expect(said).toEqual([['No pudo terminar', 'falló'], ['Midió'], ['Terminó sin dejar resumen'], ['Publicó', '2 decisiones']]);
    // A widget of another kind has no thread under it.
    await draw();
    await fireEvent.press(screen.getByTestId('widget'));
    expect(screen.queryByTestId('widget-detail-runs')).toBeNull();
  });

  it('at twelve there is no room for another', async () => {
    await draw({ photo: photo({ blocks: Array.from({ length: 12 }, (_, i) => figure(`C${i}`)) }) });
    expect(screen.getByTestId('widget-new')).toBeDisabled();
    expect(screen.getByText(/archiva uno para crear otro/)).toBeOnTheScreen();
  });

  it('a tap opens one whole, and from there it is edited', async () => {
    await draw();
    await fireEvent.press(screen.getByTestId('widget'));
    expect(screen.getByTestId('widget-detail')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('widget-detail-edit'));
    expect(screen.queryByTestId('widget-detail')).toBeNull();
    expect(screen.getByTestId('widget-edit-sheet')).toBeOnTheScreen();
  });

  it('in edit mode, one is restyled by hand and the engine writes it', async () => {
    let read = () => {};
    onChanged.mockReturnValueOnce(new Promise<void>((done) => (read = done)));
    await draw();
    await fireEvent.press(screen.getByTestId('widgets-edit'));
    expect(screen.getByText('Listo')).toBeOnTheScreen();
    expect(screen.queryByTestId('widget-new')).toBeNull();
    // A tap on a wobbling one, as the screen reader does it.
    await fireEvent(screen.getByTestId('widget'), 'accessibilityTap');
    await fireEvent.changeText(screen.getByTestId('widget-edit-name'), 'Lo que hay');
    await fireEvent.press(screen.getByTestId('widget-color-pink'));
    await fireEvent.press(screen.getByTestId('widget-style-fill'));
    await fireEvent.press(screen.getByTestId('widget-edit-done'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(mockChange).toHaveBeenCalledWith({ url: 'e' }, 'a', { op: 'look', ref: { title: 'Saldo', kind: 'figure' }, patch: { name: 'Lo que hay', color: 'pink', style: 'fill' } });
    expect(onEdited).toHaveBeenCalledWith('look');
    // Shown at once, before the photo is read again.
    expect(screen.getByTestId('widget').props.accessibilityLabel).toBe('Lo que hay');
    await act(async () => read());
    expect(screen.queryByTestId('widget-edit-sheet')).toBeNull();
  });

  it('a change that the photo read again doesn’t have stops showing', async () => {
    let read = () => {};
    onChanged.mockReturnValueOnce(new Promise<void>((done) => (read = done)));
    await draw();
    await fireEvent.press(screen.getByTestId('widget'));
    await fireEvent.press(screen.getByTestId('widget-detail-edit'));
    await fireEvent.changeText(screen.getByTestId('widget-edit-name'), 'Otro');
    await fireEvent.press(screen.getByTestId('widget-edit-done'));
    await waitFor(() => expect(screen.getByTestId('widget').props.accessibilityLabel).toBe('Otro'));
    // Someone put it back meanwhile: the photo is the same one that was shown.
    await act(async () => read());
    expect(screen.getByTestId('widget').props.accessibilityLabel).toBe('Saldo');
  });

  it('a change the engine refuses says why, and the widget stays as it was', async () => {
    mockChange.mockRejectedValueOnce(new EngineError('photo_changed', 409, 'ya hay 3 widgets fijados: quita uno antes'));
    await draw();
    await fireEvent.press(screen.getByTestId('widget'));
    await fireEvent.press(screen.getByTestId('widget-detail-edit'));
    await fireEvent.changeText(screen.getByTestId('widget-edit-name'), 'Otro');
    await fireEvent.press(screen.getByTestId('widget-edit-done'));
    expect(await screen.findByText('ya hay 3 widgets fijados: quita uno antes')).toBeOnTheScreen();
    expect(screen.getByTestId('widget-edit-sheet')).toBeOnTheScreen();
    expect(screen.getByTestId('widget').props.accessibilityLabel).toBe('Saldo');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('nothing changed, nothing is written', async () => {
    await draw();
    await fireEvent.press(screen.getByTestId('widget'));
    await fireEvent.press(screen.getByTestId('widget-detail-edit'));
    await fireEvent.press(screen.getByTestId('widget-edit-done'));
    expect(screen.queryByTestId('widget-edit-sheet')).toBeNull();
    expect(mockChange).not.toHaveBeenCalled();
  });

  it('only the charts its data can draw are offered', async () => {
    await draw({ photo: photo({ blocks: [{ kind: 'series', title: 'Pedidos', unit: null, shape: 'lines', points: [['lun', 1], ['mar', 2]] }] }) });
    await fireEvent.press(screen.getByTestId('widget'));
    await fireEvent.press(screen.getByTestId('widget-detail-edit'));
    for (const c of ['lines', 'bars', 'area', 'figure']) expect(screen.getByTestId(`widget-chart-${c}`)).toBeOnTheScreen();
    for (const c of ['ring', 'heatmap', 'table']) expect(screen.queryByTestId(`widget-chart-${c}`)).toBeNull();
  });

  it('in edit mode «–» puts one away', async () => {
    await draw();
    await fireEvent.press(screen.getByTestId('widgets-edit'));
    await fireEvent.press(screen.getByTestId('widget-remove'));
    await waitFor(() => expect(onMoved).toHaveBeenCalledWith('archive'));
    expect(mockMove).toHaveBeenCalledWith({ url: 'e' }, 'a', figure('Saldo'), 'archive');
  });

  it('pinned ones come first, with the title people gave them', async () => {
    await draw({ photo: photo({ blocks: [figure('Saldo'), figure('Caja')], settings: { order: [], widgets: [{ title: 'Caja', kind: 'figure', pinned: true, name: 'Lo de caja' }] } }) });
    expect(screen.getAllByTestId('widget').map((w) => w.props.accessibilityLabel)).toEqual(['Lo de caja', 'Saldo']);
  });

  describe('several moved before the first is saved', () => {
    const at = (order: string) => photo({ blocks: ['A', 'B', 'C', 'D'].map(figure), settings: { order: [...order].map((title) => ({ title, kind: 'figure' as const })), widgets: [] } });
    const shown = () => screen.getAllByTestId('widget').map((w) => w.props.accessibilityLabel).join('');
    const sent = () => mockChange.mock.calls.map((c) => (c[2] as { order: Array<{ title: string }> }).order.map((r) => r.title).join(''));
    /** 352 wide, two columns: the next small one starts 182 further. */
    const drag = async (index: number, x: number, y: number) => {
      const grid = screen.getByTestId('widget-grid');
      await act(async () => {
        grid.props.onStartShouldSetResponderCapture({ nativeEvent: { touches: [{}] }, touchHistory: { numberActiveTouches: 1, touchBank: [], mostRecentTimeStamp: 0, indexOfSingleActiveTouch: 0 } });
        screen.getAllByTestId('widget-slot')[index]!.props.onStartShouldSetResponderCapture();
      });
      const f = await finger(grid);
      await f.to(x, y);
      await f.up();
    };
    let saves: Array<{ ok: () => void; refuse: (e: Error) => void }>;
    beforeEach(async () => {
      saves = [];
      mockChange.mockImplementation(() => new Promise<void>((ok, refuse) => saves.push({ ok, refuse })));
      // The photo read again has what was saved so far.
      const Page = () => {
        const [order, setOrder] = useState('ABCD');
        const read = async () => setOrder(sent().at(-1)!);
        return <Widgets photo={at(order)} agentId="a" agentName="Cuentas" canEdit asks={[]} onAsk={onAsk} onAnswer={onAnswer} answering={false} answerError={null} onChanged={read} />;
      };
      await render(<Page />);
      await fireEvent.press(screen.getByTestId('widgets-edit'));
      await act(async () => screen.getByTestId('widget-grid').props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 352, height: 352 } } }));
    });
    afterEach(() => void mockChange.mockImplementation(async () => {}));

    it('keeps every move, and writes them one after another', async () => {
      await drag(0, 182, 182);
      await drag(0, 182, 0);
      expect(shown()).toBe('CBDA');
      expect(sent()).toEqual(['BCDA']);
      await act(async () => saves[0]!.ok());
      expect(shown()).toBe('CBDA');
      await drag(2, 182, 0);
      expect(shown()).toBe('CBAD');
      await act(async () => saves[1]!.ok());
      await act(async () => saves[2]!.ok());
      expect(sent()).toEqual(['BCDA', 'CBDA', 'CBAD']);
      expect(shown()).toBe('CBAD');
    });

    it('one refused says why and doesn’t undo the next', async () => {
      await drag(0, 182, 182);
      await drag(0, 182, 0);
      await act(async () => saves[0]!.refuse(new EngineError('photo_changed', 409, 'El registro ha cambiado')));
      expect(screen.getByText('El registro ha cambiado')).toBeOnTheScreen();
      expect(shown()).toBe('CBDA');
      await act(async () => saves[1]!.ok());
      expect(sent()).toEqual(['BCDA', 'CBDA']);
      expect(shown()).toBe('CBDA');
    });
  });
});
