import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import Cerebro from '@/app/(app)/(tabs)/empresa/memoria';
import ArchivoDelRegistro from '@/app/(app)/cerebro/archivo/[...path]';
import CarpetaDelRegistro from '@/app/(app)/cerebro/archivos/[...path]';
import TodosLosArchivos from '@/app/(app)/cerebro/archivos/index';

// «Cerebro» (agent-memory.md decisions 9–13): its home, the whole record's folders and one of its files.

let mockPath: string | string[] = ['marketing'];
const mockSummary = jest.fn();
const mockLearning = jest.fn();
const mockFolder = jest.fn();
const mockFile = jest.fn();
const AGENT = '30000000-0000-0000-0000-000000000001';

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() }, useFocusEffect: jest.fn(), useLocalSearchParams: () => ({ path: mockPath }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'org-1', name: 'Órdago', role: 'member' }, organizations: [] }) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    recordSummary: (...a: unknown[]) => mockSummary(...a),
    recentLearning: (...a: unknown[]) => mockLearning(...a),
    listRecordFolder: (...a: unknown[]) => mockFolder(...a),
    readRecordFile: (...a: unknown[]) => mockFile(...a),
  }),
);

beforeEach(() => {
  for (const m of [mockSummary, mockLearning, mockFolder, mockFile]) m.mockReset();
  (router.push as jest.Mock).mockReset();
  mockPath = ['marketing'];
});

describe('Cerebro', () => {
  it('says how much the record holds and what changed this week', async () => {
    mockSummary.mockResolvedValue({ files: 741, changedThisWeek: 12 });
    mockLearning.mockResolvedValue([]);
    await render(<Cerebro />);
    expect(await screen.findByText('741 archivos')).toBeOnTheScreen();
    expect(screen.getByText('12 han cambiado esta semana')).toBeOnTheScreen();
    expect(screen.getByText('Lo que tu equipo sabe de Órdago')).toBeOnTheScreen();
    expect(mockSummary).toHaveBeenCalledWith({}, 'org-1');
  });

  it('lists what it learned last, each opening in its own store', async () => {
    mockSummary.mockResolvedValue({ files: 1, changedThisWeek: 0 });
    mockLearning.mockResolvedValue([
      { path: 'lecciones.md', store: { agentId: AGENT, agentName: 'Producto' }, updatedAt: '2026-12-17T10:00:00Z', updatedBy: 'Producto (por Jaime)' },
      { path: 'empresa/modelo-de-negocio.md', store: { orgId: 'org-1' }, updatedAt: '2026-12-02T10:00:00Z', updatedBy: null },
    ]);
    await render(<Cerebro />);
    expect(await screen.findByText('1 archivo')).toBeOnTheScreen();
    expect(screen.getByText('Nada ha cambiado esta semana')).toBeOnTheScreen();
    expect(screen.getByText('Producto · 17 dic 2026 · Producto (por Jaime)')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Lecciones'));
    expect(router.push).toHaveBeenCalledWith(`/agente/${AGENT}/memoria/lecciones.md`);
    await fireEvent.press(screen.getByText('Empresa › Modelo de negocio'));
    expect(router.push).toHaveBeenCalledWith('/memoria/empresa/modelo-de-negocio.md');
  });

  it('says what to do when it has learned nothing, and opens the notes and the whole record', async () => {
    mockSummary.mockResolvedValue({ files: 0, changedThisWeek: 0 });
    mockLearning.mockResolvedValue([]);
    await render(<Cerebro />);
    expect(await screen.findByText('Aún no ha aprendido nada')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('cerebro-notes'));
    await fireEvent.press(screen.getByTestId('cerebro-files'));
    expect((router.push as jest.Mock).mock.calls).toEqual([['/cerebro/notas'], ['/cerebro/archivos']]);
  });

  it('says it could not load, with a retry that loads again', async () => {
    mockSummary.mockRejectedValueOnce(new Error('sin red')).mockResolvedValue({ files: 3, changedThisWeek: 0 });
    mockLearning.mockResolvedValue([]);
    await render(<Cerebro />);
    expect(await screen.findByText('No hemos podido cargar el cerebro')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('3 archivos')).toBeOnTheScreen();
  });
});

describe('the whole record', () => {
  it('lists the root, folders first, and opens a folder and a file', async () => {
    mockFolder.mockResolvedValue([
      { name: 'mis datos', folder: true, files: 352, size: 1, updatedAt: '2026-12-16T00:00:00Z', hasText: true },
      { name: 'AGENTS.md', folder: false, files: 1, size: 2048, updatedAt: '2026-12-10T00:00:00Z', hasText: true },
    ]);
    await render(<TodosLosArchivos />);
    expect(await screen.findByText('352 archivos · 16 dic 2026')).toBeOnTheScreen();
    expect(screen.getByText('10 dic 2026 · 2 KB')).toBeOnTheScreen();
    expect(mockFolder).toHaveBeenCalledWith({}, 'org-1', '');
    await fireEvent.press(screen.getByText('mis datos'));
    await fireEvent.press(screen.getByText('AGENTS.md'));
    expect((router.push as jest.Mock).mock.calls).toEqual([['/cerebro/archivos/mis%20datos'], ['/cerebro/archivo/AGENTS.md']]);
  });

  it('opens a subfolder from its route', async () => {
    mockPath = ['marketing', 'datos'];
    mockFolder.mockResolvedValue([]);
    await render(<CarpetaDelRegistro />);
    expect(await screen.findByText('Aquí no hay nada')).toBeOnTheScreen();
    expect(mockFolder).toHaveBeenCalledWith({}, 'org-1', 'marketing/datos/');
  });

  it('refuses a folder that climbs out without asking for it', async () => {
    mockPath = ['..', 'x'];
    await render(<CarpetaDelRegistro />);
    expect(await screen.findByText('Esta carpeta no está en el registro')).toBeOnTheScreen();
    expect(mockFolder).not.toHaveBeenCalled();
  });

  it('shows a Markdown file with where it is, when and who', async () => {
    mockPath = ['memoria', 'empresa', 'nota.md'];
    mockFile.mockResolvedValue({ path: 'memoria/empresa/nota.md', content: 'Trabajamos con **Gestoría López**.', size: 40, updatedAt: '2026-12-02T10:00:00Z', updatedBy: 'Dirección (por Jaime)' });
    await render(<ArchivoDelRegistro />);
    expect(await screen.findByText('Gestoría López')).toBeOnTheScreen();
    expect(screen.getByText('memoria › empresa · 2 dic 2026 · Dirección (por Jaime) · 40 B')).toBeOnTheScreen();
    expect(mockFile).toHaveBeenCalledWith({}, 'org-1', 'memoria/empresa/nota.md');
  });

  it('names a file kept without its text instead of showing it', async () => {
    mockPath = ['assets', 'logo.png'];
    mockFile.mockResolvedValue({ path: 'assets/logo.png', content: null, size: 5000, updatedAt: '2026-12-02T10:00:00Z', updatedBy: null });
    await render(<ArchivoDelRegistro />);
    expect(await screen.findByText('Este archivo no se puede ver aquí')).toBeOnTheScreen();
  });

  it('says a file is gone', async () => {
    mockPath = ['viejo.md'];
    mockFile.mockResolvedValue(null);
    await render(<ArchivoDelRegistro />);
    expect(await screen.findByText('Este archivo ya no está')).toBeOnTheScreen();
  });
});
