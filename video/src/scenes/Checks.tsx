import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import captured from "../captured.json";
import { ListingCard } from "../components/ListingCard";
import { Appear, Caption, Kicker } from "../components/Text";
import { C, FONT, clamp } from "../theme";

const risk = captured.scam.risk!;
const reasons = risk.reason.split("; ");
const typical = captured.after.quote.valueJpy;
const yen = (n: number) => `¥${n.toLocaleString("en-US")}`;
const pick = (re: RegExp) => reasons.filter((r) => re.test(r));

// Each check shows the scorer's own wording; the second line is context from the same data.
const CHECKS = [
  { k: "Price", hits: pick(/of market/), note: `${captured.scam.price} vs typical ${yen(typical)}` },
  { k: "Seller", hits: pick(/account|review/), note: "brand-new account, no track record" },
  { k: "Photo", hits: pick(/photo/), note: "same image as another seller's listing" },
  { k: "Description", hits: pick(/LINE|bank|off-platform/), note: "tries to move the deal off Mercari" },
].filter((c) => c.hits.length > 0);

const STEP = 48;
const FIRST = 20;

export function Checks() {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const scoreAt = FIRST + CHECKS.length * STEP;
  const score = Math.round(interpolate(f, [scoreAt, scoreAt + 30], [0, risk.score], clamp));
  const stamp = spring({ frame: f - (scoreAt + 34), fps, config: { damping: 12, stiffness: 160 } });
  const label = risk.level === "danger" ? "High risk" : risk.level === "caution" ? "Caution" : "OK";

  return (
    <AbsoluteFill style={{ background: C.bg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 60, paddingBottom: 90 }}>
      <div style={{ position: "relative" }}>
        <ListingCard />
        {stamp > 0 ? (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: `rgba(255,255,255,${0.5 * stamp})`, borderRadius: 24 }}>
            <div
              style={{
                fontFamily: FONT,
                fontSize: 58,
                fontWeight: 800,
                color: C.red,
                border: `6px solid ${C.red}`,
                borderRadius: 14,
                padding: "8px 28px",
                background: "#fff",
                transform: `rotate(-6deg) scale(${2.2 - 1.2 * stamp})`,
                opacity: Math.min(1, stamp * 1.5),
                letterSpacing: "0.02em",
              }}
            >
              {label.toUpperCase()} · {risk.score}
            </div>
          </div>
        ) : null}
      </div>
      <div style={{ width: 820, fontFamily: FONT, display: "flex", flexDirection: "column", gap: 18 }}>
        <Kicker>Checked before it counts</Kicker>
        {CHECKS.map((c, i) => (
          <Appear key={c.k} at={FIRST + i * STEP}>
            <div style={{ display: "flex", gap: 22, alignItems: "flex-start", background: C.redSoft, borderRadius: 18, padding: "20px 26px" }}>
              <div style={{ width: 40, height: 40, borderRadius: 20, background: C.red, color: "#fff", display: "grid", placeItems: "center", fontSize: 26, fontWeight: 800, flexShrink: 0 }}>
                !
              </div>
              <div>
                <div style={{ fontSize: 21, fontWeight: 700, color: C.ink3, textTransform: "uppercase", letterSpacing: "0.06em" }}>{c.k}</div>
                <div style={{ fontSize: 32, fontWeight: 700, color: C.red, marginTop: 2 }}>{c.hits.join(" · ")}</div>
                <div style={{ fontSize: 22, color: C.ink2, marginTop: 4 }}>{c.note}</div>
              </div>
            </div>
          </Appear>
        ))}
        <Appear at={scoreAt}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 18, marginTop: 8 }}>
            <span style={{ fontSize: 28, fontWeight: 600, color: C.ink2 }}>Risk score</span>
            <span style={{ fontSize: 76, fontWeight: 800, color: C.red, fontVariantNumeric: "tabular-nums" }}>{score}</span>
            <span style={{ fontSize: 28, color: C.ink3 }}>/ 100 · 61+ is hidden</span>
          </div>
        </Appear>
      </div>
      <Caption at={6} out={scoreAt - 12}>
        The dashboard checks it against the market and the seller.
      </Caption>
      <Caption at={scoreAt + 30}>
        Risk score {risk.score} · {label}
      </Caption>
    </AbsoluteFill>
  );
}
