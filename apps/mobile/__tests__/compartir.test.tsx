import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import Compartir, { shareSummary } from '@/app/(app)/compartir';
import type { IncomingShare } from '@/lib/share/incoming';

// «Enviar a» (share-sheet.md, Android): each space's Dirección, personal first; picking one opens
// its chat with what was shared, switching space when it is another.

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { replace: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: () => true } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/SpaceAvatar', () => ({ SpaceAvatar: () => null }));
const mockList = jest.fn();
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ listShareTargets: (...a: unknown[]) => mockList(...a) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } } }) }));
const mockChoose = jest.fn();
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ organizations: [], active: { id: 'personal' }, choose: mockChoose }) }));
const mockShare = { share: null as IncomingShare | null, sendTo: jest.fn(), clear: jest.fn(), error: null as string | null, errorId: null as number | null };
jest.mock('@/lib/share/incoming', () => ({ ...jest.requireActual('@/lib/share/incoming'), useIncomingShare: () => mockShare }));

const photo = { data: new Blob(['x']), mediaType: 'image/jpeg', name: 'a.jpg' };
const targets = [
  { orgId: 'personal', orgName: 'Personal', kind: 'personal', agentId: 'dir-p', agentName: 'Dirección' },
  { orgId: 'acme', orgName: 'Acme', kind: 'company', agentId: 'dir-a', agentName: 'Dirección' },
];

beforeEach(() => {
  jest.clearAllMocks();
  mockShare.share = { id: 1, text: '', files: [photo], refused: [], to: null };
  mockShare.error = null;
});

it('sends to the space picked, switching to it', async () => {
  mockList.mockResolvedValue(targets);
  await render(<Compartir />);
  await waitFor(() => screen.getByLabelText('Enviar a Dirección, en Acme'));
  expect(screen.getByText('Una foto')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Enviar a Dirección, en Acme'));
  expect(mockShare.sendTo).toHaveBeenCalledWith('dir-a');
  expect(mockChoose).toHaveBeenCalledWith('acme');
  expect(router.dismissTo).toHaveBeenCalledWith('/chat/dir-a');
});

it('opens the only space straight away', async () => {
  mockList.mockResolvedValue([targets[0]]);
  await render(<Compartir />);
  await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith('/chat/dir-p'));
  expect(mockShare.sendTo).toHaveBeenCalledWith('dir-p');
  expect(mockChoose).not.toHaveBeenCalled();
});

it('closing it drops what was shared', async () => {
  mockList.mockResolvedValue(targets);
  await render(<Compartir />);
  await waitFor(() => screen.getByLabelText('Cerrar'));
  await fireEvent.press(screen.getByLabelText('Cerrar'));
  expect(mockShare.clear).toHaveBeenCalled();
  expect(router.dismissTo).not.toHaveBeenCalled();
});

it('names what cannot go when nothing else came', async () => {
  mockShare.share = { id: 2, text: '', files: [], refused: ['dibujo.bmp'], to: null };
  mockList.mockResolvedValue(targets);
  await render(<Compartir />);
  expect(screen.getByText(/No va: dibujo\.bmp/)).toBeTruthy();
});

it('says when what was shared could not be read', async () => {
  mockShare.error = 'No se ha podido leer lo que has compartido. Prueba otra vez.';
  mockList.mockResolvedValue(targets);
  await render(<Compartir />);
  expect(screen.getByText(/No se ha podido leer/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
  expect(mockShare.clear).toHaveBeenCalled();
});

it('says when there is no space to send it to', async () => {
  mockList.mockResolvedValue([]);
  await render(<Compartir />);
  await waitFor(() => screen.getByText('No tienes dónde enviarlo'));
});

it('tries again when the spaces could not be loaded', async () => {
  mockList.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(targets);
  await render(<Compartir />);
  await waitFor(() => screen.getByRole('button', { name: 'Reintentar' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => screen.getByLabelText('Enviar a Dirección, en Acme'));
  expect(mockList).toHaveBeenCalledTimes(2);
});

it('sums up what goes', () => {
  expect(shareSummary({ text: '', files: [photo, photo, { ...photo, mediaType: 'application/pdf' }] })).toBe('2 fotos y un archivo');
  expect(shareSummary({ text: 'https://ghostaff.ai/x', files: [] })).toBe('Un enlace');
  expect(shareSummary({ text: 'hola', files: [] })).toBe('Un texto');
});
