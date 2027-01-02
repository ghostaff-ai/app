import type { ChatMessage } from '@ghostaff/shared';
import { reactionChips } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { MessageView } from '@/components/chat/Message';
import { actionsFor, MessageMenu } from '@/components/chat/MessageMenu';

// What you do with a message, as in WhatsApp (chat-like-whatsapp.md, phase 2).

jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('@/lib/hooks/useChat', () => ({ voiceNoteLink: async () => 'x' }));
jest.mock('expo-audio', () => ({ useAudioPlayer: () => ({}), useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 0 }), setAudioModeAsync: jest.fn() }));

const mockFile = jest.fn();
jest.mock('@/components/chat/FileBubble', () => {
  const actual = jest.requireActual('@/components/chat/FileBubble');
  return { ...actual, FileBubble: (props: { onHold?: () => void }) => { mockFile(props); return actual.FileBubble(props); } };
});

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

describe('the message menu', () => {
  it('offers to edit and delete only your own, editing text within 15 minutes', () => {
    const base = { canWrite: true, pinned: false, canForward: true };
    expect(actionsFor(msg(), { ...base, me: 'ana' })).toEqual(['reply', 'copy', 'select', 'forward', 'pin', 'edit', 'delete']);
    expect(actionsFor(msg(), { ...base, me: 'bea' })).toEqual(['reply', 'copy', 'select', 'forward', 'pin']);
    const answer = msg({ parts: [{ type: 'decision_quote', decisionId: 'd1', question: '¿Pago?', answer: true }, { type: 'text', text: 'Mañana' }] });
    expect(actionsFor(answer, { ...base, me: 'ana' })).toEqual(['reply', 'copy', 'select', 'forward', 'pin', 'delete']);
    const old = msg({ createdAt: new Date(Date.now() - 20 * 60_000).toISOString() });
    expect(actionsFor(old, { ...base, me: 'ana' })).not.toContain('edit');
    const voice = msg({ parts: [{ type: 'voice', path: 'p', mediaType: 'audio/mp4', durationMs: 1000, transcription: 'done' }] });
    expect(actionsFor(voice, { ...base, me: 'ana' })).toEqual(['reply', 'forward', 'pin', 'delete']);
    expect(actionsFor(msg(), { ...base, me: 'ana', pinned: true })).toContain('unpin');
    expect(actionsFor(msg({ deletedAt: new Date().toISOString() }), { ...base, me: 'ana' })).toEqual([]);
    expect(actionsFor(msg(), { canWrite: false, pinned: false, canForward: false, me: 'bea' })).toEqual(['copy', 'select']);
  });

  it('reacts, takes your reaction away when picked again, and asks before deleting', async () => {
    const onReact = jest.fn();
    const onAction = jest.fn();
    await render(<MessageMenu message={msg()} actions={['reply', 'delete']} myReaction="👍" canReact onReact={onReact} onAction={onAction} onReport={async () => {}} onClose={jest.fn()} />);
    await fireEvent.press(screen.getByLabelText('Reaccionar con ❤️'));
    expect(onReact).toHaveBeenLastCalledWith('❤️');
    await render(<MessageMenu message={msg()} actions={['reply', 'delete']} myReaction="👍" canReact onReact={onReact} onAction={onAction} onReport={async () => {}} onClose={jest.fn()} />);
    await fireEvent.press(screen.getByLabelText('Reaccionar con 👍'));
    expect(onReact).toHaveBeenLastCalledWith(null);
    await render(<MessageMenu message={msg()} actions={['reply', 'delete']} myReaction={null} canReact onReact={onReact} onAction={onAction} onReport={async () => {}} onClose={jest.fn()} />);
    await fireEvent.press(screen.getByLabelText('Eliminar'));
    expect(onAction).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Eliminar para todos'));
    expect(onAction).toHaveBeenCalledWith('delete');
  });
});

