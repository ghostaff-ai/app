import { scrubFraction } from '@/components/player/useScrub';

// Where a drag is goes by where it first touched plus how far it moved, never by a child's own locationX.

it('follows the finger from where it first touched', () => {
  expect(scrubFraction(50, 0, 200)).toBe(0.25);
  expect(scrubFraction(50, 100, 200)).toBe(0.75);
  expect(scrubFraction(150, -100, 200)).toBe(0.25);
});

it('stays on the track past either end, and at the start before it is measured', () => {
  expect(scrubFraction(180, 100, 200)).toBe(1);
  expect(scrubFraction(20, -100, 200)).toBe(0);
  expect(scrubFraction(50, 10, 0)).toBe(0);
});
