import { act, renderHook } from '@testing-library/react-native';
import { pickToAttach } from '@/lib/attach';
import { ATTACH_FAILED, useMessageActions } from '@/lib/hooks/useMessageActions';

// The clip's picker failing (it didn't open, or the photo couldn't be read) says so in the
// chat, rather than doing nothing: on the iPhone a picker that never opened went unseen.

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('@/lib/haptics', () => ({ tap: jest.fn(), success: jest.fn(), selection: jest.fn() }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@/lib/hooks/useDecisions', () => ({ onInboxChange: () => () => {}, openDecisionsOf: async () => [], answerInWords: async () => {} }));
jest.mock('@/lib/attach', () => ({ pickToAttach: jest.fn(), MAX_FILE_BYTES: 25 * 1024 * 1024 }));

const none = async () => {};
const actions = { edit: none, remove: none, react: none, pin: none, forward: async () => 'x', report: async () => {} };

it('says the file could not be attached when the picker fails, and sends nothing', async () => {
  jest.mocked(pickToAttach).mockRejectedValue(new Error('MissingCurrentViewControllerException'));
  const onError = jest.fn();
  const sendFiles = jest.fn(async () => {});
  const { result } = await renderHook(() =>
    useMessageActions({ messages: [], reactions: [], actions, me: 'ana', canWrite: true, pinned: null, agents: [], send: none, sendFiles, jumpTo: () => {}, onError }),
  );
  await act(async () => result.current.attach!('photos'));
  expect(onError).toHaveBeenCalledWith(ATTACH_FAILED);
  expect(sendFiles).not.toHaveBeenCalled();
});
