import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { incompleteFunds, parseMiSubject, positionsFrom, type MiOperation } from '../src/myInvestorMail.js';

const subjects = readFileSync(new URL('./fixtures/finance/mi-subjects.txt', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim());
const [world, pictet, emerging, vanguard, out, inn, sepa, interest, news1, news2] = subjects as [
  string, string, string, string, string, string, string, string, string, string,
];

describe('parseMiSubject', () => {
  it('parses a subscription with `.` as the decimal separator', () => {
    expect(parseMiSubject(world)).toEqual({
      date: '2026-12-08', kind: 'suscripcion', fund: 'MSCI WORLD INDEX P ACC EUR',
      units: 21.029, price: 14.27, amount: 299.99, currency: 'EUR',
    });
  });
  it('parses a redemption with five decimals of units', () => {
    expect(parseMiSubject(pictet)).toEqual({
      date: '2026-11-09', kind: 'reembolso', fund: 'PICTET CHINA INDEX R ACC EUR',
      units: 3.70522, price: 129.78, amount: 480.86, currency: 'EUR',
    });
  });
  it('keeps USD funds in USD and reads amounts without thousands separators', () => {
    expect(parseMiSubject(emerging)).toMatchObject({ currency: 'USD', amount: 99.99, units: 7.5, price: 13.332 });
    expect(parseMiSubject(vanguard)).toMatchObject({ amount: 1584.53, currency: 'EUR' });
  });
  it('parses an outgoing instant transfer', () => {
    expect(parseMiSubject(out)).toEqual({ date: '2026-12-04', kind: 'transferencia_salida', amount: 300, currency: 'EUR' });
  });
  it('parses an incoming instant transfer with `,` thousands', () => {
    expect(parseMiSubject(inn)).toEqual({ date: '2026-11-29', kind: 'transferencia_entrada', amount: 1000, currency: 'EUR' });
  });
  it('parses a SEPA transfer with `,` decimals and padding', () => {
    expect(parseMiSubject(sepa)).toEqual({ date: '2026-06-26', kind: 'transferencia_entrada', amount: 100, currency: 'EUR' });
  });
  it('parses the interest settlement', () => {
    expect(parseMiSubject(interest)).toEqual({ date: '2026-11-30', kind: 'intereses', amount: 0.36, currency: 'EUR' });
  });
  it('returns null for newsletters and unknown shapes', () => {
    expect(parseMiSubject(news1)).toBeNull();
    expect(parseMiSubject(news2)).toBeNull();
    expect(parseMiSubject('')).toBeNull();
    expect(parseMiSubject('** MYINVESTOR ** TRANSFERENCIA INMEDIATA XXXXXX6831#Fecha:29-11-2026#TRANSFERENCIA INMEDIATA# mucho')).toBeNull();
    expect(parseMiSubject('** MYINVESTOR ** TRANSFERENCIA SEPA XXXXXX6831#Fecha:31-02-2026#TRANSFERENCIA SEPA# 10,00')).toBeNull();
    expect(parseMiSubject(world.replace('SUSCRIPCION', 'TRASPASO'))).toBeNull();
  });
});

const sub = (date: string, fund: string, units: number, price: number, currency: 'EUR' | 'USD' = 'EUR'): MiOperation => ({
  date, kind: 'suscripcion', fund, units, price, amount: Math.round(units * price * 100) / 100, currency,
});

describe('positionsFrom', () => {
  it('adds two subscriptions and reduces a partial redemption at average cost', () => {
    const ops: MiOperation[] = [
      sub('2026-01-10', 'A', 10, 10),
      sub('2026-02-10', 'A', 10, 20),
      { date: '2026-03-10', kind: 'reembolso', fund: 'A', units: 5, price: 30, amount: 150, currency: 'EUR' },
    ];
    const [p, ...rest] = positionsFrom(ops);
    expect(rest).toEqual([]);
    expect(p).toMatchObject({ fund: 'A', units: 15, currency: 'EUR', lastPrice: 30, lastPriceDate: '2026-03-10' });
    expect(p!.invested).toBeCloseTo(225, 6); // 300 - 5 * 15
  });
  it('drops a fully redeemed fund and keeps USD funds in USD', () => {
    const ops: MiOperation[] = [
      sub('2026-01-10', 'A', 4, 10),
      { date: '2026-02-10', kind: 'reembolso', fund: 'A', units: 4, price: 12, amount: 48, currency: 'EUR' },
      sub('2026-01-11', 'U', 2, 50, 'USD'),
    ];
    const ps = positionsFrom(ops);
    expect(ps.map((p) => p.fund)).toEqual(['U']);
    expect(ps[0]).toMatchObject({ currency: 'USD', invested: 100, units: 2 });
  });
  it('takes the last price from the latest operation even if given out of order, and ignores transfers', () => {
    const ps = positionsFrom([
      sub('2026-05-01', 'A', 1, 12),
      { date: '2026-05-02', kind: 'intereses', amount: 1, currency: 'EUR' },
      sub('2026-04-01', 'A', 1, 10),
    ]);
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({ lastPrice: 12, lastPriceDate: '2026-05-01', units: 2, invested: 22 });
  });
});

describe('incompleteFunds', () => {
  const sell = (date: string, fund: string, units: number): MiOperation => ({ date, kind: 'reembolso', fund, units, price: 10, amount: units * 10, currency: 'EUR' });
  it('names a fund whose mails sell before they buy, taken by date, and only those', () => {
    const ops: MiOperation[] = [
      sub('2026-03-01', 'LATER', 5, 10),
      sell('2026-02-01', 'LATER', 2),
      sub('2026-01-01', 'WHOLE', 4, 10),
      sell('2026-02-01', 'WHOLE', 4),
      sub('2026-01-01', 'OVERSOLD', 1, 10),
      sell('2026-02-01', 'OVERSOLD', 3),
      { date: '2026-01-01', kind: 'transferencia_salida', amount: 1, currency: 'EUR' },
    ];
    expect([...incompleteFunds(ops)].sort()).toEqual(['LATER', 'OVERSOLD']);
  });
});
