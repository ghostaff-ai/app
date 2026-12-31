import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PixelRatio, TextInput } from 'react-native';
import Navegador from '@/app/(app)/navegador/[handoff]';
import { finger } from '@/test/touches';

// The live view of the agent's browser tab (browser-live-view.md, «The phone's screen»): it joins the hand-off,
// draws the frames the runner streams, sends the person's touches and typing back, and ends with «Listo» or
// «No puedo». The relay is the real service over a fake Realtime channel, so what goes on the wire is asserted.

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({
  Link: jest.requireActual('../test/routerLink').Link, router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: () => ({ handoff: 'h1' }),
}));

// A Realtime channel the test drives (test/fakeRelay.ts).
jest.mock('@/lib/supabase', () => require('@/test/fakeRelay').fakeRelayClient());

const NOW = new Date('2026-12-20T10:00:00.000Z');
const LIVE = {
  id: 'h1',
  agentId: 'a1',
  motivo: 'Inicia sesión en Ashby por mí',
  status: 'live',
  openBy: new Date(NOW.getTime() + 5 * 60_000).toISOString(),
  controlUntil: new Date(NOW.getTime() + 12 * 60_000).toISOString(),
  reason: null,
};

jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      joinHandoff: jest.fn(),
      readHandoff: jest.fn(),
      endHandoff: jest.fn(),
    },
    { real: ['openHandoffRelay'] },
  ),
);
const services = jest.requireMock('@ghostaff/shared/services');
const { supabase, relay } = jest.requireMock('@/lib/supabase');
const { router } = jest.requireMock('expo-router');
const TextInputProto = (TextInput as unknown as { prototype: { focus: jest.Mock; blur: jest.Mock } }).prototype;

const PAGE = 'navegador-pagina';
const HIDDEN_INPUT = 'Escribir en la página';

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  relay.reset();
  router.canGoBack.mockReturnValue(true);
  services.joinHandoff.mockResolvedValue(LIVE);
  services.readHandoff.mockResolvedValue(LIVE);
  services.endHandoff.mockImplementation(async (_c: unknown, _id: string, o: { done: boolean }) => ({ ...LIVE, status: o.done ? 'done' : 'cancelled' }));
});
afterEach(() => jest.useRealTimers());

/** Opens the screen, lays out the page's area (390.4 × 700) and lets the channel subscribe. */
async function open() {
  await render(<Navegador />);
  await act(async () => {});
  await fireEvent(screen.getByTestId(PAGE), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390.4, height: 700 } } });
  await act(async () => relay.status('SUBSCRIBED'));
}

const frame = (seq: number, jpeg = `JPEG${seq}`) => act(async () => relay.hear('frame', { seq, jpeg, width: 780, height: 1400 }));

it('joins on mount, then shows the page full screen under one bar with the motivo, the time left, «Listo» and «No puedo»', async () => {
  await open();
  expect(services.joinHandoff).toHaveBeenCalledWith(supabase, 'h1');
  expect(relay.opened).toEqual(['handoff:h1']);
  expect(screen.getByText('Inicia sesión en Ashby por mí')).toBeOnTheScreen();
  expect(screen.getByText('Te queda 12 min')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Listo' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'No puedo' })).toBeOnTheScreen();
  // The phone's screen, in whole CSS pixels: the runner sizes the tab to it.
  expect(relay.said('hello')).toEqual([{ width: 390, height: 700, dpr: PixelRatio.get() }]);

  await frame(1, 'AAAA');
  const image = screen.getByTestId('navegador-frame');
  expect(image.props.source).toEqual({ uri: 'data:image/jpeg;base64,AAAA' });
  expect(image.props.style).toEqual(expect.objectContaining({ width: 390, height: 700 }));
});

it('each shown frame sends seen', async () => {
  await open();
  await frame(1);
  await frame(2);
  expect(relay.said('seen')).toEqual([{ seq: 1 }, { seq: 2 }]);
  expect(screen.getByTestId('navegador-frame').props.source).toEqual({ uri: 'data:image/jpeg;base64,JPEG2' });
});

it('a tap goes to the runner whole, a drag as it happens, kept inside the page', async () => {
  await open();
  await frame(1);
  const tap = await finger(screen.getByTestId(PAGE), { x: 100, y: 200 });
  await tap.up();
  const drag = await finger(screen.getByTestId(PAGE), { x: 120, y: 600 });
  await drag.to(0, -150);
  expect(relay.said('input').slice(1)).toEqual([{ kind: 'down', x: 120, y: 600 }, { kind: 'move', x: 120, y: 450 }]);
  await drag.to(0, -700);
  await drag.up();
  expect(relay.said('input')).toEqual([
    { kind: 'tap', x: 100, y: 200 },
    { kind: 'down', x: 120, y: 600 },
    { kind: 'move', x: 120, y: 450 },
    { kind: 'move', x: 120, y: 0 },
    { kind: 'up' },
  ]);
});

it('the keyboard takes its room from the page: the runner is told the new size once it settles, on the same channel', async () => {
  await open();
  await frame(1);
  const layout = (height: number) => fireEvent(screen.getByTestId(PAGE), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390.4, height } } });
  for (const height of [600, 500, 400]) await layout(height);
  expect(relay.said('hello')).toHaveLength(1);
  await act(async () => jest.advanceTimersByTime(150));
  expect(relay.said('hello').slice(1)).toEqual([{ width: 390, height: 400, dpr: PixelRatio.get() }]);
  expect(relay.opened).toEqual(['handoff:h1']);
  // Until the runner's next frame, the one there keeps its shape.
  expect(screen.getByTestId('navegador-frame').props.style).toEqual(expect.objectContaining({ width: 390, height: 700 }));
});

