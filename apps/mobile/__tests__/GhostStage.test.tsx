import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as React from 'react';
import * as ReactNative from 'react-native';
import * as JsxRuntime from 'react/jsx-runtime';
import { GHOSTS } from '@/lib/team';
import type { LiveGhostProps } from '@/components/ghost/LiveGhost';

// The web's stage (components/ghost/GhostStage.tsx): the ghost's picture until the live one is drawn. Jest resolves
// the phone's twin by default, so the web file is loaded by its full name.

let mockLive: ((p: LiveGhostProps) => React.ReactNode) | null = null;
let mockDownloads = 0;
let last: LiveGhostProps | null = null;
jest.mock('@/components/ghost/downloadLiveGhost', () => ({
  downloadLiveGhost: async () => {
    mockDownloads++;
    if (!mockLive) throw new Error('Loading module LiveGhost-abc.js failed');
    return mockLive;
  },
}));

type Look = (entries: { isIntersecting: boolean; boundingClientRect: { width: number } }[]) => void;
let look: Look | null = null;

const props = (over: Partial<LiveGhostProps> = {}): LiveGhostProps => ({
  spin: { current: { yaw: 0, velocity: 0, dragging: false, hopAt: null } },
  ghost: 'finanzas',
  appearance: null,
  name: null,
  active: true,
  zoom: 1,
  halo: false,
  ...over,
});
/** A page just opened: nothing downloaded yet (React itself stays the one this file draws with). */
const stage = () => (jest.requireActual('../components/ghost/GhostStage.tsx') as typeof import('@/components/ghost/GhostStage')).GhostStage;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
const error = jest.spyOn(console, 'error').mockImplementation(() => {});
beforeEach(() => {
  jest.resetModules();
  jest.doMock('react', () => React);
  jest.doMock('react/jsx-runtime', () => JsxRuntime);
  jest.doMock('react-native', () => ReactNative);
  warn.mockClear();
  mockDownloads = 0;
  last = null;
  look = null;
  mockLive = (p) => {
    last = p;
    return <ReactNative.Text>live</ReactNative.Text>;
  };
  delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
});
afterAll(() => {
  warn.mockRestore();
  error.mockRestore();
});

it('shows the picture until the live ghost is drawn, and again if it is drawn no more', async () => {
  const GhostStage = stage();
  await render(<GhostStage {...props()} />);
  expect(screen.getByTestId('ghost-still').props.source).toEqual(GHOSTS.finanzas.picture);
  await settle();
  expect(screen.getByText('live')).toBeTruthy();
  expect(screen.getByTestId('ghost-live').props.className).toContain('opacity-0');
  await act(async () => last!.onDrawn!(true));
  expect(screen.getByTestId('ghost-live').props.className).toContain('opacity-100');
  await act(async () => last!.onDrawn!(false));
  expect(screen.getByTestId('ghost-live').props.className).toContain('opacity-0');
});

it("a dressed ghost stands as its picture: the bare base at the live one's size, what it wears on it", async () => {
  const hat = { part: 'top-hat', slot: 'head', name: 'Chistera', model: 'top-hat-c91329e780ca.glb', bytes: 1, picture: { file: 'top-hat-c51c540b4696.png', box: [55, -63, 130, 93] } };
  jest.doMock('@/lib/hooks/useGhostParts', () => ({ useGhostPartsKnown: () => [hat] }));
  const GhostStage = stage();
  await render(<GhostStage {...props({ appearance: { parts: { head: 'top-hat' } } })} />);
  await act(async () => fireEvent(screen.getByTestId('ghost-stage'), 'layout', { nativeEvent: { layout: { width: 300, height: 400 } } }));
  const still = screen.getByTestId('ghost-still');
  // The base fills the live ghost's share of the stage; the hat reaches above it.
  const size = 400 * (jest.requireActual('../components/ghost/camera') as typeof import('@/components/ghost/camera')).GHOST_SHARE;
  expect(still.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ width: size, height: size, overflow: 'visible' })]));
  const top = screen.getByTestId('face-part-top-hat-c51c540b4696.png');
  expect(top.props.source.uri).toMatch(/\/ghost-parts\/top-hat-c51c540b4696\.png$/);
  expect(top.props.style.top).toBeLessThan(0);
  await settle();
});

it('keeps the picture and says so when the code does not come, and tries again the next time', async () => {
  const working = mockLive;
  mockLive = null;
  const onMissing = jest.fn();
  const GhostStage = stage();
  const { unmount } = await render(<GhostStage {...props({ onMissing })} />);
  await settle();
  expect(onMissing).toHaveBeenCalledWith(expect.stringContaining('Recarga la página'));
  expect(warn).toHaveBeenCalled();
  expect(screen.getByTestId('ghost-still')).toBeTruthy();
  expect(screen.queryByTestId('ghost-live')).toBeNull();
  await unmount();
  mockLive = working;
  await render(<GhostStage {...props()} />);
  await settle();
  expect(screen.getByText('live')).toBeTruthy();
});

it('keeps the picture when the browser cannot draw in 3D', async () => {
  mockLive = () => {
    throw new Error('Error creating WebGL context.');
  };
  const onMissing = jest.fn();
  const GhostStage = stage();
  await render(<GhostStage {...props({ onMissing })} />);
  await settle();
  expect(onMissing).toHaveBeenCalledWith(expect.stringContaining('No se ha podido dibujar'));
  expect(screen.getByTestId('ghost-still')).toBeTruthy();
});

it('downloads nothing for a ghost nobody sees: a screen under another, a folded desk', async () => {
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = class {
    constructor(cb: Look) {
      look = cb;
    }
    observe() {}
    disconnect() {}
  };
  const GhostStage = stage();
  const { rerender } = await render(<GhostStage {...props({ active: false })} />);
  await act(async () => look!([{ isIntersecting: true, boundingClientRect: { width: 0 } }]));
  await rerender(<GhostStage {...props()} />);
  await settle();
  expect(mockDownloads).toBe(0);
  await rerender(<GhostStage {...props({ active: false })} />);
  await act(async () => look!([{ isIntersecting: true, boundingClientRect: { width: 400 } }]));
  await settle();
  expect(mockDownloads).toBe(0);
  await rerender(<GhostStage {...props()} />);
  await settle();
  expect(mockDownloads).toBe(1);
  expect(screen.getByText('live')).toBeTruthy();
});
