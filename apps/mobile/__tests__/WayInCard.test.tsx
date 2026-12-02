import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { WayInRow } from '@ghostaff/shared';
import { WayInCard, type WayInControls } from '@/components/chat/WayInCard';

const controls = (row?: WayInRow) => {
  const calls: Array<[string, string]> = [];
  const c: WayInControls = {
    row: () => row,
    go: async (way) => {
      calls.push(['go', way]);
    },
    answer: async (way, a) => {
      calls.push([a, way]);
    },
  };
  return { c, calls };
};

describe('Dirección proposing a way in', () => {
  it('shows the benefit, and «Vamos» takes a connection to its page', async () => {
    const { c, calls } = controls();
    await render(<WayInCard part={{ type: 'way_in', way: 'correo', benefit: 'Cada mañana te digo qué pide respuesta.' }} controls={c} />);
    expect(screen.getByText('Cada mañana te digo qué pide respuesta.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('way-in-go'));
    await waitFor(() => expect(calls).toEqual([['go', 'correo']]));
  });

  it('opens the steps of a way that has them, and «Ya está» marks it done', async () => {
    const { c, calls } = controls();
    await render(<WayInCard part={{ type: 'way_in', way: 'compartir', benefit: 'Me pasas cualquier cosa en dos toques.' }} controls={c} />);
    fireEvent.press(screen.getByTestId('way-in-go'));
    await waitFor(() => expect(screen.getByTestId('way-in-done')).toBeTruthy());
    expect(screen.getByText(/toca el botón de compartir/)).toBeTruthy();
    fireEvent.press(screen.getByTestId('way-in-done'));
    await waitFor(() => expect(calls).toEqual([['yes', 'compartir'], ['done', 'compartir']]));
  });

  it('goes quiet after a no, and is only read while Dirección writes', async () => {
    await render(<WayInCard part={{ type: 'way_in', way: 'correo', benefit: 'x' }} controls={controls({ way: 'correo', offeredAt: '', answer: 'no' }).c} />);
    expect(screen.getByText('Vale. No te lo vuelvo a proponer.')).toBeTruthy();
    expect(screen.queryByTestId('way-in-go')).toBeNull();
    screen.unmount();
    await render(<WayInCard part={{ type: 'way_in', way: 'correo', benefit: 'x' }} controls={controls().c} writing />);
    expect(screen.queryByTestId('way-in-go')).toBeNull();
  });
});
