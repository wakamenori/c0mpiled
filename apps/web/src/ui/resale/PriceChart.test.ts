import { describe, expect, it, vi } from "vitest";
import type { ChartPoint } from "./PriceChart.js";

vi.stubGlobal("window", { location: { search: "" } });
const { chartLayout } = await import("./PriceChart.js");

const point = (date: string, value: number, benchmark: number | null = null): ChartPoint => ({
  date,
  value,
  benchmark,
  sampleCount: 6,
});

describe("chartLayout", () => {
  it("returns null for an empty series", () => {
    expect(chartLayout([])).toBeNull();
  });

  it("produces finite coordinates for a single flat point", () => {
    const layout = chartLayout([point("2026-12-05", 250_000)]);
    expect(layout?.resale).toMatch(/^M[\d.]+,[\d.]+$/);
    expect(layout?.resale).not.toContain("NaN");
    expect(layout?.ticks.every(Number.isFinite)).toBe(true);
  });

  it("draws the Amazon benchmark with gaps and includes it in the axis range", () => {
    const layout = chartLayout([
      point("2026-12-03", 250_000, null),
      point("2026-12-04", 251_000, 320_000),
      point("2026-12-05", 252_000, 320_000),
    ]);
    expect(layout?.benchmark.startsWith("M")).toBe(true);
    expect(layout?.benchmark).not.toContain("NaN");
    expect(Math.max(...(layout?.ticks ?? []))).toBeGreaterThanOrEqual(320_000);
    expect(layout?.labels[0]?.date).toBe("2026-12-03");
  });
});
