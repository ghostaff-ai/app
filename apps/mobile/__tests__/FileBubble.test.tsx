import { render, screen } from '@testing-library/react-native';
import { FileBubble } from '@/components/chat/FileBubble';

// A photo being sent shows at once, drawn from the phone, never asked of the bucket (AGENTS.md, «It feels instant»).

const mockUrl = jest.fn(async (_c: unknown, path: string) => `https://files.test/${path}`);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => ({ fileUrl: (c: unknown, p: string) => mockUrl(c, p) }));

const photo = (path: string) => ({ type: 'document' as const, path, mediaType: 'image/jpeg', name: 'factura.jpg', size: 1, width: 4, height: 3 });

beforeEach(() => mockUrl.mockClear());

it('draws a photo being sent from where it is on the phone', async () => {
  await render(<FileBubble part={photo('file:///factura.jpg')} mine />);
  expect(screen.getByTestId('file-photo').props.source).toEqual({ uri: 'file:///factura.jpg' });
  expect(mockUrl).not.toHaveBeenCalled();
});

it('asks the bucket for a stored one', async () => {
  await render(<FileBubble part={photo('o/t/m/factura.jpg')} mine />);
  expect(mockUrl).toHaveBeenCalledWith({}, 'o/t/m/factura.jpg');
});
