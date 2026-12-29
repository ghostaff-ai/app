import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import Cerebro from '@/app/(app)/(tabs)/empresa/memoria';
import ArchivoDelRegistro from '@/app/(app)/cerebro/archivo/[...path]';
import CarpetaDelRegistro from '@/app/(app)/cerebro/archivos/[...path]';
import TodosLosArchivos from '@/app/(app)/cerebro/archivos/index';
import { KeyKnowledgeSection, reviewedWhen } from '@/components/memory/KeyKnowledgeSection';
import { useCerebro } from '@/lib/hooks/useMemory';

// «Cerebro» (agent-memory.md decisions 9–13): its home, the whole record's folders and one of its files.

let mockPath: string | string[] = ['marketing'];
const mockSummary = jest.fn();
const mockLearning = jest.fn();
const mockFolder = jest.fn();
const mockFile = jest.fn();
const mockKeys = jest.fn();
const mockGrowth = jest.fn();
const mockEnqueue = jest.fn();
let mockAgents: Array<{ id: string; name: string; isMain?: boolean }> = [];
const ENGINE = { url: 'https://engine.test' };
const AGENT = '30000000-0000-0000-0000-000000000001';

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn(), replace: jest.fn() }, useFocusEffect: jest.fn(), useLocalSearchParams: () => ({ path: mockPath }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'org-1', name: 'Órdago', role: 'member' }, organizations: [] }) }));
// isMainAgent lives in settings.ts, which loads after the fake is asked for: given here.
jest.mock('@ghostaff/shared/services', () => ({
  ...require('@/test/fakeServices').fakeServices({
    recordSummary: (...a: unknown[]) => mockSummary(...a),
    recentLearning: (...a: unknown[]) => mockLearning(...a),
    listRecordFolder: (...a: unknown[]) => mockFolder(...a),
    readRecordFile: (...a: unknown[]) => mockFile(...a),
    keyKnowledge: (...a: unknown[]) => mockKeys(...a),
    getSpaceGrowth: (...a: unknown[]) => mockGrowth(...a),
  }),
  isMainAgent: (a: { isMain?: boolean }) => !!a.isMain,
}));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: mockAgents, loading: false, error: null }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ENGINE }));
jest.mock('@/lib/sendQueue', () => ({ enqueueWords: (...a: unknown[]) => mockEnqueue(...a) }));

beforeEach(() => {
  for (const m of [mockSummary, mockLearning, mockFolder, mockFile, mockEnqueue, mockKeys, mockGrowth]) m.mockReset();
  mockGrowth.mockRejectedValue(new Error('unread'));
  mockKeys.mockResolvedValue(null);
  mockAgents = [];
  (router.push as jest.Mock).mockReset();
  mockPath = ['marketing'];
});

