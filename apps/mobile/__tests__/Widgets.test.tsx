import type { AgentPhoto, Block } from '@ghostaff/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Widgets } from '@/components/photo/Widgets';

const mockMove = jest.fn(async (..._: unknown[]) => {});
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'e' }) }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ movePhotoBlock: (...a: unknown[]) => mockMove(...a) }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => {}), selectionAsync: jest.fn(async () => {}), ImpactFeedbackStyle: { Light: 'light' } }));

const figure = (title: string): Block => ({ kind: 'figure', title, value: 1, unit: null, change: null, period: null });
const photo = (over: Partial<AgentPhoto> = {}): AgentPhoto => ({ agentId: 'a', blocks: [figure('Saldo')], proposal: null, archived: [], skipped: [], updatedAt: '2026-12-17T08:00:00Z', error: null, settings: { order: [], widgets: [] }, ...over });

const onAsk = jest.fn(async () => {});
const onAnswer = jest.fn();
const onMoved = jest.fn();
const onChanged = jest.fn(async () => {});
const draw = (over: Partial<Parameters<typeof Widgets>[0]> = {}) =>
  render(<Widgets photo={photo()} agentId="a" agentName="Cuentas" canEdit asks={[]} onAsk={onAsk} onAnswer={onAnswer} answering={false} answerError={null} onChanged={onChanged} onMoved={onMoved} {...over} />);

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
    for (const id of ['widget', 'widget-new', 'widgets-archived']) expect(screen.queryByTestId(id)).toBeNull();
  });

  it('at twelve there is no room for another', async () => {
    await draw({ photo: photo({ blocks: Array.from({ length: 12 }, (_, i) => figure(`C${i}`)) }) });
    expect(screen.getByTestId('widget-new')).toBeDisabled();
    expect(screen.getByText(/archiva uno para crear otro/)).toBeOnTheScreen();
  });
});
