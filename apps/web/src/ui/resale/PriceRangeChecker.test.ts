import { describe, expect, it } from "vitest";
import { signedYen } from "./format.js";
import { barPercent, parsePrice, verdictFor } from "./PriceRangeChecker.js";

const band = {
  low: 200_000,
  median: 220_000,
  high: 240_000,
  min: 180_000,
  max: 280_000,
  count: 12,
};

describe("PriceRangeChecker", () => {
  it("classifies prices against Q1..Q3 inclusively", () => {
    expect(verdictFor(199_999, band)).toBe("cheap");
    expect(verdictFor(200_000, band)).toBe("fair");
    expect(verdictFor(240_000, band)).toBe("fair");
    expect(verdictFor(240_001, band)).toBe("high");
  });

  it("formats the signed JPY spread against the market index", () => {
    expect(signedYen(240_000 - 220_000)).toBe("+¥20,000");
    expect(signedYen(199_000 - 220_000)).toBe("−¥21,000");
    expect(signedYen(0)).toBe("+¥0");
  });

  it("clamps markers to the bar edges outside min..max", () => {
    expect(barPercent(100_000, band)).toBe(0);
    expect(barPercent(500_000, band)).toBe(100);
    expect(barPercent(230_000, band)).toBe(50);
    expect(barPercent(1, { ...band, min: 5, max: 5 })).toBe(50);
  });

  it("parses yen input loosely", () => {
    expect(parsePrice("¥230,000")).toBe(230_000);
    expect(parsePrice("")).toBeNull();
    expect(parsePrice("abc")).toBeNull();
  });
});
