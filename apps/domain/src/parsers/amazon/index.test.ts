import { describe, expect, it } from "vitest";
import { RESALE_SKU_IDS, type ResaleFetchedPage, type ResaleSkuId } from "../../contracts/index.js";
import amazonParser from "./index.js";

const FETCHED_AT = Date.UTC(2026, 11, 4, 16, 30);

interface CardSpec {
  readonly asin: string;
  readonly title: string;
  readonly price?: string;
  readonly extra?: string;
}

function card({ asin, title, price, extra = "" }: CardSpec): string {
  const priceHtml = price
    ? `<span class="a-price" data-a-size="xl"><span class="a-offscreen">${price}</span><span aria-hidden="true">${price}</span></span>`
    : "";
  return `<div data-asin="${asin}" data-index="1" data-component-type="s-search-result" class="s-result-item">
  <img class="s-image" src="https://m.media-amazon.com/images/I/${asin}.jpg" alt="">
  <h2 class="a-size-mini"><a href="/dp/${asin}"><span class="a-text-normal">${title}</span></a></h2>
  ${priceHtml}
  <span class="a-price a-text-price"><span class="a-offscreen">￥9,999,999</span></span>
  ${extra}
</div>`;
}

function page(skuId: ResaleSkuId, html: string | undefined): ResaleFetchedPage {
  return {
    sourceId: "amazon",
    skuId,
    url: `https://www.amazon.co.jp/s?k=${skuId}`,
    html,
    fetchedAt: FETCHED_AT,
  };
}

const TITLES: Readonly<Record<ResaleSkuId, string>> = {
  rtx4090: "ASUS ROG Strix GeForce RTX 4090 OC Edition 24GB GDDR6X トリプルファン",
  b300: "NVIDIA HGX B300 Blackwell Ultra 288GB GPU",
  b200: "NVIDIA B200 Tensor Core GPU 192GB HBM3e",
  h200: "NVIDIA H200 NVL 141GB HBM3e PCIe",
  h100: "NVIDIA H100 PCIe 80GB サーバー用 GPU",
  a100: "NVIDIA A100 80GB PCIe Tensor Core GPU",
  rtxpro6000: "NVIDIA RTX PRO 6000 Blackwell Workstation Edition 96GB",
};

describe("amazon retail benchmark parser", () => {
  it.each(RESALE_SKU_IDS)("extracts the new retail price for %s", (skuId) => {
    const result = amazonParser.parse(
      page(skuId, card({ asin: "B0TESTASIN", title: TITLES[skuId], price: "￥1,234,567" })),
    );
    expect(result.transactions).toEqual([]);
    expect(result.listings).toEqual([
      {
        listingId: "amazon:B0TESTASIN",
        sourceId: "amazon",
        sellerId: "amazon",
        skuId,
        condition: "new",
        title: TITLES[skuId],
        description: "",
        imageFingerprint: "https://m.media-amazon.com/images/I/B0TESTASIN.jpg",
        status: "active",
        listedAt: "2026-12-05",
        priceJpy: 1_234_567,
        priceKind: "list_price",
      },
    ]);
  });

  it("deduplicates ASINs, keeps the lowest price, and sorts ascending", () => {
    const html = [
      card({ asin: "B0AAAAAAAA", title: "MSI GeForce RTX 4090 GAMING X TRIO", price: "￥349,800" }),
      card({ asin: "B0BBBBBBBB", title: "玄人志向 RTX4090 24GB", price: "¥298,000" }),
      card({ asin: "B0AAAAAAAA", title: "MSI GeForce RTX 4090 GAMING X TRIO", price: "￥339,800" }),
    ].join("\n");
    const { listings } = amazonParser.parse(page("rtx4090", html));
    expect(listings.map((l) => [l.listingId, l.priceJpy])).toEqual([
      ["amazon:B0BBBBBBBB", 298_000],
      ["amazon:B0AAAAAAAA", 339_800],
    ]);
  });

  it("fails closed on out-of-stock, used, accessory, off-SKU, and invalid-price entries", () => {
    const html = [
      card({
        asin: "B0OOS00001",
        title: "NVIDIA H100 PCIe 80GB",
        price: "￥4,500,000",
        extra: '<span class="a-color-price">現在在庫切れです。</span>',
      }),
      card({ asin: "B0NOPRICE1", title: "NVIDIA H100 PCIe 80GB" }),
      card({ asin: "B0USED0001", title: "【中古】NVIDIA H100 PCIe 80GB", price: "￥3,000,000" }),
      card({ asin: "B0RENEW001", title: "NVIDIA H100 80GB (整備済み品)", price: "￥3,100,000" }),
      card({ asin: "B0CABLE001", title: "H100 対応 電源ケーブル 16pin", price: "￥120,000" }),
      card({ asin: "B0GH10000X", title: "NVIDIA GH100 board", price: "￥4,000,000" }),
      card({ asin: "B0H200XXXX", title: "NVIDIA H200 NVL 141GB", price: "￥5,000,000" }),
      card({ asin: "B0CHEAP001", title: "NVIDIA H100 PCIe 80GB", price: "￥8,980" }),
      card({
        asin: "B0RANGE001",
        title: "NVIDIA H100 PCIe 80GB",
        price: "￥4,000,000 - ￥5,000,000",
      }),
      card({ asin: "B0GARBAGE1", title: "NVIDIA H100 PCIe 80GB", price: "価格未定" }),
      card({ asin: "bad-asin", title: "NVIDIA H100 PCIe 80GB", price: "￥4,000,000" }),
      card({ asin: "B0VALID001", title: "NVIDIA H100 PCIe 80GB", price: "￥4,280,000" }),
    ].join("\n");
    const { listings } = amazonParser.parse(page("h100", html));
    expect(listings.map((l) => l.listingId)).toEqual(["amazon:B0VALID001"]);
  });

  it("distinguishes RTX PRO 6000 and RTX 4090 from neighbouring SKUs", () => {
    const pro = amazonParser.parse(
      page(
        "rtxpro6000",
        card({ asin: "B0ADA60000", title: "NVIDIA RTX 6000 Ada 48GB", price: "￥1,200,000" }),
      ),
    );
    const d = amazonParser.parse(
      page(
        "rtx4090",
        card({ asin: "B04090D000", title: "GeForce RTX 4090 D 24GB", price: "￥400,000" }),
      ),
    );
    expect(pro.listings).toEqual([]);
    expect(d.listings).toEqual([]);
  });

  it("returns the empty result for malformed or mismatched pages", () => {
    const valid = card({ asin: "B0VALID001", title: TITLES.a100, price: "￥2,000,000" });
    const cases: ResaleFetchedPage[] = [
      page("a100", undefined),
      page("a100", "   "),
      page("a100", "<html><body>no results</body></html>"),
      page("a100", '<div data-component-type="s-search-result"><h2>'),
      { ...page("a100", valid), sourceId: "mercari" },
      { ...page("a100", valid), fetchedAt: Number.NaN },
      { ...page("a100", valid), html: undefined, markdown: "| A100 | ￥2,000,000 |" },
    ];
    for (const input of cases) {
      expect(amazonParser.parse(input)).toEqual({ sellers: [], listings: [], transactions: [] });
    }
  });
});
