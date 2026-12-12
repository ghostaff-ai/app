import type { Agent, ChatMessage } from '@ghostaff/shared';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { MessageView } from '@/components/chat/Message';
import { useMessageActions } from '@/lib/hooks/useMessageActions';

// Replying as in WhatsApp (the keyboard opens to write the reply, an agent's message swipes
// too), and bubbles that fit what they hold (the time on the last line, as wide as the words).

jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));

const msg = (p: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'm1',
  threadId: 't1',
  authorKind: 'person',
  authorUserId: 'ana',
  authorAgentId: null,
  authorName: 'Ana',
  parts: [{ type: 'text', text: 'Mañana abro yo' }],
  state: 'done',
  steps: [],
  createdAt: new Date().toISOString(),
  ...p,
});
const agentMsg = (p: Partial<ChatMessage> = {}) => msg({ authorKind: 'agent', authorUserId: null, authorAgentId: 'a1', authorName: 'Finanzas', ...p });

const noop = async () => {};
const actions = { edit: noop, remove: noop, react: noop, pin: noop, forward: async () => 'x' };

describe('replying', () => {
  const setup = () =>
    renderHook(() =>
      useMessageActions({ messages: [msg()], reactions: [], actions, me: 'bea', canWrite: true, pinned: null, agents: [] as Agent[], send: noop, jumpTo: () => {}, onError: () => {} }),
    );

  it('gives the composer a new focus key each time a reply starts, also to the same message again', async () => {
    const { result } = await setup();
    expect(result.current.focusKey).toBeNull();
    await act(async () => result.current.itemProps(msg()).onReply?.());
    expect(result.current.focusKey).toBe('m1:1');
    await act(async () => result.current.itemProps(msg()).onReply?.());
    expect(result.current.focusKey).toBe('m1:2');
  });

  it('lets an agent\'s message be swiped to reply, as a person\'s is, but not while it is still writing', async () => {
    const { rerender } = await render(<MessageView message={agentMsg()} mine={false} showAuthor names={[]} onReply={() => {}} />);
    expect(screen.getByTestId('swipe-to-reply')).toBeTruthy();
    await rerender(<MessageView message={agentMsg()} mine={false} showAuthor names={[]} />);
    expect(screen.queryByTestId('swipe-to-reply')).toBeNull();
  });
});

