import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import MemoriaDeLaEmpresa from '@/app/(app)/(tabs)/empresa/memoria';
import MemoriaDelAgente from '@/app/(app)/agente/[id]/memoria';
import RecuerdoDelAgente from '@/app/(app)/agente/[id]/memoria/[...path]';
import Recuerdo from '@/app/(app)/memoria/[...path]';

let mockPath: string | string[] = ['proveedores', 'gestoria.md'];
const mockList = jest.fn();
const mockRead = jest.fn();
const mockListAgent = jest.fn();
const mockReadAgent = jest.fn();
const mockFileUrl = jest.fn();
const mockBrowse = jest.fn();
const AGENT = '30000000-0000-0000-0000-000000000001';

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() }, useFocusEffect: jest.fn(), useLocalSearchParams: () => ({ id: AGENT, path: mockPath }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'org-1' } }) }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({
  listMemories: (...a: unknown[]) => mockList(...a),
  readMemory: (...a: unknown[]) => mockRead(...a),
  listAgentMemories: (...a: unknown[]) => mockListAgent(...a),
  readAgentMemory: (...a: unknown[]) => mockReadAgent(...a),
  getAgent: async () => ({ id: AGENT, name: 'Finanzas' }),
  fileUrl: (...a: unknown[]) => mockFileUrl(...a),
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...a: unknown[]) => mockBrowse(...a) }));

beforeEach(() => {
  mockList.mockReset();
  mockRead.mockReset();
  mockListAgent.mockReset();
  mockReadAgent.mockReset();
  mockFileUrl.mockReset();
  mockBrowse.mockReset();
  (router.push as jest.Mock).mockReset();
  mockPath = ['proveedores', 'gestoria.md'];
});

