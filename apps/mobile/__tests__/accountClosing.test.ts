import AsyncStorage from '@react-native-async-storage/async-storage';
import { closeAccount } from '@/lib/accountClosing';
import { cacheWritten, peekCache, setCacheOwner, writeCache } from '@/lib/cache';

const mockDelete = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ deleteMyAccount: () => mockDelete() }));

beforeEach(async () => {
  await AsyncStorage.clear();
  setCacheOwner('u1');
  writeCache('members:o1', ['x']);
  await cacheWritten();
  await AsyncStorage.setItem('ghostaff.draft.u1:o1:chat', 'a medias');
  await AsyncStorage.setItem('ghostaff.draft.u2:o1:chat', 'de otra persona');
});

it('forgets on this device what was theirs, only theirs, and keeps the day', async () => {
  mockDelete.mockResolvedValue('2027-01-22T10:00:00Z');
  expect(await closeAccount('u1')).toBe('2027-01-22T10:00:00Z');
  expect(peekCache('members:o1')).toBeUndefined();
  expect(peekCache('accountClosing')).toBe('2027-01-22T10:00:00Z');
  expect(await AsyncStorage.getItem('ghostaff.draft.u1:o1:chat')).toBeNull();
  expect(await AsyncStorage.getItem('ghostaff.draft.u2:o1:chat')).toBe('de otra persona');
});

it('forgets nothing when it is refused', async () => {
  mockDelete.mockRejectedValue(new Error('no'));
  await expect(closeAccount('u1')).rejects.toThrow('no');
  expect(peekCache('members:o1')).toEqual(['x']);
  expect(await AsyncStorage.getItem('ghostaff.draft.u1:o1:chat')).toBe('a medias');
});