it('«Listo» ends it done, says end and leaves', async () => {
  await open();
  await frame(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Listo' }));
  expect(services.endHandoff).toHaveBeenCalledWith(supabase, 'h1', { done: true });
  expect(relay.said('end')).toEqual([{}]);
  expect(relay.removed).toBe(1);
  expect(router.back).toHaveBeenCalled();
});

it('«No puedo» asks an optional reason in one line, then ends with done: false', async () => {
  await open();
  await fireEvent.press(screen.getByRole('button', { name: 'No puedo' }));
  const why = screen.getByLabelText('Por qué no puedes (opcional)');
  expect(why.props.multiline).toBeFalsy();
  expect(why.props.maxLength).toBe(200);
  await fireEvent.changeText(why, 'No me llega el código');
  await fireEvent.press(screen.getByRole('button', { name: 'Devolver' }));
  expect(services.endHandoff).toHaveBeenCalledWith(supabase, 'h1', { done: false, reason: 'No me llega el código' });
  expect(relay.said('end')).toEqual([{}]);
  expect(relay.removed).toBe(1);
  expect(router.back).toHaveBeenCalled();
});

it('«No puedo» with no reason ends with done: false alone; «Seguir» takes it back', async () => {
  await open();
  await fireEvent.press(screen.getByRole('button', { name: 'No puedo' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Seguir' }));
  expect(screen.queryByLabelText('Por qué no puedes (opcional)')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'No puedo' }));
  await fireEvent.changeText(screen.getByLabelText('Por qué no puedes (opcional)'), '   ');
  await fireEvent.press(screen.getByRole('button', { name: 'Devolver' }));
  expect(services.endHandoff).toHaveBeenCalledWith(supabase, 'h1', { done: false });
});

it('an end the database refuses keeps the page and says so', async () => {
  services.endHandoff.mockRejectedValueOnce(new Error('network'));
  await open();
  await frame(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Listo' }));
  expect(screen.getByText('No se ha podido terminar. Inténtalo otra vez.')).toBeOnTheScreen();
  expect(relay.said('end')).toEqual([]);
  expect(relay.removed).toBe(0);
  expect(screen.getByTestId('navegador-frame')).toBeOnTheScreen();
});

it('focus { editable: true } raises the keyboard on a hidden input; what is typed goes as text, Enter/Backspace/Tab as keys', async () => {
  await open();
  await frame(1);
  await act(async () => relay.hear('focus', { editable: true, password: true }));
  expect(TextInputProto.focus).toHaveBeenCalledTimes(1);
  const input = screen.getByLabelText(HIDDEN_INPUT);
  expect(input.props.secureTextEntry).toBe(true);

  await fireEvent.changeText(input, 'sécret😀');
  await fireEvent(input, 'keyPress', { nativeEvent: { key: 'Backspace' } });
  await fireEvent.changeText(input, 'sécret');
  await fireEvent(input, 'keyPress', { nativeEvent: { key: 'Tab' }, preventDefault: jest.fn() });
  await fireEvent(input, 'keyPress', { nativeEvent: { key: 'a' } });
  await fireEvent(input, 'submitEditing');
  expect(relay.said('input')).toEqual([
    { kind: 'text', text: 'sécret😀' },
    { kind: 'key', key: 'Backspace' },
    { kind: 'key', key: 'Tab' },
    { kind: 'key', key: 'Enter' },
  ]);
  // Nothing typed is drawn, nor held in the screen's state.
  expect(screen.queryByText('sécret😀')).toBeNull();
  expect(input.props.value).toBeUndefined();

  await act(async () => relay.hear('focus', { editable: true, password: false }));
  expect(screen.getByLabelText(HIDDEN_INPUT).props.secureTextEntry).toBe(false);
  await act(async () => relay.hear('focus', { editable: false, password: false }));
  expect(TextInputProto.blur).toHaveBeenCalledTimes(1);
});

// Recruitee's salary, 2026-12: typing 90000 left «990900900090000» in the field.
it('typing letter by letter sends each letter once, and closing the keyboard starts from an empty input', async () => {
  await open();
  await act(async () => relay.hear('focus', { editable: true, password: false }));
  for (const text of ['9', '90', '900']) await fireEvent.changeText(screen.getByLabelText(HIDDEN_INPUT), text);
  expect(relay.said('input')).toEqual(['9', '0', '0'].map((text) => ({ kind: 'text', text })));

  await fireEvent(screen.getByLabelText(HIDDEN_INPUT), 'blur');
  await fireEvent.changeText(screen.getByLabelText(HIDDEN_INPUT), '900');
  expect(relay.said('input').slice(3)).toEqual([{ kind: 'text', text: '900' }]);
});

it('text longer than one input goes in pieces of at most MAX_TEXT_INPUT, never splitting a character', async () => {
  await open();
  await act(async () => relay.hear('focus', { editable: true, password: false }));
  const pasted = `${'a'.repeat(999)}😀${'b'.repeat(1500)}`;
  await fireEvent.changeText(screen.getByLabelText(HIDDEN_INPUT), pasted);
  const texts = (relay.said('input') as Array<{ kind: string; text: string }>).map((i) => i.text);
  expect(texts.length).toBe(3);
  expect(texts.every((t) => t.length <= 1000)).toBe(true);
  expect(texts.join('')).toBe(pasted);
  expect(texts[0]).toBe('a'.repeat(999));
});

it('the keyboard button raises it whatever the focus says (a field inside a CAPTCHA frame)', async () => {
  await open();
  await frame(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Abrir el teclado' }));
  expect(TextInputProto.focus).toHaveBeenCalledTimes(1);
  await act(async () => relay.hear('focus', { editable: false, password: false }));
  expect(TextInputProto.blur).not.toHaveBeenCalled();
  // Once the person closes the keyboard, the page's focus leads again.
  await fireEvent(screen.getByLabelText(HIDDEN_INPUT), 'blur');
  await act(async () => relay.hear('focus', { editable: false, password: false }));
  expect(TextInputProto.blur).toHaveBeenCalledTimes(1);
});

describe('the page’s <select>s, dates and windows', () => {
  const option = (index: number, label: string, o: object = {}) => ({ index, label, group: null, selected: false, disabled: false, ...o });
  const hearControl = (control: object) => act(async () => relay.hear('control', control));

  it('a <select> is picked in the phone’s own list, over the page', async () => {
    await open();
    await frame(1);
    await hearControl({ id: 4, kind: 'select', label: 'País', multiple: false, options: [option(0, 'España', { selected: true }), option(1, 'Francia'), option(2, 'Italia', { disabled: true })] });
    expect(TextInputProto.blur).toHaveBeenCalled();
    expect(screen.getByText('País')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'España' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Italia' })).toBeDisabled();
    expect(screen.queryByLabelText('Buscar una opción')).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'Francia' }));
    expect(relay.said('input')).toEqual([{ kind: 'choose', control: 4, options: [1] }]);
    expect(screen.queryByTestId('navegador-control')).toBeNull();
  });

  it('a long list has a search that minds neither case nor accents', async () => {
    await open();
    await hearControl({ id: 1, kind: 'select', label: '', multiple: false, options: [...Array.from({ length: 12 }, (_, i) => option(i, `País ${i}`)), option(12, 'México')] });
    await fireEvent.changeText(screen.getByLabelText('Buscar una opción'), 'mexi');
    expect(screen.queryByRole('radio', { name: 'País 0' })).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'México' }));
    expect(relay.said('input')).toEqual([{ kind: 'choose', control: 1, options: [12] }]);
  });

  it('one of several options is sent whole, once the person says so', async () => {
    await open();
    await hearControl({ id: 1, kind: 'select', label: 'Idiomas', multiple: true, options: [option(0, 'Español', { selected: true }), option(1, 'Inglés'), option(2, 'Francés')] });
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Francés' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Inglés' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Español' }));
    expect(relay.said('input')).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Elegir' }));
    expect(relay.said('input')).toEqual([{ kind: 'choose', control: 1, options: [1, 2] }]);
  });

  it('a date is typed by its digits, goes as the page holds it, and «Cancelar» sends nothing', async () => {
    await open();
    const birth = { id: 2, kind: 'date', label: 'Nacimiento', field: 'date', value: '' };
    await hearControl(birth);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByTestId('navegador-control')).toBeNull();
    await hearControl({ ...birth, id: 3 });
    await fireEvent.changeText(screen.getByLabelText('Fecha'), '31041990');
    expect(screen.getByText('Esa fecha u hora no existe.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Poner' }));
    expect(relay.said('input')).toEqual([]);
    await fireEvent.changeText(screen.getByLabelText('Fecha'), '17051990');
    expect(screen.getByLabelText('Fecha').props.value).toBe('17/05/1990');
    await fireEvent.press(screen.getByRole('button', { name: 'Poner' }));
    expect(relay.said('input')).toEqual([{ kind: 'fill', control: 3, value: '1990-05-17' }]);
  });

  it('a window the page opens can be closed from the bar, and takes down a control of the one before', async () => {
    await open();
    await frame(1);
    await hearControl({ id: 1, kind: 'select', label: 'País', multiple: false, options: [option(0, 'España')] });
    await act(async () => relay.hear('frame', { seq: 2, jpeg: 'POPUP', width: 390, height: 700, popup: true }));
    expect(screen.queryByTestId('navegador-control')).toBeNull();
    expect(screen.getByText('Ventana nueva · 12 min')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'No puedo' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
    expect(relay.said('input')).toEqual([{ kind: 'close' }]);
    await frame(3);
    expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'No puedo' })).toBeOnTheScreen();
  });
});

