import { DurableObject } from "cloudflare:workers";
import type {
  Env,
  FactoryRunRecord,
  KpiSnapshot,
  RunState,
} from "./types.js";

export class FactoryOrchestrator extends DurableObject<Env> {
  private readonly sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS runs (
        issue_number INTEGER PRIMARY KEY,
        data TEXT NOT NULL
      )
    `);
  }

  private getRun(issueNumber: number): FactoryRunRecord | null {
    const rows = [
      ...this.sql.exec<{ data: string }>(
        "SELECT data FROM runs WHERE issue_number = ?",
        issueNumber,
      ),
    ];
    const first = rows[0];
    if (!first) return null;
    return JSON.parse(first.data) as FactoryRunRecord;
  }

  private saveRun(record: FactoryRunRecord): void {
    this.sql.exec(
      "INSERT OR REPLACE INTO runs (issue_number, data) VALUES (?, ?)",
      record.issueNumber,
      JSON.stringify(record),
    );
  }

  private listRuns(): FactoryRunRecord[] {
    const rows = [
      ...this.sql.exec<{ data: string }>(
        "SELECT data FROM runs ORDER BY issue_number DESC LIMIT 100",
      ),
    ];
    return rows.map((r) => JSON.parse(r.data) as FactoryRunRecord);
  }

  private computeKpi(runs: readonly FactoryRunRecord[]): KpiSnapshot {
    const totalRuns = runs.length;
    const shipped = runs.filter((r) => r.state === "SHIPPED");
    const firstPassShipped = shipped.filter((r) => r.attempt === 1);
    const humanApprovalCount = runs.filter(
      (r) => r.state === "WAITING_HUMAN",
    ).length;
    const blockedCount = runs.filter((r) => r.state === "BLOCKED").length;
    const totalAttempts = runs.reduce((sum, r) => sum + r.attempt, 0);

    return {
      totalRuns,
      shippedCount: shipped.length,
      firstPassShippedCount: firstPassShipped.length,
      humanApprovalCount,
      blockedCount,
      touchlessShipRate:
        totalRuns > 0 ? Number((shipped.length / totalRuns).toFixed(4)) : 0,
      firstPassYield:
        totalRuns > 0
          ? Number((firstPassShipped.length / totalRuns).toFixed(4))
          : 0,
      avgAttempts:
        totalRuns > 0 ? Number((totalAttempts / totalRuns).toFixed(2)) : 0,
    };
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/runs") {
      return Response.json({ runs: this.listRuns() });
    }

    if (request.method === "GET" && url.pathname === "/kpi") {
      return Response.json(this.computeKpi(this.listRuns()));
    }

    if (request.method === "POST" && url.pathname === "/start-issue") {
      const body = (await request.json()) as {
        issueNumber: number;
        issueTitle: string;
        issueBody: string;
      };
      const existing = this.getRun(body.issueNumber);

      // Idempotent start: do not spawn duplicate concurrent runs for the same active issue
      if (
        existing &&
        (existing.state === "IMPLEMENTING" || existing.state === "VERIFYING")
      ) {
        return Response.json({ started: false, run: existing });
      }

      const now = new Date().toISOString();
      const record: FactoryRunRecord = {
        issueNumber: body.issueNumber,
        issueTitle: body.issueTitle,
        issueBody: body.issueBody,
        branch: `factory/issue-${body.issueNumber}`,
        prNumber: existing?.prNumber ?? null,
        attempt: (existing?.attempt ?? 0) + 1,
        state: "IMPLEMENTING",
        lastVerdict: existing?.lastVerdict ?? null,
        lastSummary: null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        timeline: [
          ...(existing?.timeline ?? []),
          {
            at: now,
            state: "IMPLEMENTING",
            note: `Started fresh sandbox implementation (attempt ${(existing?.attempt ?? 0) + 1})`,
          },
        ],
      };
      this.saveRun(record);
      return Response.json({ started: true, run: record });
    }

    if (request.method === "POST" && url.pathname === "/transition") {
      const body = (await request.json()) as {
        issueNumber: number;
        state: RunState;
        note: string;
        prNumber?: number;
        attempt?: number;
        lastVerdict?: "BLOCKED" | "HUMAN_APPROVAL" | "AUTO_MERGE";
        lastSummary?: string;
      };

      const existing = this.getRun(body.issueNumber);
      if (!existing) {
        return Response.json({ error: "Run not found" }, { status: 404 });
      }

      const now = new Date().toISOString();
      const updated: FactoryRunRecord = {
        ...existing,
        state: body.state,
        prNumber: body.prNumber ?? existing.prNumber,
        attempt: body.attempt ?? existing.attempt,
        lastVerdict: body.lastVerdict ?? existing.lastVerdict,
        lastSummary: body.lastSummary ?? existing.lastSummary,
        updatedAt: now,
        timeline: [
          ...existing.timeline,
          { at: now, state: body.state, note: body.note },
        ],
      };
      this.saveRun(updated);
      return Response.json({ run: updated });
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  }
}
