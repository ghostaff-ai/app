import { TEXTS } from '@ghostaff/shared';
import type { ChatFile } from '@ghostaff/shared/services';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import MemoriaDelAgente from '@/app/(app)/agente/[id]/memoria';
import Archivos from '@/app/(app)/archivos';
import Registro from '@/app/(app)/(tabs)/empresa/registro';
import TareasProgramadas from '@/app/(app)/tareas-programadas/[agent]';
import { clearCache, setCacheOwner, writeCache } from '@/lib/cache';

// A list known to be empty shows so at once, with the read underneath: only one that nothing is known of waits. And
// Archivos shows what it had, never another chat's.

let mockParams: Record<string, string> = {};
const mockRead = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  const { Text } = require('react-native');
  return {
    useFocusEffect: (f: () => void | (() => void)) => useEffect(f, [f]),
    useLocalSearchParams: () => mockParams,
    router: { push: jest.fn(), navigate: jest.fn() },
    Link: jest.requireActual('../test/routerLink').Link,
    Stack: { Screen: ({ options }: { options: { title: string } }) => <Text testID="title">{options.title}</Text> },
  };
});
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u' } } }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o', role: 'owner' }, organizations: [] }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [{ id: 'a', name: 'Finanzas' }], loading: false }), useAgent: () => ({ agent: { id: 'a', name: 'Finanzas' } }) }));
jest.mock('@/lib/hooks/useChat', () => ({ useMyLevels: () => ({ levels: { a: 'talk' } }) }));
jest.mock('@/lib/links', () => ({ useSignedLink: () => ({ url: null, failed: jest.fn() }) }));
jest.mock('@/components/chat/FileBubble', () => {
  const { Text } = require('react-native');
  return { FileBubble: ({ part }: { part: { name: string } }) => <Text>{part.name}</Text> };
});
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listDecidedDecisions: () => mockRead(),
    listAgentMemories: () => mockRead(),
    listRoutines: () => mockRead(),
    listFiles: (_: unknown, _org: string, thread?: string) => mockRead(thread),
    getAgent: async () => ({ id: 'a', orgId: 'o', name: 'Finanzas' }),
  }),
);

/** The read answering when the test says. */
const pending = <T,>() => {
  let settle!: { resolve: (v: T) => void; reject: (e: Error) => void };
  mockRead.mockReturnValueOnce(new Promise<T>((resolve, reject) => (settle = { resolve, reject })));
  return settle;
};

beforeEach(() => {
  mockRead.mockReset().mockResolvedValue([]);
  mockParams = { id: 'a', agent: 'a' };
  setCacheOwner('u');
});
afterEach(async () => {
  await clearCache();
  setCacheOwner(null);
});

const lists: [string, string, () => ReactElement, RegExp][] = [
  ['Registro', 'decided:o', () => <Registro />, /^Aún no hay nada decidido$/],
  ['an agent’s memory', 'memory:agent:a', () => <MemoriaDelAgente />, /aún no recuerda nada$/],
  ['Tareas programadas', 'routines:o:a', () => <TareasProgramadas />, /^Ninguna tarea programada todavía$/],
];

describe.each(lists)('%s', (name, key, screenOf, empty) => {
  it('known to be empty, says so while it is read again', async () => {
    writeCache(key, []);
    const read = pending<never[]>();
    await render(screenOf());
    expect(screen.getByText(empty)).toBeTruthy();
    await act(async () => read.resolve([]));
    expect(screen.getByText(empty)).toBeTruthy();
  });

  it('with nothing known, waits for the read', async () => {
    const read = pending<never[]>();
    await render(screenOf());
    await act(async () => {});
    expect(screen.queryByText(empty)).toBeNull();
    await act(async () => read.resolve([]));
    expect(screen.getByText(empty)).toBeTruthy();
  });

  if (name !== 'Tareas programadas')
    it('shows «Reintentar» at work after a failed read', async () => {
      mockRead.mockRejectedValueOnce(new Error('sin red'));
      await render(screenOf());
      const retry = await screen.findByText('Reintentar');
      const read = pending<never[]>();
      await fireEvent.press(retry);
      expect(screen.queryByText('Reintentar')).toBeNull();
      expect(screen.queryByText(empty)).toBeNull();
      await act(async () => read.resolve([]));
      expect(screen.getByText(empty)).toBeTruthy();
    });
});

describe('Archivos', () => {
  const file = (name: string, threadTitle: string) =>
    ({ messageId: name, threadId: threadTitle, threadTitle, threadKind: 'agent', authorName: 'Ana', createdAt: '2026-12-20T10:00:00Z', part: { kind: 'document', path: name, name, mediaType: 'application/pdf' } }) as unknown as ChatFile;

  it('shows what it had at once, then what the read brings', async () => {
    writeCache('files:o:all', [file('viejo.pdf', 'Finanzas')]);
    mockParams = {};
    const read = pending<ChatFile[]>();
    await render(<Archivos />);
    expect(screen.getByText('viejo.pdf')).toBeTruthy();
    await act(async () => read.resolve([file('nuevo.pdf', 'Finanzas')]));
    expect(screen.getByText('nuevo.pdf')).toBeTruthy();
    expect(screen.queryByText('viejo.pdf')).toBeNull();
  });

  it('keeps the list when the read fails, with why above', async () => {
    writeCache('files:o:all', [file('viejo.pdf', 'Finanzas')]);
    mockParams = {};
    const read = pending<ChatFile[]>();
    await render(<Archivos />);
    await act(async () => read.reject(new Error('TypeError: Network request failed')));
    expect(screen.getByText('viejo.pdf')).toBeTruthy();
    expect(screen.getByText(TEXTS.network)).toBeTruthy();
  });

  it('never shows one chat’s files under another', async () => {
    mockParams = { thread: 't1' };
    mockRead.mockResolvedValueOnce([file('uno.pdf', 'Finanzas')]);
    const view = await render(<Archivos />);
    expect(await screen.findByText('uno.pdf')).toBeTruthy();
    mockParams = { thread: 't2' };
    const read = pending<ChatFile[]>();
    await view.rerender(<Archivos />);
    expect(screen.queryByText('uno.pdf')).toBeNull();
    await act(async () => read.resolve([file('dos.pdf', 'Marketing')]));
    expect(screen.getByText('dos.pdf')).toBeTruthy();
    expect(screen.getByTestId('title')).toHaveTextContent('Archivos de Marketing');
    // Back on the first, its own at once.
    mockParams = { thread: 't1' };
    pending();
    await view.rerender(<Archivos />);
    expect(screen.getByText('uno.pdf')).toBeTruthy();
    expect(screen.queryByText('dos.pdf')).toBeNull();
  });
});
