// Builds the daily "fortune manquée" email from quote.json.
// Writes out/email.json {send, reason, subject, html, text} and, if send, out/capture.png.
// Rule: only send when ANT is up today (Massimo never sees his losses shrink).
// Usage: node scripts/daily-email.mjs   (run from the repo root, after git pull)

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { createRequire } from "node:module";

const BASE_VALUE = 100_000_000;
const SITE = "https://fenorme.github.io/fortune-perdue-massimo/";
const q = JSON.parse(await readFile(process.env.QUOTE_FILE || "quote.json", "utf8"));
await mkdir("out", { recursive: true });

const money = (v, d = 0) => new Intl.NumberFormat("fr-CA", { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const num = v => new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 }).format(v);
const pct = v => new Intl.NumberFormat("fr-CA", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v);
const nyDay = ms => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

const now = Date.now();
const today = nyDay(now);
const longDate = new Date(now).toLocaleDateString("fr-CA", { timeZone: "America/Toronto", weekday: "long", day: "numeric", month: "long" });

async function done(o) {
  await writeFile("out/email.json", JSON.stringify(o, null, 2));
  console.log(JSON.stringify({ send: o.send, reason: o.reason, subject: o.subject }, null, 2));
  process.exit(0);
}

const ageMin = (now - Date.parse(q.updated)) / 60000;
if (!isFinite(q.price) || !isFinite(q.prevClose) || !isFinite(q.base)) await done({ send: false, reason: "quote.json incomplet" });
if (!(ageMin < 120)) await done({ send: false, reason: `cours trop vieux (${Math.round(ageMin)} min)` });
if (!q.marketStart || nyDay(q.marketStart * 1000) !== today) await done({ send: false, reason: "pas une séance de bourse aujourd'hui" });
if (!(q.price > q.prevClose)) await done({ send: false, reason: `ANT ne monte pas aujourd'hui (${q.prevClose} → ${q.price}) : aucun envoi` });

const shares = BASE_VALUE / q.base;
const total = shares * q.price;
const dayLoss = shares * (q.price - q.prevClose);
const change = q.price / q.prevClose - 1;
const poutines = Math.floor(dayLoss / 18);
const subject = `Massimo, tu viens de perdre ${money(dayLoss)} de plus`;

const red = "#e4002b";
const html = `<!DOCTYPE html><html lang="fr-CA"><body style="margin:0;background:#ffffff;color:#111111;font-family:Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto">
<tr><td style="border-top:8px solid #111111;padding:20px 20px 0;font-size:14px;color:#6b6b6b">Rapport quotidien de ta fortune manquée · ${longDate}</td></tr>
<tr><td style="padding:16px 20px 0;font-size:20px;font-weight:bold;line-height:1.25">Valeur nette perdue depuis que tu as dit non à Anthropic en 2023</td></tr>
<tr><td style="padding:8px 20px 0;font-size:44px;font-weight:900;color:${red};line-height:1.05;white-space:nowrap">−${money(total)}</td></tr>
<tr><td style="padding:20px 20px 0;font-size:17px;line-height:1.5">Bonne nouvelle pour Anthropic : l'action <b>ANT</b> monte de <b style="color:${red}">${pct(change)}</b> aujourd'hui, de ${money(q.prevClose, 2)} à ${money(q.price, 2)}.<br>
Pour toi, ça veut dire <b style="color:${red}">−${money(dayLoss)}</b> de plus depuis hier, soit l'équivalent de ${num(poutines)} poutines à La Banquise.</td></tr>
<tr><td style="padding:20px 20px 0"><a href="${SITE}"><img src="cid:att0" alt="Le compteur de ta fortune perdue" width="560" style="display:block;width:100%;max-width:560px;height:auto;border:1px solid #dddddd"></a></td></tr>
<tr><td style="padding:16px 20px 0;font-size:16px"><a href="${SITE}" style="color:${red};font-weight:bold">Suivre la douleur en direct</a></td></tr>
<tr><td style="padding:28px 20px 32px;font-size:13px;color:#6b6b6b;border-bottom:4px solid #111111">Envoyé avec amour par Félix. Hypothèse : 100 M$ au cours de clôture du 18 décembre 2026. Ce n'est pas un conseil financier, c'est de la taquinerie. Si ça devient trop douloureux, écris à Félix.</td></tr>
</table></body></html>`;

const text = `Rapport quotidien de ta fortune manquée (${longDate})

Valeur nette perdue depuis que tu as dit non à Anthropic en 2023 : −${money(total)}

L'action ANT monte de ${pct(change)} aujourd'hui (${money(q.prevClose, 2)} → ${money(q.price, 2)}).
Pour toi : −${money(dayLoss)} de plus depuis hier, soit ${num(poutines)} poutines à La Banquise.

En direct : ${SITE}

Envoyé avec amour par Félix. Si ça devient trop douloureux, écris à Félix.`;

// Screenshot of the page, served locally from the repo with the current quote.json
const types = { ".html": "text/html; charset=utf-8", ".json": "application/json", ".js": "text/javascript" };
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p === "/") p = "/index.html";
    if (p === "/quote.json" && process.env.QUOTE_FILE) p = "/" + process.env.QUOTE_FILE;
    const body = await readFile(join(process.cwd(), p.slice(1)));
    res.writeHead(200, { "Content-Type": types[extname(p)] || "application/octet-stream" });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const port = server.address().port;
let shot = false;
try {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 760, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => document.getElementById("price").textContent !== "—", null, { timeout: 15000 });
  await page.addStyleTag({ content: ".grid div:nth-child(3){display:none}" });
  await page.waitForTimeout(500);
  const g = await page.locator(".grid").boundingBox();
  await page.screenshot({ path: "out/capture.png", clip: { x: 0, y: 0, width: 760, height: Math.ceil(g.y + g.height + 24) } });
  await b.close();
  shot = true;
} catch (e) {
  console.error("capture impossible:", e.message);
}
server.close();

await done({ send: true, reason: "ANT monte", subject, html: shot ? html : html.replace(/<tr><td style="padding:20px 20px 0"><a[^]*?<\/a><\/td><\/tr>/, ""), text, capture: shot ? "out/capture.png" : null });
