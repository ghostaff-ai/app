import type { DateField } from '@ghostaff/shared';

// A date or time field of the agent's page, written on the phone's number keyboard: the person types only the digits
// («17051990») and reads «17/05/1990»; the page gets its own form, `1990-05-17`.

/** How each field reads, a letter per digit: day, month, year (a), hour and minute (n, as m is the month). */
const SHAPES: Record<DateField, string> = {
  date: 'dd/mm/aaaa',
  time: 'hh:nn',
  month: 'mm/aaaa',
  'datetime-local': 'dd/mm/aaaa hh:nn',
};

/** What to type, as the person reads it. */
export const datePlaceholder = (field: DateField): string => SHAPES[field].replace('nn', 'mm');

/** The digits typed, with the field's separators between them; whatever else was typed is dropped. */
export function formatDateDigits(field: DateField, typed: string): string {
  const digits = typed.replace(/\D/g, '');
  let out = '';
  let used = 0;
  for (const c of SHAPES[field]) {
    if (used === digits.length) break;
    out += /[a-z]/.test(c) ? digits[used++] : c;
  }
  return out;
}

/** What was typed as the page's field holds it; null while it is not whole, or is no real date or time. */
export function toPageDate(field: DateField, typed: string): string | null {
  const shape = SHAPES[field];
  if (typed.length !== shape.length) return null;
  const part = (letter: string) => Array.from(shape, (c, i) => (c === letter ? typed[i] : '')).join('');
  const [day, month, year, hour, minute] = ['d', 'm', 'a', 'h', 'n'].map(part) as [string, string, string, string, string];
  if (hour && (Number(hour) > 23 || Number(minute) > 59)) return null;
  if (field === 'time') return `${hour}:${minute}`;
  // The day before the next month's first is this one's last; a year under 100 would be read as 19xx.
  if (Number(year) < 100 || Number(month) < 1 || Number(month) > 12) return null;
  if (field === 'month') return `${year}-${month}`;
  if (Number(day) < 1 || Number(day) > new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate()) return null;
  return `${year}-${month}-${day}${hour ? `T${hour}:${minute}` : ''}`;
}

/** What the page's field holds, as the person reads it; empty for none. */
export function fromPageDate(field: DateField, value: string): string {
  const [date = '', time = ''] = field === 'time' ? ['', value] : value.split('T');
  const days = date.split('-').reverse().join('/');
  return formatDateDigits(field, `${days}${time.slice(0, 5)}`);
}
