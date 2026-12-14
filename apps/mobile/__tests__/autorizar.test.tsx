import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import Authorize from '@/app/autorizar';

// A person's own tool asking to use Ghostaff as them (use-from-your-own-tools.md): sign in first if
// needed, then one question, answered through AuthContext and sent back to the tool.

let mockSession: object | null;
let mockId: string | undefined;
const mockRequest = jest.fn();
const mockAnswer = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/auth/SignIn', () => {
  const { Text } = require('react-native');
  return { SignIn: () => <Text>Entra o crea tu cuenta</Text> };
});
jest.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({ session: mockSession, outsideRequest: mockRequest, answerOutsideRequest: mockAnswer }),
}));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ authorization_id: mockId }) }));

const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

beforeEach(() => {
  mockSession = { user: { id: 'ana' } };
  mockId = 'auth-1';
  mockRequest.mockReset().mockResolvedValue({ kind: 'ask', client: 'Claude Code' });
  mockAnswer.mockReset().mockResolvedValue('http://localhost:5000/callback?code=c');
  open.mockClear();
});

describe('allowing a tool to use Ghostaff', () => {
  it('asks to sign in first, without losing the request', async () => {
    mockSession = null;
    await render(<Authorize />);
    expect(screen.getByText('Entra o crea tu cuenta')).toBeOnTheScreen();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('says who asks and what it may do, and sends the answer back to the tool', async () => {
    await render(<Authorize />);
    expect(await screen.findByText('Claude Code quiere usar Ghostaff como tú')).toBeOnTheScreen();
    expect(screen.getByText('• No podrá cambiar ni enviar nada.')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Permitir'));
    await screen.findByText('Permitir');
    expect(mockRequest).toHaveBeenCalledWith('auth-1');
    expect(mockAnswer).toHaveBeenCalledWith('auth-1', true);
    expect(open).toHaveBeenCalledWith('http://localhost:5000/callback?code=c');
  });

  it('refusing tells the tool so', async () => {
    await render(<Authorize />);
    fireEvent.press(await screen.findByText('No permitir'));
    await screen.findByText('No permitir');
    expect(mockAnswer).toHaveBeenCalledWith('auth-1', false);
  });

  it('goes straight back when the tool was already allowed', async () => {
    mockRequest.mockResolvedValue({ kind: 'done', redirectUrl: 'http://localhost:5000/callback?code=d' });
    await render(<Authorize />);
    expect(await screen.findByText('Ya está')).toBeOnTheScreen();
    expect(open).toHaveBeenCalledWith('http://localhost:5000/callback?code=d');
  });

  it('says so when the request is gone', async () => {
    mockRequest.mockRejectedValue(new Error('expired'));
    await render(<Authorize />);
    expect(await screen.findByText('No se puede conectar')).toBeOnTheScreen();
  });

  it('without a request, says where to open it from', async () => {
    mockId = undefined;
    await render(<Authorize />);
    expect(screen.getByText('Falta la petición')).toBeOnTheScreen();
  });
});
