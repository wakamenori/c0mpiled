import { describe, expect, it } from "vitest";
import { pricePosition, priceScale } from "./price-position.js";

const market = { typical: 250_000, low: 238_000, high: 262_000 };

describe("pricePosition", () => {
  it("flags prices under 60% of the typical price as too low, not a deal", () => {
    expect(pricePosition(140_000, market)).toBe("too_low");
  });

  it("calls prices below the 25th percentile a good deal", () => {
    expect(pricePosition(230_000, market)).toBe("good");
  });

  it("treats the 25th–75th percentile band as fair, edges included", () => {
    expect(pricePosition(238_000, market)).toBe("fair");
    expect(pricePosition(262_000, market)).toBe("fair");
  });

  it("calls prices above the 75th percentile high", () => {
    expect(pricePosition(275_000, market)).toBe("high");
  });
});

describe("priceScale", () => {
  it("lays zones out left to right without gaps and clamps prices to the axis", () => {
    const { at, zones } = priceScale(market);
    zones.slice(1).forEach(([, from], i) => expect(from).toBe(zones[i]?.[2]));
    expect(zones[0]?.[1]).toBe(0);
    expect(zones.at(-1)?.[2]).toBe(100);
    expect(at(1)).toBe(0);
    expect(at(10_000_000)).toBe(100);
  });
});
