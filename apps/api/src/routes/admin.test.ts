import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createD1MarketRepository } from "../db/repository.js";
import { createD1ResaleRepository } from "../db/resale-repository.js";
import { createSqliteD1 } from "../db/test-d1.js";

const ADMIN_API_KEY = "test-admin-key";
const NOW = new Date("2026-12-05T18:30:00Z");
const INGEST_TIMEOUT_MS = 30_000;

function setup(adminApiKey?: string) {
  const { d1 } = createSqliteD1();
  const resaleRepo = createD1ResaleRepository(d1);
  const app = createApp({
    repo: createD1MarketRepository(d1),
    resaleRepo,
    now: () => NOW,
    ...(adminApiKey ? { adminApiKey } : {}),
  });
  const ingest = (headers: Record<string, string> = {}) =>
    app.request("/api/admin/resale-ingest", { method: "POST", headers });
  return { resaleRepo, ingest };
}

describe("POST /api/admin/resale-ingest", () => {
  it("returns 503 when ADMIN_API_KEY is not configured", async () => {
    const { ingest, resaleRepo } = setup();
    const res = await ingest({ Authorization: `Bearer ${ADMIN_API_KEY}` });
    expect(res.status).toBe(503);
    expect(await resaleRepo.listSellers()).toEqual([]);
  });

  it.each([
    ["missing", {}],
    ["wrong", { Authorization: "Bearer nope" }],
    ["non-bearer", { Authorization: ADMIN_API_KEY }],
  ])("returns 401 for a %s token", async (_label, headers) => {
    const { ingest, resaleRepo } = setup(ADMIN_API_KEY);
    const res = await ingest(headers);
    expect(res.status).toBe(401);
    expect(await resaleRepo.listSellers()).toEqual([]);
  });

  it(
    "runs the ingest for today (UTC) and returns the summary",
    async () => {
      const { ingest, resaleRepo } = setup(ADMIN_API_KEY);
      const res = await ingest({ Authorization: `Bearer ${ADMIN_API_KEY}` });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toMatchObject({ asOf: "2026-12-05", indexValues: 14 * 180 });
      const series = await resaleRepo.listIndexValues("rtx4090", "used");
      expect(series.at(-1)?.date).toBe("2026-12-05");
    },
    INGEST_TIMEOUT_MS,
  );
});
