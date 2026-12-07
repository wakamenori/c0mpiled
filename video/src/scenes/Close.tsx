import { AbsoluteFill } from "remotion";
import { Appear } from "../components/Text";
import { C, FONT } from "../theme";

export function Close() {
  return (
    <AbsoluteFill style={{ background: C.bg, justifyContent: "center", alignItems: "center", fontFamily: FONT, gap: 26 }}>
      <Appear at={8}>
        <div style={{ fontSize: 84, fontWeight: 800, letterSpacing: "-0.03em", color: C.ink }}>A GPU price you can trust.</div>
      </Appear>
      <Appear at={50}>
        <div style={{ fontSize: 48, fontWeight: 600, color: C.ink3 }}>Next: GPU futures and hedging.</div>
      </Appear>
      <Appear at={110} style={{ marginTop: 60 }}>
        <div style={{ fontSize: 34, fontWeight: 700, color: C.ink }}>
          GPU <span style={{ color: C.blue }}>Price Finder</span>
          <span style={{ color: C.ink3, fontWeight: 500 }}> · c0mpiled</span>
        </div>
      </Appear>
    </AbsoluteFill>
  );
}
