import { act, render } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { readyPhoto } from '@/lib/attach';
import { IncomingShareProvider, readyShared, refusedLine, useIncomingShare, useOpenShare } from '@/lib/share/incoming';
import { shareIntent } from '@/modules/share-intent';

// «Compartir» → Ghostaff on Android (share-sheet.md, Android): what arrives is turned into files a
// chat sends, and «Enviar a» opens once per share, only past the way in.

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/attach', () => ({
  readyPhoto: jest.fn(async (uri: string, n: number) => ({ data: new Blob(['jpg']), mediaType: 'image/jpeg', name: `foto-${n}.jpg`, uri: `${uri}.jpg`, width: 2, height: 1 })),
}));
let mockListener: (() => void) | null = null;
jest.mock('@/modules/share-intent', () => ({
  shareIntent: {
    take: jest.fn(),
    addListener: jest.fn((_e: string, l: () => void) => {
      mockListener = l;
      return { remove: () => (mockListener = null) };
    }),
  },
}));
const take = jest.mocked(shareIntent!.take);

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn(async () => ({ blob: async () => new Blob(['%PDF']) })) as unknown as typeof fetch;
});

const file = (name: string, mediaType: string, size = 10) => ({ uri: `file:///cache/shared/${name}`, mediaType, name, size });

describe('readyShared', () => {
  it('shrinks photos, keeps documents as they are, and names what a chat does not take', async () => {
    const ready = await readyShared({
      text: '  mira  ',
      files: [file('captura.png', 'image/png'), file('factura.pdf', 'application/pdf'), file('dibujo.bmp', 'image/bmp'), file('peli.mp4', 'video/mp4', 30 * 1024 * 1024)],
    });
    expect(ready.text).toBe('mira');
    expect(readyPhoto).toHaveBeenCalledWith('file:///cache/shared/captura.png', 0);
    expect(ready.files.map((f) => [f.name, f.mediaType])).toEqual([
      ['foto-0.jpg', 'image/jpeg'],
      ['factura.pdf', 'application/pdf'],
    ]);
    expect(ready.files[1]!.data.size).toBe(4);
    expect(ready.refused).toEqual(['dibujo.bmp', 'peli.mp4']);
  });

  it('says what cannot go and why', () => {
    expect(refusedLine(['a.bmp', 'b.exe'])).toBe('No va: a.bmp, b.exe. Solo fotos, vídeos, PDF y documentos de hasta 25 MB.');
  });
});

describe('IncomingShareProvider and useOpenShare', () => {
  let seen: ReturnType<typeof useIncomingShare> | null = null;
  function Probe({ ready }: { ready: boolean }) {
    useOpenShare(ready);
    seen = useIncomingShare();
    return null;
  }
  const wrap = (children: ReactNode) => <IncomingShareProvider>{children}</IncomingShareProvider>;

  it('opens «Enviar a» for what opened the app, once the person is in, and once only', async () => {
    take.mockResolvedValueOnce({ text: 'hola', files: [] }).mockResolvedValue(null);
    const view = await render(wrap(<Probe ready={false} />));
    await act(async () => {});
    expect(seen!.share).toMatchObject({ text: 'hola', files: [], to: null });
    expect(router.push).not.toHaveBeenCalled();

    await view.rerender(wrap(<Probe ready />));
    expect(router.push).toHaveBeenCalledWith('/compartir');
    await view.rerender(wrap(<Probe ready />));
    expect(router.push).toHaveBeenCalledTimes(1);

    // Picked: the chat has it, and «Enviar a» doesn't open again.
    await act(async () => seen!.sendTo('agent-1'));
    expect(seen!.share?.to).toBe('agent-1');
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('opens it again for a new share that arrives while the app is open', async () => {
    take.mockResolvedValueOnce(null);
    await render(wrap(<Probe ready />));
    await act(async () => {});
    expect(router.push).not.toHaveBeenCalled();

    take.mockResolvedValueOnce({ text: '', files: [file('a.pdf', 'application/pdf')] });
    await act(async () => mockListener!());
    expect(seen!.share?.files.map((f) => f.name)).toEqual(['a.pdf']);
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('says so when what was shared could not be read', async () => {
    take.mockRejectedValueOnce(new Error('no permission'));
    await render(wrap(<Probe ready />));
    await act(async () => {});
    expect(seen!.error).toMatch(/No se ha podido leer/);
    expect(router.push).toHaveBeenCalledWith('/compartir');
  });
});
