import type { Agent, AgentPhoto, Block } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AreaGoals, areaGoals } from '@/components/photo/AreaGoals';

// «Cómo va cada área» on Empresa (agent-photo.md PR 3).

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const agent = (id: string, name: string, ghost: Agent['ghost']): Agent => ({ id, name, ghost, orgId: 'o', department: 'finanzas' }) as unknown as Agent;
const goal = (title: string, last: number): Block => ({
  kind: 'goal',
  title,
  unit: '%',
  base: 20,
  from: '2026-01-01',
  target: 40,
  by: '2026-12-31',
  points: [
    ['2026-01-01', 20],
    ['2026-07-02', last],
  ],
});
const photo = (agentId: string, blocks: Block[]): AgentPhoto => ({ agentId, blocks, proposal: null, archived: [], skipped: [], updatedAt: '2026-11-28T08:00:00Z', error: null, settings: { order: [], widgets: [] } });

const cuentas = agent('c', 'Cuentas', 'finanzas');
const redes = agent('r', 'Redes', 'redes');
const legal = agent('l', 'Legal', 'base');

describe('areaGoals', () => {
  it('takes each agent’s first goal, in the agents’ order, and leaves out those with none', () => {
    const rows = areaGoals(
      [cuentas, redes, legal],
      [photo('r', [{ kind: 'figure', title: 'x', value: 1, unit: null, change: null, period: null }, goal('Seguidores', 35)]), photo('c', [goal('Cuadrado', 25)]), photo('l', [])],
    );
    expect(rows.map((r) => [r.agent.name, r.goal.title])).toEqual([
      ['Cuentas', 'Cuadrado'],
      ['Redes', 'Seguidores'],
    ]);
  });
});

describe('AreaGoals', () => {
  it('shows each area against its path, and opens the agent', async () => {
    await render(<AreaGoals agents={[cuentas, redes]} photos={[photo('c', [goal('Cuadrado', 25)]), photo('r', [goal('Seguidores', 35)])]} />);
    expect(screen.getByText('Cómo va cada área')).toBeOnTheScreen();
    expect(screen.getByText('Por debajo')).toBeOnTheScreen();
    expect(screen.getByText('Por encima')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('area-c'));
    expect(router.push).toHaveBeenCalledWith('/chat/c?ver=widgets');
  });

  it('is not there when no agent keeps a goal', async () => {
    await render(<AreaGoals agents={[cuentas]} photos={[]} />);
    expect(screen.queryByTestId('area-goals')).toBeNull();
  });
});
