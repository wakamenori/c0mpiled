import { AbsoluteFill } from "remotion";
import captured from "../captured.json";
import { Shot } from "../components/Shot";
import { Appear, Caption, Kicker } from "../components/Text";
import { C, FONT } from "../theme";

const yen = (n: number) => `¥${n.toLocaleString("en-US")}`;
const W = 760;

function Panel({ title, shot, at }: { title: string; shot: typeof captured.before.shot; at: number }) {
  const b = shot.boxes.summary;
  // Just the typical-price column of the summary card.
  const box = { x: b.x + 1, y: b.y + 1, w: shot.boxes.basedOn.x - b.x - 30, h: b.h - 2 };
  const z = W / box.w;
  const h = box.h * z;
  const cam = { cx: box.x + box.w / 2, cy: box.y + box.h / 2, z };
  return (
    <Appear at={at} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <Kicker>{title}</Kicker>
      <Shot file={shot.file} pageW={shot.w} pageH={shot.h} cam={cam} w={W} h={h} style={{ borderRadius: 20, border: `1px solid ${C.line}` }} />
    </Appear>
  );
}

export function Outlier() {
  const p = captured.pump;
  const ratio = (p.tx?.priceJpy ?? 0) / captured.before.quote.valueJpy;
  return (
    <AbsoluteFill style={{ background: C.bg, justifyContent: "center", alignItems: "center", gap: 46, paddingBottom: 110, fontFamily: FONT }}>
      <Appear at={4}>
        <div style={{ fontSize: 30, color: C.ink2, textAlign: "center" }}>
          Mercari · sold · <b style={{ color: C.ink }}>{p.price}</b> · {p.reviews} ratings · {ratio.toFixed(1)}× the typical price
        </div>
      </Appear>
      <div style={{ display: "flex", gap: 60, alignItems: "center" }}>
        <Panel title="Before" shot={captured.before.shot} at={20} />
        <Appear at={50}>
          <div style={{ fontSize: 60, color: C.ink3 }}>→</div>
        </Appear>
        <Panel title={`After the ${p.price} sale`} shot={captured.pumped.shot} at={60} />
      </div>
      <Appear at={90}>
        <div style={{ fontSize: 26, color: C.ink3 }}>
          Outliers (±50% from the median) in the 7-day window: {captured.before.quote.outlierCount} → {captured.pumped.quote.outlierCount}
        </div>
      </Appear>
      <Caption at={6} out={120}>Too high is caught too: a {p.price} “sale” is trimmed as an outlier.</Caption>
      <Caption at={130}>
        Typical price: {yen(captured.before.quote.valueJpy)} → {yen(captured.pumped.quote.valueJpy)}
      </Caption>
    </AbsoluteFill>
  );
}
