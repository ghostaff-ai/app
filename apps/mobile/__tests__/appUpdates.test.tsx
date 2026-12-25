// The latest version, by force: when the app starts again on what came over the air, when it must not, and the page
// over a build that no longer gets updates.
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AppState, Linking, Text } from 'react-native';

const mockUpdates = { runtimeVersion: 'abc12345', isEnabled: true, checkForUpdateAsync: jest.fn(), fetchUpdateAsync: jest.fn(), reloadAsync: jest.fn() };
jest.mock('expo-updates', () => mockUpdates);
const mockNewer = jest.fn();
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ newerAppBuild: (...a: unknown[]) => mockNewer(...a) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
const mockPlayer = { playing: jest.fn(() => false) };
jest.mock('@/lib/player', () => ({ player: mockPlayer }));

type Lib = typeof import('@/lib/appUpdates');
let lib: Lib;
let toState: (s: string) => void;
let stop = () => {};
const start = async (onOld: (l: string | null) => void = () => {}) => {
  jest.isolateModules(() => {
    lib = require('@/lib/appUpdates');
  });
  stop = lib.followUpdates(onOld, true);
  await jest.advanceTimersByTimeAsync(0);
};
const awayFor = async (ms: number, onBack: () => void = () => {}) => {
  toState('background');
  await jest.advanceTimersByTimeAsync(ms);
  toState('active');
  onBack();
  await jest.advanceTimersByTimeAsync(1_000);
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockUpdates.checkForUpdateAsync.mockResolvedValue({ isAvailable: true });
  mockUpdates.fetchUpdateAsync.mockResolvedValue({});
  mockUpdates.reloadAsync.mockResolvedValue(undefined);
  mockNewer.mockResolvedValue(null);
  mockPlayer.playing.mockReturnValue(false);
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  jest.spyOn(Linking, 'addEventListener').mockReturnValue({ remove: () => {} } as never);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: (s: string) => void) => {
    toState = l;
    return { remove: () => {} };
  }) as never);
});
afterEach(() => {
  stop();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('a version that came over the air', () => {
  it('starts the app again when it has just been opened', async () => {
    await start();
    expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1);
  });

  it('once touched, waits until the person has been away five minutes', async () => {
    let bring!: () => void;
    mockUpdates.fetchUpdateAsync.mockReturnValue(new Promise<void>((r) => (bring = r)));
    await start();
    lib.appTouched();
    bring();
    await jest.advanceTimersByTimeAsync(0);
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
    await awayFor(60_000);
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
    await awayFor(5 * 60_000);
    expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1);
  });

  it('never while a note is recorded, an audio plays, or a push brought the person', async () => {
    mockPlayer.playing.mockReturnValue(true);
    await start();
    mockPlayer.playing.mockReturnValue(false);
    const release = lib.holdUpdates();
    await awayFor(5 * 60_000);
    release();
    await awayFor(5 * 60_000, () => lib.cameForSomething());
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
    await awayFor(5 * 60_000);
    expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1);
  });

  it('does nothing when there is none, or it cannot be asked', async () => {
    mockUpdates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: false }).mockRejectedValueOnce(new Error('offline'));
    await start();
    await awayFor(5 * 60_000);
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
  });
});

describe('a build that gets no more updates', () => {
  it('hears where the newest is, and a failed question keeps nobody out', async () => {
    const onOld = jest.fn();
    mockNewer.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('https://expo.dev/b.apk');
    await start(onOld);
    expect(onOld).not.toHaveBeenCalled();
    await awayFor(60_000);
    expect(mockNewer).toHaveBeenLastCalledWith({}, expect.stringMatching(/ios|android/), 'abc12345');
    expect(onOld).toHaveBeenCalledWith('https://expo.dev/b.apk');
  });
});

it('the page covers the screens and opens the download', async () => {
  jest.useRealTimers();
  const appUpdates = require('@/lib/appUpdates') as Lib;
  let say!: (l: string | null) => void;
  jest.spyOn(appUpdates, 'followUpdates').mockImplementation((onOld) => {
    say = onOld;
    return () => {};
  });
  const open = jest.spyOn(Linking, 'openURL').mockRejectedValueOnce(new Error('no browser'));
  const { UpdateGate } = require('@/components/UpdateGate') as typeof import('@/components/UpdateGate');
  const view = await render(<UpdateGate><Text>Chat</Text></UpdateGate>);
  expect(view.queryByTestId('old-build')).toBeNull();
  await act(async () => say('https://expo.dev/b.apk'));
  expect(view.getByText('Hay una versión nueva')).toBeTruthy();
  await fireEvent.press(view.getByText('Instalar'));
  expect(open).toHaveBeenCalledWith('https://expo.dev/b.apk');
  await waitFor(() => expect(view.getByText(/No hemos podido abrir/)).toBeTruthy());
});
