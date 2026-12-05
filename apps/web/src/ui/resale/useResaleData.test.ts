import { describe, expect, it } from "vitest";
import { parseFinderUrl } from "./useResaleData.js";

describe("parseFinderUrl", () => {
  it("defaults to RTX 4090 × Used × 3M", () => {
    expect(parseFinderUrl("")).toEqual({ sku: "rtx4090", condition: "used", range: "3M" });
  });

  it("initializes state from a deep link", () => {
    expect(parseFinderUrl("?gpu=h100&seg=new&range=ALL")).toEqual({
      sku: "h100",
      condition: "new",
      range: "ALL",
    });
  });

  it("falls back to defaults for unknown values", () => {
    expect(parseFinderUrl("?gpu=rtx5090&seg=refurb&range=1Y")).toEqual({
      sku: "rtx4090",
      condition: "used",
      range: "3M",
    });
  });
});
