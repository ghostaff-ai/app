import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import NotFound from '@/app/+not-found';

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));

it('says in Spanish that an address leads nowhere, with a way out', async () => {
  await render(<NotFound />);
  expect(screen.getByText('Esta página no existe')).toBeTruthy();
  await fireEvent.press(screen.getByText('Ir al inicio'));
  expect(router.replace).toHaveBeenCalledWith('/');
});
