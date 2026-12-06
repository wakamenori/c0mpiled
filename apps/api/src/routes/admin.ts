import { Hono } from "hono";
import type { ResaleRepository } from "../db/types.js";
import { runResaleIngest } from "../fetchers/resale-ingest.js";

export interface AdminRouteDeps {
  readonly resaleRepo?: ResaleRepository;
  readonly adminApiKey?: string;
  readonly now?: () => Date;
}

export function todayUtc(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function createAdminRoutes({
  resaleRepo,
  adminApiKey,
  now = () => new Date(),
}: AdminRouteDeps) {
  return new Hono().post("/resale-ingest", async (c) => {
    if (!adminApiKey || !resaleRepo) {
      return c.json({ error: "Admin API is not configured" }, 503);
    }
    if (c.req.header("Authorization") !== `Bearer ${adminApiKey}`) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    const asOf = todayUtc(now());
    const summary = await runResaleIngest(resaleRepo, { asOf });
    return c.json({ asOf, ...summary }, 200);
  });
}
