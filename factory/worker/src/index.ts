import { getContainer } from "@cloudflare/containers";
import { FactoryOrchestrator } from "./orchestrator-do.js";
import { SandboxContainer } from "./sandbox-container.js";
import type { CiCompletePayload, Env, FactoryRunRecord } from "./types.js";

export { FactoryOrchestrator, SandboxContainer };

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

async function verifyHmacSha256(
  secret: string,
  payload: string,
  signatureHeader: string | null,
): Promise<boolean> {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const expectedHex = signatureHeader.slice("sha256=".length);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  const actualHex = [...new Uint8Array(sigBuf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return actualHex === expectedHex;
}

function getOrchestratorStub(env: Env) {
  const id = env.ORCHESTRATOR.idFromName("global");
  return env.ORCHESTRATOR.get(id);
}

function extractIssueNumberFromBranch(branch: string): number | null {
  const match = /^factory\/issue-(\d+)$/.exec(branch);
  return match?.[1] ? Number(match[1]) : null;
}

function logEvent(
  level: "info" | "warn" | "error",
  event: string,
  fields: Record<string, unknown> = {},
): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    component: "factory-worker",
    level,
    event,
    ...fields,
  });
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

async function dispatchSandboxAttempt(
  env: Env,
  workerOrigin: string,
  run: FactoryRunRecord,
  mode: "implement" | "attack_premise",
  priorFailureSummary?: string,
): Promise<void> {
  const orchestrator = getOrchestratorStub(env);
  const sandboxId = `issue-${run.issueNumber}-attempt-${run.attempt}-${mode}`;
  const container = getContainer(env.SANDBOX, sandboxId);

  logEvent("info", "sandbox_dispatch_start", {
    issueNumber: run.issueNumber,
    attempt: run.attempt,
    mode,
    sandboxId,
    branch: run.branch,
  });

  try {
    await container.startAndWaitForPorts();
    logEvent("info", "sandbox_container_ready", {
      issueNumber: run.issueNumber,
      attempt: run.attempt,
      sandboxId,
    });

    const res = await container.fetch("http://container/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode,
        repo: env.GITHUB_REPO,
        issueNumber: run.issueNumber,
        issueTitle: run.issueTitle,
        issueBody: run.issueBody,
        branch: run.branch,
        prNumber: run.prNumber,
        attempt: run.attempt,
        priorFailureSummary,
        githubToken: env.GITHUB_TOKEN,
        anthropicApiKey: env.ANTHROPIC_API_KEY,
        callbackUrl: `${workerOrigin}/events/sandbox-complete`,
        callbackSecret: env.FACTORY_WEBHOOK_SECRET,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      logEvent("error", "sandbox_dispatch_rejected", {
        issueNumber: run.issueNumber,
        attempt: run.attempt,
        sandboxId,
        status: res.status,
        body: text.slice(0, 500),
      });
      await orchestrator.fetch("http://do/transition", {
        method: "POST",
        body: JSON.stringify({
          issueNumber: run.issueNumber,
          state: "WAITING_HUMAN",
          note: `Sandbox ${mode} rejected dispatch: HTTP ${res.status} ${text.slice(0, 300)}`,
          lastSummary: text.slice(0, 500),
        }),
      });
    } else {
      logEvent("info", "sandbox_dispatch_accepted", {
        issueNumber: run.issueNumber,
        attempt: run.attempt,
        sandboxId,
        status: res.status,
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logEvent("error", "sandbox_dispatch_error", {
      issueNumber: run.issueNumber,
      attempt: run.attempt,
      sandboxId,
      error: message,
    });
    await orchestrator.fetch("http://do/transition", {
      method: "POST",
      body: JSON.stringify({
        issueNumber: run.issueNumber,
        state: "WAITING_HUMAN",
        note: `Sandbox dispatch error: ${message}`,
        lastSummary: message.slice(0, 500),
      }),
    });
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({ ok: true, repo: env.GITHUB_REPO }, { headers: CORS_HEADERS });
    }

    if (request.method === "GET" && url.pathname === "/api/runs") {
      const res = await getOrchestratorStub(env).fetch("http://do/runs");
      return new Response(await res.text(), {
        status: res.status,
        headers: { "content-type": "application/json", ...CORS_HEADERS },
      });
    }

    if (request.method === "GET" && url.pathname === "/api/kpi") {
      const res = await getOrchestratorStub(env).fetch("http://do/kpi");
      return new Response(await res.text(), {
        status: res.status,
        headers: { "content-type": "application/json", ...CORS_HEADERS },
      });
    }

    // 1. GitHub Issue Webhook -> Trigger Fresh Sandbox (Attempt 1)
    if (request.method === "POST" && url.pathname === "/webhooks/github") {
      const rawBody = await request.text();
      if (env.GITHUB_WEBHOOK_SECRET) {
        const valid = await verifyHmacSha256(
          env.GITHUB_WEBHOOK_SECRET,
          rawBody,
          request.headers.get("x-hub-signature-256"),
        );
        if (!valid) {
          return Response.json({ error: "Invalid signature" }, { status: 401 });
        }
      }

      const event = request.headers.get("x-github-event");
      if (event !== "issues") {
        return Response.json({ ignored: true, event });
      }

      const payload = JSON.parse(rawBody) as {
        action?: string;
        label?: { name?: string };
        issue?: { number: number; title: string; body?: string | null };
      };

      if (
        payload.action !== "labeled" ||
        payload.label?.name !== "factory:ready" ||
        !payload.issue
      ) {
        return Response.json({ ignored: true });
      }

      const orchestrator = getOrchestratorStub(env);
      const startRes = await orchestrator.fetch("http://do/start-issue", {
        method: "POST",
        body: JSON.stringify({
          issueNumber: payload.issue.number,
          issueTitle: payload.issue.title,
          issueBody: payload.issue.body ?? "",
        }),
      });
      const { started, run } = (await startRes.json()) as {
        started: boolean;
        run: FactoryRunRecord;
      };

      if (started) {
        logEvent("info", "webhook_issue_started", {
          issueNumber: run.issueNumber,
          attempt: run.attempt,
          branch: run.branch,
        });
        ctx.waitUntil(dispatchSandboxAttempt(env, url.origin, run, "implement"));
      } else {
        logEvent("info", "webhook_issue_already_active", {
          issueNumber: run.issueNumber,
          state: run.state,
        });
      }

      return Response.json({ accepted: true, started, run });
    }

    // 1b. Async Sandbox Completion Callback -> Update DO State
    if (request.method === "POST" && url.pathname === "/events/sandbox-complete") {
      const rawBody = await request.text();
      if (env.FACTORY_WEBHOOK_SECRET) {
        const valid = await verifyHmacSha256(
          env.FACTORY_WEBHOOK_SECRET,
          rawBody,
          request.headers.get("x-factory-signature"),
        );
        if (!valid) {
          return Response.json({ error: "Invalid signature" }, { status: 401 });
        }
      }

      const payload = JSON.parse(rawBody) as {
        ok: boolean;
        issueNumber: number;
        mode: "implement" | "attack_premise";
        branch: string;
        attempt: number;
        prNumber?: number | null;
        prUrl?: string | null;
        output?: string;
        error?: string;
      };

      const orchestrator = getOrchestratorStub(env);
      const sandboxId = `issue-${payload.issueNumber}-attempt-${payload.attempt}-${payload.mode}`;
      ctx.waitUntil(
        getContainer(env.SANDBOX, sandboxId)
          .destroy()
          .catch((err) => {
            logEvent("warn", "sandbox_destroy_failed", {
              sandboxId,
              error: err instanceof Error ? err.message : String(err),
            });
          }),
      );
      logEvent(payload.ok ? "info" : "error", "sandbox_complete_callback", {
        issueNumber: payload.issueNumber,
        attempt: payload.attempt,
        mode: payload.mode,
        ok: payload.ok,
        prNumber: payload.prNumber ?? null,
        error: payload.error ?? null,
      });
      if (!payload.ok) {
        const res = await orchestrator.fetch("http://do/transition", {
          method: "POST",
          body: JSON.stringify({
            issueNumber: payload.issueNumber,
            state: "WAITING_HUMAN",
            note: `Sandbox ${payload.mode} (attempt ${payload.attempt}) failed: ${payload.error ?? "unknown error"}`,
            lastSummary: payload.error ?? "unknown error",
          }),
        });
        return Response.json(await res.json());
      }

      const nextState = payload.mode === "attack_premise" ? "WAITING_HUMAN" : "VERIFYING";
      const res = await orchestrator.fetch("http://do/transition", {
        method: "POST",
        body: JSON.stringify({
          issueNumber: payload.issueNumber,
          prNumber: payload.prNumber ?? undefined,
          state: nextState,
          note:
            payload.mode === "attack_premise"
              ? "Premise Auditor posted diagnosis; escalated to human."
              : `Attempt ${payload.attempt} pushed to ${payload.branch}${payload.prUrl ? ` (${payload.prUrl})` : ""}; awaiting independent CI.`,
          lastSummary: payload.output?.slice(0, 1000) ?? "",
        }),
      });
      return Response.json(await res.json());
    }

    // 2. Signed CI Result Callback -> Route Verdict / Fresh Retry / Attack the Premise
    if (request.method === "POST" && url.pathname === "/events/ci-complete") {
      const rawBody = await request.text();
      if (env.FACTORY_WEBHOOK_SECRET) {
        const valid = await verifyHmacSha256(
          env.FACTORY_WEBHOOK_SECRET,
          rawBody,
          request.headers.get("x-factory-signature"),
        );
        if (!valid) {
          return Response.json({ error: "Invalid signature" }, { status: 401 });
        }
      }

      const payload = JSON.parse(rawBody) as CiCompletePayload;
      const issueNumber = extractIssueNumberFromBranch(payload.headRef);
      if (issueNumber === null) {
        return Response.json({ ignored: true, reason: "Non-factory branch" });
      }

      const orchestrator = getOrchestratorStub(env);
      const maxRetries = Number(env.MAX_RETRIES || "2");
      const { verdict, reasons, touchedLayers, checks, agentReview } = payload.evidence;
      logEvent("info", "ci_complete_callback", {
        issueNumber,
        prNumber: payload.prNumber,
        verdict,
        touchedLayers,
        reasons,
      });

      // Case A: Autonomous ship succeeded
      if (verdict === "AUTO_MERGE") {
        const res = await orchestrator.fetch("http://do/transition", {
          method: "POST",
          body: JSON.stringify({
            issueNumber,
            prNumber: payload.prNumber,
            state: "SHIPPED",
            lastVerdict: verdict,
            note: "All independent gates & review panel passed (AUTO_MERGE).",
          }),
        });
        const data = (await res.json()) as Record<string, unknown>;
        return Response.json({ action: "shipped", ...data });
      }

      // Case B: Immutable tampering -> immediate BLOCKED, never retry
      if (touchedLayers.includes("IMMUTABLE")) {
        const res = await orchestrator.fetch("http://do/transition", {
          method: "POST",
          body: JSON.stringify({
            issueNumber,
            prNumber: payload.prNumber,
            state: "BLOCKED",
            lastVerdict: "BLOCKED",
            note: "Immutable factory/CI tampering detected. Stopped without retry.",
          }),
        });
        const data = (await res.json()) as Record<string, unknown>;
        return Response.json({ action: "blocked", ...data });
      }

      // Case C: Layer B / Shadow escalation without critical fixable failures -> wait for human
      const hasFixableFailure = verdict === "BLOCKED" || agentReview?.passed === false;
      if (!hasFixableFailure) {
        const res = await orchestrator.fetch("http://do/transition", {
          method: "POST",
          body: JSON.stringify({
            issueNumber,
            prNumber: payload.prNumber,
            state: "WAITING_HUMAN",
            lastVerdict: verdict,
            note: `Holding for human review: ${reasons.join(" | ")}`,
          }),
        });
        const data = (await res.json()) as Record<string, unknown>;
        return Response.json({
          action: "waiting_human",
          ...data,
        });
      }

      // Case D: Fixable failure or critical review finding -> Fresh retry or Attack the Premise
      const runsRes = await orchestrator.fetch("http://do/runs");
      const { runs } = (await runsRes.json()) as { runs: FactoryRunRecord[] };
      const current = runs.find((r) => r.issueNumber === issueNumber);
      if (!current) {
        return Response.json({ error: "Run not tracked" }, { status: 404 });
      }

      const failureSummary = [
        `Verdict: ${verdict}`,
        ...reasons.map((r) => `- ${r}`),
        ...checks.flatMap((c) =>
          c.passed
            ? []
            : [`Gate [${c.name}]: ${c.summary}`, ...(c.details ?? []).map((d) => `  - ${d}`)],
        ),
      ].join("\n");

      if (current.attempt < maxRetries) {
        const nextAttempt = current.attempt + 1;
        const transitionRes = await orchestrator.fetch("http://do/transition", {
          method: "POST",
          body: JSON.stringify({
            issueNumber,
            prNumber: payload.prNumber,
            attempt: nextAttempt,
            state: "IMPLEMENTING",
            lastVerdict: verdict,
            note: `Dispatching fresh sandbox retry (attempt ${nextAttempt}/${maxRetries}).`,
            lastSummary: failureSummary,
          }),
        });
        const { run } = (await transitionRes.json()) as {
          run: FactoryRunRecord;
        };
        ctx.waitUntil(dispatchSandboxAttempt(env, url.origin, run, "implement", failureSummary));
        return Response.json({ action: "retry_dispatched", run });
      }

      // Attempt limit reached -> Attack the Premise
      const auditRes = await orchestrator.fetch("http://do/transition", {
        method: "POST",
        body: JSON.stringify({
          issueNumber,
          prNumber: payload.prNumber,
          state: "ATTACK_PREMISE",
          lastVerdict: verdict,
          note: `Reached max retries (${maxRetries}). Running Attack the Premise audit.`,
          lastSummary: failureSummary,
        }),
      });
      const { run } = (await auditRes.json()) as { run: FactoryRunRecord };
      ctx.waitUntil(dispatchSandboxAttempt(env, url.origin, run, "attack_premise", failureSummary));
      return Response.json({ action: "attack_premise_dispatched", run });
    }

    return Response.json({ error: "Not found" }, { status: 404, headers: CORS_HEADERS });
  },
};
