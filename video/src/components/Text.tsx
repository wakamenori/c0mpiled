import { interpolate, useCurrentFrame } from "remotion";
import type { CSSProperties, ReactNode } from "react";
import { C, FONT, clamp } from "../theme";

/** Fades and lifts in at `at`, fades out at `out` (frames, relative to the scene). */
export function Appear({
  at = 0,
  out,
  children,
  style,
}: {
  at?: number;
  out?: number;
  children: ReactNode;
  style?: CSSProperties;
}) {
  const f = useCurrentFrame();
  const inP = interpolate(f, [at, at + 12], [0, 1], clamp);
  const outP = out === undefined ? 1 : interpolate(f, [out, out + 10], [1, 0], clamp);
  return (
    <div style={{ opacity: inP * outP, transform: `translateY(${(1 - inP) * 18}px)`, ...style }}>{children}</div>
  );
}

/** Bottom caption, the way every scene talks. */
export function Caption({ at = 0, out, children }: { at?: number; out?: number; children: ReactNode }) {
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 56, display: "flex", justifyContent: "center" }}>
      <Appear at={at} out={out}>
        <div
          style={{
            fontFamily: FONT,
            fontSize: 40,
            fontWeight: 600,
            color: C.ink,
            background: "rgba(255,255,255,0.96)",
            border: `1px solid ${C.line}`,
            borderRadius: 16,
            padding: "16px 30px",
            boxShadow: "0 8px 30px rgba(15,17,21,0.08)",
            letterSpacing: "-0.01em",
          }}
        >
          {children}
        </div>
      </Appear>
    </div>
  );
}

export function Kicker({ children, color = C.ink3 }: { children: ReactNode; color?: string }) {
  return (
    <div style={{ fontFamily: FONT, fontSize: 22, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color }}>
      {children}
    </div>
  );
}
