import type { Tray } from '@ghostaff/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { tapCardMic } from '@/test/cardMic';
import { clearCache, setCacheOwner, writeCache } from '@/lib/cache';
import { cardPalette } from '@/lib/palette';
import TrayScreen from '@/app/(app)/bandeja/[id]';

// A tray's items one at a time (sede-and-trays.md, PR 2): the tray's own buttons, the first its yes, a
// note that goes with the answer, «Deshacer» while the agent doesn't have it.

const item = (id: string, title: string) => ({ id: `row-${id}`, itemId: id, content: { title, detail: `${title}, detalle`, text: null, link: null, tags: ['Recurrente'] }, answer: null });
const RADAR: Tray = {
  id: 't1',
  orgId: 'o',
  agentId: 'a-com',
  agent: { name: 'Comercial', ghost: 'base' },
  name: 'radar',
  title: 'Radar',
  explanation: 'Organizadores que encontré.',
  actions: [
    { id: 'embudo', label: 'Al embudo' },
    { id: 'descartar', label: 'Descartar' },
  ],
  items: [item('asesmus', 'Asesmus en Araba'), item('club-norte', 'Club Norte')],
  updatedAt: '2026-12-09T10:00:00Z',
};

const mockList = jest.fn(async (..._a: unknown[]) => [RADAR]);
const mockAnswer = jest.fn(async (..._a: unknown[]) => ({}));
const mockUnanswer = jest.fn(async (..._a: unknown[]) => ({}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listTrays: (...a: unknown[]) => mockList(...a),
    answerTrayItem: (...a: unknown[]) => mockAnswer(...a),
    unanswerTrayItem: (...a: unknown[]) => mockUnanswer(...a),
  }),
);
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ id: 't1' }), useFocusEffect: () => {}, Link: jest.requireActual('../test/routerLink').Link, router: { canGoBack: () => true, back: () => mockBack(), navigate: jest.fn() } }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o' } }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@/lib/keyboard', () => {
  const { View } = require('react-native');
  return { KeyboardFloat: ({ children, footer }: { children: unknown; footer: unknown }) => <View>{children}{footer}</View> };
});
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Light: 'light' },
}));

beforeEach(() => jest.clearAllMocks());

