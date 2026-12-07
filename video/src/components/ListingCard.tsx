import captured from "../captured.json";
import { C, FONT } from "../theme";

const L = captured.scam;
const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

function Row({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div style={{ display: "flex", gap: 24, padding: "16px 0", borderTop: `1px solid ${C.line}` }}>
      <div style={{ width: 150, color: C.ink3, fontSize: 22, fontWeight: 600 }}>{k}</div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 26, color: C.ink }}>{v}</div>
        {sub ? <div style={{ fontSize: 21, color: C.ink3, marginTop: 4 }}>{sub}</div> : null}
      </div>
    </div>
  );
}

const joined = new Date(L.registered.replaceAll("/", "-") + "T00:00:00Z").toLocaleDateString("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/** The scraped listing, field by field, exactly as the parser received it. */
export function ListingCard() {
  return (
    <div
      style={{
        width: 760,
        fontFamily: FONT,
        background: "#fff",
        border: `1px solid ${C.line}`,
        borderRadius: 24,
        padding: "34px 40px 20px",
        boxShadow: "0 20px 60px rgba(15,17,21,0.08)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 22, fontWeight: 700, color: C.ink2 }}>Mercari · new listing</span>
        <span style={{ fontSize: 18, fontWeight: 600, color: C.ink3, border: `1px solid ${C.line}`, borderRadius: 999, padding: "4px 14px" }}>
          Demo listing · Mercari markup
        </span>
      </div>
      <div style={{ fontSize: 34, fontWeight: 700, marginTop: 18, color: C.ink }}>{L.title}</div>
      <div style={{ fontSize: 64, fontWeight: 800, letterSpacing: "-0.02em", margin: "6px 0 14px", color: C.ink }}>{L.price}</div>
      <Row k="Seller" v={`${L.reviews} ratings · joined ${joined}`} />
      <Row k="Photo" v={`image ${L.photo}`} sub="fingerprint of the listing photo" />
      <Row k="Description" v={L.description} sub={`“${L.descriptionEn}”`} />
    </div>
  );
}

export function RawMarkup() {
  return (
    <pre
      style={{
        margin: 0,
        width: 820,
        fontFamily: MONO,
        fontSize: 17,
        lineHeight: 1.55,
        color: C.ink2,
        background: C.surface,
        border: `1px solid ${C.line}`,
        borderRadius: 20,
        padding: "26px 30px",
        whiteSpace: "pre-wrap",
        wordBreak: "break-all",
      }}
    >
      {L.html}
    </pre>
  );
}