it('shows the held message small: a photo as a reply names it, words as they are', async () => {
  const menu = (m: ChatMessage) => <MessageMenu message={m} actions={['reply']} myReaction={null} canReact onReact={jest.fn()} onAction={jest.fn()} onReport={async () => {}} onClose={jest.fn()} />;
  await render(menu(msg({ parts: [{ type: 'document', path: 'file:///x.png', name: 'x.png', mediaType: 'image/png', size: 1 }] })));
  expect(screen.getByText('Foto', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByTestId('quote-photo', { includeHiddenElements: true })).toBeTruthy();
  await render(menu(msg()));
  expect(screen.getByText('Mañana abro yo', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.queryByText('Foto', { includeHiddenElements: true })).toBeNull();
});

it('opens its menu when its photo or document is held, a person’s or an agent’s', async () => {
  const onMenu = jest.fn();
  const parts: ChatMessage['parts'] = [{ type: 'document', path: 'o/t/m/lista.pdf', name: 'lista.pdf', mediaType: 'application/pdf', size: 2400 }];
  const agent = { authorKind: 'agent' as const, authorUserId: null, authorAgentId: 'a1', authorName: 'Pedidos' };
  const hold = async (m: ChatMessage) => {
    await render(<MessageView message={m} mine={false} showAuthor names={[]} onMenu={onMenu} />);
    // What the file itself was given: on a phone it takes the touch, which never reaches the bubble around it.
    mockFile.mock.calls.at(-1)[0].onHold?.();
  };
  await hold(msg({ parts }));
  expect(onMenu).toHaveBeenCalledTimes(1);
  await hold(msg({ parts, ...agent }));
  expect(onMenu).toHaveBeenCalledTimes(2);
});

describe('reporting an agent’s message', () => {
  const agents = (p: Partial<ChatMessage> = {}) => msg({ authorKind: 'agent', authorUserId: null, authorAgentId: 'a1', authorName: 'Pedidos', ...p });
  const menu = (message: ChatMessage, onReport: (id: string, why: string) => Promise<void>, onClose = jest.fn()) => (
    <MessageMenu message={message} actions={['copy', 'report']} myReaction={null} canReact onReact={jest.fn()} onAction={jest.fn()} onReport={onReport} onClose={onClose} />
  );

  it('is offered to whoever reads it, for what an agent finished and never for what a person wrote', () => {
    const reader = { me: 'bea', canWrite: false, pinned: false, canForward: false };
    expect(actionsFor(agents(), reader)).toEqual(['copy', 'select', 'report']);
    expect(actionsFor(agents({ parts: [{ type: 'document', path: 'p', name: 'x.png', mediaType: 'image/png', size: 1 }] }), reader)).toEqual(['report']);
    expect(actionsFor(agents({ state: 'working' }), reader)).not.toContain('report');
    expect(actionsFor(agents({ deletedAt: new Date().toISOString() }), reader)).toEqual([]);
    expect(actionsFor(msg(), { ...reader, me: 'ana' })).not.toContain('report');
  });

  it('says what goes before anything is sent, and sends the reason picked', async () => {
    const onReport = jest.fn(async () => {});
    await render(menu(agents(), onReport));
    await fireEvent.press(screen.getByLabelText('Denunciar'));
    expect(screen.getByText('Al elegir, mandas a Ghostaff el texto de este mensaje, el motivo, y desde qué cuenta y espacio. Nada más del chat.')).toBeTruthy();
    expect(onReport).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Es peligroso'));
    expect(onReport).toHaveBeenCalledWith('m1', 'dangerous');
    expect(screen.getByText('Gracias. Lo revisaremos.')).toBeTruthy();
  });

  it('says its photos and files don’t go, when it has some', async () => {
    await render(menu(agents({ parts: [{ type: 'document', path: 'p', name: 'x.png', mediaType: 'image/png', size: 1 }] }), async () => {}));
    await fireEvent.press(screen.getByLabelText('Denunciar'));
    expect(screen.getByText(/De sus fotos, archivos o tarjetas, solo que los lleva\. Nada más del chat\./)).toBeTruthy();
  });

  it('thanks at once, and gives the reasons back with why when it didn’t go', async () => {
    let refuse: (e: unknown) => void = () => {};
    await render(menu(agents(), () => new Promise((_, no) => { refuse = no; })));
    await fireEvent.press(screen.getByLabelText('Denunciar'));
    await fireEvent.press(screen.getByLabelText('Es ofensivo'));
    expect(screen.getByTestId('report-sent')).toBeTruthy();
    await act(async () => refuse({ code: '54000', message: 'too many reports today' }));
    expect(screen.getByText('Hoy ya has denunciado muchos mensajes. Prueba mañana.')).toBeTruthy();
    expect(screen.getByLabelText('Es ofensivo')).toBeTruthy();
  });

  it('sends nothing on «Cancelar»', async () => {
    const onReport = jest.fn(async () => {});
    const onClose = jest.fn();
    await render(menu(agents(), onReport, onClose));
    await fireEvent.press(screen.getByLabelText('Denunciar'));
    await fireEvent.press(screen.getByText('Cancelar'));
    expect(onClose).toHaveBeenCalled();
    expect(onReport).not.toHaveBeenCalled();
  });
});

describe('a message with what happened to it', () => {
  it('shows the quote it replies to, and goes to it on a tap', async () => {
    const onQuotePress = jest.fn();
    const reply = msg({ id: 'm2', parts: [{ type: 'quote', messageId: 'm1', authorName: 'Bea', kind: 'text', text: '¿Quién abre?' }, { type: 'text', text: 'Yo' }] });
    await render(<MessageView message={reply} mine={false} showAuthor names={[]} onQuotePress={onQuotePress} />);
    expect(screen.getByText('¿Quién abre?')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Responde a Bea: ¿Quién abre?'));
    expect(onQuotePress).toHaveBeenCalledWith('m1');
  });

  it('says a deleted message was deleted, and an edited one was edited', async () => {
    await render(<MessageView message={msg({ parts: [], deletedAt: new Date().toISOString() })} mine={false} showAuthor names={[]} />);
    expect(screen.getByText(/Se eliminó este mensaje/)).toBeTruthy();
    await render(<MessageView message={msg({ editedAt: new Date().toISOString() })} mine={false} showAuthor names={[]} />);
    expect(screen.getAllByText(/editado/).length).toBeGreaterThan(0);
  });

  it('says which app an imported message comes from, beside its time', async () => {
    await render(<MessageView message={msg({ importKey: 'telegram:user1:4' })} mine={false} showAuthor names={[]} />);
    expect(screen.getByText('Telegram')).toBeTruthy();
    await screen.rerender(<MessageView message={msg()} mine={false} showAuthor names={[]} />);
    expect(screen.queryByText('Telegram')).toBeNull();
  });

  it('draws its reactions with how many, yours toggling away', async () => {
    const onReact = jest.fn();
    const reactions = [
      { messageId: 'm1', userId: 'ana', emoji: '👍' },
      { messageId: 'm1', userId: 'bea', emoji: '👍' },
      { messageId: 'm1', userId: 'carla', emoji: '😂' },
    ];
    expect(reactionChips(reactions, 'ana')).toEqual([
      { emoji: '👍', count: 2, mine: true },
      { emoji: '😂', count: 1, mine: false },
    ]);
    await render(<MessageView message={msg()} mine={false} showAuthor names={[]} me="ana" reactions={reactions} onReact={onReact} />);
    await fireEvent.press(screen.getByLabelText('👍 2, tuya'));
    expect(onReact).toHaveBeenCalledWith(null);
    await fireEvent.press(screen.getByLabelText('😂 1'));
    expect(onReact).toHaveBeenCalledWith('😂');
  });

  it('a forwarded message says where it came from', async () => {
    const fwd = msg({ parts: [{ type: 'forward', messageId: 'm0', authorName: 'Álvaro', kind: 'voice', text: 'Lo de la feria', from: 'General', at: new Date().toISOString() }] });
    await render(<MessageView message={fwd} mine showAuthor names={[]} />);
    expect(screen.getByText('Reenviado desde General')).toBeTruthy();
    expect(screen.getByText('Lo de la feria')).toBeTruthy();
  });
});
