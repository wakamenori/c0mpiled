import { Img, staticFile } from "remotion";
import type { CSSProperties } from "react";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Cam {
  /** Centre of view, in page CSS px. */
  cx: number;
  cy: number;
  /** Screen px per page CSS px. */
  z: number;
}

/** Camera that frames `box` inside a `vw`×`vh` window with some padding. */
export function frameBox(b: Box, vw: number, vh: number, pad = 1.25): Cam {
  return { cx: b.x + b.w / 2, cy: b.y + b.h / 2, z: Math.min(vw / (b.w * pad), vh / (b.h * pad)) };
}

export function mix(a: Cam, b: Cam, t: number): Cam {
  // Interpolate zoom in log space so pans feel even.
  const z = Math.exp(Math.log(a.z) + (Math.log(b.z) - Math.log(a.z)) * t);
  return { cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t, z };
}

/** A full-page screenshot seen through a window of `w`×`h` screen px. */
export function Shot({
  file,
  pageW,
  pageH,
  cam,
  w,
  h,
  style,
}: {
  file: string;
  pageW: number;
  pageH: number;
  cam: Cam;
  w: number;
  h: number;
  style?: CSSProperties;
}) {
  return (
    <div style={{ position: "relative", width: w, height: h, overflow: "hidden", background: "#fff", ...style }}>
      <Img
        src={staticFile(file)}
        style={{
          position: "absolute",
          width: pageW * cam.z,
          height: pageH * cam.z,
          left: w / 2 - cam.cx * cam.z,
          top: h / 2 - cam.cy * cam.z,
          maxWidth: "none",
        }}
      />
    </div>
  );
}
