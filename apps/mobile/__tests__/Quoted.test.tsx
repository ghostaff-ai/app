import type { ChatMessage, MessagePart, QuoteAbout } from '@ghostaff/shared';
import { render, screen } from '@testing-library/react-native';
import { PinnedBar, ReplyBar } from '@/components/chat/ChatBars';
import { MessageView } from '@/components/chat/Message';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => ({ ...jest.requireActual('@ghostaff/shared/services'), fileUrl: jest.fn(async (_: unknown, p: string) => `https://files/${p}`) }));

const msg = (parts: MessagePart[]): ChatMessage => ({
  id: 'm2', threadId: 't', authorKind: 'person', authorUserId: 'jaime', authorAgentId: null, authorName: 'Jaime', parts, state: 'done', steps: [], createdAt: '2026-12-22T10:00:00Z',
});
const reply = (about: QuoteAbout | undefined, text = '', kind = 'text') => msg([{ type: 'quote', messageId: 'm1', authorName: 'Jaime', kind, text, about }, { type: 'text', text: 'Vale' }]);
const show = (m: ChatMessage) => render(<MessageView message={m} mine showAuthor names={[]} onQuotePress={jest.fn()} />);
const pdf = { type: 'document', path: 'o/t/m/f.pdf', mediaType: 'application/pdf', name: 'factura.pdf', size: 10 };

describe('what a reply points at', () => {
  it('shows a PDF by its name and kind, which was blank before', async () => {
    await show(reply({ type: 'document', name: 'factura.pdf', path: pdf.path, mediaType: pdf.mediaType }));
    expect(screen.getByText('factura.pdf')).toBeTruthy();
    expect(screen.getByText('PDF')).toBeTruthy();
    expect(screen.getByLabelText('Responde a Jaime: factura.pdf')).toBeTruthy();
  });

  it('shows a photo small, with its words', async () => {
    await show(reply({ type: 'document', name: 'i.jpg', path: 'o/t/m/i.jpg', mediaType: 'image/jpeg' }, 'El local'));
    expect(screen.getByText('Foto')).toBeTruthy();
    expect(screen.getByText('El local')).toBeTruthy();
    expect((await screen.findByTestId('quote-photo')).props.source).toEqual({ uri: 'https://files/o/t/m/i.jpg' });
  });

  it('shows a voice note with its length, and one quoted before it was kept', async () => {
    await show(reply({ type: 'voice', durationMs: 24_000 }, '', 'voice'));
    expect(screen.getByText('Nota de voz · 0:24')).toBeTruthy();
    await show(reply(undefined, '', 'voice'));
    expect(screen.getByText('Nota de voz')).toBeTruthy();
  });

  it('shows a decision by its question, and an agent’s words without their Markdown', async () => {
    await show(reply({ type: 'decision', name: '¿Pagamos?' }, '**Falta** el pago'));
    expect(screen.getByText('Decisión: ¿Pagamos?')).toBeTruthy();
    expect(screen.getByText('Falta el pago')).toBeTruthy();
  });

  it('says the same above the box and when pinned', async () => {
    await render(<ReplyBar message={msg([pdf])} onClose={jest.fn()} />);
    expect(screen.getByText('factura.pdf')).toBeTruthy();
    await render(<PinnedBar message={msg([pdf])} onPress={jest.fn()} />);
    expect(screen.getByLabelText('Mensaje fijado de Jaime: factura.pdf')).toBeTruthy();
  });
});
