import type { Block, Decision } from '@ghostaff/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { tapCardMic } from '@/test/cardMic';
import { zoomFrom } from '@/lib/zoom';
import { StyleSheet } from 'react-native';
import { cardPalette } from '@/lib/palette';
import type { Room } from '@/lib/room';
import DecisionScreen from '@/app/(app)/decision/[id]';

const base: Decision = {
  id: 'd1',
  orgId: 'o1',
  recordId: 'finanzas-porkbun',
  sourcePath: 'por-decidir/finanzas-porkbun.yaml',
  area: 'finanzas',
  kind: 'quien-pago',
  question: '¿Quién pagó los 49,00 € a Porkbun del 12/11?',
  context: 'El extracto no dice quién.',
  proposedBy: 'finanzas',
  createdOn: '2026-11-17',
  ruleProposal: null,
  recommendation: 'Lo pagó la empresa',
  ifYes: 'Lo apunto como gasto de Ghostaff.',
  ifNo: 'Te pregunto quién lo pagó.',
  quote: 'PORKBUN LLC · ghostaff.ai renewal · 49,00 EUR',
  sources: [{ text: 'Extracto bunq, 12/11' }, { text: 'Factura', link: 'https://example.com/f.pdf' }],
  dueOn: null,
  options: [],
  recommendedOption: null,
  highStakes: false,
  agent: null,
  answer: null,
  closedAt: null,
};

