import type { ChatMessage, MessagePart } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { DEEP_TOOL, deepTools } from '../src/delegation';
import { runFiles } from '../src/runFiles';

const m = (parts: MessagePart[]): ChatMessage => ({
  id: 'm', threadId: 't', authorKind: 'person', authorUserId: 'a', authorAgentId: null, authorName: 'Ana', parts, state: 'done', steps: [], createdAt: '2026-12-22T15:03:00Z',
});
const about = (path: string) => ({ type: 'document', name: 'factura.pdf', path, mediaType: 'application/pdf' });

describe('the files a deep run gets', () => {
  it('include the one a person forwarded or answered, once, and never another organisation’s', () => {
    const forward = { type: 'forward', messageId: 'x', authorName: 'Bea', kind: 'text', text: '', from: 'General', at: '2026-12-22T11:14:00Z', about: about('org/t0/x/factura.pdf') };
    const quote = { type: 'quote', messageId: 'y', authorName: 'Bea', kind: 'text', text: '', about: about('org/t/y/otra.pdf') };
    const foreign = { ...forward, about: about('otra/t/z/ajena.pdf') };
    expect(runFiles([m([forward]), m([quote, { type: 'text', text: 'guárdala' }]), m([forward]), m([foreign])], 'org').map((f) => f.path)).toEqual(['org/t0/x/factura.pdf', 'org/t/y/otra.pdf']);
  });

  it('are none for a quote of words, or of a decision', () => {
    const words = { type: 'quote', messageId: 'y', authorName: 'Bea', kind: 'text', text: 'hola' };
    expect(runFiles([m([words, { ...words, about: { type: 'decision', name: '¿Pagamos?' } }])], 'org')).toEqual([]);
  });

  it('are named where the agent decides to work in depth, so it never asks for them again', () => {
    const tools = deepTools({} as never, (async () => ({ started: true })) as never);
    expect(tools.specs.find((s) => s.name === DEEP_TOOL)!.description).toContain('files sent or forwarded in this conversation go with you');
  });
});
