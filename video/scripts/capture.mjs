// One script that films everything the video shows. Re-run it after the UI
// changes and every screenshot, recording and number in the video is replaced:
//
//   cd video && npm run capture
//
// It starts the real app locally (API via scripts/demo-api.ts on in-memory SQLite,
// web via Vite), "posts" two Mercari listings through the real parser + risk
// scorer, and records what the dashboard does with them.
// Outputs: public/shots/*.png, public/rec/*.webm, src/captured.json
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { mercariItem, pumpSale, scamListing } from "./listings.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PUBLIC = path.resolve(import.meta.dirname, "../public");
const API_PORT = Number(process.env.API_PORT ?? 8791);
const WEB_PORT = Number(process.env.WEB_PORT ?? 5291);
const API = `http://127.0.0.1:${API_PORT}`;
const WEB = `http://127.0.0.1:${WEB_PORT}/?gpu=rtx4090&seg=used`;
const VIEW = { width: 1440, height: 900 };
const DPR = 2;

// Everything that depends on the dashboard's markup lives here. If the redesign
// renames things, this is the only block to update.
const SEL = {
  ready: ".feed .item",
  summary: ".market",
  typical: ".market .big",
  basedOn: ".market .stat",
  feed: ".feed",
  row: ".feed .item",
  hiddenBar: ".hidden-risky",
  showAnyway: ".hidden-risky button",
  recentSales: ".side .card:has(.rows li)",
};

fs.mkdirSync(`${PUBLIC}/shots`, { recursive: true });
fs.mkdirSync(`${PUBLIC}/rec`, { recursive: true });
fs.mkdirSync(path.resolve(import.meta.dirname, "../src"), { recursive: true });

