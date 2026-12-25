import { act, renderHook } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MyOrganization } from '@ghostaff/shared';
import { peekCache, setCacheOwner, writeCache } from '@/lib/cache';
import { closeSpace, reopenSpace, useClosingSpaces } from '@/lib/closingSpaces';

// The spaces an owner closed: only theirs to bring back, and what was done is done though its answer was lost.

const mockClose = jest.fn();
const mockReopen = jest.fn();
const mockList = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({ closeOrganization: () => mockClose(), reopenOrganization: () => mockReopen(), myClosingOrganizations: () => mockList() }),
);

const closing = (id: string, role = 'owner') => ({ id, name: id, kind: 'company', logoPath: null, role, closesOn: '2999-01-22T10:00:00Z' });
const space = { id: 'o1', name: 'o1', kind: 'company', logoPath: null, role: 'owner' } as unknown as MyOrganization;
const refused = { message: 'only an owner closes the organisation', code: '42501' };

beforeEach(async () => {
  jest.resetAllMocks();
  await AsyncStorage.clear();
  setCacheOwner(null);
  setCacheOwner('u1');
});

it('offers only those the person owned', async () => {
  mockList.mockResolvedValue([closing('o1'), closing('o2', 'member')]);
  const { result } = await renderHook(() => useClosingSpaces());
  await act(async () => {});
  expect(result.current.mine.map((o) => o.id)).toEqual(['o1']);
});

it('a space just closed is among them with no read at all', async () => {
  writeCache('closingSpaces', [closing('o2')]);
  mockClose.mockResolvedValue('2999-01-22T10:00:00Z');
  await closeSpace(space, 'o1');
  expect(peekCache('closingSpaces')).toEqual([closing('o2'), closing('o1')]);
  expect(mockList).not.toHaveBeenCalled();
});

it('closed once somebody else is signed in, it is not listed among theirs', async () => {
  let done!: (day: string) => void;
  mockClose.mockReturnValue(new Promise<string>((r) => (done = r)));
  const closed = closeSpace(space, 'o1');
  setCacheOwner('u2');
  done('2999-01-22T10:00:00Z');
  await closed;
  expect(peekCache('closingSpaces')).toBeUndefined();
});

it('closed already, asked again, is a yes; refused for real is not', async () => {
  mockClose.mockRejectedValue(refused);
  mockList.mockResolvedValue([closing('o1')]);
  await closeSpace(space, 'o1');
  mockList.mockResolvedValue([]);
  await expect(closeSpace(space, 'o1')).rejects.toBe(refused);
});

it('back already, asked again, is a yes; still closing or unread is the refusal', async () => {
  mockReopen.mockRejectedValue(refused);
  mockList.mockResolvedValue([]);
  await reopenSpace('o1');
  mockList.mockResolvedValue([closing('o1')]);
  await expect(reopenSpace('o1')).rejects.toBe(refused);
  mockList.mockRejectedValue(new Error('sin red'));
  await expect(reopenSpace('o1')).rejects.toBe(refused);
});
