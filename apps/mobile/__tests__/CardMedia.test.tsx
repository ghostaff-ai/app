import type { CardMedia } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useVideoPlayer } from 'expo-video';
import { Linking } from 'react-native';
import { CardMediaView } from '@/components/card/CardMedia';
import { newTouch, onMedia } from '@/lib/mediaTouch';

// The videos and pictures of a card, seen where it is answered (docs/plans/ongoing/card-media.md).

const mockLinks = jest.fn(async (..._a: unknown[]): Promise<Record<string, string>> => ({}));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ cardMediaLinks: (...a: unknown[]) => mockLinks(...a) }));
const mockEngine = { url: 'http://engine' };
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => mockEngine }));

const CARD = { kind: 'tray-item', id: 'i1' } as const;
const VIDEO: CardMedia = { kind: 'video', url: 'gs://org-reels/v.mp4' };
const PHOTO: CardMedia = { kind: 'image', url: 'gs://org-reels/1.jpg' };
const REEL: CardMedia = { kind: 'instagram', url: 'https://www.instagram.com/reel/DfqkDKXRWe5/' };

beforeEach(() => jest.clearAllMocks());

describe('CardMediaView', () => {
  it('plays a video when it is tapped, not before', async () => {
    mockLinks.mockResolvedValue({ [VIDEO.url]: 'https://signed/v' });
    await render(<CardMediaView card={CARD} media={[VIDEO]} />);
    const play = await screen.findByTestId('video-play');
    expect(mockLinks).toHaveBeenCalledWith(mockEngine, CARD);
    expect(useVideoPlayer).toHaveBeenCalledWith('https://signed/v');
    const player = jest.mocked(useVideoPlayer).mock.results[0]!.value as { play: jest.Mock };
    expect(player.play).not.toHaveBeenCalled();
    await fireEvent.press(play);
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('video-play')).toBeNull();
    expect(screen.getByTestId('video')).toHaveProp('nativeControls', true);
  });

  it('says why a file can’t be opened, and tries again', async () => {
    mockLinks.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce({ [PHOTO.url]: 'https://signed/1' });
    await render(<CardMediaView card={CARD} media={[PHOTO]} />);
    await act(async () => fireEvent.press(await screen.findByText('Reintentar')));
    expect((await screen.findByLabelText('Imagen')).props.source).toEqual({ uri: 'https://signed/1' });
  });

  it('plays Instagram in its own player, asking the engine nothing, and opens its links outside', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<CardMediaView card={CARD} media={[REEL]} />);
    await act(async () => fireEvent(screen.getByTestId('instagram'), 'layout', { nativeEvent: { layout: { width: 340 } } }));
    const web = screen.getByTestId('webview');
    expect(web.props.source).toEqual({ uri: 'https://www.instagram.com/reel/DfqkDKXRWe5/embed/' });
    expect(mockLinks).not.toHaveBeenCalled();
    const go = web.props.onShouldStartLoadWithRequest as (r: object) => boolean;
    expect(go({ url: web.props.source.uri, isTopFrame: true })).toBe(true);
    expect(go({ url: 'https://www.instagram.com/alguien/', isTopFrame: true })).toBe(false);
    expect(open).toHaveBeenCalledWith('https://www.instagram.com/alguien/');
  });

  it('keeps a finger on it from answering the card', async () => {
    await render(<CardMediaView card={CARD} media={[REEL]} />);
    newTouch();
    expect(onMedia()).toBe(false);
    expect(screen.getByTestId('card-media').props.onStartShouldSetResponderCapture()).toBe(false);
    expect(onMedia()).toBe(true);
    newTouch();
    expect(onMedia()).toBe(false);
  });
});
