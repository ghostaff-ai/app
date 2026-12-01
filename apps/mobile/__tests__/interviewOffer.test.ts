import { type OfferCheck, shouldOfferInterview } from '@/lib/interviewOffer';

const talked: OfferCheck['messages'] = [
  { authorKind: 'person', state: 'done' },
  { authorKind: 'agent', state: 'done' },
];
const base: OfferCheck = {
  orgId: 'o1',
  agent: { id: 'a1', orgId: 'o1', isMain: true },
  canTalk: true,
  engineReady: true,
  loaded: true,
  hasInterview: false,
  messages: talked,
  asked: new Set(),
};

describe('offering Dirección’s interview from its chat', () => {
  it('offers it in a space that never had one, once someone and Dirección have talked', () => {
    expect(shouldOfferInterview(base)).toBe(true);
  });

  it('not in a new space’s first message, nor while the interview is still being read', () => {
    expect(shouldOfferInterview({ ...base, messages: [{ authorKind: 'agent', state: 'working' }] })).toBe(false);
    expect(shouldOfferInterview({ ...base, messages: [{ authorKind: 'agent', state: 'done' }] })).toBe(false);
    expect(shouldOfferInterview({ ...base, loaded: false })).toBe(false);
  });

  it('not when it has one, was asked already, or the chat isn’t theirs to write in', () => {
    expect(shouldOfferInterview({ ...base, hasInterview: true })).toBe(false);
    expect(shouldOfferInterview({ ...base, asked: new Set(['o1']) })).toBe(false);
    expect(shouldOfferInterview({ ...base, canTalk: false })).toBe(false);
    expect(shouldOfferInterview({ ...base, engineReady: false })).toBe(false);
  });

  it('only Dirección, and only of the space on screen (the agents list may still be the last space’s)', () => {
    expect(shouldOfferInterview({ ...base, agent: { id: 'a2', orgId: 'o1', isMain: false } })).toBe(false);
    expect(shouldOfferInterview({ ...base, agent: { id: 'a1', orgId: 'o0', isMain: true } })).toBe(false);
  });
});
