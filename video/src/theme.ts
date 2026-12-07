import { loadFont } from "@remotion/google-fonts/Inter";
import { loadFont as loadJp } from "@remotion/google-fonts/NotoSansJP";

const { fontFamily } = loadFont("normal", { weights: ["400", "500", "600", "700", "800"], subsets: ["latin"] });
const jp = loadJp("normal", { weights: ["400", "700"] });
export const FONT = `${fontFamily}, ${jp.fontFamily}, sans-serif`;

// Same tokens as apps/web/src/index.css.
export const C = {
  bg: "#ffffff",
  surface: "#f6f7f9",
  line: "#e4e7ec",
  ink: "#0f1115",
  ink2: "#4a505c",
  ink3: "#8a909c",
  blue: "#1f5eff",
  green: "#0f8a4f",
  red: "#d1342f",
  redSoft: "#fdecec",
};

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
