import AsyncStorage from '@react-native-async-storage/async-storage';
import { closeAccount, reopenAccount } from '@/lib/accountClosing';
import { cacheWritten, peekCache, setCacheOwner, writeCache } from '@/lib/cache';

const mockDelete = jest.fn();
const mockKeep = jest.fn();
const mockDay = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ deleteMyAccount: () => mockDelete(), keepMyAccount: () => mockKeep(), myAccountClosing: () => mockDay() }));

beforeEach(async () => {
  mockDay.mockResolvedValue(null);
  await AsyncStorage.clear();
  setCacheOwner('u1');
  writeCache('members:o1', ['x']);
  await cacheWritten();
  await AsyncStorage.setItem('ghostaff.draft.u1:o1:chat', 'a medias');
  await AsyncStorage.setItem('ghostaff.draft.u2:o1:chat', 'de otra persona');
  await AsyncStorage.setItem('ghostaff.wallpaper.u1:all', JSON.stringify({ drawing: 'ondas', colour: 'azul' }));
});

it('forgets on this device what was theirs, only theirs, and keeps the day', async () => {
  mockDelete.mockResolvedValue('2027-01-22T10:00:00Z');
  expect(await closeAccount('u1')).toBe('2027-01-22T10:00:00Z');
  expect(peekCache('members:o1')).toBeUndefined();
  expect(peekCache('accountClosing')).toBe('2027-01-22T10:00:00Z');
  expect(await AsyncStorage.getItem('ghostaff.draft.u1:o1:chat')).toBeNull();
  expect(await AsyncStorage.getItem('ghostaff.wallpaper.u1:all')).toBeNull();
  expect(await AsyncStorage.getItem('ghostaff.draft.u2:o1:chat')).toBe('de otra persona');
});

it('forgets nothing when it is refused', async () => {
  mockDelete.mockRejectedValue(new Error('no'));
  await expect(closeAccount('u1')).rejects.toThrow('no');
  expect(peekCache('members:o1')).toEqual(['x']);
  expect(await AsyncStorage.getItem('ghostaff.draft.u1:o1:chat')).toBe('a medias');
});

// The database did it and its answer was lost on the way: asked again, it refuses.
describe('asked again for what is already done', () => {
  const refused = { message: 'no account to close', code: '55000' };

  it('an account already closing is a yes, and is forgotten on this device', async () => {
    mockDelete.mockRejectedValue(refused);
    mockDay.mockResolvedValue('2027-01-22T10:00:00Z');
    expect(await closeAccount('u1')).toBe('2027-01-22T10:00:00Z');
    expect(peekCache('members:o1')).toBeUndefined();
  });

  it('an account already back is a yes', async () => {
    mockKeep.mockRejectedValue(refused);
    expect(await reopenAccount()).toEqual([]);
  });

  it('still closing, or not known, is the refusal', async () => {
    mockKeep.mockRejectedValue(refused);
    mockDay.mockResolvedValue('2027-01-22T10:00:00Z');
    await expect(reopenAccount()).rejects.toBe(refused);
    mockDay.mockRejectedValue(new Error('sin red'));
    await expect(reopenAccount()).rejects.toBe(refused);
    mockDelete.mockRejectedValue(refused);
    await expect(closeAccount('u1')).rejects.toBe(refused);
  });
});
