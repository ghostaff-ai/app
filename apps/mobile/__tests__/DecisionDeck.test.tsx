import type { Decision } from '@ghostaff/shared';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react-native';
import { tapCardMic } from '@/test/cardMic';
import { AccessibilityInfo } from 'react-native';
import { DecisionDeck, DeckToast } from '@/components/DecisionDeck';
import { clearCache, setCacheOwner } from '@/lib/cache';
import { connection } from '@/lib/connection';
import { inboxChanged, useDeck } from '@/lib/hooks/useDecisions';

// The deck in focus (empresa-equipo-decision.md, decisions 6–9): the top card whole, its answers,
// «Más tarde», a pull down passing it to the end of today's queue, and «Deshacer».
const d = (id: string, more: Partial<Decision> = {}): Decision => ({
  id,
  orgId: 'o',
  recordId: id,
  sourcePath: `por-decidir/${id}.yaml`,
  area: 'finanzas',
  kind: 'precio',
  question: `¿${id}?`,
  context: `Por qué ${id}`,
  proposedBy: 'finanzas',
  createdOn: '2026-11-20',
  ruleProposal: null,
  recommendation: 'Subir',
  ifYes: 'Más margen.',
  ifNo: 'Seguimos igual.',
  quote: null,
  sources: [],
  dueOn: null,
  options: [],
  recommendedOption: null,
  highStakes: false,
  agent: null,
  answer: null,
  closedAt: null,
  ...more,
});

const mockOpen = jest.fn(async (..._a: unknown[]) => [d('a'), d('b'), d('c')]);
const mockAsked = jest.fn(async (..._a: unknown[]): Promise<ReadonlySet<string>> => new Set());
const mockAnswerWithWords = jest.fn(async (..._a: unknown[]) => {});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o' }, organizations: [{ id: 'o', role: 'member' }] }) }));
jest.mock('@/lib/writeAboutCard', () => ({ ...jest.requireActual('@/lib/writeAboutCard'), answerWithWords: (...a: unknown[]) => mockAnswerWithWords(...a) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      listOpenDecisions: (...a: unknown[]) => mockOpen(...a),
      listPendingActions: async () => [],
      listPhotoProposals: async () => [],
      listHeldQuestions: async () => [],
      listMySnoozes: async () => ({}),
      listMyActionSnoozes: async () => ({}),
      listAskedDecisions: (...a: unknown[]) => mockAsked(...a),
    },
    { real: ['sortInbox'] },
  ),
);
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'http://engine' }) }));
jest.mock('@/lib/hooks/useCardOrigin', () => ({ useCardOrigin: () => ({ view: null, error: null, photo: null, runs: [] }) }));
// The page and its pull, made visible to the test.
jest.mock('@/lib/keyboard', () => {
  const { Pressable, View } = require('react-native');
  return {
    KeyboardFloat: ({ children, footer, refreshControl, shrunk }: { children: unknown; footer: unknown; refreshControl?: { props: { onRefresh: () => void } }; shrunk?: boolean }) => (
      <View testID={shrunk ? 'float-shrunk' : 'float-whole'}>
        {refreshControl ? <Pressable testID="deck-pull" onPress={refreshControl.props.onRefresh} /> : null}
        {children}
        {footer}
      </View>
    ),
  };
});
const mockImpact = jest.fn((..._a: unknown[]) => Promise.resolve());
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  impactAsync: (...a: unknown[]) => mockImpact(...a),
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Light: 'light' },
}));

