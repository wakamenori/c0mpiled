import { describe, expect, it } from "vitest";
import { levelFor, scoreListing, type RiskInput } from "./risk-score.js";

const clean: RiskInput = {
  priceJpy: 250_000,
  marketPriceJpy: 252_000,
  seller: { ratingCount: 340, accountAgeDays: 900, badRatingRate: 0.01 },
  sellerHighValueListings: 0,
  imageReused: false,
  description: "自作PCで1年使用しました。動作確認済みです。箱・付属品あり。",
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

  it("flags the spec example 相場の45%・登録7日・評価0件 as danger", () => {
    const r = scoreListing({
      ...clean,
      priceJpy: 113_400,
      seller: { ratingCount: 0, accountAgeDays: 7, badRatingRate: 0 },
    });
    expect(r.level).toBe("danger");
    expect(r.reason).toBe("相場の45%・登録7日・評価0件");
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
    expect(r.reason).toContain("評価0件で3台出品");
  });

  it("detects off-platform contact and payment in the description", () => {
    const r = scoreListing({
      ...clean,
      description: "即決希望の方はLINEで連絡ください。振込なら値引きします。",
    });
    expect(r.reason).toContain("LINEでの連絡に誘導");
    expect(r.reason).toContain("振込での支払いに誘導");
    expect(r.score).toBe(25);
  });

  it("caps the text signal at 30", () => {
    const r = scoreListing({ ...clean, description: "LINEで連絡", descriptionDuplicated: true });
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
      description: "LINEで連絡、振込のみ",
      descriptionDuplicated: true,
    });
    expect(r.score).toBe(100);
  });
});
