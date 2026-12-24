import type { Agent, OrgMember, Plan } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import MilestoneScreen from '@/app/(app)/plan/hito';
import NewTask from '@/app/(app)/plan/nueva';
import Proposals from '@/app/(app)/plan/propuestas';
import TaskScreen from '@/app/(app)/plan/tarea/[id]';
import { MoveSheet } from '@/components/plan/MoveSheet';
import { fetchShared, setCacheOwner } from '@/lib/cache';
import { milestone, task } from '@/test/planFixtures';

// Plan's writes (roadmap.md, PR 2): each one goes to the engine with what the person chose, the plan is read
// again after it (a 2xx doesn't promise the row is there yet), and a refusal is said where it happened, in
// the engine's own words when they are the plan's. An organisation whose record can't be reached says so.

let mockPlan: Plan = { milestones: [], tasks: [] };
let mockParams: Record<string, string> = {};
let mockWorking: string[] = [];
const agents = [
  { id: 'dir', name: 'Dirección', ghost: 'secretaria', isMain: true },
  { id: 'mk', name: 'Marketing', ghost: 'redes', isMain: false },
  { id: 'fin', name: 'Finanzas', ghost: 'finanzas', isMain: false },
] as Agent[];
const members: OrgMember[] = [
  { userId: 'u', displayName: 'Jaime', role: 'owner' },
  { userId: 'u2', displayName: 'Álvaro', role: 'owner' },
];
const mockBack = jest.fn();
const mockListPlan = jest.fn(async () => mockPlan);
const mockCreate = jest.fn(async (..._a: unknown[]) => ({ id: 'x' }));
const mockUpdate = jest.fn(async (..._a: unknown[]) => {});
const mockDelete = jest.fn(async (..._a: unknown[]) => {});
const mockAnswer = jest.fn(async (..._a: unknown[]) => {});
const mockCreateMilestone = jest.fn(async (..._a: unknown[]) => ({ id: 'm' }));
const mockUpdateMilestone = jest.fn(async (..._a: unknown[]) => {});

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      listPlan: () => mockListPlan(),
      listTaskEvidence: async () => ({ commits: [], pulls: [], branch: null, doneEnv: 'beta' }),
      listAgents: async () => agents,
      listMembers: async () => members,
      // Finanzas only for reading: not offered as an owner.
      myAgentLevels: async () => ({ dir: 'talk', mk: 'talk', fin: 'read' }),
      listWorkingAgents: async () => new Set(mockWorking),
      listOpenDecisions: async () => [],
      listPendingActions: async () => [],
      listPhotoProposals: async () => [],
      listHeldQuestions: async () => [],
      createPlanTask: (...a: unknown[]) => mockCreate(...a),
      updatePlanTask: (...a: unknown[]) => mockUpdate(...a),
      deletePlanTask: (...a: unknown[]) => mockDelete(...a),
      answerPlanProposals: (...a: unknown[]) => mockAnswer(...a),
      createPlanMilestone: (...a: unknown[]) => mockCreateMilestone(...a),
      updatePlanMilestone: (...a: unknown[]) => mockUpdateMilestone(...a),
    },
    { real: ['sortInbox'] },
  ),
);
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return {
    useFocusEffect: (f: () => void | (() => void)) => useEffect(f, [f]),
    useLocalSearchParams: () => mockParams,
    router: { push: jest.fn(), navigate: jest.fn(), back: () => mockBack(), replace: jest.fn() },
    Stack: { Screen: () => null },
    Link: jest.requireActual('../test/routerLink').Link,
  };
});
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o', name: 'Ghostaff', kind: 'company' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => {
  const engine = { url: 'http://engine', token: async () => 't' };
  return { useEngine: () => engine };
});
jest.mock('@/lib/avatars', () => ({ useAvatars: () => ({ pathOf: () => null }), usePhoto: () => ({ url: null, failed: () => {} }) }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/lib/format', () => ({ ...jest.requireActual('@/lib/format'), todayIso: () => '2026-12-18' }));

const engine = expect.objectContaining({ url: 'http://engine' });

beforeEach(() => {
  setCacheOwner(null);
  setCacheOwner('u');
  mockParams = {};
  mockWorking = [];
  mockListPlan.mockImplementation(async () => mockPlan);
  for (const f of [mockBack, mockListPlan, mockCreate, mockUpdate, mockDelete, mockAnswer, mockCreateMilestone, mockUpdateMilestone]) f.mockClear();
  mockAnswer.mockImplementation(async () => {});
  mockCreate.mockImplementation(async () => ({ id: 'x' }));
  mockUpdate.mockImplementation(async () => {});
});

describe('a new task', () => {
  beforeEach(() => {
    mockPlan = { milestones: [milestone('android', { title: 'Android en la tienda' })], tasks: [] };
  });

  it('is yours by default, and goes to the milestone the board was filtered by', async () => {
    mockParams = { hito: 'android' };
    await render(<NewTask />);
    await fireEvent.changeText(await screen.findByTestId('plan-new-title'), '  Ficha de Google Play ');
    expect(screen.getByRole('radio', { name: 'Yo' }).props.accessibilityState.checked).toBe(true);
    // Only the agents you may talk to.
    expect(screen.queryByRole('radio', { name: 'Finanzas' })).toBeNull();
    await fireEvent.press(screen.getByTestId('plan-new-save'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockCreate).toHaveBeenCalledWith(engine, 'o', { title: 'Ficha de Google Play', owner: { kind: 'person', userId: 'u' }, milestone: 'android', due: null });
    // Read again after the write, beside the first read.
    expect(mockListPlan.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('given to an agent, says so on its button', async () => {
    await render(<NewTask />);
    await fireEvent.changeText(await screen.findByTestId('plan-new-title'), 'Reels del lanzamiento');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Marketing' }));
    expect(screen.getByText('Dársela a Marketing')).toBeTruthy();
    expect(screen.getByTestId('plan-new-hint')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plan-new-save'));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(engine, 'o', { title: 'Reels del lanzamiento', owner: { kind: 'agent', agentId: 'mk' }, milestone: null, due: null }));
  });

  it('shows the plan’s refusal in its own words, and stays', async () => {
    mockCreate.mockImplementation(async () => {
      throw new EngineError('not_allowed', 403, 'No puedes darle tareas a Marketing: no puedes hablar con ese agente.');
    });
    await render(<NewTask />);
    await fireEvent.changeText(await screen.findByTestId('plan-new-title'), 'Reels');
    await fireEvent.press(screen.getByTestId('plan-new-save'));
    expect(await screen.findByText('No puedes darle tareas a Marketing: no puedes hablar con ese agente.')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    // A refusal says the plan may have moved under the screen: it is read again (mount, then after the write).
    await waitFor(() => expect(mockListPlan.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('says honestly when the organisation’s record can’t be written from here', async () => {
    mockCreate.mockImplementation(async () => {
      throw new EngineError('no_record', 409, 'this organisation has no record this engine reaches');
    });
    await render(<NewTask />);
    await fireEvent.changeText(await screen.findByTestId('plan-new-title'), 'Reels');
    await fireEvent.press(screen.getByTestId('plan-new-save'));
    expect(await screen.findByText('El plan no se puede cambiar ahora')).toBeTruthy();
    expect(screen.queryByTestId('plan-new-save')).toBeNull();
  });
});

describe('a task, open', () => {
  beforeEach(() => {
    mockParams = { id: 'posts' };
    mockPlan = {
      milestones: [milestone('clientes', { title: 'Primeros 10 clientes' })],
      tasks: [task('posts', { title: 'Calendario de posts', owner: { kind: 'agent', agentId: 'mk', slug: 'marketing' }, milestone: 'clientes', origin: { kind: 'audio', messageId: 'm1', by: 'Álvaro', date: '2026-12-17', card: null } })],
    };
  });

  it('moves to «En marcha» through the engine, and says where it came from and how to reach its agent', async () => {
    await render(<TaskScreen />);
    expect(await screen.findByText('Viene de: Del audio de Álvaro · ayer')).toBeTruthy();
    expect(screen.getByText('Abrir el chat con Marketing')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plan-task-state-doing'));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith(engine, 'o', 'posts', { state: 'doing' }));
  });

  it('saves a changed title and notes together, only what changed', async () => {
    await render(<TaskScreen />);
    await fireEvent.changeText(await screen.findByTestId('plan-task-notes'), 'Tres por semana');
    await fireEvent.press(screen.getByTestId('plan-task-save'));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith(engine, 'o', 'posts', { notes: 'Tres por semana' }));
  });

  it('is deleted only once confirmed', async () => {
    await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-delete'));
    expect(mockDelete).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('plan-task-delete-confirm'));
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith(engine, 'o', 'posts'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });

  it('reads the plan again when the engine no longer finds it, and then says it is gone', async () => {
    mockUpdate.mockImplementation(async () => {
      mockPlan = { ...mockPlan, tasks: [] };
      throw new EngineError('not_found', 404, 'La tarea «posts» ya no está en el plan.');
    });
    await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-state-done'));
    expect(await screen.findByText('Esta tarea ya no está en el plan')).toBeTruthy();
  });
});

describe('a task’s field, changed', () => {
  /** The engine's answers, each held until the test gives it: what a slow engine does. */
  interface Held {
    patch: Record<string, unknown>;
    ok: () => Promise<void>;
    refuse: (e: unknown) => Promise<void>;
  }
  let held: Held[];
  const patches = () => held.map((h) => h.patch);
  const checked = (id: string) => screen.getByTestId(id).props.accessibilityState.checked;
  const row = (id: string) => screen.getByTestId(id).props.accessibilityLabel;
  const refusal = () => new EngineError('not_allowed', 403, 'No puedes cambiar esta tarea.');
  const put = (over: Partial<Plan['tasks'][number]>) => {
    mockPlan = { ...mockPlan, tasks: mockPlan.tasks.map((t) => ({ ...t, ...over })) };
  };

  beforeEach(() => {
    held = [];
    mockParams = { id: 'posts' };
    mockPlan = {
      milestones: [milestone('clientes', { title: 'Primeros 10 clientes' }), milestone('android', { title: 'Android en la tienda' })],
      tasks: [task('posts', { title: 'Calendario de posts', owner: { kind: 'person', userId: 'u', name: 'Jaime' }, milestone: 'clientes' })],
    };
    mockUpdate.mockImplementation(
      (...a: unknown[]) =>
        new Promise<void>((resolve, reject) => {
          held.push({
            patch: a[3] as Record<string, unknown>,
            ok: () => act(async () => resolve()),
            refuse: (e) => act(async () => reject(e)),
          });
        }),
    );
  });

  // Answered to the last one: a task's next write waits for the one before, in the next test too.
  afterEach(async () => {
    for (let i = 0; i < held.length; i++) await held[i]!.ok();
  });

  it('shows on the tap, before the engine answers, and leaves every field usable', async () => {
    await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-state-doing'));
    expect(checked('plan-task-state-doing')).toBe(true);
    expect(screen.getByTestId('plan-task-state-done').props.accessibilityState.disabled).toBe(false);

    await fireEvent.press(screen.getByTestId('plan-task-milestone'));
    await fireEvent.press(screen.getByTestId('plan-milestone-android'));
    expect(row('plan-task-milestone')).toBe('Hito: Android en la tienda');

    await fireEvent.press(screen.getByTestId('plan-task-due'));
    await fireEvent.press(screen.getByTestId('plan-day-2026-12-24'));
    expect(row('plan-task-due')).toBe('Para cuándo: 24 dic');

    await fireEvent.press(screen.getByTestId('plan-task-owner'));
    await fireEvent.press(screen.getByTestId('plan-owner-person:u2'));
    expect(row('plan-task-owner')).toBe('Quién la hace: Álvaro');

    // Nothing has been answered: only the first is on its way.
    expect(patches()).toEqual([{ state: 'doing' }]);
    for (let i = 0; i < 4; i++) await held[i]!.ok();
    expect(patches()).toEqual([{ state: 'doing' }, { milestone: 'android' }, { due: '2026-12-24' }, { owner: { kind: 'person', userId: 'u2' } }]);
  });

  it('goes back when the engine refuses, says why, and keeps the page and what was typed', async () => {
    await render(<TaskScreen />);
    await fireEvent.changeText(await screen.findByTestId('plan-task-notes'), 'Tres por semana');
    await fireEvent.press(screen.getByTestId('plan-task-state-done'));
    expect(checked('plan-task-state-done')).toBe(true);
    await held[0]!.refuse(refusal());
    expect(checked('plan-task-state-done')).toBe(false);
    expect(checked('plan-task-state-todo')).toBe(true);
    expect(screen.getByText('No puedes cambiar esta tarea.')).toBeTruthy();
    expect(screen.getByTestId('plan-task-notes').props.value).toBe('Tres por semana');
    // The next tap starts clean.
    await fireEvent.press(screen.getByTestId('plan-task-state-doing'));
    expect(screen.queryByText('No puedes cambiar esta tarea.')).toBeNull();
  });

  it('keeps the page when the record can’t be reached, and says so under the fields', async () => {
    await render(<TaskScreen />);
    await fireEvent.changeText(await screen.findByTestId('plan-task-notes'), 'Tres por semana');
    await fireEvent.press(screen.getByTestId('plan-task-state-done'));
    await held[0]!.refuse(new EngineError('no_record', 409, 'this organisation has no record this engine reaches'));
    expect(screen.getByText('El plan no se puede cambiar ahora')).toBeTruthy();
    expect(checked('plan-task-state-todo')).toBe(true);
    expect(screen.getByTestId('plan-task-notes').props.value).toBe('Tres por semana');
  });

  it('sends two quick changes of the same field in order, and shows the last one all along', async () => {
    await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-state-doing'));
    // Back to what the plan still says: it is a change all the same.
    await fireEvent.press(screen.getByTestId('plan-task-state-todo'));
    expect(patches()).toEqual([{ state: 'doing' }]);
    put({ state: 'doing' });
    await held[0]!.ok();
    expect(checked('plan-task-state-todo')).toBe(true);
    expect(patches()).toEqual([{ state: 'doing' }, { state: 'todo' }]);
    put({ state: 'todo' });
    await held[1]!.ok();
    expect(checked('plan-task-state-todo')).toBe(true);
  });

  it('holds the second change when the first is refused', async () => {
    await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-state-done'));
    await fireEvent.press(screen.getByTestId('plan-task-milestone'));
    await fireEvent.press(screen.getByTestId('plan-milestone-android'));
    await held[0]!.refuse(refusal());
    expect(checked('plan-task-state-todo')).toBe(true);
    expect(row('plan-task-milestone')).toBe('Hito: Android en la tienda');
    expect(patches()).toEqual([{ state: 'done' }, { milestone: 'android' }]);
  });

  it('keeps showing a change that was made until the plan is read again, even when that read fails', async () => {
    await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-state-done'));
    mockListPlan.mockImplementation(async () => {
      throw new Error('offline');
    });
    await held[0]!.ok();
    expect(checked('plan-task-state-done')).toBe(true);
    // The next read there is has the last word: someone took it up again meanwhile.
    put({ state: 'doing' });
    mockListPlan.mockImplementation(async () => mockPlan);
    await act(async () => void (await fetchShared('plan:o', mockListPlan)));
    expect(checked('plan-task-state-doing')).toBe(true);
  });

  it('sends the notes after what was tapped before them', async () => {
    await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-state-doing'));
    await fireEvent.changeText(screen.getByTestId('plan-task-notes'), 'Tres por semana');
    await fireEvent.press(screen.getByTestId('plan-task-save'));
    expect(patches()).toEqual([{ state: 'doing' }]);
    await held[0]!.ok();
    expect(patches()).toEqual([{ state: 'doing' }, { notes: 'Tres por semana' }]);
  });

  it('given to an agent at work, doesn’t say it has started before the engine agrees', async () => {
    mockWorking = ['mk'];
    put({ state: 'doing' });
    await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-owner'));
    await fireEvent.press(await screen.findByTestId('plan-owner-agent:mk'));
    expect(row('plan-task-owner')).toBe('Quién la hace: Marketing');
    expect(screen.queryByText('Trabajando')).toBeNull();
    put({ owner: { kind: 'agent', agentId: 'mk', slug: 'marketing' } });
    await held[0]!.ok();
    expect(screen.getByText('Trabajando')).toBeTruthy();
  });

  it('never shows a change on a task of an agent the person can’t talk to, and says why at once', async () => {
    put({ owner: { kind: 'agent', agentId: 'fin', slug: 'finanzas' } });
    await render(<TaskScreen />);
    // The agents they may talk to are read: those are the ones offered.
    await fireEvent.press(await screen.findByTestId('plan-task-owner'));
    await screen.findByTestId('plan-owner-agent:mk');
    await fireEvent.press(screen.getByTestId('plan-task-state-done'));
    expect(checked('plan-task-state-done')).toBe(false);
    expect(screen.getByText('«Calendario de posts» es de Finanzas, y no puedes hablar con ese agente.')).toBeTruthy();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('left before a late refusal, still sends what was tapped and touches nothing after', async () => {
    const said = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-state-doing'));
    await fireEvent.press(screen.getByTestId('plan-task-state-done'));
    await unmount();
    await held[0]!.refuse(refusal());
    expect(patches()).toEqual([{ state: 'doing' }, { state: 'done' }]);
    await held[1]!.ok();
    expect(said).not.toHaveBeenCalled();
    said.mockRestore();
  });

  it('never sends what still waited its turn as whoever signs in meanwhile', async () => {
    const { unmount } = await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-state-doing'));
    await fireEvent.press(screen.getByTestId('plan-task-state-done'));
    await unmount();
    setCacheOwner('u2');
    await held[0]!.ok();
    expect(patches()).toEqual([{ state: 'doing' }]);
  });

  it('opened again while a change is on its way, sends the next one after it', async () => {
    const first = await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-state-doing'));
    await first.unmount();
    await render(<TaskScreen />);
    await fireEvent.press(await screen.findByTestId('plan-task-state-done'));
    expect(patches()).toEqual([{ state: 'doing' }]);
    await held[0]!.ok();
    expect(patches()).toEqual([{ state: 'doing' }, { state: 'done' }]);
    await held[1]!.ok();
  });
});

describe('a task that mirrors a plan of the code', () => {
  const source = { repo: 'ghostaff-ai/app', plan: 'plan-tab-v2', stage: 'ongoing' as const };
  const mirrored = task('tablero', { title: 'El tablero del plan', state: 'doing', source });
  beforeEach(() => {
    mockParams = { id: 'tablero' };
    mockPlan = { milestones: [], tasks: [mirrored] };
  });

  it('has its state read-only with the reason, its repo and plan, and no way to delete it', async () => {
    await render(<TaskScreen />);
    expect(await screen.findByText('Se mueve con el código.')).toBeTruthy();
    expect(screen.getByText('ghostaff-ai/app · plan-tab-v2')).toBeTruthy();
    expect(screen.getByTestId('plan-task-state-done').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('plan-task-state-done'));
    expect(screen.getByTestId('plan-task-state-doing').props.accessibilityState).toMatchObject({ checked: true });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(screen.queryByTestId('plan-task-delete')).toBeNull();
    // Its milestone stays the person's to change.
    expect(screen.getByTestId('plan-task-milestone')).toBeTruthy();
  });

  it('has its title read-only with the reason, and saves notes without one', async () => {
    await render(<TaskScreen />);
    const title = await screen.findByTestId('plan-task-title');
    expect(title.props.editable).toBe(false);
    expect(screen.getByText('El título es el del plan: cámbialo en el repo.')).toBeTruthy();
    await fireEvent.changeText(title, 'Otro nombre');
    await fireEvent.changeText(screen.getByTestId('plan-task-notes'), 'Con Álvaro');
    await fireEvent.press(screen.getByTestId('plan-task-save'));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith(engine, 'o', 'tablero', { notes: 'Con Álvaro' }));
  });

  it('has a «Mover» sheet with no state rows, and «Cambiar de hito»', async () => {
    await render(<MoveSheet task={mirrored} milestones={[]} lock={null} today="2026-12-18" desktop={false} onMove={() => {}} onClose={() => {}} />);
    expect(screen.getByTestId('plan-move-code')).toBeTruthy();
    expect(screen.getByText('Se mueve con el código.')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByTestId('plan-move-milestone')).toBeTruthy();
  });

  it('shows only the whole lock in «Mover» when its agent is one you can’t talk to', async () => {
    await render(<MoveSheet task={mirrored} milestones={[]} lock="No puedes hablar con ese agente." today="2026-12-18" desktop={false} onMove={() => {}} onClose={() => {}} />);
    expect(screen.getByText('No puedes hablar con ese agente.')).toBeTruthy();
    expect(screen.queryByText('Se mueve con el código.')).toBeNull();
    expect(screen.queryByTestId('plan-move-milestone')).toBeNull();
  });
});

describe('«Revisar»', () => {
  const audio = { kind: 'audio' as const, messageId: 'm1', by: 'Álvaro', date: '2026-12-17', card: null };
  beforeEach(() => {
    mockPlan = {
      milestones: [milestone('android', { title: 'Android en la tienda' })],
      tasks: [
        task('reels', { title: 'Reels del lanzamiento', proposal: true, proposedBy: 'Dirección', origin: audio, owner: { kind: 'agent', agentId: 'mk', slug: 'marketing' }, milestone: 'android' }),
        task('gestoria', { title: 'Pedir el cierre a la gestoría', proposal: true, proposedBy: 'Dirección', origin: audio, owner: { kind: 'person', userId: 'u', name: 'Jaime' } }),
        task('huawei', { title: 'Mirar la tienda de Huawei', proposal: true, proposedBy: 'Dirección', origin: audio, doubt: 'Lo dijo con un «igual» y un «no sé».' }),
      ],
    };
  });

  it('comes with the doubtful one unticked and says the unticked are discarded', async () => {
    await render(<Proposals />);
    expect(await screen.findByText('Del audio de Álvaro · ayer')).toBeTruthy();
    expect(screen.getByText('Lo dijo con un «igual» y un «no sé».')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Mirar la tienda de Huawei' }).props.accessibilityState.checked).toBe(false);
    expect(screen.getByText('Guardar 2')).toBeTruthy();
    expect(screen.getByTestId('plan-review-footnote').props.children).toBe('La que no está marcada se descarta.');
  });

  it('saves the ticked with the person’s changes and discards the rest, at once', async () => {
    await render(<Proposals />);
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Reels del lanzamiento' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Mirar la tienda de Huawei' }));
    await fireEvent.press(screen.getByTestId('plan-proposal-owner-huawei'));
    await fireEvent.press(screen.getByTestId('plan-proposal-owner-huawei-person:u2'));
    await fireEvent.press(screen.getByTestId('plan-review-save'));
    await waitFor(() =>
      expect(mockAnswer).toHaveBeenCalledWith(engine, 'o', {
        accept: [{ id: 'gestoria' }, { id: 'huawei', owner: { kind: 'person', userId: 'u2' } }],
        discard: ['reels'],
        acceptMilestones: [],
        discardMilestones: [],
      }),
    );
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });
});

describe('«Revisar», a long list', () => {
  it('answers in parts the engine takes, the milestones first', async () => {
    const trello = { kind: 'trello' as const, messageId: null, by: 'Jaime', date: '2026-12-17', card: null };
    mockPlan = {
      milestones: [milestone('lanzar', { title: 'Lanzar', proposal: true, proposedBy: 'Jaime', origin: trello })],
      tasks: Array.from({ length: 60 }, (_, i) => task(`t${i}`, { title: `Tarjeta ${i}`, proposal: true, proposedBy: 'Jaime', origin: trello })),
    };
    await render(<Proposals />);
    await fireEvent.press(await screen.findByTestId('plan-review-save'));
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledTimes(2));
    const [first, second] = mockAnswer.mock.calls.map((c) => c[2] as { accept: { id: string }[]; acceptMilestones: string[] });
    expect(first!.acceptMilestones).toEqual(['lanzar']);
    expect(first!.accept).toHaveLength(49);
    expect(second!.accept).toHaveLength(11);
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });
});

describe('a milestone', () => {
  beforeEach(() => {
    mockPlan = { milestones: [milestone('android', { title: 'Android en la tienda', month: '2026-12', due: '2026-12-24' })], tasks: [] };
  });

  it('is written new with its month', async () => {
    await render(<MilestoneScreen />);
    await fireEvent.changeText(await screen.findByTestId('plan-milestone-title'), 'Primeros 10 clientes');
    await fireEvent.press(screen.getByTestId('plan-month-2027-01'));
    await fireEvent.press(screen.getByTestId('plan-milestone-save'));
    await waitFor(() => expect(mockCreateMilestone).toHaveBeenCalledWith(engine, 'o', { title: 'Primeros 10 clientes', month: '2027-01', due: null, explanation: null }));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });

  it('sends only what changed, and has nothing to save while nothing did', async () => {
    mockParams = { id: 'android' };
    await render(<MilestoneScreen />);
    const save = await screen.findByTestId('plan-milestone-save');
    expect(save.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('plan-milestone-title'), 'Android en Google Play');
    await fireEvent.press(screen.getByTestId('plan-milestone-save'));
    await waitFor(() => expect(mockUpdateMilestone).toHaveBeenCalledWith(engine, 'o', 'android', { title: 'Android en Google Play' }));
  });

  it('is closed only once confirmed', async () => {
    mockParams = { id: 'android' };
    await render(<MilestoneScreen />);
    await fireEvent.press(await screen.findByTestId('plan-milestone-close'));
    expect(mockUpdateMilestone).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('plan-milestone-close-confirm'));
    await waitFor(() => expect(mockUpdateMilestone).toHaveBeenCalledWith(engine, 'o', 'android', { closed: true }));
  });
});