describe('the deck in focus', () => {
  it('shows the top card whole, with just who asks beside it, and leaves to Equipo with «×»', async () => {
    const onClose = jest.fn();
    await render(<DecisionDeck cards={[d('a'), d('b')]} onMove={jest.fn()} top={0} onClose={onClose} />);
    expect(screen.getByTestId('asker-line')).toHaveTextContent('Finanzas');
    expect(screen.getByText('Por qué a')).toBeTruthy();
    expect(screen.getByText('Más margen.')).toBeTruthy();
    expect(screen.queryByText('¿b?')).toBeNull();
    await fireEvent.press(screen.getByTestId('focus-close'));
    expect(onClose).toHaveBeenCalled();
  });

  it('folds the answers to their words while the person writes', async () => {
    await render(<DecisionDeck cards={[d('a')]} onMove={jest.fn()} top={0} onClose={jest.fn()} />);
    expect(screen.getByTestId('float-whole')).toBeTruthy();
    await tapCardMic(screen.getByTestId('card-mic'));
    expect(screen.getByTestId('float-shrunk')).toBeTruthy();
    expect(screen.getByTestId('choice-ok')).toHaveTextContent('Subir');
    expect(screen.queryByText('Más margen.')).toBeNull();
  });

  it('leaves a card for tomorrow with «Más tarde»', async () => {
    const onMove = jest.fn();
    const card = d('a');
    await render(<DecisionDeck cards={[card]} onMove={onMove} top={0} onClose={jest.fn()} />);
    expect(within(screen.getByTestId('deck-later')).getByText('Mañana a las 8:00')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('deck-later'));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(card, 'later', undefined, undefined));
  });

  it('lets a member put aside a rule only an owner signs, and nothing else', async () => {
    const onMove = jest.fn();
    const rule = d('r', { kind: 'regla', ownerSigns: true, ruleProposal: 'Las pruebas se arreglan solas' });
    await render(<DecisionDeck cards={[rule]} onMove={onMove} top={0} onClose={jest.fn()} />);
    expect(screen.queryByTestId(/^choice-/)).toBeNull();
    await fireEvent.press(screen.getByTestId('deck-later'));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(rule, 'later', undefined, undefined));
  });

  it('signs a rule in the deck, in its words as edited', async () => {
    const onMove = jest.fn();
    const rule = d('r', { kind: 'regla', ruleProposal: 'Nunca más de 50 €' });
    await render(<DecisionDeck cards={[rule]} onMove={onMove} top={0} onClose={jest.fn()} />);
    await fireEvent.changeText(screen.getByTestId('rule-text'), 'Nunca más de 40 €');
    await fireEvent.press(screen.getByTestId('choice-ok'));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(rule, 'ok', undefined, { signedText: 'Nunca más de 40 €' }));
  });

  it('asks a person to do something with one button, «Hecho», and no «No»', async () => {
    const onMove = jest.fn();
    const todo = d('t', { toDo: true, recommendation: 'Hecho', ifYes: 'Subo la versión a beta.', ifNo: null, question: 'Prueba la beta en tu móvil' });
    await render(<DecisionDeck cards={[todo]} onMove={onMove} top={0} onClose={jest.fn()} />);
    expect(screen.getByTestId('asker-line')).toHaveTextContent('Finanzas');
    expect(screen.queryByTestId('pick-line')).toBeNull();
    expect(screen.queryByTestId('choice-no')).toBeNull();
    expect(screen.getByTestId('card-look')).toHaveTextContent('Te toca a ti');
    expect(within(screen.getByTestId('choice-ok')).getByText('Subo la versión a beta.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('choice-ok'));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(todo, 'ok', undefined, {}));
  });

  it('takes the words in the box with an answer from the bar', async () => {
    const onMove = jest.fn();
    const card = d('a');
    await render(<DecisionDeck cards={[card]} onMove={onMove} top={0} onClose={jest.fn()} />);
    await tapCardMic(screen.getByTestId('card-mic'));
    await fireEvent.changeText(screen.getByTestId('ask-agent'), 'Mejor en enero');
    await fireEvent.press(screen.getByTestId('choice-no'));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(card, 'no', undefined, { note: 'Mejor en enero' }));
  });

  it('answers with the words alone when they are sent from the box', async () => {
    const onMove = jest.fn();
    const card = d('a');
    await render(<DecisionDeck cards={[card]} onMove={onMove} top={0} onClose={jest.fn()} />);
    await tapCardMic(screen.getByTestId('card-mic'));
    await fireEvent.changeText(screen.getByTestId('ask-agent'), 'Sí, pero solo un 5 %');
    await fireEvent.press(screen.getByTestId('ask-send'));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(card, 'nota', undefined, { note: 'Sí, pero solo un 5 %' }), { timeout: 3000 });
  });

  it('says a card was answered in words, and lets it be undone', async () => {
    const onUndo = jest.fn();
    await render(<DeckToast move={{ decision: d('a'), kind: 'nota' }} onUndo={onUndo} onClose={jest.fn()} />);
    expect(screen.getByText('Respondida: con tus palabras')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('deck-undo'));
    expect(onUndo).toHaveBeenCalled();
  });

  it('passes a card to the end of the queue with a pull from the top, only when another waits', async () => {
    const onMove = jest.fn();
    const card = d('a');
    const view = await render(<DecisionDeck cards={[card, d('b')]} onMove={onMove} top={0} onClose={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('deck-pull'));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(card, 'next', undefined, undefined));
    await view.rerender(<DecisionDeck cards={[card]} onMove={onMove} top={0} onClose={jest.fn()} />);
    expect(screen.queryByTestId('deck-pull')).toBeNull();
  });

  it('folds an answered card into its smiling ghost, with a light haptic, before the next card', async () => {
    mockImpact.mockClear();
    const card = d('a');
    // What the deck shows at the moment the answer is handed on.
    let seen: { ghost: boolean; happy: boolean; haptic: boolean } | null = null;
    const onMove = jest.fn(() => {
      // The ghost is hidden from a screen reader: it only shows what the toast then says.
      const hidden = { includeHiddenElements: true };
      const ghost = screen.queryByTestId('folding-ghost', hidden);
      seen = {
        ghost: !!ghost,
        happy: !!ghost && within(ghost).queryAllByTestId('happy-ghost', hidden).length === 1,
        haptic: mockImpact.mock.calls.length > 0,
      };
    });
    await render(<DecisionDeck cards={[card, d('b')]} onMove={onMove} top={0} onClose={jest.fn()} />);
    expect(screen.queryByTestId('folding-ghost', { includeHiddenElements: true })).toBeNull();
    await fireEvent.press(screen.getByTestId('choice-ok'));
    await fireEvent.press(screen.getByTestId('choice-ok'));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(card, 'ok', undefined, {}), { timeout: 3000 });
    expect(seen).toEqual({ ghost: true, happy: true, haptic: true });
    expect(mockImpact).toHaveBeenCalledWith('light');
    // The second press while it folded answered nothing twice.
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  it('with reduced motion, answers at once with only the haptic', async () => {
    mockImpact.mockClear();
    const reduce = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const onMove = jest.fn();
    const card = d('a');
    await render(<DecisionDeck cards={[card]} onMove={onMove} top={0} onClose={jest.fn()} />);
    await act(async () => {});
    await fireEvent.press(screen.getByTestId('choice-no'));
    expect(onMove).toHaveBeenCalledWith(card, 'no', undefined, {});
    expect(screen.queryByTestId('folding-ghost', { includeHiddenElements: true })).toBeNull();
    expect(mockImpact).toHaveBeenCalledWith('light');
    reduce.mockRestore();
  });

  it('says where a passed card went, and lets it come back', async () => {
    const onUndo = jest.fn();
    await render(<DeckToast move={{ decision: d('a'), kind: 'next' }} onUndo={onUndo} onClose={jest.fn()} />);
    expect(screen.getByText('Al final de la cola')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('deck-undo'));
    expect(onUndo).toHaveBeenCalled();
  });
});

