import type { ChatMessage } from '@ghostaff/shared';
import { askedLately, asksAbout, pendingWidgetAsks, widgetAskText } from '@/lib/widgetAsks';

const NOW = new Date('2026-12-17T10:00:00Z');
let n = 0;
const msg = (over: Partial<ChatMessage> & { text?: string }): ChatMessage =>
  ({ id: `m${++n}`, threadId: 't', authorKind: 'person', authorUserId: 'u', authorAgentId: null, state: 'done', deletedAt: null, createdAt: '2026-12-17T09:58:00Z', parts: [{ type: 'text', text: over.text ?? '' }], ...over }) as unknown as ChatMessage;
const reply = (state: string) => msg({ authorKind: 'agent', authorUserId: null, authorAgentId: 'a', state: state as ChatMessage['state'], text: 'Hecho' });

describe('what an agent is asked for among its widgets', () => {
  it('shows as being made until the agent finishes its answer', () => {
    const create = msg({ text: widgetAskText(null, ' altas por semana ') });
    const change = msg({ text: widgetAskText('Saldo «de hoy»', 'en miles') });
    const asks = pendingWidgetAsks([create, change, reply('working')], 'a', NOW);
    expect(asks).toEqual([
      { id: create.id, title: null, words: 'altas por semana' },
      { id: change.id, title: 'Saldo de hoy', words: 'en miles' },
    ]);
    expect(asksAbout(asks[1]!, 'Saldo «de hoy»')).toBe(true);
    expect(asksAbout(asks[0]!, 'Saldo')).toBe(false);
    expect(pendingWidgetAsks([create, change, reply('done')], 'a', NOW)).toEqual([]);
    expect(pendingWidgetAsks([create, reply('failed')], 'a', NOW)).toEqual([]);
  });

  it('is not any other message, one deleted, nor one nobody answered in an hour', () => {
    expect(pendingWidgetAsks([msg({ text: '¿Qué tal va?' })], 'a', NOW)).toEqual([]);
    expect(pendingWidgetAsks([msg({ text: widgetAskText(null, 'x'), deletedAt: '2026-12-17T09:59:00Z' })], 'a', NOW)).toEqual([]);
    expect(pendingWidgetAsks([msg({ text: widgetAskText(null, 'x'), createdAt: '2026-12-17T08:59:00Z' })], 'a', NOW)).toEqual([]);
  });

  it('is looked for again a while after its answer', () => {
    expect(askedLately([msg({ text: widgetAskText(null, 'x') }), reply('done')], NOW)).toBe(true);
    expect(askedLately([msg({ text: widgetAskText(null, 'x'), createdAt: '2026-12-17T09:30:00Z' })], NOW)).toBe(false);
  });
});
