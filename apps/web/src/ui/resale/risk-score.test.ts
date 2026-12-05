import { describe, expect, it } from "vitest";
import { levelFor, scoreListing, type RiskInput } from "./risk-score.js";

const clean: RiskInput = {
  priceJpy: 250_000,
  marketPriceJpy: 252_000,
  seller: { ratingCount: 340, accountAgeDays: 900, badRatingRate: 0.01 },
  sellerHighValueListings: 0,
  imageReused: false,
  description: "Used for a year in my own PC. Tested and working. Box and accessories included.",
  descriptionDuplicated: false,
};

describe("levelFor", () => {
  it("maps the spec thresholds", () => {
    expect(levelFor(0)).toBe("ok");
    expect(levelFor(30)).toBe("ok");
    expect(levelFor(31)).toBe("caution");
    expect(levelFor(60)).toBe("caution");
    expect(levelFor(61)).toBe("danger");
    expect(levelFor(100)).toBe("danger");
  });
});

describe("scoreListing", () => {
  it("gives an established seller at market price no risk", () => {
    const r = scoreListing(clean);
    expect(r.score).toBe(0);
    expect(r.level).toBe("ok");
    expect(r.reason).toBe("");
  });

  it("flags the spec example 45% of market / 7-day account / 0 reviews as danger", () => {
    const r = scoreListing({
      ...clean,
      priceJpy: 113_400,
      seller: { ratingCount: 0, accountAgeDays: 7, badRatingRate: 0 },
    });
    expect(r.level).toBe("danger");
    expect(r.reason).toBe("45% of market · account 7 days old · 0 reviews");
  });

  it("flags a zero-rating seller listing three H100s as danger", () => {
    const r = scoreListing({
      ...clean,
      priceJpy: 2_300_000,
      marketPriceJpy: 3_140_000,
      seller: { ratingCount: 0, accountAgeDays: 12, badRatingRate: 0 },
      sellerHighValueListings: 3,
    });
    expect(r.level).toBe("danger");
    expect(r.reason).toContain("3 units listed with 0 reviews");
  });

  it("detects off-platform contact and payment in the description", () => {
    const r = scoreListing({
      ...clean,
      description: "For a quick deal contact me on LINE. Discount for bank transfer.",
    });
    expect(r.reason).toContain("asks to contact via LINE");
    expect(r.reason).toContain("asks for bank transfer");
    expect(r.score).toBe(25);
  });

  it("caps the text signal at 30", () => {
    const r = scoreListing({
      ...clean,
      description: "Contact me on LINE",
      descriptionDuplicated: true,
    });
    expect(r.score).toBe(30);
  });

  it("caps the seller signal at 35", () => {
    const r = scoreListing({
      ...clean,
      seller: { ratingCount: 0, accountAgeDays: 1, badRatingRate: 0.5 },
    });
    expect(r.score).toBe(35);
    expect(r.level).toBe("caution");
  });

  it("puts reused images with a cheap price into caution or above", () => {
    const r = scoreListing({ ...clean, priceJpy: 180_000, imageReused: true });
    expect(r.score).toBe(45);
    expect(r.level).toBe("caution");
  });

  it("keeps a small but old seller near market price ok", () => {
    const r = scoreListing({
      ...clean,
      seller: { ratingCount: 4, accountAgeDays: 400, badRatingRate: 0 },
    });
    expect(r.level).toBe("ok");
  });

  it("never exceeds 100", () => {
    const r = scoreListing({
      priceJpy: 100_000,
      marketPriceJpy: 3_000_000,
      seller: { ratingCount: 0, accountAgeDays: 1, badRatingRate: 1 },
      sellerHighValueListings: 5,
      imageReused: true,
      description: "Contact on LINE, bank transfer only",
      descriptionDuplicated: true,
    });
    expect(r.score).toBe(100);
  });
});
