// Reading a chat takes its push off the person's other phones: the database says whether one may be there, and only
// then is the engine asked to send now.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { markChatRead } from '@/lib/push/markRead';

const mockMark = jest.fn(async (..._a: unknown[]) => false);
const mockSend = jest.fn(async (..._a: unknown[]) => {});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
  markThreadRead: (...a: unknown[]) => mockMark(...a),
  sendPushes: (...a: unknown[]) => mockSend(...a),
}));

const engine = { url: 'https://engine', token: async () => 't' } as never;

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

it('says which phone it was read on, and asks the engine only when another may show its push', async () => {
  await AsyncStorage.setItem('ghostaff.pushToken', 'tok-1');
  await markChatRead(engine, 't1');
  expect(mockMark).toHaveBeenCalledWith({}, 't1', 'tok-1');
  expect(mockSend).not.toHaveBeenCalled();

  mockMark.mockResolvedValueOnce(true);
  await markChatRead(engine, 't1');
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend).toHaveBeenCalledWith(engine);
});

it('never throws: the next visit marks it again', async () => {
  mockMark.mockRejectedValueOnce(new Error('offline'));
  await expect(markChatRead(engine, 't1')).resolves.toBeUndefined();
  mockMark.mockResolvedValueOnce(true);
  mockSend.mockRejectedValueOnce(new Error('offline'));
  await expect(markChatRead(engine, 't1')).resolves.toBeUndefined();
});