let mockCurrent: { decision: Decision | null; streak: number | null; loading?: boolean; error?: string | null } = { decision: base, streak: 6 };
const mockAnswer = jest.fn(async () => {});
const mockTakeBack = jest.fn(async () => {});

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockParams: { zoom?: string } = {};
let mockRole = 'owner';
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'd1', ...mockParams }),
  useFocusEffect: () => {},
  Link: jest.requireActual('../test/routerLink').Link, router: { push: (...a: unknown[]) => mockPush(...a), canGoBack: () => true, back: () => mockBack() },
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-haptics', () => ({ notificationAsync: jest.fn(), NotificationFeedbackType: { Success: 'success' } }));
jest.mock('@/lib/hooks/useDecisions', () => ({
  useDecision: () => ({ loading: false, error: null, ...mockCurrent, answer: mockAnswer, takeBack: mockTakeBack }),
}));
const mockWrite = jest.fn((..._a: unknown[]): string | null => '/chat/g1');
jest.mock('@/lib/writeAboutCard', () => ({ ...jest.requireActual('@/lib/writeAboutCard'), sendAboutCard: (...a: unknown[]) => mockWrite(...a) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'http://engine' }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', displayName: 'Álvaro' }, organizations: [{ id: 'o1', role: mockRole }] }) }));
// The page under its floating footer, made visible to the test.
// What's under the answer has its own test (CardOrigin.test.tsx).
jest.mock('@/lib/hooks/useCardOrigin', () => ({ useCardOrigin: () => ({ view: null, error: null, photo: null, runs: [] }) }));
jest.mock('@/lib/keyboard', () => {
  const { View } = require('react-native');
  return {
    KeyboardFloat: ({ children, footer, onRoom }: { children: unknown; footer?: unknown; onRoom?: (r: Room) => void }) => (
      <View testID="keyboard-room" onLayout={(e: { nativeEvent: Room }) => onRoom?.(e.nativeEvent)}>
        <View testID="keyboard-page">{children}</View>
        <View testID="keyboard-footer">{footer}</View>
      </View>
    ),
  };
});

describe('DecisionScreen', () => {
  beforeEach(() => {
    mockCurrent = { decision: base, streak: 6 };
    mockAnswer.mockClear();
    mockTakeBack.mockClear();
    mockPush.mockClear();
    mockBack.mockClear();
    mockParams = {};
    mockRole = 'owner';
    mockWrite.mockClear();
  });

  it('keeps the card when a later read fails, and has a way out when there is no card', async () => {
    mockCurrent = { decision: base, streak: 6, error: 'Sin conexión' };
    const { rerender } = await render(<DecisionScreen />);
    expect(screen.getByText(base.question)).toBeTruthy();
    for (const bare of [{ loading: true }, { error: 'Sin conexión' }, {}]) {
      mockBack.mockClear();
      mockCurrent = { decision: null, streak: null, ...bare };
      await rerender(<DecisionScreen />);
      await fireEvent.press(screen.getByTestId('focus-close'));
      expect(mockBack).toHaveBeenCalledTimes(1);
    }
  });

  it('opened from its card in a chat, grows over it and goes back once it has shrunk', async () => {
    jest.useFakeTimers();
    try {
      zoomFrom({ measureInWindow: (f: (x: number, y: number, w: number, h: number) => void) => f(20, 300, 300, 200) } as never, () => {});
      mockParams = { zoom: '1' };
      await render(<DecisionScreen />);
      await act(async () => jest.advanceTimersByTime(400));
      await fireEvent.press(screen.getByTestId('focus-close'));
      expect(mockBack).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTime(400));
      expect(mockBack).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens on what it takes to answer, with the rest under «Saber más»', async () => {
    const long = Array.from({ length: 80 }, () => 'palabra').join(' ');
    mockCurrent = { decision: { ...base, detail: 'La explicación entera.', media: [{ kind: 'instagram', url: 'https://www.instagram.com/reel/DfqkDKXRWe5/' }] }, streak: 6 };
    const { rerender } = await render(<DecisionScreen />);
    const face = within(screen.getByTestId('card-face'));
    const more = within(screen.getByTestId('card-detail'));
    for (const text of [base.question, 'El extracto no dice quién.']) expect(face.getByText(text)).toBeTruthy();
    const evidence = within(face.getByTestId('card-evidence'));
    expect(evidence.getByTestId('card-media')).toBeTruthy();
    expect(evidence.getByTestId('card-more')).toHaveTextContent('Saber más');
    for (const text of ['La explicación entera.', 'PORKBUN LLC · ghostaff.ai renewal · 49,00 EUR', 'Extracto bunq, 12/11', 'Cómo surgió']) {
      expect(more.getByText(text)).toBeTruthy();
      expect(face.queryByText(text)).toBeNull();
    }
    // One written before the limits: its long context waits under the fold too.
    mockCurrent = { decision: { ...base, context: long }, streak: 6 };
    await rerender(<DecisionScreen />);
    expect(within(screen.getByTestId('card-face')).queryByText(long)).toBeNull();
    expect(within(screen.getByTestId('card-detail')).getByText(long)).toBeTruthy();
  });

  it('says what each answer does on its own button, once, and takes the pick with the first', async () => {
    await render(<DecisionScreen />);
    const page = within(screen.getByTestId('keyboard-page'));
    expect(page.getByText(base.question)).toBeTruthy();
    expect(page.getByText('PORKBUN LLC · ghostaff.ai renewal · 49,00 EUR')).toBeTruthy();
    expect(page.getByText('Extracto bunq, 12/11')).toBeTruthy();
    expect(page.getByText('El extracto no dice quién.')).toBeTruthy();
    expect(page.getByText('6 de 10 OK seguidos sin corregir a Finanzas en esto.')).toBeTruthy();
    expect(screen.queryByText(/Ver (más|detalles)/)).toBeNull();

    const footer = within(screen.getByTestId('keyboard-footer'));
    expect(within(footer.getByTestId('choice-ok')).getByText('Lo pagó la empresa')).toBeTruthy();
    expect(within(footer.getByTestId('choice-no')).getByText('Te pregunto quién lo pagó.')).toBeTruthy();
    expect(screen.getAllByText('Lo apunto como gasto de Ghostaff.')).toHaveLength(1);
    expect(footer.getByLabelText('Lo pagó la empresa. Lo apunto como gasto de Ghostaff.')).toBeTruthy();
    // Opened on its own there is nowhere to come back from tomorrow.
    expect(screen.queryByTestId('deck-later')).toBeNull();
    await fireEvent.press(footer.getByTestId('choice-ok'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({ answer: 'ok' }));
  });

  it('is in the colour of what it asks, said at the top', async () => {
    mockCurrent = { decision: { ...base, asksFor: 'money' }, streak: 6 };
    await render(<DecisionScreen />);
    expect(screen.getByTestId('card-look')).toHaveTextContent('Dinero');
    const button = () => StyleSheet.flatten(screen.getByTestId('card-look').parent?.parent?.parent?.props.style);
    expect(button()).toMatchObject({ backgroundColor: cardPalette('light', 'teal').surface });
  });

  it('draws the first of what the agent drew where it is seen at once, and the rest under «Saber más»', async () => {
    mockCurrent = {
      decision: {
        ...base,
        blocks: [
          { kind: 'bars', title: 'El pan en el barrio', unit: '€', bars: [{ label: 'Horno Real', value: 4.65, marked: false }, { label: 'Tú, con el sí', value: 4.2, marked: true }] },
          { kind: 'table', title: 'Proveedores de harina', header: ['Proveedor', 'Saco'], rows: [['Harinas Sol', '26 €']] },
          { kind: 'figure', title: 'Margen', value: 38, unit: '%', change: null, period: null },
        ],
      },
      streak: 6,
    };
    await render(<DecisionScreen />);
    const page = within(screen.getByTestId('keyboard-page'));
    expect(within(screen.getByTestId('card-evidence')).getByTestId('block-bars')).toBeTruthy();
    expect(within(screen.getByTestId('card-detail')).getByTestId('block-table')).toBeTruthy();
    expect(screen.getAllByTestId('block-bars')).toHaveLength(1);
    expect(page.getByLabelText('Tú, con el sí: 4,2 €, la que te propone')).toBeTruthy();
    expect(page.getByLabelText('Horno Real: 4,65 €')).toBeTruthy();
    expect(page.getByText('Proveedores de harina')).toBeTruthy();
    expect(page.getByLabelText('Proveedor: Harinas Sol, Saco: 26 €')).toBeTruthy();
    expect(within(page.getByTestId('block-table')).getByText('Harinas Sol')).toBeTruthy();
    expect(page.getByText('Margen')).toBeTruthy();
  });

  it('draws nothing when the agent drew nothing, and still leads to the rest', async () => {
    await render(<DecisionScreen />);
    expect(screen.queryByTestId('decision-blocks')).toBeNull();
    expect(screen.queryByTestId('card-evidence')).toBeNull();
    expect(within(screen.getByTestId('card-face')).getByTestId('card-more')).toBeTruthy();
  });

  it('answers «No» from the bar', async () => {
    await render(<DecisionScreen />);
    await fireEvent.press(screen.getByTestId('choice-no'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({ answer: 'no' }));
  });

  it('opens the box from a tap on the mic, and sending the words there answers the decision with them', async () => {
    const decision = { ...base, agent: { id: 'g1', name: 'Finanzas', ghost: 'finanzas' } };
    mockCurrent = { decision, streak: 0 };
    await render(<DecisionScreen />);
    expect(screen.queryByTestId('ask-agent')).toBeNull();
    await tapCardMic(screen.getByLabelText('Hablar a Finanzas'));
    await fireEvent.changeText(screen.getByLabelText('Escríbele a Finanzas'), 'Sí, pero apúntalo a marketing');
    expect(screen.getByTestId('note-hint')).toHaveTextContent('Envíalo y esa es tu respuesta, o elige abajo y se lo lleva con ella.');
    await fireEvent.press(screen.getByLabelText('Enviar a Finanzas'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({ answer: 'nota', note: 'Sí, pero apúntalo a marketing' }));
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('stays, saying why, when the words could not answer it', async () => {
    mockAnswer.mockRejectedValueOnce(new Error('sin red'));
    mockCurrent = { decision: { ...base, agent: { id: 'g1', name: 'Finanzas', ghost: 'finanzas' } }, streak: 0 };
    await render(<DecisionScreen />);
    await tapCardMic(screen.getByTestId('card-mic'));
    await fireEvent.changeText(screen.getByLabelText('Escríbele a Finanzas'), 'Hola');
    await fireEvent.press(screen.getByLabelText('Enviar a Finanzas'));
    await waitFor(() => expect(screen.getByText('Algo ha fallado. Prueba otra vez.')).toBeTruthy());
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Escríbele a Finanzas').props.value).toBe('Hola');
  });

  it('answers with the words even when no agent row asked, and shows them once answered', async () => {
    await render(<DecisionScreen />);
    await tapCardMic(screen.getByTestId('card-mic'));
    await fireEvent.changeText(screen.getByLabelText('Escríbele a Finanzas'), 'Solo si es menos de 50 €');
    await fireEvent.press(screen.getByTestId('ask-send'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({ answer: 'nota', note: 'Solo si es menos de 50 €' }));

    mockCurrent = {
      decision: { ...base, answer: { answer: 'nota', byName: 'Álvaro', at: '2026-11-17T10:00:00Z', note: 'Solo si es menos de 50 €', signedText: null, source: 'app', option: null, writtenBackAt: null } },
      streak: 0,
    };
    await screen.rerender(<DecisionScreen />);
    expect(screen.getByText('Con palabras de Álvaro · Finanzas aún no lo ha recogido')).toBeTruthy();
    expect(screen.getByText('Le dijiste: «Solo si es menos de 50 €»')).toBeTruthy();
  });

  it('writes to the agent\'s chat once the decision is answered, opening it', async () => {
    const decision = {
      ...base,
      agent: { id: 'g1', name: 'Finanzas', ghost: 'finanzas' },
      answer: { answer: 'ok' as const, byName: 'Álvaro', at: '2026-11-17T10:00:00Z', note: null, signedText: null, source: 'app' as const, option: null, writtenBackAt: null },
    };
    mockCurrent = { decision, streak: 0 };
    await render(<DecisionScreen />);
    await tapCardMic(screen.getByTestId('card-mic'));
    await fireEvent.changeText(screen.getByLabelText('Escríbele a Finanzas'), '¿Ya está?');
    await fireEvent.press(screen.getByLabelText('Enviar a Finanzas'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/chat/g1'));
    expect(mockWrite).toHaveBeenCalledWith('me', decision, '¿Ya está?');
    expect(mockAnswer).not.toHaveBeenCalled();
  });

  it('lets you tell the agent something with the answer, and shows it once answered', async () => {
    await render(<DecisionScreen />);
    await tapCardMic(screen.getByTestId('card-mic'));
    await fireEvent.changeText(screen.getByLabelText('Escríbele a Finanzas'), 'Apúntalo a marketing');
    expect(screen.getByTestId('note-hint')).toHaveTextContent('Envíalo y esa es tu respuesta, o elige abajo y se lo lleva con ella.');
    await fireEvent.press(screen.getByTestId('choice-ok'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({ answer: 'ok', note: 'Apúntalo a marketing' }));

    mockCurrent = {
      decision: { ...base, answer: { answer: 'ok', byName: 'Álvaro', at: '2026-11-17T10:00:00Z', note: 'Apúntalo a marketing', signedText: null, source: 'app', option: null, writtenBackAt: null } },
      streak: 0,
    };
    await screen.rerender(<DecisionScreen />);
    expect(screen.getByText('Le dijiste: «Apúntalo a marketing»')).toBeTruthy();
    expect(screen.getByText('OK de Álvaro · Finanzas aún no lo ha recogido')).toBeTruthy();
    // Answered: no answer buttons, and with no agent row no box either.
    expect(screen.queryByTestId('choice-ok')).toBeNull();
    expect(screen.queryByTestId('card-mic')).toBeNull();
  });

  it('shows every option as its own button, with what it does', async () => {
    const options = [
      { id: 'lun', text: 'El lunes' },
      { id: 'mar', text: 'El martes' },
      { id: 'mie', text: 'El miércoles', if: 'Sale con el mercado.' },
    ];
    mockCurrent = { decision: { ...base, options, recommendedOption: 'mar' }, streak: 0 };
    await render(<DecisionScreen />);
    for (const [id, text] of [['lun', 'El lunes'], ['mar', 'El martes']]) expect(screen.getByTestId(`choice-${id}`)).toHaveTextContent(text!);
    expect(within(screen.getByTestId('choice-mie')).getByText('Sale con el mercado.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('choice-mie'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({ option: 'mie' }));
  });

  it('marks no pick on a high-stakes card, and shows the pick before keeping another choice', async () => {
    mockCurrent = { decision: { ...base, highStakes: true }, streak: 0 };
    await render(<DecisionScreen />);
    expect(screen.queryByTestId('pick-line')).toHaveTextContent(/Elige tú primero/);
    await fireEvent.press(screen.getByTestId('choice-no'));
    expect(screen.getByTestId('stakes-reveal')).toBeTruthy();
    expect(mockAnswer).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('stakes-keep'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({ answer: 'no' }));
  });

  it('does not give the pick of a high-stakes card away in what the agent drew', async () => {
    const blocks: Block[] = [{ kind: 'bars', title: 'Precio', unit: '€', bars: [{ label: 'Harinas Sol', value: 26, marked: false }, { label: 'Molino Viejo', value: 24, marked: true }] }];
    mockCurrent = { decision: { ...base, highStakes: true, blocks }, streak: 0 };
    const { rerender } = await render(<DecisionScreen />);
    expect(screen.queryByLabelText(/la que te propone/)).toBeNull();
    mockCurrent = { decision: { ...base, blocks }, streak: 0 };
    await rerender(<DecisionScreen />);
    expect(screen.getByLabelText(/la que te propone/)).toBeTruthy();
  });

  it('folds answers that would cover the page, and says what each does in it', async () => {
    const options = [
      { id: 'lun', text: 'El lunes', if: 'Sale con el resumen.' },
      { id: 'mar', text: 'El martes', if: 'Sale solo.' },
      { id: 'mie', text: 'El miércoles', if: 'Sale con el mercado.' },
    ];
    mockCurrent = { decision: { ...base, options, recommendedOption: 'mar' }, streak: 0 };
    await render(<DecisionScreen />);
    expect(screen.queryByTestId('outcomes')).toBeNull();
    await fireEvent(screen.getByTestId('keyboard-room'), 'layout', { nativeEvent: { height: 600, footer: 520 } });
    expect(within(screen.getByTestId('choice-mie')).queryByText('Sale con el mercado.')).toBeNull();
    expect(within(screen.getByTestId('outcomes')).getByText('Sale con el mercado.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('choice-mie'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({ option: 'mie' }));
  });

  it('keeps what each answer did readable once it is answered', async () => {
    mockCurrent = { decision: { ...base, answer: { answer: 'no', byName: 'Ana', at: '2026-11-18T10:00:00Z' } as never }, streak: 0 };
    await render(<DecisionScreen />);
    expect(within(screen.getByTestId('outcomes')).getByText('Lo apunto como gasto de Ghostaff.')).toBeTruthy();
    expect(within(screen.getByTestId('outcomes')).getByText('Te pregunto quién lo pagó.')).toBeTruthy();
  });

  it('lets only an owner answer an agent\'s rule: a member reads it, with no buttons', async () => {
    const agent = { id: 'g1', name: 'Dirección', ghost: 'base' };
    mockCurrent = { decision: { ...base, agent, kind: 'regla', ownerSigns: true, ruleProposal: 'Los fallos con prueba se arreglan sin preguntar' }, streak: 0 };
    mockRole = 'member';
    const { rerender } = await render(<DecisionScreen />);
    expect(screen.getByText('La firma un propietario')).toBeTruthy();
    expect(screen.getByTestId('rule-read')).toHaveTextContent('Los fallos con prueba se arreglan sin preguntar');
    expect(screen.queryByTestId('rule-text')).toBeNull();
    expect(screen.queryByTestId(/^choice-/)).toBeNull();
    mockRole = 'owner';
    await rerender(<DecisionScreen />);
    expect(screen.queryByText('La firma un propietario')).toBeNull();
    expect(screen.getByTestId('choice-ok')).toBeTruthy();
    // A rule that is no agent's stays any member's.
    mockRole = 'member';
    mockCurrent = { decision: { ...base, agent, kind: 'regla', ruleProposal: 'Nunca más de 50 €' }, streak: 0 };
    await rerender(<DecisionScreen />);
    expect(screen.getByTestId('choice-ok')).toBeTruthy();
  });

  it('signs a rule only with its text, in the words as edited', async () => {
    mockCurrent = { decision: { ...base, kind: 'regla', ruleProposal: 'Nunca más de 50 €' }, streak: 0 };
    await render(<DecisionScreen />);
    expect(screen.getByTestId('choice-ok')).toHaveTextContent(/^Firmar la regla/);
    await fireEvent.changeText(screen.getByTestId('rule-text'), '  ');
    expect(screen.getByTestId('choice-ok').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('rule-text'), 'Nunca más de 40 €');
    await fireEvent.press(screen.getByTestId('choice-ok'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith({ answer: 'ok', signedText: 'Nunca más de 40 €' }));
  });

  it('says why when the answer fails, and keeps the buttons', async () => {
    mockAnswer.mockRejectedValueOnce(new Error('sin red'));
    await render(<DecisionScreen />);
    await fireEvent.press(screen.getByTestId('choice-ok'));
    await waitFor(() => expect(screen.getByText('Algo ha fallado. Prueba otra vez.')).toBeTruthy());
    expect(screen.getByTestId('choice-ok')).toBeTruthy();
  });

  it('lets whoever answered take it back for 30 seconds, and no longer', async () => {
    mockCurrent = {
      decision: { ...base, answer: { answer: 'ok', byName: 'Álvaro', at: new Date().toISOString(), note: null, signedText: null, source: 'app', option: null, writtenBackAt: null } },
      streak: 6,
    };
    await render(<DecisionScreen />);
    await fireEvent.press(screen.getByText('Cambiar la respuesta'));
    expect(mockTakeBack).toHaveBeenCalled();
    const { decision } = mockCurrent as { decision: Decision };
    mockCurrent = { decision: { ...decision, answer: { ...decision.answer!, at: new Date(Date.now() - 31_000).toISOString() } }, streak: 6 };
    await screen.rerender(<DecisionScreen />);
    expect(screen.queryByText('Cambiar la respuesta')).toBeNull();
  });

  it('keeps the answer once the agent has it', async () => {
    mockCurrent = {
      decision: { ...base, answer: { answer: 'ok', byName: 'Álvaro', at: new Date().toISOString(), note: null, signedText: null, source: 'app', option: null, writtenBackAt: '2026-11-17T10:05:00Z' } },
      streak: 7,
    };
    await render(<DecisionScreen />);
    expect(screen.queryByText('Cambiar la respuesta')).toBeNull();
  });
});