describe('«Pegar enlace»', () => {
  const field = () => screen.queryByLabelText('Enlace que te ha llegado');
  const paste = async (url: string) => {
    await fireEvent.press(screen.getByRole('button', { name: 'Pegar enlace' }));
    await fireEvent.changeText(field()!, url);
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir' }));
  };

  it('sends the link to the agent’s browser and closes once it opens there', async () => {
    await open();
    await frame(1);
    await paste(' https://ashbyhq.com/confirm?t=1 ');
    expect(relay.said('input')).toEqual([{ kind: 'open', url: 'https://ashbyhq.com/confirm?t=1' }]);
    expect(field()).toBeOnTheScreen();
    await act(async () => relay.hear('link', { opened: true }));
    expect(field()).toBeNull();
    expect(screen.getByRole('button', { name: 'Listo' })).toBeOnTheScreen();
  });

  it('one refused, or never answered, says so, keeps what was pasted and can be sent again', async () => {
    await open();
    await paste('https://otra.example/');
    await act(async () => relay.hear('link', { opened: false }));
    expect(screen.getByText('Ese enlace no es de la web que tienes abierta.')).toBeOnTheScreen();
    expect(field()!.props.value).toBe('https://otra.example/');
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir' }));
    await act(async () => jest.advanceTimersByTime(8_000));
    expect(screen.getByText('No se ha podido abrir. Inténtalo otra vez.')).toBeOnTheScreen();
    expect(relay.said('input')).toHaveLength(2);
  });

  it('«Cancelar» sends nothing, and an old refusal is not shown next time', async () => {
    await open();
    await paste('https://otra.example/');
    await act(async () => relay.hear('link', { opened: false }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pegar enlace' }));
    expect(field()!.props.value).toBe('');
    expect(screen.queryByText('Ese enlace no es de la web que tienes abierta.')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir' }));
    expect(relay.said('input')).toHaveLength(1);
  });
});

it('rejoining says hello again', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await open();
    await frame(1);
    // The phone's network drops (a lift, a tunnel) and the channel rejoins on its own.
    await act(async () => relay.status('CHANNEL_ERROR'));
    await act(async () => relay.status('SUBSCRIBED'));
    expect(relay.said('hello')).toEqual([
      { width: 390, height: 700, dpr: PixelRatio.get() },
      { width: 390, height: 700, dpr: PixelRatio.get() },
    ]);
    await frame(2);
    expect(screen.getByTestId('navegador-frame').props.source).toEqual({ uri: 'data:image/jpeg;base64,JPEG2' });
    expect(relay.opened).toEqual(['handoff:h1']);
  } finally {
    warn.mockRestore();
  }
});

it('a hand-off that is not yours shows «Este navegador no es para ti» and no frame', async () => {
  services.joinHandoff.mockRejectedValue(new Error('this hand-off is not yours'));
  services.readHandoff.mockResolvedValue(null);
  await render(<Navegador />);
  await act(async () => {});
  expect(screen.getByText('Este navegador no es para ti')).toBeOnTheScreen();
  expect(screen.queryByTestId(PAGE)).toBeNull();
  expect(screen.queryByTestId('navegador-frame')).toBeNull();
  expect(relay.opened).toEqual([]);
});

it.each(['done', 'expired'] as const)('%s, read every 5 s, shows «Ya ha terminado» and a button back to the chat', async (status) => {
  router.canGoBack.mockReturnValue(false);
  await open();
  await frame(1);
  services.readHandoff.mockResolvedValue({ ...LIVE, status });
  await act(async () => jest.advanceTimersByTime(4_999));
  expect(screen.queryByText('Ya ha terminado')).toBeNull();
  await act(async () => jest.advanceTimersByTime(1));
  expect(services.readHandoff).toHaveBeenCalledWith(supabase, 'h1');
  expect(screen.getByText('Ya ha terminado')).toBeOnTheScreen();
  expect(screen.queryByTestId('navegador-frame')).toBeNull();
  expect(relay.removed).toBe(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Volver al chat' }));
  expect(router.replace).toHaveBeenCalledWith('/chat/a1');
});

it('a hand-off already over when opened says so at once', async () => {
  services.joinHandoff.mockRejectedValue(new Error('this hand-off is over'));
  services.readHandoff.mockResolvedValue({ ...LIVE, status: 'expired' });
  await render(<Navegador />);
  await act(async () => {});
  expect(screen.getByText('Ya ha terminado')).toBeOnTheScreen();
  expect(relay.opened).toEqual([]);
});

it.each([
  ['waiting past its time to open', { status: 'waiting', openBy: new Date(NOW.getTime() - 1_000).toISOString(), controlUntil: null }],
  ['live past its control', { status: 'live', controlUntil: new Date(NOW.getTime() - 1_000).toISOString() }],
])('a hand-off %s, not yet closed by the tick, is over: no «Reintentar» that never works', async (_, row) => {
  services.joinHandoff.mockRejectedValue(new Error('this hand-off is over'));
  services.readHandoff.mockResolvedValue({ ...LIVE, ...row });
  await render(<Navegador />);
  await act(async () => {});
  expect(screen.getByText('Ya ha terminado')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
});

it('a join that fails for the network says so and tries again', async () => {
  services.joinHandoff.mockRejectedValueOnce(new Error('network'));
  services.readHandoff.mockRejectedValueOnce(new Error('network'));
  await render(<Navegador />);
  await act(async () => {});
  expect(screen.getByText('No se ha podido abrir el navegador')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  await act(async () => {});
  expect(services.joinHandoff).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId(PAGE)).toBeOnTheScreen();
});

it('leaving the screen leaves the relay and stops reading', async () => {
  await open();
  await frame(1);
  await screen.unmount();
  expect(relay.removed).toBe(1);
  services.readHandoff.mockClear();
  await act(async () => jest.advanceTimersByTime(20_000));
  expect(services.readHandoff).not.toHaveBeenCalled();
});
