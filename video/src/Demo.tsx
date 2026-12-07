import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from "remotion";
import type { ComponentType } from "react";
import { Checks } from "./scenes/Checks";
import { Close } from "./scenes/Close";
import { Decision } from "./scenes/Decision";
import { Hook } from "./scenes/Hook";
import { Listing } from "./scenes/Listing";
import { Outlier } from "./scenes/Outlier";
import { Product } from "./scenes/Product";
import { C, clamp } from "./theme";
import { SCENES } from "./timeline";

const LIST: [keyof typeof SCENES, ComponentType][] = [
  ["hook", Hook],
  ["product", Product],
  ["listing", Listing],
  ["checks", Checks],
  ["decision", Decision],
  ["outlier", Outlier],
  ["close", Close],
];

/** Short fade at both ends of every scene, handled here so scenes don't double-fade. */
function Fade({ dur, children }: { dur: number; children: React.ReactNode }) {
  const f = useCurrentFrame();
  const o = Math.min(interpolate(f, [0, 8], [0, 1], clamp), interpolate(f, [dur - 8, dur], [1, 0], clamp));
  return <AbsoluteFill style={{ opacity: o }}>{children}</AbsoluteFill>;
}

export function Demo() {
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {LIST.map(([name, Scene]) => (
        <Sequence key={name} name={name} from={SCENES[name].from} durationInFrames={SCENES[name].dur}>
          <Fade dur={SCENES[name].dur}>
            <Scene />
          </Fade>
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}