function start(cmd, args, env) {
  const p = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  p.stderr.on("data", (d) => process.stderr.write(d));
  return p;
}
async function waitFor(url) {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timeout waiting for ${url}`);
}
const getJson = async (p) => (await fetch(`${API}${p}`)).json();
const post = async (item) =>
  (await fetch(`${API}/demo/mercari`, { method: "POST", body: JSON.stringify({ html: mercariItem(item) }) })).json();

const api = start("pnpm", ["exec", "tsx", "video/scripts/demo-api.ts"], { PORT: String(API_PORT) });
const web = start("pnpm", ["--filter", "@c0mpiled/web", "exec", "vite", "--port", String(WEB_PORT), "--strictPort", "--host", "127.0.0.1"], {
  VITE_API_BASE_URL: API,
});
const stop = () => {
  api.kill();
  web.kill();
};
process.on("exit", stop);

try {
  await waitFor(`${API}/health`);
  await waitFor(`http://127.0.0.1:${WEB_PORT}/`);
  const info = await getJson("/demo/info");
  const asOf = info.asOf;
  const quote = async () => (await getJson(`/api/index?sku=rtx4090&condition=used&range=1W`)).quote;
  const listings = () => getJson(`/api/listings?sku=rtx4090&condition=used`);

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: DPR });

  const boxOf = (sel, text) =>
    page.evaluate(
      ([sel, text]) => {
        const els = [...document.querySelectorAll(sel)];
        const e = text ? els.find((x) => x.textContent.includes(text)) : els[0];
        if (!e) return null;
        const b = e.getBoundingClientRect();
        return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height };
      },
      [sel, text ?? null],
    );
  async function fullShot(name, extra = {}) {
    await page.waitForSelector(SEL.ready);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${PUBLIC}/shots/${name}.png`, fullPage: true });
    const size = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));
    const boxes = {
      summary: await boxOf(SEL.summary),
      typical: await boxOf(SEL.typical),
      basedOn: await boxOf(SEL.basedOn),
      feed: await boxOf(SEL.feed),
      hiddenBar: await boxOf(SEL.hiddenBar),
      recentSales: await boxOf(SEL.recentSales),
    };
    for (const [k, [sel, text]] of Object.entries(extra)) boxes[k] = await boxOf(sel, text);
    return { file: `shots/${name}.png`, ...size, boxes };
  }

  // 1. Before anything is posted.
  const before = { quote: await quote(), risky: (await listings()).highRiskActiveCount };
  await page.goto(WEB);
  before.shot = await fullShot("before");

  // 2. The scam listing arrives through the Mercari parser.
  const scam = scamListing(asOf, info.photoDonor.imageFingerprint);
  await post(scam);
  const scamId = `mercari:${scam.id}`;
  const scamScored = (await listings()).activeListings.find((l) => l.listingId === scamId);
  const after = { quote: await quote(), risky: (await listings()).highRiskActiveCount };
  await page.goto(WEB);
  after.shot = await fullShot("after");
  await page.click(SEL.showAnyway);
  after.shownShot = await fullShot("after-shown", { scamRow: [SEL.row, "¥118,000"] });

  // 3. Screen recording of the same moment, for the "decision" scene.
  const rec = await browser.newContext({ viewport: VIEW, recordVideo: { dir: `${PUBLIC}/rec/tmp`, size: VIEW } });
  const rp = await rec.newPage();
  const t0 = Date.now();
  await rp.goto(WEB);
  await rp.waitForSelector(SEL.ready);
  await rp.waitForTimeout(1200);
  const barY = await rp.evaluate((s) => document.querySelector(s).getBoundingClientRect().top + scrollY, SEL.hiddenBar);
  await rp.evaluate(async (y) => {
    const start = scrollY;
    const dist = y - innerHeight * 0.55 - start;
    for (let i = 1; i <= 60; i++) {
      const t = i / 60;
      scrollTo(0, start + dist * (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2));
      await new Promise((r) => setTimeout(r, 16));
    }
  }, barY);
  await rp.waitForTimeout(1400);
  const box = await rp.locator(SEL.showAnyway).boundingBox();
  await rp.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 20 });
  await rp.waitForTimeout(300);
  const clickAt = (Date.now() - t0) / 1000;
  await rp.click(SEL.showAnyway);
  await rp.waitForTimeout(500);
  await rp.locator(SEL.row, { hasText: "¥118,000" }).scrollIntoViewIfNeeded();
  await rp.waitForTimeout(3000);
  const recEnd = (Date.now() - t0) / 1000;
  const video = rp.video();
  await rec.close();
  fs.renameSync(await video.path(), `${PUBLIC}/rec/decision.webm`);
  fs.rmSync(`${PUBLIC}/rec/tmp`, { recursive: true, force: true });

  // 4. A "sale" at ~3x the market.
  const pump = pumpSale(asOf);
  await post(pump);
  const pumpTx = (await listings()).recentTransactions.find((t) => t.listingId === `mercari:${pump.id}`);
  const pumped = { quote: await quote() };
  await page.goto(WEB);
  pumped.shot = await fullShot("pump", { pumpRow: [`${SEL.recentSales} li`, "¥880,000"] });

  await browser.close();

  const out = {
    capturedAt: new Date().toISOString(),
    asOf,
    view: { ...VIEW, dpr: DPR },
    donor: { listingId: info.photoDonor.listingId, sellerId: info.photoDonor.sellerId, photo: info.photoDonor.imageFingerprint },
    scam: { ...scam, html: mercariItem(scam), risk: scamScored?.risk ?? null },
    pump: { ...pump, html: mercariItem(pump), tx: pumpTx ?? null },
    before,
    after,
    pumped,
    recording: { file: "rec/decision.webm", clickAt, duration: recEnd },
  };
  fs.writeFileSync(path.resolve(import.meta.dirname, "../src/captured.json"), JSON.stringify(out, null, 2));
  console.log("captured:", JSON.stringify({ risk: out.scam.risk, before: before.quote.valueJpy, pumped: pumped.quote.valueJpy, outliers: [before.quote.outlierCount, pumped.quote.outlierCount], risky: [before.risky, after.risky] }));
} finally {
  stop();
}
