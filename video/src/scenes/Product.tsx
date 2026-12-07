import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import captured from "../captured.json";
import { Shot, frameBox, mix } from "../components/Shot";
import { Caption } from "../components/Text";
import { C, clamp } from "../theme";

const S = captured.before.shot;

export function Product() {
  const f = useCurrentFrame();
  const wide = { cx: 720, cy: 470, z: 1.55 };
  const summary = frameBox(S.boxes.summary, 1920, 1080, 1.12);
  const typical = frameBox(S.boxes.typical, 1920, 1080, 2.3);
  const ease = Easing.bezier(0.45, 0, 0.2, 1);
  const t1 = interpolate(f, [20, 85], [0, 1], { ...clamp, easing: ease });
  const t2 = interpolate(f, [150, 210], [0, 1], { ...clamp, easing: ease });
  const cam = mix(mix(wide, summary, t1), typical, t2);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Shot file={S.file} pageW={S.w} pageH={S.h} cam={cam} w={1920} h={1080} />
      <Caption at={10} out={140}>
        GPU Price Finder: one typical price per GPU, from real sold listings.
      </Caption>
      <Caption at={155}>A price is only as good as the data behind it.</Caption>
    </AbsoluteFill>
  );
}
