import { readFile, writeFile } from "node:fs/promises";

// Writes quote.json: the latest ANT (Anthropic, Nasdaq) price and the reference price
// at which Massimo's missed fortune was worth exactly $100M.
// Reference: close of 2026-12-18 (override with env BASE_PRICE).

const SYMBOL = process.env.SYMBOL || "ANT";
const BASE_DATE = process.env.BASE_DATE || "2026-12-18";
const UA = "Mozilla/5.0 (compatible; quote-fetcher/1.0)";

async function yahoo(range, interval) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${SYMBOL}?range=${range}&interval=${interval}`;
  const r = await fetch(url, { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error("yahoo " + r.status);
  const j = await r.json();
  const res = j?.chart?.result?.[0];
  if (!res) throw new Error("yahoo empty");
  return res;
}

async function stooq() {
  const r = await fetch(`https://stooq.com/q/l/?s=${SYMBOL.toLowerCase()}.us&f=sd2t2c&h&e=csv`, { headers: { "User-Agent": UA } });
  const [, row] = (await r.text()).trim().split("\n");
  const price = parseFloat(row?.split(",")[4]);
  if (!isFinite(price)) throw new Error("stooq empty");
  return price;
}

function nyDate(ts) {
  return new Date(ts * 1000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}


async function basePrice() {
  if (process.env.BASE_PRICE) return parseFloat(process.env.BASE_PRICE);
  const res = await yahoo("3mo", "1d");
  const ts = res.timestamp || [];
  const closes = res.indicators?.quote?.[0]?.close || [];
  let found = null;
  for (let i = 0; i < ts.length; i++) {
    const d = nyDate(ts[i]);
    if (d <= BASE_DATE && closes[i] != null) found = closes[i];
  }
  if (found == null) throw new Error("no base close");
  return found;
}

let price, prevClose, period, time, source = "yahoo";
try {
  const r = await yahoo("1d", "1m");
  price = r.meta.regularMarketPrice;
  prevClose = r.meta.chartPreviousClose ?? r.meta.previousClose;
  time = r.meta.regularMarketTime;
  period = r.meta.currentTradingPeriod?.regular;
} catch (e) {
  console.error("yahoo failed:", e.message);
  price = await stooq();
  source = "stooq";
  time = Math.floor(Date.now() / 1000);
}
let prev = {};
try { prev = JSON.parse(await readFile("quote.json", "utf8")); } catch {}
let base = prev.baseDate === BASE_DATE && !process.env.BASE_PRICE ? prev.base : null;
if (!base) {
  try { base = await basePrice(); } catch (e) { console.error("base failed:", e.message); base = prev.base || price; }
}
base = Math.round(base * 100) / 100;
const out = { symbol: SYMBOL, price, prevClose, base, baseDate: BASE_DATE, time, marketStart: period?.start, marketEnd: period?.end, source, updated: new Date().toISOString() };
await writeFile("quote.json", JSON.stringify(out, null, 2) + "\n");
console.log(out);
