import type { Collection, CollectionItem } from '@ghostaff/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { AgentCollections } from '@/components/collection/CollectionView';
import { useCollections } from '@/lib/hooks/useCollections';

// An agent's collections on its desk (sede-and-trays.md, PR 3): a board by stage on a desktop, the
// stages and a list on a phone, filters, and a move that shows at once and can be undone.

const mockList = jest.fn();
const mockMove = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listCollections: (...a: unknown[]) => mockList(...a),
    moveCollectionItem: (...a: unknown[]) => mockMove(...a),
  }),
);

const item = (itemId: string, stage: string, data: Record<string, string> = {}, more: Partial<CollectionItem['content']> = {}): CollectionItem => ({
  id: `row-${itemId}`,
  itemId,
  stage,
  move: null,
  content: { title: itemId.toUpperCase(), detail: null, tags: [], figure: null, link: null, data, moved: null, ...more },
});

const ORGS: Collection = {
  id: 'c1',
  orgId: 'o1',
  agentId: 'a1',
  name: 'organizadores',
  title: 'Organizadores',
  explanation: 'Quien organiza torneos, por fase.',
  stages: [
    { id: 'identificado', name: 'Identificado', explanation: null },
    { id: 'contactado', name: 'Contactado', explanation: null },
    { id: 'activo', name: 'Activo', explanation: '2 o más jugados en 60 días' },
  ],
  filters: ['provincia'],
  items: [
    item('club', 'activo', { provincia: 'Madrid' }, { figure: '90 jugados', tags: ['Excel'], moved: { from: 'contactado', by: 'Jaime', at: '2026-12-09T18:05:00+01:00' } }),
    item('pena', 'identificado', { provincia: 'Bizkaia' }),
    item('bar', 'identificado', { provincia: 'Madrid' }),
  ],
  updatedAt: '2026-12-09T18:00:00Z',
};

function Desk({ board = false, canMove = true }: { board?: boolean; canMove?: boolean }) {
  const state = useCollections('a1');
  const { reload } = state;
  useEffect(() => {
    void reload();
  }, [reload]);
  return <AgentCollections state={state} board={board} canMove={canMove} />;
}

beforeEach(() => {
  mockList.mockReset().mockResolvedValue([ORGS]);
  mockMove.mockReset().mockImplementation(async (_c: unknown, id: string, to: string) => ({ ...ORGS.items.find((i) => i.id === id)!, stage: to, move: { from: 'x', to, byName: 'Ana', at: 'now', writtenBack: false } }));
});

describe('an agent’s collections', () => {
  it('on a phone shows the stages with their counts and the chosen stage’s items', async () => {
    await render(<Desk />);
    expect(await screen.findByText('Organizadores')).toBeOnTheScreen();
    expect(screen.getByTestId('stage-identificado')).toHaveTextContent('Identificado · 2');
    expect(screen.getByTestId('stage-activo')).toHaveTextContent('Activo · 1');
    expect(screen.getByText('PENA')).toBeOnTheScreen();
    expect(screen.queryByText('CLUB')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('stage-activo')));
    expect(screen.getByText('CLUB')).toBeOnTheScreen();
    expect(screen.getByText('90 jugados')).toBeOnTheScreen();
    expect(screen.getByText('Lo movió Jaime')).toBeOnTheScreen();
  });

  it('on a desktop is a board, a column per stage, narrowed by a filter', async () => {
    await render(<Desk board />);
    await screen.findByText('Organizadores');
    expect(screen.getByTestId('column-identificado')).toHaveTextContent(/PENA/);
    expect(screen.getByTestId('column-activo')).toHaveTextContent(/CLUB/);
    await act(async () => fireEvent.press(screen.getByTestId('filter-provincia-Madrid')));
    expect(screen.queryByText('PENA')).toBeNull();
    expect(screen.getByText('BAR')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByTestId('filter-provincia-Madrid')));
    expect(screen.getByText('PENA')).toBeOnTheScreen();
  });

  it('moves an item from «Mover a…» at once, and «Deshacer» moves it back', async () => {
    await render(<Desk board />);
    await screen.findByText('Organizadores');
    await act(async () => fireEvent.press(screen.getByTestId('collection-item-pena')));
    expect(screen.queryByTestId('move-to-identificado')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('move-to-contactado')));
    expect(mockMove).toHaveBeenCalledWith({}, 'row-pena', 'contactado');
    expect(screen.getByTestId('column-contactado')).toHaveTextContent(/PENA/);
    expect(await screen.findByTestId('collection-moved')).toHaveTextContent(/PENA pasa a Contactado/);
    await act(async () => fireEvent.press(screen.getByTestId('collection-undo')));
    expect(mockMove).toHaveBeenLastCalledWith({}, 'row-pena', 'identificado');
    await waitFor(() => expect(screen.getByTestId('column-identificado')).toHaveTextContent(/PENA/));
    expect(screen.queryByTestId('collection-moved')).toBeNull();
  });

  it('puts an item back and says why when the move didn’t get through', async () => {
    mockMove.mockRejectedValueOnce(new TypeError('Network request failed'));
    await render(<Desk board />);
    await screen.findByText('Organizadores');
    await act(async () => fireEvent.press(screen.getByTestId('collection-item-pena')));
    await act(async () => fireEvent.press(screen.getByTestId('move-to-activo')));
    await waitFor(() => expect(screen.getByTestId('column-identificado')).toHaveTextContent(/PENA/));
    expect(screen.queryByTestId('collection-moved')).toBeNull();
  });

  it('keeps «Deshacer» when the undo didn’t get through', async () => {
    await render(<Desk board />);
    await screen.findByText('Organizadores');
    await act(async () => fireEvent.press(screen.getByTestId('collection-item-pena')));
    await act(async () => fireEvent.press(screen.getByTestId('move-to-activo')));
    await screen.findByTestId('collection-moved');
    mockMove.mockRejectedValueOnce(new TypeError('Network request failed'));
    await act(async () => fireEvent.press(screen.getByTestId('collection-undo')));
    await waitFor(() => expect(screen.getByTestId('column-activo')).toHaveTextContent(/PENA/));
    expect(screen.getByTestId('collection-moved')).toBeOnTheScreen();
  });

  it('lets someone who may only read open nothing to move', async () => {
    await render(<Desk board canMove={false} />);
    await screen.findByText('Organizadores');
    await act(async () => fireEvent.press(screen.getByTestId('collection-item-pena')));
    expect(screen.queryByTestId('collection-move-sheet')).toBeNull();
  });
});
