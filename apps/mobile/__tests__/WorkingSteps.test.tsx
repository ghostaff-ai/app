import { fireEvent, render, screen } from '@testing-library/react-native';
import { legacyStep, type StepItem } from '@ghostaff/shared';
import { WorkingSteps } from '@/components/chat/working/WorkingSteps';

// The line an agent's reply carries about what it does (agent-working-look.md,
// decision 2): live while it works, and both open to the list of its steps.

const words = (xs: string[]) => xs.map(legacyStep);
const steps = words(['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo']);

describe('WorkingSteps', () => {
  it('says what it is doing now and opens the steps so far', async () => {
    await render(<WorkingSteps steps={steps} state="working" hasText={false} still />);
    expect(screen.getByText('Buscando en el correo')).toBeTruthy();
    expect(screen.queryByText('Leyendo la conversación')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Buscando en el correo. Ver lo que está haciendo' }));
    expect(screen.getByText('Leyendo la conversación')).toBeTruthy();
    expect(screen.getByLabelText('Hecho: Leyendo la conversación')).toBeTruthy();
    expect(screen.getByLabelText('Ahora: Buscando en el correo')).toBeTruthy();
  });

  it('once finished, counts its steps and how long it took, and opens them', async () => {
    await render(<WorkingSteps steps={words(['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo', '9 s'])} state="done" hasText still />);
    expect(screen.getByText('3 pasos · 9 s')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '3 pasos · 9 s. Ver lo que ha hecho' }));
    expect(screen.getByLabelText('Hecho: Buscando en el correo')).toBeTruthy();
  });

  it('says «Hecho» when there was one step', async () => {
    await render(<WorkingSteps steps={words(['Trabajando en ello', 'Hecho'])} state="done" hasText still />);
    expect(screen.getByText('Hecho')).toBeTruthy();
  });

  it('says so when it could not finish', async () => {
    await render(<WorkingSteps steps={steps} state="failed" hasText={false} still />);
    expect(screen.getByText('No ha podido terminar')).toBeTruthy();
  });

  it('says nothing for a reply with no steps', async () => {
    const { toJSON } = await render(<WorkingSteps steps={[]} state="done" hasText still />);
    expect(toJSON()).toBeNull();
  });

  it('while it waits for an AI account, says so whole and does not open', async () => {
    const said = 'Las cuentas de IA de la organización han llegado a su límite de uso. Te contesto mañana a las 9:00, sin que tengas que escribir nada';
    await render(<WorkingSteps steps={[{ text: said, kind: 'paused' }]} state="working" hasText={false} paused still={false} />);
    expect(screen.getByText(said)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says what each step looked at, once opened', async () => {
    const items: StepItem[] = [
      { text: 'Leyendo la conversación', kind: 'conversation' },
      { text: 'Buscando en el correo', kind: 'mail', detail: 'facturas de la gestoría' },
      { text: 'Escribiendo', kind: 'writing' },
    ];
    await render(<WorkingSteps steps={items} state="working" hasText still />);
    expect(screen.queryByText('facturas de la gestoría')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Escribiendo. Ver lo que está haciendo' }));
    expect(screen.getByText('facturas de la gestoría')).toBeTruthy();
    expect(screen.getByLabelText('Hecho: Buscando en el correo, facturas de la gestoría')).toBeTruthy();
  });
});