describe('useDeck', () => {
  it('sends a passed card to the end of today’s queue, stores nothing, and undoes it', async () => {
    const { result } = await renderHook(() => useDeck('o', 'u'));
    await waitFor(() => expect(result.current.cards.map((c) => c.id)).toEqual(['a', 'b', 'c']));
    await act(() => result.current.act(result.current.cards[0]!, 'next'));
    expect(result.current.cards.map((c) => c.id)).toEqual(['b', 'c', 'a']);
    expect(result.current.last?.kind).toBe('next');
    await act(() => result.current.undo());
    expect(result.current.cards.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });

  it('answers with the words given, and the card leaves the deck', async () => {
    const { result } = await renderHook(() => useDeck('o', 'u'));
    await waitFor(() => expect(result.current.cards).toHaveLength(3));
    const top = result.current.cards[0]!;
    await act(() => result.current.act(top, 'no', undefined, { note: 'Mejor en enero' }));
    expect(mockAnswerWithWords).toHaveBeenCalledWith({ url: 'http://engine' }, top, 'no', undefined, { note: 'Mejor en enero' });
    expect(result.current.cards.map((c) => c.id)).toEqual(['b', 'c']);
  });

  describe('«Preguntaste», with the open decisions the same as before', () => {
    const asked = (r: { current: ReturnType<typeof useDeck> }) => [...r.current.asked];
    const back = new Set<() => void>();
    beforeEach(() => {
      setCacheOwner('u');
      jest.spyOn(connection, 'onBack').mockImplementation((f) => {
        back.add(f);
        return () => back.delete(f);
      });
    });
    afterEach(async () => {
      jest.mocked(connection.onBack).mockRestore();
      mockAsked.mockImplementation(async () => new Set());
      setCacheOwner(null);
      await clearCache();
    });
    const open = async () => {
      const hook = await renderHook(({ org }: { org: string }) => useDeck(org, 'u'), { initialProps: { org: 'o' } });
      await waitFor(() => expect(hook.result.current.cards).toHaveLength(3));
      expect(asked(hook.result)).toEqual([]);
      return hook;
    };

    it.each([
      ['the person comes back from asking', (r: { current: ReturnType<typeof useDeck> }) => r.current.reload()],
      ['a decision is answered elsewhere on the phone', async () => inboxChanged()],
      ['the connection is back', async () => back.forEach((f) => f())],
    ])('is read again when %s', async (_when, happens) => {
      const { result } = await open();
      const cards = result.current.cards;
      mockAsked.mockImplementation(async () => new Set(['b']));
      await act(() => happens(result));
      expect(asked(result)).toEqual(['b']);
      expect(result.current.cards[0]).toBe(cards[0]);
    });

    it('stays as it was when it cannot be read again', async () => {
      mockAsked.mockImplementation(async () => new Set(['b']));
      const { result } = await renderHook(() => useDeck('o', 'u'));
      await waitFor(() => expect(asked(result)).toEqual(['b']));
      mockAsked.mockImplementation(async () => Promise.reject(new Error('offline')));
      await act(() => result.current.reload());
      expect(asked(result)).toEqual(['b']);
    });

    it("a late answer for another organisation isn't taken", async () => {
      const { result, rerender } = await open();
      let late!: (s: ReadonlySet<string>) => void;
      mockAsked.mockImplementationOnce(() => new Promise((r) => (late = r)));
      await act(async () => void result.current.reload());
      await rerender({ org: 'p' });
      await act(async () => late(new Set(['a'])));
      expect(asked(result)).toEqual([]);
    });
  });
});