describe('a tray in focus', () => {
  it('shows its first item whole, with the tray’s buttons, the yes first, dressed as a decision', async () => {
    await render(<TrayScreen />);
    expect(await screen.findByText('Asesmus en Araba')).toBeTruthy();
    expect(screen.getByTestId('asker-line')).toHaveTextContent('Comercial, 1 de 2');
    expect(screen.getByText('Recurrente')).toBeTruthy();
    expect(screen.getByText('Organizadores que encontré.')).toBeTruthy();
    const buttons = screen.getAllByTestId(/^choice-/).map((b) => b.props.testID);
    expect(buttons).toEqual(['choice-embudo', 'choice-descartar']);
    expect(screen.getByTestId('card-look')).toHaveTextContent('Radar');
    expect(screen.getByTestId('tray-card').parent).toHaveStyle({ backgroundColor: cardPalette('light', 'pink').surface });
  });

  it('opens with what the read says, not with kept items answered since', async () => {
    setCacheOwner('me');
    writeCache('trays:o', [RADAR]);
    let answer: (list: Tray[]) => void = () => {};
    mockList.mockImplementationOnce(() => new Promise<Tray[]>((r) => (answer = r)));
    await render(<TrayScreen />);
    expect(screen.queryByText('Asesmus en Araba')).toBeNull();
    await act(async () => answer([{ ...RADAR, items: [item('club-norte', 'Club Norte')] }]));
    expect(await screen.findByText('Club Norte')).toBeTruthy();
    expect(screen.queryByText('Asesmus en Araba')).toBeNull();
    setCacheOwner(null);
    await clearCache();
  });

  it('shows what there is to watch on the item, before its text', async () => {
    const reel = item('reel', 'El reel del lunes');
    mockList.mockResolvedValueOnce([{ ...RADAR, items: [{ ...reel, content: { ...reel.content, text: 'El copy', media: [{ kind: 'instagram', url: 'https://www.instagram.com/reel/DfqkDKXRWe5/' }] } }] } as Tray]);
    await render(<TrayScreen />);
    await screen.findByText('El reel del lunes');
    const order = screen.getAllByTestId(/^(card-media|tray-text)$/).map((v) => v.props.testID);
    expect(order).toEqual(['card-media', 'tray-text']);
  });

  it('answers with an action and the note, shows the next one, and takes the answer back with «Deshacer»', async () => {
    await render(<TrayScreen />);
    await screen.findByText('Asesmus en Araba');
    await act(async () => tapCardMic(screen.getByTestId('card-mic')));
    await act(async () => fireEvent.changeText(await screen.findByTestId('tray-note'), ' Habla con el delegado '));
    await act(async () => fireEvent.press(screen.getByTestId('choice-embudo')));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({}, 'row-asesmus', 'embudo', 'Habla con el delegado'), { timeout: 3000 });
    expect(await screen.findByText('Club Norte')).toBeTruthy();
    expect(screen.getByTestId('asker-line')).toHaveTextContent('Comercial, 2 de 2');
    expect(screen.getByText('Al embudo: Asesmus en Araba')).toBeTruthy();

    await act(async () => fireEvent.press(screen.getByTestId('tray-undo')));
    expect(mockUnanswer).toHaveBeenCalledWith({}, 'row-asesmus');
    expect(await screen.findByText('Asesmus en Araba')).toBeTruthy();
  });

  it('keeps the item, and its note, to answer again when the answer didn’t get through', async () => {
    mockAnswer.mockRejectedValueOnce(new TypeError('Network request failed'));
    await render(<TrayScreen />);
    await screen.findByText('Asesmus en Araba');
    await act(async () => tapCardMic(screen.getByTestId('card-mic')));
    await act(async () => fireEvent.changeText(await screen.findByTestId('tray-note'), 'Llámale'));
    await act(async () => fireEvent.press(screen.getByTestId('choice-descartar')));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({}, 'row-asesmus', 'descartar', 'Llámale'), { timeout: 3000 });
    expect(await screen.findByText('Asesmus en Araba')).toBeTruthy();
    expect(screen.getByTestId('tray-note')).toHaveProp('value', 'Llámale');
  });

  it('moves on, saying why, from an item that can no longer be answered here', async () => {
    mockAnswer.mockRejectedValueOnce(new Error('tray item already answered'));
    await render(<TrayScreen />);
    await screen.findByText('Asesmus en Araba');
    await act(async () => fireEvent.press(screen.getByTestId('choice-descartar')));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({}, 'row-asesmus', 'descartar', undefined), { timeout: 3000 });
    expect(await screen.findByText('Club Norte')).toBeTruthy();
    expect(screen.getByText('Ya se respondió desde otro sitio.')).toBeTruthy();
    expect(screen.queryByText('Asesmus en Araba')).toBeNull();
  });

  it('starts the next item with an empty note', async () => {
    await render(<TrayScreen />);
    await screen.findByText('Asesmus en Araba');
    await act(async () => tapCardMic(screen.getByTestId('card-mic')));
    await act(async () => fireEvent.changeText(await screen.findByTestId('tray-note'), 'Solo para Asesmus'));
    await act(async () => fireEvent.press(screen.getByTestId('choice-embudo')));
    expect(await screen.findByText('Club Norte', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByTestId('tray-note')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('choice-embudo')));
    await waitFor(() => expect(mockAnswer).toHaveBeenLastCalledWith({}, 'row-club-norte', 'embudo', undefined), { timeout: 3000 });
  });

  it('asks for words before an action that needs them, and sends it once they are written', async () => {
    mockList.mockResolvedValueOnce([{ ...RADAR, actions: [...RADAR.actions, { id: 'yo', label: 'Yo hubiera puesto…', needsNote: true }] }]);
    await render(<TrayScreen />);
    await screen.findByText('Asesmus en Araba');
    await act(async () => fireEvent.press(screen.getByTestId('choice-yo')));
    expect(mockAnswer).not.toHaveBeenCalled();
    const box = await screen.findByTestId('tray-note');
    expect(box).toHaveProp('placeholder', 'Escribe tu nota y vuelve a tocar «Yo hubiera puesto…»');
    expect(screen.getByText('Asesmus en Araba')).toBeTruthy();

    await act(async () => fireEvent.changeText(box, '   '));
    await act(async () => fireEvent.press(screen.getByTestId('choice-yo')));
    expect(mockAnswer).not.toHaveBeenCalled();

    await act(async () => fireEvent.changeText(screen.getByTestId('tray-note'), 'Paciencia, que la siguiente es tuya'));
    await act(async () => fireEvent.press(screen.getByTestId('choice-yo')));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({}, 'row-asesmus', 'yo', 'Paciencia, que la siguiente es tuya'), { timeout: 3000 });
  });

  it('says the tray is done once every item is answered', async () => {
    mockList.mockResolvedValueOnce([{ ...RADAR, items: [RADAR.items[0]!] }]);
    await render(<TrayScreen />);
    await screen.findByText('Asesmus en Araba');
    await act(async () => fireEvent.press(screen.getByTestId('choice-embudo')));
    expect(await screen.findByText('Bandeja al día', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('Comercial verá tus respuestas en su próxima ejecución.')).toBeTruthy();
  });
});
