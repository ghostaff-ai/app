// Today's net asset value of the funds in MyInvestor's mails. The only public, key-less source
// reachable from Node is Yahoo Finance: `v1/finance/search?q=<ISIN>` gives the fund's symbol and
// `v8/finance/chart/<symbol>` its last price and the time of it. Unofficial, so every step is
// parsed defensively: any surprise is `null` and the caller values the fund at its last
// operation price instead.
//
// ISINs verified against FT Markets (markets.ft.com/data/funds/tearsheet/summary?s=<ISIN>:<CCY>)
// and, for the USD Fidelity class, Fidelity's KIID.

import { log, nameOnly } from './log.js';

export interface FundPrices {
  price(fund: string, currency: string): Promise<{ price: number; date: string } | null>;
}

/** The mail's fund name (upper-case, as in the subject) to its ISIN. */
export const FUND_ISINS: Record<string, string> = {
  'MSCI WORLD INDEX P ACC EUR': 'IE00BYX5NX33', // Fidelity MSCI World Index Fund P-ACC-EUR
  'MSCI EMERGING MKT IDX P AC USD': 'IE00BYX5M039', // Fidelity MSCI Emerging Markets Index Fund P-ACC-USD
  'VANGUARD US 500 STOCK EUR INV': 'IE0032620787', // Vanguard U.S. 500 Stock Index Fund Investor EUR Acc
  'PICTET CHINA INDEX R ACC EUR': 'LU0625738058', // Pictet-China Index R EUR
  'ECHIQ ARTIFICIAL INTELLIGENC B': 'LU1819480192', // Echiquier Artificial Intelligence B (EUR)
};

const BASE = 'https://query1.finance.yahoo.com';
const HEADERS = { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

async function getJson(fetchFn: typeof fetch, url: string): Promise<unknown> {
  const res = await fetchFn(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (res.ok) return await res.json();
  // Only the status: the address names the fund.
  log.warn('engine.finance.fundPrice.refused', { status: res.status });
  return null;
}

function fundSymbol(body: unknown): string | null {
  if (!isRecord(body) || !Array.isArray(body.quotes)) return null;
  for (const q of body.quotes) {
    if (isRecord(q) && q.quoteType === 'MUTUALFUND' && typeof q.symbol === 'string' && q.symbol) return q.symbol;
  }
  return null;
}

function lastQuote(body: unknown, currency: string): { price: number; date: string } | null {
  if (!isRecord(body) || !isRecord(body.chart) || !Array.isArray(body.chart.result)) return null;
  const meta = isRecord(body.chart.result[0]) ? body.chart.result[0].meta : null;
  if (!isRecord(meta)) return null;
  const { currency: quoted, regularMarketPrice: price, regularMarketTime: time } = meta;
  if (typeof quoted !== 'string' || quoted.toUpperCase() !== currency.toUpperCase()) return null;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
  if (typeof time !== 'number' || !Number.isFinite(time)) return null;
  return { price, date: new Date(time * 1000).toISOString().slice(0, 10) };
}

export function yahooFundPrices(fetchFn: typeof fetch = fetch): FundPrices {
  return {
    async price(fund, currency) {
      const isin = FUND_ISINS[fund];
      if (!isin) return null;
      try {
        const symbol = fundSymbol(await getJson(fetchFn, `${BASE}/v1/finance/search?q=${isin}&quotesCount=5&newsCount=0`));
        if (!symbol) return null;
        return lastQuote(await getJson(fetchFn, `${BASE}/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`), currency);
      } catch (e) {
        log.warn('engine.finance.fundPrice.failed', { error: nameOnly(e) });
        return null;
      }
    },
  };
}
