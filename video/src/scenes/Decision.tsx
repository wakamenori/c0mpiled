import { AbsoluteFill, Easing, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import captured from "../captured.json";
import { Shot, frameBox, mix } from "../components/Shot";
import { Caption } from "../components/Text";
import { C, FONT, clamp } from "../theme";
import { REC_FRAMES } from "../timeline";

const R = captured.recording;
const S = captured.after.shownShot;
const VW = 1440 * 1.08;
const VH = 900 * 1.08;

function Window({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ width: VW, borderRadius: 18, overflow: "hidden", border: `1px solid ${C.line}`, boxShadow: "0 24px 70px rgba(15,17,21,0.12)", background: "#fff" }}>
      <div style={{ height: 34, background: C.surface, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 8, padding: "0 16px" }}>
        {[0, 1, 2].map((i) => (
          <span key={i} style={{ width: 12, height: 12, borderRadius: 6, background: C.line }} />
        ))}
        <span style={{ marginLeft: 16, fontFamily: FONT, fontSize: 15, color: C.ink3 }}>GPU Price Finder · localhost</span>
      </div>
      {children}
    </div>
  );
}

export function Decision() {
  const f = useCurrentFrame();
  const clickF = Math.round(R.clickAt * 30);
  const row = S.boxes.scamRow!;
  const t = interpolate(f - REC_FRAMES, [0, 40], [0, 1], { ...clamp, easing: Easing.bezier(0.45, 0, 0.2, 1) });
  const cam = mix({ cx: 720, cy: row.y + row.h / 2 + 120, z: 1.08 }, frameBox(row, VW, VH, 1.15), t);
  return (
    <AbsoluteFill style={{ background: C.bg, alignItems: "center", paddingTop: 18 }}>
      <Window>
        <div style={{ position: "relative", width: VW, height: VH }}>
          <Sequence durationInFrames={REC_FRAMES}>
            <OffthreadVideo src={staticFile(R.file)} style={{ width: VW, height: VH }} muted />
          </Sequence>
          <Sequence from={REC_FRAMES}>
            <Shot file={S.file} pageW={S.w} pageH={S.h} cam={cam} w={VW} h={VH} />
          </Sequence>
        </div>
      </Window>
      <Caption at={6} out={clickF - 10}>
        Verdict: hidden from buyers. Risky listings hidden: {captured.before.risky} → {captured.after.risky}
      </Caption>
      <Caption at={clickF + 4}>Shown only on request, flagged “High risk {captured.scam.risk!.score}”. Never counted in the price.</Caption>
    </AbsoluteFill>
  );
}
