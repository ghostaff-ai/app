import { typing } from '@/lib/navegador/typing';

// The phone's hidden input reports its whole text after every key; the page must get only what changed.

const text = (t: string) => ({ kind: 'text', text: t });
const BACKSPACE = { kind: 'key', key: 'Backspace' };

/** Feeds the input's successive contents and collects all that goes to the page. */
const after = (...contents: string[]) => {
  const t = typing();
  return contents.flatMap((c) => t.changed(c));
};

it('sends each letter once though the input keeps the ones before', () => {
  expect(after('9', '90', '900', '9000', '90000')).toEqual(['9', '0', '0', '0', '0'].map(text));
});

it('sends an autofilled or pasted text whole, and nothing when nothing changed', () => {
  expect(after('a', 'a', 'a pegado')).toEqual([text('a'), text(' pegado')]);
});

it('replaces a corrected word from where it differs', () => {
  expect(after('hoal', 'hola')).toEqual([text('hoal'), BACKSPACE, BACKSPACE, text('la')]);
});

it('deletes an emoji as one character, and tells apart two that share half their code', () => {
  expect(after('a😀', 'a')).toEqual([text('a😀'), BACKSPACE]);
  expect(after('😀', '😁')).toEqual([text('😀'), BACKSPACE, text('😁')]);
});

it('a Backspace is sent once whether the key comes before the change (iPhone) or after it (an Android keyboard composing)', () => {
  const iphone = typing();
  iphone.changed('a');
  expect([...iphone.backspace(), ...iphone.changed('')]).toEqual([BACKSPACE]);
  expect(iphone.backspace()).toEqual([BACKSPACE]);

  const android = typing();
  android.changed('a');
  expect([...android.changed(''), ...android.backspace()]).toEqual([BACKSPACE]);
  expect(android.backspace()).toEqual([BACKSPACE]);
});

it('a Backspace on an empty input still reaches the page: its field may hold text the phone never typed', () => {
  expect(typing().backspace()).toEqual([BACKSPACE]);
});