describe('a bubble that fits its words', () => {
  it('floats the time over the room the text ends with, instead of a row of its own', async () => {
    await render(<MessageView message={msg()} mine showAuthor names={[]} />);
    expect(screen.getByTestId('stamp-float')).toBeTruthy();
    // The room is inside the text itself, so it rides on its last line.
    expect(screen.getByTestId('stamp-room').parent?.props.className ?? '').toBe(screen.getByText('Mañana abro yo').props.className);
    expect(screen.getByText('Mañana abro yo')).toBeTruthy();
  });

  it('floats an agent\'s time on the last line of its reply, also after a list', async () => {
    await render(<MessageView message={agentMsg({ parts: [{ type: 'text', text: 'Hecho:\n\n- uno\n- dos' }] })} mine={false} showAuthor names={[]} />);
    expect(screen.getByTestId('stamp-float')).toBeTruthy();
    expect(screen.getAllByTestId('stamp-room')).toHaveLength(1);
    expect(screen.getByText('dos')).toBeTruthy();
  });

  it('gives the time a row of its own when a reply ends in a rule', async () => {
    await render(<MessageView message={agentMsg({ parts: [{ type: 'text', text: 'Hecho\n\n---' }] })} mine={false} showAuthor names={[]} />);
    expect(screen.getByTestId('stamp-float')).toBeTruthy();
    expect(screen.getByTestId('stamp-room').props.style).toMatchObject({ alignSelf: 'flex-end' });
  });

  it('gives the time a row of its own under a code block, not on its grey box', async () => {
    await render(<MessageView message={agentMsg({ parts: [{ type: 'text', text: 'Así:\n\n```\nnpm test\n```' }] })} mine={false} showAuthor names={[]} />);
    expect(screen.getByTestId('stamp-room').props.style).toMatchObject({ alignSelf: 'flex-end' });
  });

  it('leaves room as wide as the stamp measured itself, «editado» included', async () => {
    await render(<MessageView message={msg()} mine showAuthor names={[]} />);
    await act(async () => screen.getByTestId('stamp-float').props.onLayout({ nativeEvent: { layout: { width: 101.2, height: 14, x: 0, y: 0 } } }));
    expect(screen.getByTestId('stamp-room').props.style).toMatchObject({ width: 102 + 6 });
  });

  it('keeps the time under a card an agent drew after its words', async () => {
    const parts = [
      { type: 'text', text: '¿Lo mando?' },
      { type: 'action', actionId: 'x1', label: 'Enviar correo', status: 'pending' },
    ] as ChatMessage['parts'];
    await render(<MessageView message={agentMsg({ parts })} mine={false} showAuthor names={[]} />);
    expect(screen.queryByTestId('stamp-float')).toBeNull();
    expect(screen.queryByTestId('stamp-room')).toBeNull();
  });

  describe('on Android, which measures wrapped text as wide as its room', () => {
    const os = Platform.OS;
    beforeEach(() => {
      Platform.OS = 'android';
    });
    afterEach(() => {
      Platform.OS = os;
    });

    const lines = (widths: number[]) => ({ nativeEvent: { lines: widths.map((width) => ({ width, text: '', x: 0, y: 0, height: 20, ascender: 0, descender: 0, capHeight: 0, xHeight: 0 })) } });

    it('takes the width of its longest line once it has wrapped', async () => {
      await render(<MessageView message={msg()} mine showAuthor names={[]} />);
      const text = () => screen.getByText('Mañana abro yo');
      await act(async () => text().props.onTextLayout(lines([180.2, 96])));
      expect(JSON.stringify(text().props.style)).toContain('"width":182');
    });

    it('leaves one line alone, and measures again when the words change', async () => {
      const say = (text: string) => <MessageView message={msg({ parts: [{ type: 'text', text }] })} mine showAuthor names={[]} />;
      const style = (text: string) => JSON.stringify(screen.getByText(text).props.style ?? null);
      const { rerender } = await render(say('Mañana abro yo'));
      await act(async () => screen.getByText('Mañana abro yo').props.onTextLayout(lines([120])));
      expect(style('Mañana abro yo')).not.toContain('idth');
      await rerender(say('Mañana abro yo, y cierro'));
      await act(async () => screen.getByText('Mañana abro yo, y cierro').props.onTextLayout(lines([200, 50])));
      expect(style('Mañana abro yo, y cierro')).toContain('"width":201');
      // Until it has measured again, the last width stays a floor: a reply being written grows, never flickers.
      await rerender(say('Mañana abro yo, y cierro a las tres'));
      expect(style('Mañana abro yo, y cierro a las tres')).toContain('"minWidth":201');
      expect(style('Mañana abro yo, y cierro a las tres')).not.toContain('"width"');
    });

    it('lets go of its width at once when the window narrows', async () => {
      const { Dimensions } = require('react-native');
      const window = Dimensions.get('window');
      const resize = (width: number) => act(async () => Dimensions.set({ window: { ...window, width }, screen: { ...window, width } }));
      await resize(800);
      try {
        await render(<MessageView message={msg()} mine showAuthor names={[]} />);
        await act(async () => screen.getByText('Mañana abro yo').props.onTextLayout(lines([700, 300])));
        expect(JSON.stringify(screen.getByText('Mañana abro yo').props.style)).toContain('"width":701');
        await resize(400);
        expect(JSON.stringify(screen.getByText('Mañana abro yo').props.style ?? null)).not.toContain('701');
      } finally {
        await resize(window.width);
      }
    });
  });
});
