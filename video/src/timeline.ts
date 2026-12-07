import captured from "./captured.json";

export const FPS = 30;
const s = (sec: number) => Math.round(sec * FPS);

/** The recording scene is as long as the capture, plus a hold on the flagged row. */
const REC = Math.ceil(captured.recording.duration * FPS);
const HOLD = s(3.5);

const order = [
  ["hook", s(7)],
  ["product", s(9)],
  ["listing", s(11)],
  ["checks", s(14)],
  ["decision", REC + HOLD],
  ["outlier", s(9)],
  ["close", s(9)],
] as const;

type Name = (typeof order)[number][0];
export const SCENES = {} as Record<Name, { from: number; dur: number }>;
let at = 0;
for (const [name, dur] of order) {
  SCENES[name] = { from: at, dur };
  at += dur;
}
export const TOTAL = at;
export const REC_FRAMES = REC;
