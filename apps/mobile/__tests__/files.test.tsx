import { Platform } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Composer } from '@/components/chat/Composer';
import { FileBubble } from '@/components/chat/FileBubble';
import { extensionOf, sizeLabel } from '@/lib/attach';

// Files in the chat (chat-like-whatsapp.md, phase 3).

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: { JPEG: 'jpeg' } }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ fileUrl: jest.fn(async () => 'https://storage.test/x') }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-audio', () => ({
  useAudioRecorder: () => ({}),
  requestRecordingPermissionsAsync: jest.fn(),
  setAudioModeAsync: jest.fn(),
  IOSOutputFormat: { MPEG4AAC: 'aac ' },
  AudioQuality: { MEDIUM: 64 },
}));
// React Native's jest Modal unmounts as soon as it is hidden. The real one on iOS stays
// until its closing animation ends, then calls onDismiss: this one keeps it mounted so a
// test can say when that happens.
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const Modal = ({ visible, children, ...props }: { visible?: boolean; children?: import('react').ReactNode }) => createElement('Modal', props, visible === false ? null : children);
  return { __esModule: true, default: Modal };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

describe('a file in the chat', () => {
  it('names its size and kind as a person reads them', () => {
    expect(sizeLabel(2400)).toBe('2 kB');
    expect(sizeLabel(3_250_000)).toBe('3,1 MB');
    expect(extensionOf('presupuesto feria.pdf')).toBe('PDF');
    expect(extensionOf('sin-extension')).toBe('ARCHIVO');
  });

  it('draws a document as a card that opens it', async () => {
    await render(<FileBubble part={{ type: 'document', path: 'o/t/m/presupuesto.pdf', mediaType: 'application/pdf', name: 'presupuesto.pdf', size: 240_000 }} mine={false} />);
    expect(screen.getByText('presupuesto.pdf')).toBeTruthy();
    expect(screen.getByText('PDF · 234 kB')).toBeTruthy();
    expect(screen.getByLabelText('Abrir presupuesto.pdf, 234 kB')).toBeTruthy();
  });

  it('draws a photo that opens full screen', async () => {
    await render(<FileBubble part={{ type: 'document', path: 'o/t/m/foto.jpg', mediaType: 'image/jpeg', name: 'foto.jpg', size: 90_000, width: 2048, height: 1536 }} mine />);
    expect(screen.getByLabelText('Foto foto.jpg, ver en grande')).toBeTruthy();
  });

  it('opens its message’s menu when held, a photo or a document: it takes the touch from the bubble', async () => {
    const onHold = jest.fn();
    await render(<FileBubble part={{ type: 'document', path: 'o/t/m/foto.jpg', mediaType: 'image/jpeg', name: 'foto.jpg', size: 90_000 }} mine={false} onHold={onHold} />);
    await fireEvent(screen.getByLabelText('Foto foto.jpg, ver en grande'), 'longPress');
    await render(<FileBubble part={{ type: 'document', path: 'o/t/m/presupuesto.pdf', mediaType: 'application/pdf', name: 'presupuesto.pdf', size: 240_000 }} mine={false} onHold={onHold} />);
    await fireEvent(screen.getByLabelText('Abrir presupuesto.pdf, 234 kB'), 'longPress');
    expect(onHold).toHaveBeenCalledTimes(2);
  });

  describe('the clip offers a document, photos or the camera', () => {
    const original = Platform.OS;
    afterEach(() => {
      Platform.OS = original;
    });

    /** The clip's sheet closing for good: iOS calls the Modal's onDismiss once its animation ends. */
    const sheetDismissed = () => fireEvent(screen.getByTestId('attach-modal', { includeHiddenElements: true }), 'dismiss');

    it('on the iPhone, opens the picker only once the sheet has closed', async () => {
      // iOS presents the picker over the topmost screen; while the sheet is still
      // closing that is the sheet, which takes the picker away with it: nothing opens.
      Platform.OS = 'ios';
      const onAttach = jest.fn();
      await render(<Composer placeholder="Mensaje" names={[]} onSend={jest.fn()} onAttach={onAttach} />);
      for (const [label, kind] of [['Fotos', 'photos'], ['Documento', 'document'], ['Cámara', 'camera']] as const) {
        onAttach.mockClear();
        await fireEvent.press(screen.getByLabelText('Adjuntar'));
        await fireEvent.press(screen.getByLabelText(label));
        expect(onAttach).not.toHaveBeenCalled();
        await sheetDismissed();
        expect(onAttach).toHaveBeenCalledTimes(1);
        expect(onAttach).toHaveBeenCalledWith(kind);
      }
    });

    it('on the iPhone, closing the sheet without a choice opens nothing', async () => {
      Platform.OS = 'ios';
      const onAttach = jest.fn();
      await render(<Composer placeholder="Mensaje" names={[]} onSend={jest.fn()} onAttach={onAttach} />);
      await fireEvent.press(screen.getByLabelText('Adjuntar'));
      await fireEvent.press(screen.getByLabelText('Cerrar'));
      await sheetDismissed();
      expect(onAttach).not.toHaveBeenCalled();
    });

    it('on Android, opens the picker at once (its Modal has no onDismiss)', async () => {
      Platform.OS = 'android';
      const onAttach = jest.fn();
      await render(<Composer placeholder="Mensaje" names={[]} onSend={jest.fn()} onAttach={onAttach} />);
      await fireEvent.press(screen.getByLabelText('Adjuntar'));
      await fireEvent.press(screen.getByLabelText('Cámara'));
      expect(onAttach).toHaveBeenLastCalledWith('camera');
      await fireEvent.press(screen.getByLabelText('Adjuntar'));
      await fireEvent.press(screen.getByLabelText('Documento'));
      expect(onAttach).toHaveBeenLastCalledWith('document');
      await fireEvent.press(screen.getByLabelText('Adjuntar'));
      await fireEvent.press(screen.getByLabelText('Fotos'));
      expect(onAttach).toHaveBeenLastCalledWith('photos');
      expect(onAttach).toHaveBeenCalledTimes(3);
    });
  });
});
