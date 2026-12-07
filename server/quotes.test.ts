import { test } from "node:test";
import assert from "node:assert";
import { StooqQuoteProvider } from "./quotes.js";

test("Stooq quotes preserve the provider timestamp instead of request time", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    "Symbol,Date,Time,Open,High,Low,Close,Volume\nAAPL.US,2026-09-09,20:00:00,230,233,229,232.50,1000\n",
    { status: 200 },
  );
  try {
    const quote = await new StooqQuoteProvider().getQuote("AAPL");
    assert.equal(quote.priceCents, 23250);
    assert.equal(quote.asOf, "2026-09-09T20:00:00.000Z");
    assert.equal(quote.delayed, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("directory search finds S&P 500 names beyond the classroom list", async () => {
  const { MockQuoteProvider, searchDirectory } = await import("./quotes.js");
  const byName = searchDirectory("Berkshire");
  assert.ok(byName.some((s) => s.ticker === "BRK.B" || s.ticker === "BRK.A"), JSON.stringify(byName));
  const byPrefix = searchDirectory("JNJ");
  assert.equal(byPrefix[0].ticker, "JNJ");
  assert.ok(searchDirectory("").length === 0);
  assert.ok(searchDirectory("xyz-no-such-company").length === 0);
  // Classroom picks rank first.
  const voo = searchDirectory("VOO");
  assert.equal(voo[0].ticker, "VOO");
  assert.equal(voo[0].kind, "ETF");
  assert.equal(voo[0].breadth, "BROAD");
  assert.equal(searchDirectory("XLK")[0].breadth, "SECTOR");
  // Both providers share the directory.
  const stooq = await new (await import("./quotes.js")).StooqQuoteProvider().search("Procter");
  assert.ok(stooq.some((s) => s.ticker === "PG"));
});

test("mock quotes: fixed classroom prices, stable stand-ins elsewhere", async () => {
  const { MockQuoteProvider, pseudoPriceCents } = await import("./quotes.js");
  const m = new MockQuoteProvider();
  assert.equal((await m.getQuote("AAPL")).priceCents, 23250);
  const a = await m.getQuote("BRK.B");
  const b = await m.getQuote("BRK.B");
  assert.equal(a.priceCents, b.priceCents);
  assert.equal(a.priceCents, pseudoPriceCents("BRK.B"));
  assert.equal(a.source, "mock");
  assert.equal(a.delayed, true);
});

test("classroom meme picks: GME + BBW are searchable with fixed mock prices", async () => {
  const { MockQuoteProvider, searchDirectory } = await import("./quotes.js");
  assert.ok(searchDirectory("GME").some((s) => s.ticker === "GME"), "GME by ticker");
  assert.ok(searchDirectory("gamestop").some((s) => s.ticker === "GME"), "GME by company name");
  assert.ok(searchDirectory("BBW").some((s) => s.ticker === "BBW"), "BBW by ticker");
  assert.ok(searchDirectory("bear").some((s) => s.ticker === "BBW"), "BBW by company name");
  const m = new MockQuoteProvider();
  assert.equal((await m.getQuote("GME")).priceCents, 2250);
  assert.equal((await m.getQuote("BBW")).priceCents, 4525);
});

test("classroom ADR picks: TM + ADDYY are searchable with fixed mock prices", async () => {
  const { MockQuoteProvider, searchDirectory, normalizeTicker } = await import("./quotes.js");
  assert.equal(normalizeTicker("tm"), "TM");
  assert.equal(normalizeTicker("addyy"), "ADDYY");
  assert.ok(searchDirectory("TM").some((s) => s.ticker === "TM"), "TM by ticker");
  assert.ok(searchDirectory("toyota").some((s) => s.ticker === "TM"), "TM by company name");
  assert.ok(searchDirectory("ADDYY").some((s) => s.ticker === "ADDYY"), "ADDYY by ticker");
  assert.ok(searchDirectory("adidas").some((s) => s.ticker === "ADDYY"), "ADDYY by company name");
  const m = new MockQuoteProvider();
  assert.equal((await m.getQuote("TM")).priceCents, 19800);
  assert.equal((await m.getQuote("ADDYY")).priceCents, 11250);
});

test("Chime is searchable and classified as a Financials stock", async () => {
  const { MockQuoteProvider, searchDirectory } = await import("./quotes.js");
  const fs = await import("node:fs");
  const directory = JSON.parse(fs.readFileSync(new URL("./ticker-directory.json", import.meta.url), "utf8"));
  assert.ok(searchDirectory("CHYM").some((s) => s.ticker === "CHYM"));
  assert.ok(searchDirectory("Chime Financial").some((s) => s.ticker === "CHYM"));
  assert.deepEqual(directory.rows.find((row: string[]) => row[0] === "CHYM"), ["CHYM", "Chime Financial, Inc.", "STOCK"]);
  assert.equal(directory.meta.CHYM.sector, "Financials");
  assert.ok((await new MockQuoteProvider().getQuote("CHYM")).priceCents > 0);
});

test("HIMZ is searchable as a leveraged single-company ETF", async () => {
  const { MockQuoteProvider, searchDirectory } = await import("./quotes.js");
  const byTicker = searchDirectory("HIMZ");
  assert.equal(byTicker[0]?.ticker, "HIMZ");
  assert.equal(byTicker[0]?.kind, "ETF");
  assert.equal(byTicker[0]?.breadth, "SINGLE_ASSET");
  assert.ok(byTicker[0]?.what?.includes("daily move"));
  assert.ok(searchDirectory("Defiance Daily Target").some((fund) => fund.ticker === "HIMZ"));
  assert.ok((await new MockQuoteProvider().getQuote("HIMZ")).priceCents > 0);
});

test("currently held out-of-index stocks have searchable sector classifications", async () => {
  const { searchDirectory } = await import("./quotes.js");
  const fs = await import("node:fs");
  const directory = JSON.parse(fs.readFileSync(new URL("./ticker-directory.json", import.meta.url), "utf8"));
  for (const [ticker, sector] of [["WING", "Consumer Discretionary"], ["WEN", "Consumer Discretionary"], ["GEG", "Financials"], ["JAGX", "Health Care"], ["AEMD", "Health Care"], ["BENF", "Financials"]]) {
    assert.ok(searchDirectory(ticker).some((result) => result.ticker === ticker));
    assert.equal(directory.meta[ticker].kind, "STOCK");
    assert.equal(directory.meta[ticker].sector, sector);
  }
  for (const [ticker, name] of [["WEN", "Wendy"], ["JAGX", "Jaguar Health"], ["AEMD", "Aethlon Medical"], ["BENF", "Beneficient"]]) {
    assert.ok(searchDirectory(name).some((result) => result.ticker === ticker));
  }
});

test("finnhub adapter parses live quotes and handles gaps", async () => {
  const { FinnhubQuoteProvider } = await import("./quotes.js");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    JSON.stringify({ c: 232.5, t: 1757966400 }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
  try {
    const quote = await new FinnhubQuoteProvider("test-key").getQuote("AAPL");
    assert.equal(quote.priceCents, 23250);
    assert.equal(quote.asOf, "2025-09-15T20:00:00.000Z");
    assert.equal(quote.source, "finnhub");
    assert.equal(quote.delayed, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
  globalThis.fetch = async () => new Response(JSON.stringify({ c: 0, t: 0 }), { status: 200 });
  try {
    await assert.rejects(
      new FinnhubQuoteProvider("test-key").getQuote("NOPE"),
      (e: any) => e.code === "NOT_FOUND",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
  await assert.rejects(
    new FinnhubQuoteProvider("").getQuote("AAPL"),
    (e: any) => e.code === "UNAVAILABLE",
  );
});

// --- cache behaviour under failure -----------------------------------------
// These guard the three ways the old cache made the site slower the more the
// provider struggled: no negative caching, no request coalescing, and a hard
// failure where a stale price would have done.

import { CachedQuotes, QuoteError, quoteMany } from "./quotes.js";

function stubProvider(behaviour: (t: string, n: number) => any) {
  const calls: string[] = [];
  return {
    calls,
    provider: {
      name: "stub",
      async search() { return []; },
      async getQuote(t: string) {
        calls.push(t);
        return behaviour(t, calls.filter((c) => c === t).length);
      },
    } as any,
  };
}
const priced = (ticker: string, priceCents: number) => ({
  ticker, priceCents, asOf: new Date().toISOString(), source: "stub", delayed: true,
});

test("a failing ticker is not re-fetched on every request", async () => {
  const s = stubProvider(() => { throw new QuoteError("NOT_FOUND", "no such symbol"); });
  const c = new CachedQuotes(s.provider);
  for (let i = 0; i < 5; i++) await assert.rejects(() => c.getQuote("ZZZZ"));
  assert.equal(s.calls.length, 1, "five requests, one provider call");
});

test("a transient outage is retried sooner than a bad symbol", async () => {
  const bad = new CachedQuotes(stubProvider(() => { throw new QuoteError("NOT_FOUND", "x"); }).provider);
  const out = new CachedQuotes(stubProvider(() => { throw new QuoteError("UNAVAILABLE", "x"); }).provider);
  await assert.rejects(() => bad.getQuote("AAA"));
  await assert.rejects(() => out.getQuote("AAA"));
  // Not a timing test: just that the two cases are given different lifetimes.
  const lifetime = (c: any) => c.failures.get("AAA").expires - Date.now();
  assert.ok(lifetime(out) < lifetime(bad), "UNAVAILABLE must expire before NOT_FOUND");
});

test("concurrent misses for one ticker share a single provider call", async () => {
  const s = stubProvider(async (t) => {
    await new Promise((r) => setTimeout(r, 20));
    return priced(t, 1234);
  });
  const c = new CachedQuotes(s.provider);
  const all = await Promise.all(Array.from({ length: 8 }, () => c.getQuote("AAPL")));
  assert.equal(s.calls.length, 1, "eight callers, one fetch");
  assert.ok(all.every((r) => r.quote.priceCents === 1234));
});

test("a stale price is served when the provider fails, rather than nothing", async () => {
  let fail = false;
  const s = stubProvider((t) => { if (fail) throw new QuoteError("UNAVAILABLE", "down"); return priced(t, 500); });
  const c = new CachedQuotes(s.provider, 0); // expires immediately
  assert.equal((await c.getQuote("AAPL")).quote.priceCents, 500);
  fail = true;
  const r = await c.getQuote("AAPL");
  assert.equal(r.quote.priceCents, 500, "falls back to the last good price");
  assert.equal(r.cached, true);
});

test("a recovered ticker stops being treated as failed", async () => {
  let fail = true;
  const s = stubProvider((t) => { if (fail) throw new QuoteError("UNAVAILABLE", "down"); return priced(t, 777); });
  const c = new CachedQuotes(s.provider);
  await assert.rejects(() => c.getQuote("AAPL"));
  fail = false;
  c.clear();
  assert.equal((await c.getQuote("AAPL")).quote.priceCents, 777);
});

test("quoteMany bounds concurrency and survives unknown tickers", async () => {
  let live = 0, peak = 0;
  const s = stubProvider(async (t) => {
    live++; peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, 10));
    live--;
    if (t === "BAD") throw new QuoteError("NOT_FOUND", "x");
    return priced(t, 100);
  });
  const c = new CachedQuotes(s.provider);
  const tickers = ["A", "B", "C", "D", "E", "F", "G", "BAD", "A"];
  const prices = await quoteMany(c, tickers, 3);
  assert.ok(peak <= 3, `peak concurrency ${peak} exceeded the limit`);
  assert.equal(prices.get("BAD"), undefined, "an unknown ticker is absent, not a rejection");
  assert.equal(prices.get("A"), 100);
  assert.equal(prices.size, 7, "eight distinct tickers, one of them unknown");
  assert.equal(s.calls.length, 8, "the duplicate A is not fetched twice");
});
