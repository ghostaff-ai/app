import { describe, expect, it, vi } from 'vitest';
import { FUND_ISINS, yahooFundPrices } from '../src/fundPrices.js';

const json = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response;

// Yahoo Finance shapes, invented numbers.
const search = (symbol: string, quoteType = 'MUTUALFUND') => ({ quotes: [{ symbol, quoteType }] });
const chart = (currency: string, price: number, time: number) => ({
  chart: { result: [{ meta: { currency, regularMarketPrice: price, regularMarketTime: time } }], error: null },
});

const fakeFetch = (routes: Record<string, unknown>, seen: string[] = []) =>
  (async (url: string | URL | Request) => {
    const u = String(url);
    seen.push(u);
    for (const [k, v] of Object.entries(routes)) if (u.includes(k)) return json(v);
    return json({}, false);
  }) as typeof fetch;

describe('FUND_ISINS', () => {
  it('seeds the five funds of the mails', () => {
    expect(Object.keys(FUND_ISINS)).toHaveLength(5);
    for (const isin of Object.values(FUND_ISINS)) expect(isin).toMatch(/^[A-Z]{2}[A-Z0-9]{9}\d$/);
  });
});

describe('yahooFundPrices', () => {
  const time = Date.UTC(2026, 11, 10, 12) / 1000;
  it('looks the ISIN up and returns the last price with its date', async () => {
    const seen: string[] = [];
    const prices = yahooFundPrices(fakeFetch({ 'finance/search': search('0P0001CLDK.F'), 'chart/0P0001CLDK.F': chart('EUR', 14.299, time) }, seen));
    expect(await prices.price('MSCI WORLD INDEX P ACC EUR', 'EUR')).toEqual({ price: 14.299, date: '2026-12-10' });
    expect(seen[0]).toContain(FUND_ISINS['MSCI WORLD INDEX P ACC EUR']);
  });
  it('returns null for an unknown fund without fetching', async () => {
    const seen: string[] = [];
    expect(await yahooFundPrices(fakeFetch({}, seen)).price('NOPE', 'EUR')).toBeNull();
    expect(seen).toEqual([]);
  });
  it('returns null when the quote currency differs from the asked one', async () => {
    const prices = yahooFundPrices(fakeFetch({ 'finance/search': search('X.F'), 'chart/X.F': chart('USD', 1, time) }));
    expect(await prices.price('MSCI WORLD INDEX P ACC EUR', 'EUR')).toBeNull();
  });
  it('returns null on a failed request, odd shapes, a non-fund quote or a throwing fetch', async () => {
    expect(await yahooFundPrices(fakeFetch({})).price('MSCI WORLD INDEX P ACC EUR', 'EUR')).toBeNull();
    expect(await yahooFundPrices(fakeFetch({ 'finance/search': { quotes: 3 } })).price('MSCI WORLD INDEX P ACC EUR', 'EUR')).toBeNull();
    expect(await yahooFundPrices(fakeFetch({ 'finance/search': search('X', 'EQUITY') })).price('MSCI WORLD INDEX P ACC EUR', 'EUR')).toBeNull();
    expect(await yahooFundPrices(fakeFetch({ 'finance/search': search('X.F'), 'chart/X.F': { chart: { result: null } } })).price('MSCI WORLD INDEX P ACC EUR', 'EUR')).toBeNull();
    expect(await yahooFundPrices(fakeFetch({ 'finance/search': search('X.F'), 'chart/X.F': chart('EUR', -1, time) })).price('MSCI WORLD INDEX P ACC EUR', 'EUR')).toBeNull();
    const boom = (async () => { throw new Error('net'); }) as typeof fetch;
    expect(await yahooFundPrices(boom).price('MSCI WORLD INDEX P ACC EUR', 'EUR')).toBeNull();
  });
  it('says Yahoo refused, by its status only, never the address or the fund', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const refusing = (async () => new Response('busy', { status: 503 })) as unknown as typeof fetch;
      expect(await yahooFundPrices(refusing).price('MSCI WORLD INDEX P ACC EUR', 'EUR')).toBeNull();
      const lines = warn.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(lines).toEqual([{ severity: 'WARNING', message: 'engine.finance.fundPrice.refused', status: 503 }]);
      expect(JSON.stringify(lines)).not.toMatch(/IE00|yahoo|MSCI/i);
    } finally {
      warn.mockRestore();
    }
  });
});
