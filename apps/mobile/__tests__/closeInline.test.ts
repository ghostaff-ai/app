import { closeInline } from '@/components/chat/working/closeInline';

// While a reply flows in, the words shown so far can stop inside a bold, a code
// span or a link (agent-working-look.md, decision 3). Closing what is still open
// keeps the reader from seeing «**» or «[» until the rest arrives.

describe('closeInline', () => {
  it('closes a bold that is still open', () => {
    expect(closeInline('Le debemos **1.240')).toBe('Le debemos **1.240**');
  });

  it('closes what is open, innermost first', () => {
    expect(closeInline('a **b *c')).toBe('a **b *c***');
    expect(closeInline('a ~~b')).toBe('a ~~b~~');
  });

  it('closes a code span, and reads nothing inside it as a marker', () => {
    expect(closeInline('mira `npm i')).toBe('mira `npm i`');
    expect(closeInline('usa `a**b` y')).toBe('usa `a**b` y');
  });

  it('drops a marker with nothing after it yet', () => {
    expect(closeInline('texto **')).toBe('texto ');
    expect(closeInline('texto **a** y *')).toBe('texto **a** y ');
  });

  it('shows a link still being written as its words', () => {
    expect(closeInline('ver [la factura')).toBe('ver la factura');
    expect(closeInline('ver [la factura](https://exa')).toBe('ver la factura');
    expect(closeInline('ver [la factura](https://ejemplo.es) y')).toBe('ver [la factura](https://ejemplo.es) y');
  });

  it('leaves what is closed, bullets and words with underscores alone', () => {
    expect(closeInline('a **b** c')).toBe('a **b** c');
    expect(closeInline('* uno\n* dos')).toBe('* uno\n* dos');
    expect(closeInline('el fichero mi_nombre_largo')).toBe('el fichero mi_nombre_largo');
  });

  it('reads only the paragraph being written', () => {
    expect(closeInline('**hecho**\n\nahora **va')).toBe('**hecho**\n\nahora **va**');
  });
});
