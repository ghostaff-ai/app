import { fireEvent, render, screen } from '@testing-library/react-native';
import { Sidebar } from '@/components/Sidebar';

// The desktop's sidebar folds to a rail of its icons (resizable-panes.md,
// decision 2): every entry still there by its name, and the badge on Decisiones.

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: unknown }) => children,
  router: { push: jest.fn() },
  usePathname: () => '/',
}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({
  useActiveOrg: () => ({ active: { id: 'o1', name: 'Órdago', kind: 'company', logoPath: null, role: 'owner' } }),
}));
jest.mock('@/lib/profile/ProfileContext', () => ({ useProfile: () => ({ profile: { fullName: 'Ana Pérez' } }) }));
jest.mock('@/lib/hooks/useDecisions', () => ({
  useInbox: () => ({ decisions: [{ answer: null }, { answer: null }], reload: async () => {} }),
}));
jest.mock('@/lib/hooks/useTrays', () => ({ useTrayCount: () => ({ count: 1, reload: async () => {} }) }));
jest.mock('@/lib/avatars', () => ({ usePhotoUrl: () => null }));

describe('Sidebar', () => {
  it('folds to a rail and opens again', async () => {
    await render(<Sidebar />);
    expect(screen.getByText('Equipo')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Plegar la barra lateral' }));

    expect(screen.queryByText('Equipo')).toBeNull();
    for (const name of ['Equipo', 'Empresa', 'Conexiones', 'Memoria', 'Registro'])
      expect(screen.getByRole('link', { name })).toBeTruthy();
    // The link's own label is all a screen reader hears of it, so the count goes in it.
    expect(screen.getByRole('link', { name: 'Decisiones, 3 te esperan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Órdago. Cambiar de espacio' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir la barra lateral' }));
    expect(screen.getByText('Equipo')).toBeTruthy();
  });
});
