import type { KeyAskPart, OrgSecret } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { KeyAskCard } from '@/components/chat/KeyAskCard';
import { keyErrorMessage } from '@/lib/keys';
import { EngineError } from '@ghostaff/shared/services';

// A key an agent lacked, under its report (secrets-from-the-app.md, slice 3): it reads Claves live.

let mockKeys: OrgSecret[] = [];
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1' } }) }));
jest.mock('@/lib/hooks/useOrgSecrets', () => ({ useOrgSecrets: () => ({ items: mockKeys, loaded: true, error: null, reload: jest.fn() }) }));

const ask: KeyAskPart = { type: 'key_ask', name: 'meta-token', label: 'Meta token' };
const row = (o: Partial<OrgSecret>) =>
  ({ id: 'k', orgId: 'o1', name: 'meta-token', label: 'Token de Meta', maker: null, storedByName: null, storedAt: null, lastUsedAt: null, status: 'ok', pendingByName: null, pendingAt: null, ...o }) as OrgSecret;

beforeEach(() => {
  mockKeys = [];
  (router.push as jest.Mock).mockClear();
});

it('opens the secure field with the key’s name when nobody stored it', async () => {
  await render(<KeyAskCard ask={ask} />);
  expect(screen.getByText('Falta la clave Meta token')).toBeOnTheScreen();
  fireEvent.press(screen.getByRole('button', { name: 'Guardar la clave' }));
  expect(router.push).toHaveBeenCalledWith('/empresa/conexiones/clave?name=meta-token');
});

it('says the next run gets it once stored, with no button', async () => {
  mockKeys = [row({ storedAt: 'x', storedByName: 'Ana' })];
  await render(<KeyAskCard ask={ask} />);
  expect(screen.getByText('Falta la clave Token de Meta')).toBeOnTheScreen();
  expect(screen.getByText('Guardada. La tendrá en su próxima ejecución.')).toBeOnTheScreen();
  expect(screen.queryByRole('button')).toBeNull();
});

it('does not promise a key of a service agents cannot use yet', async () => {
  mockKeys = [row({ name: 'banco', label: 'Banco', storedAt: 'x', storedByName: 'Ana' })];
  await render(<KeyAskCard ask={{ type: 'key_ask', name: 'banco', label: 'Banco' }} />);
  expect(screen.getByText('Guardada, pero tus agentes aún no pueden usarla.')).toBeOnTheScreen();
});

it('says a member’s value waits for an owner', async () => {
  mockKeys = [row({ pendingAt: 'x', pendingByName: 'Bea' })];
  await render(<KeyAskCard ask={ask} />);
  expect(screen.getByText('Bea la ha guardado; espera a que la apruebe quien es propietario.')).toBeOnTheScreen();
});

it('asks to store it again when a run found it empty', async () => {
  mockKeys = [row({ storedAt: 'x', storedByName: 'Ana', status: 'missing' })];
  await render(<KeyAskCard ask={ask} />);
  expect(screen.getByRole('button', { name: 'Volver a guardarla' })).toBeOnTheScreen();
});

it('says in plain words that the maker turned a key down', () => {
  expect(keyErrorMessage(new EngineError('key_refused', 422, 'Meta turned the key down'))).toMatch(/no es válida/);
});
