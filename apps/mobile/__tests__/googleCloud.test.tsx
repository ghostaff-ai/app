import type { GoogleResource } from '@ghostaff/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import GoogleCloudPage from '@/components/connections/GoogleCloudPage';

// Conexiones › Google Cloud (customer-cloud-access.md, decision 8): what each agent needs, what Google said, and the command that grants it.

const mockGet = jest.fn();
const mockCheck = jest.fn();
const mockProject = jest.fn();
const mockAdd = jest.fn();
const mockAccount = jest.fn();
let mockActive: { id: string; name: string; role: string };
let mockAgents: unknown[] = [];
const mockEngine = { url: 'https://engine.test' };

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: mockActive, organizations: [] }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: mockAgents, loading: false, error: null }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => mockEngine }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getGoogleCloud: () => mockGet(),
    checkGoogleCloud: () => mockCheck(),
    setGoogleProject: (_c: unknown, _o: string, p: string) => mockProject(p),
    addGoogleResource: (_c: unknown, _o: string, r: unknown) => mockAdd(r),
    getCloudAccount: (_e: unknown, _o: string, agentId?: string) => mockAccount(agentId),
  }),
);

const row = (over: Partial<GoogleResource>): GoogleResource => ({ id: 'r1', agentId: 'seo', resource: 'ordago-prod.bi', needs: 'read', why: 'Las visitas', byAgent: true, access: null, checkedAt: null, ...over });
let n = 0;

beforeEach(() => {
  for (const m of [mockGet, mockCheck, mockProject, mockAdd, mockAccount]) m.mockReset().mockResolvedValue(undefined);
  mockAccount.mockImplementation(async (agentId?: string) => ({ email: agentId ? 'agt-1@t.iam' : 'org-1@t.iam' }));
  // One space per test: what one kept is not the other's.
  mockActive = { id: `o${++n}`, name: 'Órdago', role: 'owner' };
  mockAgents = [
    { id: 'seo', name: 'SEO', googleAccess: 'shared' },
    { id: 'fin', name: 'Finanzas', googleAccess: 'own' },
    { id: 'cor', name: 'Correo', googleAccess: 'off' },
  ];
});

it('says what each agent needs and what Google said, and gives the command for the account that agent works as', async () => {
  mockGet.mockResolvedValue({ project: null, resources: [row({ access: 'none' }), row({ id: 'r2', agentId: 'fin', resource: 'gs://nominas', needs: 'write', access: 'read' }), row({ id: 'r3', agentId: 'cor', resource: 'ordago-prod.x', access: 'read' })] });
  await render(<GoogleCloudPage />);
  expect(await screen.findByText('Sin acceso · lo necesita para leer')).toBeOnTheScreen();
  expect(screen.getAllByText('Las visitas')).toHaveLength(3);
  expect(screen.getByText(/^Puede leer, le falta escribir/)).toBeOnTheScreen();
  // One without Google Cloud reaches nothing, whatever was granted.
  expect(screen.getByText(/^Sin Google Cloud ·/)).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('google-ordago-prod.bi'));
  expect(await screen.findByText(/dataViewer.*serviceAccount:org-1@t\.iam/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('google-gs://nominas'));
  expect(await screen.findByText(/gs:\/\/nominas --member='serviceAccount:agt-1@t\.iam'/)).toBeOnTheScreen();
  expect(screen.queryByText(/dataViewer/)).toBeNull();
});

it('checks, reads what Google said, and launches queries in the first project it was let into', async () => {
  mockGet.mockResolvedValueOnce({ project: null, resources: [row({})] });
  await render(<GoogleCloudPage />);
  expect(await screen.findByText(/^Sin comprobar/)).toBeOnTheScreen();
  mockCheck.mockResolvedValue({ projects: ['ordago-agents', 'ordago-prod'], unsure: 1 });
  mockGet.mockResolvedValue({ project: 'ordago-agents', resources: [row({ access: 'read' })] });
  await fireEvent.press(screen.getByTestId('google-check'));
  expect(await screen.findByText('Puede leer')).toBeOnTheScreen();
  expect(mockProject.mock.calls).toEqual([['ordago-agents']]);
  expect(screen.getByText(/Google no ha contestado sobre uno/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('google-project-ordago-prod'));
  await waitFor(() => expect(mockProject).toHaveBeenLastCalledWith('ordago-prod'));
});

it('adds a resource no agent asked for: a project only to query, the rest to read or write', async () => {
  mockGet.mockResolvedValue({ project: null, resources: [] });
  await render(<GoogleCloudPage />);
  await fireEvent.press(await screen.findByTestId('google-add'));
  await fireEvent.changeText(screen.getByTestId('google-resource'), 'ordago-prod');
  expect(screen.queryByText('Leer y escribir')).toBeNull();
  await fireEvent.changeText(screen.getByTestId('google-resource'), 'gs://fotos');
  await fireEvent.press(screen.getByText('Leer y escribir'));
  await fireEvent.press(screen.getByTestId('google-add-save'));
  await waitFor(() => expect(mockAdd).toHaveBeenCalledWith({ resource: 'gs://fotos', needs: 'write' }));
});

it('shows a member what is needed, with nothing to change and no account made', async () => {
  mockActive = { ...mockActive, role: 'member' };
  mockGet.mockResolvedValue({ project: null, resources: [row({ access: 'read' })] });
  await render(<GoogleCloudPage />);
  expect(await screen.findByText('Puede leer')).toBeOnTheScreen();
  expect(screen.queryByTestId('google-check')).toBeNull();
  expect(screen.queryByTestId('google-add')).toBeNull();
  expect(mockAccount).not.toHaveBeenCalled();
});

it('says it could not make the account, with no command that would name none', async () => {
  mockAccount.mockRejectedValue(new Error('boom'));
  mockGet.mockResolvedValue({ project: null, resources: [row({ access: 'none' })] });
  await render(<GoogleCloudPage />);
  expect(await screen.findByText(/No hemos podido preparar la cuenta/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('google-ordago-prod.bi'));
  expect(screen.queryByText(/Cloud Shell/)).toBeNull();
  expect(screen.queryByText(/^Es solo de/)).toBeNull();
});
