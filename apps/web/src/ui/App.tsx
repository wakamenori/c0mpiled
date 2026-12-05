import { useMemo, useState } from "react";
import { evaluateModules } from "../core/index.js";
import { registeredModules } from "../modules/index.js";

const SAMPLE_PAYLOAD = {
  alphaScore: 100,
  betaScore: 104,
} as const;

export function App() {
  const [alphaScore, setAlphaScore] = useState<number>(
    SAMPLE_PAYLOAD.alphaScore,
  );
  const [betaScore, setBetaScore] = useState<number>(SAMPLE_PAYLOAD.betaScore);

  const summary = useMemo(
    () =>
      evaluateModules(registeredModules, {
        requestId: "web-preview-001",
        payload: { alphaScore, betaScore },
      }),
    [alphaScore, betaScore],
  );

  return (
    <main className="page">
      <header className="header">
        <h1>c0mpiled — Software Factory</h1>
        <span className="badge">Layer A / B / C Scaffold Ready</span>
      </header>

      <section className="grid">
        <article className="card">
          <h2>Layer A / Immutable Factory</h2>
          <p>
            <span className="mono">factory/**</span> and{" "}
            <span className="mono">.github/workflows/**</span> are immutable.
            Any PR touching them is automatically <strong>BLOCKED</strong>.
          </p>
        </article>
        <article className="card">
          <h2>Layer B / Protected Core &amp; Oracles</h2>
          <p>
            <span className="mono">apps/web/src/contracts</span>,{" "}
            <span className="mono">core</span>, and{" "}
            <span className="mono">oracles</span> require{" "}
            <strong>HUMAN_APPROVAL</strong> with an Evidence Bundle.
          </p>
        </article>
        <article className="card">
          <h2>Layer C / Autonomous Modules &amp; UI</h2>
          <p>
            <span className="mono">apps/web/src/modules/*</span> and{" "}
            <span className="mono">apps/web/src/ui</span> can ship via{" "}
            <strong>AUTO_MERGE</strong> once all independent gates pass.
          </p>
        </article>
      </section>

      <section className="card">
        <h2>Product Slot — Live Core + Module Smoke Check</h2>
        <p>
          All application code is contained inside{" "}
          <span className="mono">apps/web/</span>. Currently running{" "}
          {registeredModules.length} Layer C modules through the Layer B core
          kernel.
        </p>

        <div className="status-row">
          <label className="metric">
            <div className="metric-label">sample-alpha input</div>
            <input
              type="number"
              value={alphaScore}
              onChange={(e) => setAlphaScore(Number(e.target.value))}
              style={{ marginTop: 6, width: 100 }}
            />
          </label>
          <label className="metric">
            <div className="metric-label">sample-beta input</div>
            <input
              type="number"
              value={betaScore}
              onChange={(e) => setBetaScore(Number(e.target.value))}
              style={{ marginTop: 6, width: 100 }}
            />
          </label>
          <div className="metric">
            <div className="metric-label">Core Status</div>
            <div className="metric-value">{summary.status}</div>
          </div>
          <div className="metric">
            <div className="metric-label">Aggregated Value</div>
            <div className="metric-value">
              {summary.aggregatedValue ?? "CIRCUIT OPEN"}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
