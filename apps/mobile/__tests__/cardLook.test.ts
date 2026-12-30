import { cardLook } from '@/components/decision/look';

const plain = { kind: 'precio', highStakes: false, options: [] };
const two = [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }];
const label = (more: Partial<Parameters<typeof cardLook>[0]>) => cardLook({ ...plain, ...more }).label;

describe('the look of a card', () => {
  it('is what the agent says it asks for', () => {
    expect(label({ asksFor: 'course' })).toBe('Elegir rumbo');
    expect(label({ asksFor: 'approval', options: two })).toBe('Dar el visto bueno');
    expect(label({ asksFor: 'money' })).toBe('Dinero');
  });

  it('is a course with options and an approval with a yes or no, when the agent said nothing', () => {
    expect(label({ options: two })).toBe('Elegir rumbo');
    expect(label({ asksFor: null })).toBe('Dar el visto bueno');
    expect(label({ kind: 'accion' })).toBe('Dar el visto bueno');
  });

  it('is what the card is before what it asks for, since that changes how it is answered', () => {
    expect(label({ highStakes: true, asksFor: 'money' })).toBe('Con cuidado');
    expect(label({ toDo: true, asksFor: 'money' })).toBe('Te toca a ti');
    expect(label({ kind: 'regla' })).toBe('Firmar una regla');
  });

  it('never gives two looks the same colour', () => {
    const looks = [{ asksFor: 'course' as const }, { asksFor: 'approval' as const }, { asksFor: 'money' as const }, { highStakes: true }, { toDo: true }, { kind: 'regla' }];
    expect(new Set(looks.map((l) => cardLook({ ...plain, ...l }).hue)).size).toBe(looks.length);
  });
});