describe('Memoria de la empresa', () => {
  it('lists what was filed, the latest first, and opens a file', async () => {
    mockList.mockResolvedValue([
      { path: 'facturas/2026-10-acme.md', updatedAt: '2026-11-26T09:00:00Z', updatedBy: 'Secretaría (por Ana)' },
      { path: 'proveedores/gestoria.md', updatedAt: '2026-11-20T09:00:00Z', updatedBy: null },
    ]);
    await render(<MemoriaDeLaEmpresa />);
    expect(await screen.findByText('Facturas › 2026 10 acme')).toBeOnTheScreen();
    expect(screen.getByText('26 nov 2026 · Secretaría (por Ana)')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Proveedores › Gestoria'));
    expect(router.push).toHaveBeenCalledWith('/memoria/proveedores/gestoria.md');
  });

  it('says what to do when nothing is filed yet', async () => {
    mockList.mockResolvedValue([]);
    await render(<MemoriaDeLaEmpresa />);
    expect(await screen.findByText('Aún no hay nada guardado')).toBeOnTheScreen();
  });

  it('says it could not load, with a retry', async () => {
    mockList.mockRejectedValue(new Error('sin red'));
    await render(<MemoriaDeLaEmpresa />);
    expect(await screen.findByText('No hemos podido cargar la memoria')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeOnTheScreen();
  });
});

describe('a file of the memory', () => {
  it('shows its text, when it changed and who changed it', async () => {
    mockRead.mockResolvedValue({ path: 'proveedores/gestoria.md', content: 'Trabajamos con **Gestoría López**.', updatedAt: '2026-11-26T09:00:00Z', updatedBy: 'Secretaría (por Ana)' });
    await render(<Recuerdo />);
    expect(await screen.findByText('Proveedores › Gestoria')).toBeOnTheScreen();
    expect(screen.getByText('Gestoría López')).toBeOnTheScreen();
    expect(screen.getByText('Proveedores · 26 nov 2026 · Secretaría (por Ana)')).toBeOnTheScreen();
  });

  it('lets a note that opens with a heading be its own title', async () => {
    mockRead.mockResolvedValue({ path: 'facturas/2026-10-acme.md', content: '# Factura de Acme, octubre\n\n1.200 €', updatedAt: '2026-11-26T09:00:00Z', updatedBy: null });
    await render(<Recuerdo />);
    expect(await screen.findByText('Factura de Acme, octubre')).toBeOnTheScreen();
    expect(screen.queryByText('Facturas › 2026 10 acme')).toBeNull();
    expect(screen.getByText('Facturas · 26 nov 2026')).toBeOnTheScreen();
    expect(mockRead).toHaveBeenCalledWith({}, 'org-1', 'proveedores/gestoria.md');
  });

  describe('a note that files something sent in the chat (direccion-files-everything.md)', () => {
    const FACTURA = '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001/factura.pdf';
    const TICKET = '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000002/ticket.jpg';
    const filed = (content: string) => mockRead.mockResolvedValue({ path: 'facturas/2026-12-acme.md', content, updatedAt: '2026-12-09T09:00:00Z', updatedBy: 'Dirección (por Ana)' });

    it('opens its original from «Ver documento»', async () => {
      filed(`# Factura de Acme\n\nAna la pasó el 9 de diciembre: [factura.pdf](/documentos/${FACTURA}).`);
      mockFileUrl.mockResolvedValue('https://storage/firmado');
      await render(<Recuerdo />);
      await fireEvent.press(await screen.findByRole('button', { name: 'Ver documento' }));
      expect(mockFileUrl).toHaveBeenCalledWith({}, FACTURA, 'factura.pdf');
      expect(mockBrowse).toHaveBeenCalledWith('https://storage/firmado');
    });

    it('names each original when it links several', async () => {
      filed(`[la factura](/documentos/${FACTURA}) y [el ticket](/documentos/${TICKET})`);
      await render(<Recuerdo />);
      expect(await screen.findByRole('button', { name: 'Ver la factura' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Ver el ticket' })).toBeOnTheScreen();
    });

    it('shows no button when it links none', async () => {
      filed('Trabajamos con la Gestoría López.');
      await render(<Recuerdo />);
      expect(await screen.findByText('Trabajamos con la Gestoría López.')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: /^Ver / })).toBeNull();
    });

    it('says so when the original no longer opens', async () => {
      filed(`[factura.pdf](/documentos/${FACTURA})`);
      mockFileUrl.mockRejectedValue(new Error('Object not found'));
      await render(<Recuerdo />);
      await fireEvent.press(await screen.findByRole('button', { name: 'Ver documento' }));
      expect(await screen.findByText(/No hemos podido abrir el documento/)).toBeOnTheScreen();
    });
  });

  it('says when it is no longer there', async () => {
    mockRead.mockResolvedValue(null);
    await render(<Recuerdo />);
    expect(await screen.findByText('Ya no está en la memoria')).toBeOnTheScreen();
  });

  it('never reads a path outside the memory', async () => {
    mockPath = ['..', 'secreto.md'];
    await render(<Recuerdo />);
    expect(await screen.findByText('Este enlace no lleva a la memoria')).toBeOnTheScreen();
    expect(mockRead).not.toHaveBeenCalled();
  });
});

describe("an agent's own memory (agent-context.md PR 2)", () => {
  it('lists what the agent keeps, and opens a file under the agent', async () => {
    mockListAgent.mockResolvedValue([{ path: 'como-trabajo.md', updatedAt: '2026-11-26T09:00:00Z', updatedBy: 'Finanzas (por Ana)' }]);
    await render(<MemoriaDelAgente />);
    expect(await screen.findByText('Memoria de Finanzas')).toBeOnTheScreen();
    expect(mockListAgent).toHaveBeenCalledWith({}, AGENT);
    await fireEvent.press(screen.getByText('Como trabajo'));
    expect(router.push).toHaveBeenCalledWith(`/agente/${AGENT}/memoria/como-trabajo.md`);
  });

  it('says the agent remembers nothing yet', async () => {
    mockListAgent.mockResolvedValue([]);
    await render(<MemoriaDelAgente />);
    expect(await screen.findByText('Finanzas aún no recuerda nada')).toBeOnTheScreen();
  });

  it('opens one of its files', async () => {
    mockPath = ['como-trabajo.md'];
    mockReadAgent.mockResolvedValue({ path: 'como-trabajo.md', content: 'Ana quiere el informe en **tres líneas**.', updatedAt: '2026-11-26T09:00:00Z', updatedBy: 'Finanzas (por Ana)' });
    await render(<RecuerdoDelAgente />);
    expect(await screen.findByText('tres líneas')).toBeOnTheScreen();
    expect(mockReadAgent).toHaveBeenCalledWith({}, AGENT, 'como-trabajo.md');
    expect(mockRead).not.toHaveBeenCalled();
  });
});
