import type { AgentPhoto } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AgentSwitch, GoalStrip } from '@/components/agent/AgentSwitch';

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));

const photo = (blocks: AgentPhoto['blocks']): AgentPhoto => ({ agentId: 'p', blocks, proposal: null, skipped: [], updatedAt: '2026-12-09T00:00:00Z', error: null }) as AgentPhoto;

beforeEach(() => jest.mocked(router.replace).mockClear());

describe('AgentSwitch', () => {
  it('replaces the desk with the chat and back, so the back arrow still leads to Equipo', async () => {
    await render(<AgentSwitch agentId="p" at="desk" />);
    await fireEvent.press(screen.getByTestId('agent-write'));
    expect(router.replace).toHaveBeenCalledWith('/chat/p');
    await render(<AgentSwitch agentId="p" at="chat" />);
    await fireEvent.press(screen.getByTestId('agent-desk'));
    expect(router.replace).toHaveBeenCalledWith('/agente/p');
  });
});

describe('GoalStrip', () => {
  it('keeps the agent’s goal under the switch and opens its desk', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-09T15:00:00'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    const goal = { kind: 'goal' as const, title: 'Nuevos que juegan', unit: '%', base: 0, from: '2026-12-01', target: 9, by: '2027-01-04', points: [['2026-12-09', 2.9]] as [string, number][] };
    await render(<GoalStrip agentId="p" photo={photo([goal])} />);
    expect(screen.getByText(/Nuevos que juegan/)).toBeOnTheScreen();
    expect(screen.getByText('2,9 % de 9 %')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('chat-goal'));
    expect(router.replace).toHaveBeenCalledWith('/agente/p');
    jest.useRealTimers();
  });

  it('is not there when the photo keeps no goal', async () => {
    await render(<GoalStrip agentId="p" photo={photo([{ kind: 'figure', title: 'Caja', value: 8420, unit: '€', change: null, period: null }])} />);
    expect(screen.queryByTestId('chat-goal')).toBeNull();
    await render(<GoalStrip agentId="p" photo={null} />);
    expect(screen.queryByTestId('chat-goal')).toBeNull();
  });
});
