import { AbsoluteFill } from "remotion";
import { Appear } from "../components/Text";
import { C, FONT } from "../theme";

const LINES = [
  "AI companies spend billions on GPUs.",
  "Every new generation pushes their price down.",
  "Oil has a reference price to hedge against. GPUs don't.",
];

export function Hook() {
  return (
    <AbsoluteFill style={{ background: C.bg, justifyContent: "center", padding: "0 180px", gap: 34 }}>
      {LINES.map((line, i) => (
        <Appear key={line} at={8 + i * 60}>
          <div
            style={{
              fontFamily: FONT,
              fontSize: 68,
              fontWeight: 700,
              letterSpacing: "-0.025em",
              color: i === LINES.length - 1 ? C.ink : C.ink3,
            }}
          >
            {line}
          </div>
        </Appear>
      ))}
    </AbsoluteFill>
  );
}