describe('Cerebro', () => {
  it('shows Dirección’s level and the two bars it comes from (direccion-goes-after-you.md, decision 8)', async () => {
    mockSummary.mockResolvedValue({ files: 1, changedThisWeek: 0 });
    mockLearning.mockResolvedValue([]);
    mockGrowth.mockResolvedValue({ counts: { notes: 3, accounts: 1, ways: 0, agents: 0, routines: 0, rules: 0 }, shown: true });
    await render(<Cerebro />);
    expect(await screen.findByText('Dirección · Nivel 3')).toBeOnTheScreen();
    expect(screen.getByText('3 notas y 1 cuenta conectada')).toBeOnTheScreen();
    expect(screen.getByText('2 más para subir')).toBeOnTheScreen();
    expect(screen.getByTestId('growth-knows-fill')).toHaveStyle({ width: '33%' });
    // A bar with nothing yet says what starts it.
    expect(screen.getByText(/^Crece con los agentes/)).toBeOnTheScreen();
  });

  it('shows no bars to someone who hid them', async () => {
    mockSummary.mockResolvedValue({ files: 741, changedThisWeek: 12 });
    mockLearning.mockResolvedValue([]);
    mockGrowth.mockResolvedValue({ counts: { notes: 3, accounts: 1, ways: 0, agents: 0, routines: 0, rules: 0 }, shown: false });
    await render(<Cerebro />);
    expect(await screen.findByText('741 archivos')).toBeOnTheScreen();
    expect(screen.queryByTestId('growth')).toBeNull();
  });

  it('opens without the bars when they could not be read', async () => {
    mockSummary.mockResolvedValue({ files: 741, changedThisWeek: 12 });
    mockLearning.mockResolvedValue([]);
    await render(<Cerebro />);
    expect(await screen.findByText('741 archivos')).toBeOnTheScreen();
    expect(screen.queryByTestId('growth')).toBeNull();
  });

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

describe('asking Cerebro (agent-memory.md decision 17)', () => {
  const DIR = '30000000-0000-0000-0000-0000000000d1';
  const home = () => {
    mockSummary.mockResolvedValue({ files: 2, changedThisWeek: 0 });
    mockLearning.mockResolvedValue([]);
    mockAgents = [
      { id: AGENT, name: 'Producto' },
      { id: DIR, name: 'Dirección', isMain: true },
    ];
  };

  it("sends the question to the main agent's chat, where it goes by itself, and opens the chat", async () => {
    home();
    await render(<Cerebro />);
    await screen.findByText('2 archivos');
    expect(screen.getByRole('button', { name: 'Preguntar' })).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('cerebro-question'), '  ¿Cómo facturamos?  ');
    await fireEvent.press(screen.getByRole('button', { name: 'Preguntar' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/chat/${DIR}`));
    expect(mockEnqueue).toHaveBeenCalledWith('me', `agent:${DIR}`, '¿Cómo facturamos?');
    await waitFor(() => expect(screen.getByTestId('cerebro-question').props.value).toBe(''));
  });

  it('says why and keeps the question when it can’t be sent (a password in it)', async () => {
    home();
    mockEnqueue.mockImplementation(() => {
      throw new Error('Eso parece una contraseña: no la he enviado.');
    });
    await render(<Cerebro />);
    await screen.findByText('2 archivos');
    await fireEvent.changeText(screen.getByTestId('cerebro-question'), 'qwrt zxcv bnmk plkj');
    await fireEvent.press(screen.getByRole('button', { name: 'Preguntar' }));
    expect(await screen.findByText(/Eso parece una contraseña/)).toBeOnTheScreen();
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByTestId('cerebro-question').props.value).toBe('qwrt zxcv bnmk plkj');
  });

  it('shows no question box while there is no main agent to ask', async () => {
    home();
    mockAgents = [{ id: AGENT, name: 'Producto' }];
    await render(<Cerebro />);
    await screen.findByText('2 archivos');
    expect(screen.queryByTestId('cerebro-ask')).toBeNull();
  });
});

describe('what it does not know yet (agent-memory.md decision 18)', () => {
  const DIR = '30000000-0000-0000-0000-0000000000d1';
  const home = (keys: unknown) => {
    mockSummary.mockResolvedValue({ files: 2, changedThisWeek: 0 });
    mockLearning.mockResolvedValue([]);
    mockKeys.mockResolvedValue(keys);
    mockAgents = [{ id: DIR, name: 'Dirección', isMain: true }];
  };
  const list = {
    reviewedOn: '2026-12-17',
    lastChange: 'Añadí «Cómo facturáis» al ver facturas en el correo.',
    items: [
      { title: 'Quiénes son los clientes', reason: 'Casi todo va a ellos.', known: true, files: ['clientes.md'] },
      { title: 'Cómo facturáis', reason: 'Finanzas no puede cerrar el mes.', known: false, files: [] },
      { title: 'Los precios', reason: 'Para contestar a quien pregunta.', known: true, files: ['precios.md'] },
    ],
  };

  it('draws the ring of the key things, when the main agent went over them and what is missing', async () => {
    home(list);
    await render(<KeyKnowledgeSection orgName="Órdago" knowledge={list} loading={false} error={null} onRetry={jest.fn()} onTell={jest.fn()} today="2026-12-17" />);
    expect(screen.getByText('Sabe 2 de 3 cosas clave de Órdago')).toBeOnTheScreen();
    expect(screen.getByText('2/3')).toBeOnTheScreen();
    expect(screen.getByTestId('cerebro-keys-reviewed')).toHaveTextContent('Dirección la revisó hoy · Añadí «Cómo facturáis» al ver facturas en el correo.');
    expect(screen.getByText('Cómo facturáis')).toBeOnTheScreen();
    expect(screen.getByText('Finanzas no puede cerrar el mes.')).toBeOnTheScreen();
    // What it knows counts in the ring, it is not listed as missing.
    expect(screen.queryByText('Quiénes son los clientes')).toBeNull();
  });

  it("tells the main agent about a missing thing in its chat, from Cerebro's home", async () => {
    home(list);
    await render(<Cerebro />);
    await fireEvent.press(await screen.findByTestId('cerebro-keys-tell-Cómo facturáis'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/chat/${DIR}`));
    expect(mockEnqueue).toHaveBeenCalledWith('me', `agent:${DIR}`, 'Quiero contarte «Cómo facturáis», que aún no sabes. Pregúntame lo que necesites.');
    expect(mockKeys).toHaveBeenCalledWith({}, 'org-1');
  });

  it('says the main agent has not made the list yet, and asks it for one', async () => {
    home(null);
    await render(<Cerebro />);
    expect(await screen.findByText('Dirección aún no ha hecho la lista de lo que necesita saber de Órdago.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Pedírsela' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/chat/${DIR}`));
    expect(mockEnqueue).toHaveBeenCalledWith('me', `agent:${DIR}`, 'Haz la lista de las cosas clave que necesitas saber de Órdago, y dime cuáles te faltan.');
  });

  it('says it could not load the list, without losing the rest of the home, and loads it again', async () => {
    home(null);
    mockKeys.mockReset();
    mockKeys.mockRejectedValueOnce(new Error('sin red')).mockResolvedValue(list);
    await render(<Cerebro />);
    expect(await screen.findByTestId('cerebro-keys-error')).toBeOnTheScreen();
    expect(screen.getByText('2 archivos')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('cerebro-keys-error'));
    expect(await screen.findByText('Sabe 2 de 3 cosas clave de Órdago')).toBeOnTheScreen();
  });

  it('says when it knows all of its list, and offers no way to tell without a main agent', async () => {
    const all = { ...list, items: list.items.filter((i) => i.known) };
    await render(<KeyKnowledgeSection orgName="Órdago" knowledge={all} loading={false} error={null} onRetry={jest.fn()} onTell={null} today="2026-12-19" />);
    expect(screen.getByText('Sabe 2 de 2 cosas clave de Órdago')).toBeOnTheScreen();
    expect(screen.getByText(/Ya sabe todo lo de su lista/)).toBeOnTheScreen();
    expect(screen.getByTestId('cerebro-keys-reviewed')).toHaveTextContent(/^Dirección la revisó el 17 dic · /);
  });

  it('names the day it went over the list', () => {
    expect(reviewedWhen('2026-12-17', '2026-12-17')).toBe('hoy');
    expect(reviewedWhen('2026-12-16', '2026-12-17')).toBe('ayer');
    expect(reviewedWhen('2026-12-31', '2027-01-01')).toBe('ayer');
    expect(reviewedWhen('2026-11-03', '2026-12-17')).toBe('el 3 nov');
  });
});

describe("the memory's loads", () => {
  it('drops a load that answers after the organisation changed, and its failure', async () => {
    const late: Record<string, { resolve: (v: unknown) => void; reject: (e: unknown) => void }> = {};
    mockSummary.mockImplementation(
      (_db: unknown, org: string) =>
        new Promise((resolve, reject) => {
          late[org] = { resolve, reject };
        }),
    );
    mockLearning.mockResolvedValue([]);
    const { result, rerender } = await renderHook(({ org }: { org: string }) => useCerebro(org), { initialProps: { org: 'org-1' } });
    await rerender({ org: 'org-2' });
    await act(async () => late['org-2']!.resolve({ files: 2, changedThisWeek: 0 }));
    expect(result.current.home?.summary.files).toBe(2);
    await act(async () => late['org-1']!.resolve({ files: 1, changedThisWeek: 0 }));
    expect(result.current.home?.summary.files).toBe(2);
    expect(result.current.loading).toBe(false);

    await rerender({ org: 'org-3' });
    await rerender({ org: 'org-2' });
    await act(async () => late['org-3']!.reject(new Error('sin red')));
    expect(result.current.error).toBeNull();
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
