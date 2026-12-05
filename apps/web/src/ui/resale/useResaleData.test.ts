import { describe, expect, it } from "vitest";
import { parseResaleUrl } from "./useResaleData.js";

describe("parseResaleUrl", () => {
  it("defaults to RTX 4090 × Used × 3M", () => {
    expect(parseResaleUrl("")).toEqual({ sku: "rtx4090", seg: "used", range: "3M", check: "" });
  });

  it("initializes state from a deep link", () => {
    expect(parseResaleUrl("?gpu=h100&seg=used&range=ALL&check=240000")).toEqual({
      sku: "h100",
      seg: "used",
      range: "ALL",
      check: "240000",
    });
    expect(parseResaleUrl("?gpu=rtxpro6000&seg=new&range=1W")).toMatchObject({
      sku: "rtxpro6000",
      seg: "new",
      range: "1W",
    });
  });

  it("falls back to defaults for unknown values", () => {
    expect(parseResaleUrl("?gpu=rtx5090&seg=refurb&range=1Y")).toEqual({
      sku: "rtx4090",
      seg: "used",
      range: "3M",
      check: "",
    });
  });
});
