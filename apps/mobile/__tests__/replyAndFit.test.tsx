import type { Agent, ChatMessage } from '@ghostaff/shared';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import { Dimensions, Platform } from 'react-native';
import { Markdown } from '@/components/chat/Markdown';
import { MessageView } from '@/components/chat/Message';
import { useMessageActions } from '@/lib/hooks/useMessageActions';
import { finger } from '../test/touches';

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

/** The phone's text size: 1 as it comes, 2 for someone who needs it twice as big. */
const textSize = (fontScale: number) => {
  const { window, screen: whole } = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
  Dimensions.set({ window: { ...window, fontScale }, screen: { ...whole, fontScale } });
};
beforeEach(() => textSize(1));

const noop = async () => {};
const actions = { edit: noop, remove: noop, react: noop, pin: noop, forward: async () => 'x', report: async () => {} };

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

  it('draws the arrow only once a swipe starts, and replies on every swipe', async () => {
    const onReply = jest.fn();
    await render(<MessageView message={msg()} mine={false} showAuthor names={[]} onReply={onReply} />);
    const arrow = () => screen.queryByTestId('reply-arrow', { includeHiddenElements: true });
    expect(arrow()).toBeNull();
    for (const times of [1, 2]) {
      const swipe = await finger(screen.getByTestId('swipe-to-reply'));
      await swipe.to(30);
      // Once it has sprung back the native side draws it, out of the test's sight.
      if (times === 1) expect(arrow()).toHaveStyle({ opacity: 0.5 });
      expect(arrow()).not.toBeNull();
      await swipe.to(70);
      await swipe.up();
      expect(onReply).toHaveBeenCalledTimes(times);
      // Still there, to fade as the message springs back.
      expect(arrow()).not.toBeNull();
    }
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
    /** Lays the text out as Android does: wrapped, as wide as `offered`; on one line, as wide as its line. */
    const layOut = (text: string, widths: number[], offered = 300) =>
      act(async () => {
        const t = screen.getByText(text);
        t.props.onTextLayout(lines(widths));
        t.props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, height: 40, width: widths.length > 1 ? offered : widths[0] } } });
      });
    const style = (text: string) => JSON.stringify(screen.getByText(text).props.style ?? null);
    const say = (text: string) => <MessageView message={msg({ parts: [{ type: 'text', text }] })} mine showAuthor names={[]} />;

    it('takes the width of its longest line once it has wrapped, the time after the last line', async () => {
      await render(say('Mañana abro yo'));
      // The last line, 96, the gap and the stamp (52) fit inside the longest, 180.2.
      await layOut('Mañana abro yo', [180.2, 96]);
      expect(style('Mañana abro yo')).toContain('"width":182');
      expect(style('Mañana abro yo')).not.toContain('paddingBottom');
    });

    it('never puts a character in the text for the time, which TalkBack and the tests would read', async () => {
      await render(say('Mañana abro yo'));
      expect(screen.queryByTestId('stamp-room')).toBeNull();
      expect(screen.getByTestId('stamp-float')).toBeTruthy();
    });

    it('keeps the room beside «Se eliminó este mensaje», a row of views, not a text', async () => {
      await render(<MessageView message={msg({ deletedAt: new Date().toISOString() })} mine={false} showAuthor names={[]} />);
      expect(screen.getByTestId('stamp-room')).toBeTruthy();
    });

    it('widens past its longest line for the time when the room it was offered allows', async () => {
      await render(say('Mañana abro yo'));
      await layOut('Mañana abro yo', [180, 170]);
      expect(style('Mañana abro yo')).toContain(`"width":${Math.ceil(170 + 6 + 52) + 1}`);
    });

    it('leaves a strip under its last line for the time when the line is full', async () => {
      await render(say('Mañana abro yo'));
      await layOut('Mañana abro yo', [290, 280], 300);
      expect(style('Mañana abro yo')).toContain('"width":291');
      expect(style('Mañana abro yo')).toContain('"paddingBottom":14');
    });

    it('makes a taller strip for a bigger time, when the phone’s text is bigger', async () => {
      textSize(2);
      await render(say('Mañana abro yo'));
      await layOut('Mañana abro yo', [290, 280], 300);
      expect(style('Mañana abro yo')).toContain('"paddingBottom":28');
    });

    it('measures its lines again when the phone’s text size changes', async () => {
      await render(say('Mañana abro yo'));
      await layOut('Mañana abro yo', [180, 96]);
      expect(style('Mañana abro yo')).toContain('"width":181');
      await act(async () => textSize(1.5));
      expect(style('Mañana abro yo')).not.toContain('"width":181');
    });

    it('on one line, grows by the time when the bubble allows, else takes the strip', async () => {
      const { rerender } = await render(say('Mañana abro yo'));
      await layOut('Mañana abro yo', [120]);
      expect(style('Mañana abro yo')).toContain(`"minWidth":${Math.ceil(120 + 6 + 52) + 1}`);
      await rerender(say('Mañana abro yo, y cierro yo misma esta noche'));
      await layOut('Mañana abro yo, y cierro yo misma esta noche', [2000]);
      expect(style('Mañana abro yo, y cierro yo misma esta noche')).toContain('"paddingBottom":14');
    });

    it('makes room again when the time measures itself after the text did, ticks and all', async () => {
      // The words lay out once; the stamp measures itself after, wider than the guess. Android doesn't lay the same
      // words out again, so the room comes from what was measured: the time never covers the last word.
      await render(say('Mañana abro yo'));
      await layOut('Mañana abro yo', [120]);
      await act(async () => screen.getByTestId('stamp-float').props.onLayout({ nativeEvent: { layout: { width: 70, height: 14, x: 0, y: 0 } } }));
      expect(style('Mañana abro yo')).toContain(`"minWidth":${Math.ceil(120 + 6 + 70) + 1}`);
      await act(async () => screen.getByTestId('stamp-float').props.onLayout({ nativeEvent: { layout: { width: 58, height: 14, x: 0, y: 0 } } }));
      expect(style('Mañana abro yo')).toContain(`"minWidth":${Math.ceil(120 + 6 + 58) + 1}`);
    });

    it('measures again when the words change, the last width a floor until then', async () => {
      const { rerender } = await render(say('Mañana abro yo, y cierro'));
      await layOut('Mañana abro yo, y cierro', [200, 50]);
      expect(style('Mañana abro yo, y cierro')).toContain('"width":201');
      // Until it has measured again, the last width stays a floor: a reply being written grows, never flickers.
      await rerender(say('Mañana abro yo, y cierro a las tres'));
      expect(style('Mañana abro yo, y cierro a las tres')).toContain('"minWidth":201');
      expect(style('Mañana abro yo, y cierro a las tres')).not.toContain('"width"');
    });

    it('outside a bubble, only hugs: one line is left alone', async () => {
      await render(<Markdown text="Una nota" names={[]} />);
      await act(async () => screen.getByText('Una nota').props.onTextLayout(lines([120])));
      expect(style('Una nota')).not.toContain('idth');
    });

    it('lets go of its width at once when the window narrows', async () => {
      const { Dimensions } = require('react-native');
      const window = Dimensions.get('window');
      const resize = (width: number) => act(async () => Dimensions.set({ window: { ...window, width }, screen: { ...window, width } }));
      await resize(800);
      try {
        await render(say('Mañana abro yo'));
        await layOut('Mañana abro yo', [700, 300], 720);
        expect(style('Mañana abro yo')).toContain('"width":701');
        await resize(400);
        expect(style('Mañana abro yo')).not.toContain('701');
      } finally {
        await resize(window.width);
      }
    });
  });
});
