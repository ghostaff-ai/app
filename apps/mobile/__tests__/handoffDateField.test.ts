import { datePlaceholder, formatDateDigits, fromPageDate, toPageDate } from '@/lib/navegador/dateField';

it('puts the separators in as the digits come, and lets them be deleted', () => {
  expect(['1', '17', '170', '17051990', '170519901'].map((d) => formatDateDigits('date', d))).toEqual(['1', '17', '17/0', '17/05/1990', '17/05/1990']);
  // Backspace over the year's first digit leaves «17/05/», which reads as «17/05».
  expect(formatDateDigits('date', '17/05/')).toBe('17/05');
  expect(formatDateDigits('time', '18:05')).toBe('18:05');
  expect(datePlaceholder('datetime-local')).toBe('dd/mm/aaaa hh:mm');
});

it.each([
  ['date', '17/05/1990', '1990-05-17'],
  ['date', '29/02/2024', '2024-02-29'],
  ['time', '18:05', '18:05'],
  ['month', '05/1990', '1990-05'],
  ['datetime-local', '17/05/1990 18:05', '1990-05-17T18:05'],
] as const)('%s: «%s» is %s in the page, and back', (field, typed, value) => {
  expect(toPageDate(field, typed)).toBe(value);
  expect(fromPageDate(field, value)).toBe(typed);
});

it.each([
  ['date', '17/05/19'],
  ['date', '29/02/2023'],
  ['date', '31/04/2026'],
  ['date', '01/13/2026'],
  ['date', '00/01/2026'],
  ['date', '01/01/0026'],
  ['month', '00/2026'],
  ['time', '24:00'],
  ['time', '12:60'],
  ['date', ''],
] as const)('%s: «%s» is not one', (field, typed) => {
  expect(toPageDate(field, typed)).toBeNull();
});

it('a time with seconds, or an empty field, reads well', () => {
  expect(fromPageDate('time', '18:05:30')).toBe('18:05');
  expect(fromPageDate('date', '')).toBe('');
});
