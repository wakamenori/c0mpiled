// Local stand-in for the Cloudflare API, used only to film the demo.
// It runs the real app code (createApp, runResaleIngest, the mercari-resale
// parser and the rules-v1 risk scorer) on an in-memory SQLite database, and adds
// one demo-only route that ingests a Mercari page the way the cron would:
//
//   POST /demo/mercari   { html }   -> parse + score + re-index, returns the new listing's verdict
//
// Run from the repo root:  pnpm exec tsx video/scripts/demo-api.ts   (PORT, AS_OF env)
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { createApp } from "../../apps/api/src/app.js";
import { createD1MarketRepository } from "../../apps/api/src/db/repository.js";
import { createD1ResaleRepository } from "../../apps/api/src/db/resale-repository.js";
import { runResaleIngest } from "../../apps/api/src/fetchers/resale-ingest.js";
import { generateResaleSeedBase } from "../../apps/api/src/fetchers/resale-seed-base.js";

const PORT = Number(process.env["PORT"] ?? 8787);
const AS_OF = process.env["AS_OF"] ?? new Date().toISOString().slice(0, 10);
const DRIZZLE = resolve(import.meta.dirname, "../../apps/api/drizzle");

function createMemoryD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of ["0000_initial.sql", "0001_resale_tables.sql"]) {
    sqlite.exec(readFileSync(resolve(DRIZZLE, file), "utf8"));
  }
  const stmt = (sql: string, params: readonly SQLInputValue[] = []) => ({
    bind: (...values: SQLInputValue[]) => stmt(sql, values),
    all: async () => ({ results: sqlite.prepare(sql).all(...params), success: true, meta: {} }),
    raw: async () =>
      sqlite
        .prepare(sql)
        .all(...params)
        .map((row) => Object.values(row)),
    run: async () => {
      sqlite.prepare(sql).run(...params);
      return { results: [], success: true, meta: {} };
    },
    first: async () => sqlite.prepare(sql).get(...params) ?? null,
  });
  return { prepare: (sql: string) => stmt(sql) } as unknown as D1Database;
}

const d1 = createMemoryD1();
const resaleRepo = createD1ResaleRepository(d1);
const app = createApp({ repo: createD1MarketRepository(d1), resaleRepo });

const pages: { sourceId: "mercari"; skuId: "rtx4090"; url: string; html: string; fetchedAt: number }[] = [];
await runResaleIngest(resaleRepo, { asOf: AS_OF });

/** A photo another, established seller already uses — handy for a "copied photo" listing. */
const base = generateResaleSeedBase(AS_OF);
const photoDonor = base.listings.find(
  (l) => l.skuId === "rtx4090" && l.condition === "used" && l.status === "active" && l.sourceId === "mercari",
);

async function readBody(req: import("node:http").IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  try {
    if (url.pathname === "/demo/info") {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(JSON.stringify({ asOf: AS_OF, photoDonor }));
      return;
    }
    if (url.pathname === "/demo/mercari" && req.method === "POST") {
      const { html } = JSON.parse(await readBody(req)) as { html: string };
      pages.push({
        sourceId: "mercari",
        skuId: "rtx4090",
        url: "https://jp.mercari.com/search?keyword=RTX4090",
        html,
        fetchedAt: Date.now(),
      });
      const summary = await runResaleIngest(resaleRepo, { asOf: AS_OF, pages });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(summary));
      return;
    }
    const body =
      req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
    const r = await app.fetch(
      new Request(url, { method: req.method, headers: req.headers as HeadersInit, body }),
    );
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    res.writeHead(500);
    res.end(String(e));
  }
}).listen(PORT, () => console.log(`demo api on http://127.0.0.1:${PORT} (asOf ${AS_OF})`));
