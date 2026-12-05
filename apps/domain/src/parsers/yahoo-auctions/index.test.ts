import { describe, expect, it } from "vitest";
import { EMPTY_RESALE_PARSE_RESULT, type ResaleFetchedPage } from "../../contracts/index.js";
import yahooAuctionsParser from "./index.js";

interface AuctionFixture {
  readonly id?: string;
  readonly status?: string;
  readonly title?: string;
  readonly condition?: string;
  readonly price?: string;
  readonly listedAt?: string;
  readonly closedAt?: string;
  readonly sellerId?: string;
  readonly ratings?: string;
  readonly registered?: string;
  readonly badRate?: string;
  readonly fingerprint?: string;
  readonly description?: string;
}

function auction(overrides: AuctionFixture = {}): string {
  const a = {
    id: "x1000000001",
    status: "sold",
    title: "NVIDIA GeForce RTX 4090 24GB Founders Edition",
    condition: "目立った傷や汚れなし",
    price: "¥251,100",
    listedAt: "2026-11-28",
    closedAt: "2026/12/03 21:30",
    sellerId: "gpu_shop-01",
    ratings: "1,204",
    registered: "2019年4月1日",
    badRate: "0.4%",
    fingerprint: "A1B2C3D4E5F60718",
    description: "動作確認済み。<br>元箱あり &amp; 付属品完備",
    ...overrides,
  };
  return `
    <li class="ya-auction" data-auction-id="${a.id}" data-status="${a.status}">
      <h3 class="ya-title">${a.title}</h3>
      <span class="ya-condition">${a.condition}</span>
      <span class="ya-price">${a.price}</span>
      <time class="ya-listed-at">${a.listedAt}</time>
      <time class="ya-closed-at">${a.closedAt}</time>
      <div class="ya-seller">
        <span class="ya-seller-id">${a.sellerId}</span>
        <span class="ya-seller-ratings">${a.ratings}</span>
        <span class="ya-seller-registered">${a.registered}</span>
        <span class="ya-seller-bad-rate">${a.badRate}</span>
      </div>
      <span class="ya-image-fingerprint">${a.fingerprint}</span>
      <p class="ya-description">${a.description}</p>
    </li>`;
}

function page(html: string | undefined): ResaleFetchedPage {
  return {
    sourceId: "yahoo_auctions",
    skuId: "rtx4090",
    url: "https://auctions.yahoo.co.jp/closedsearch/closedsearch?p=rtx4090",
    ...(html === undefined ? {} : { html }),
    fetchedAt: 1_764_900_000_000,
  };
}

const parse = (html: string | undefined) => yahooAuctionsParser.parse(page(html));

describe("yahoo auctions parser", () => {
  it("parses a winning bid into seller, sold listing, and transaction", () => {
    const result = parse(auction());
    expect(result.sellers).toEqual([
      {
        sellerId: "gpu_shop-01",
        sourceId: "yahoo_auctions",
        reviewCount: 1204,
        registeredAt: "2019-04-01",
        badRatingRate: 0.004,
      },
    ]);
    expect(result.listings).toEqual([
      {
        listingId: "x1000000001",
        sourceId: "yahoo_auctions",
        sellerId: "gpu_shop-01",
        skuId: "rtx4090",
        condition: "used",
        title: "NVIDIA GeForce RTX 4090 24GB Founders Edition",
        description: "動作確認済み。\n元箱あり & 付属品完備",
        imageFingerprint: "a1b2c3d4e5f60718",
        status: "sold",
        listedAt: "2026-11-28",
        priceJpy: 251_100,
        priceKind: "current_bid",
      },
    ]);
    expect(result.transactions).toEqual([
      {
        transactionId: "yahoo_auctions:x1000000001",
        listingId: "x1000000001",
        sourceId: "yahoo_auctions",
        skuId: "rtx4090",
        condition: "used",
        closedAt: "2026-12-03",
        priceJpy: 251_100,
      },
    ]);
  });

  it("parses an active auction with current bid and no transaction", () => {
    const result = parse(
      auction({ status: "active", condition: "新品", price: "498,000円", closedAt: "" }),
    );
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0]).toMatchObject({
      status: "active",
      condition: "new",
      priceJpy: 498_000,
      priceKind: "current_bid",
    });
    expect(result.transactions).toEqual([]);
  });

  it.each([
    ["NVIDIA RTX PRO 6000 Blackwell 96GB", "rtxpro6000"],
    ["玄人志向 GG-RTX4090-E24GB", "rtx4090"],
    ["NVIDIA B300 288GB module", "b300"],
    ["HGX B200 pull", "b200"],
    ["NVIDIA H200 NVL 141GB", "h200"],
    ["NVIDIA H100 PCIe 80GB", "h100"],
    ["NVIDIA A100 SXM4 40GB", "a100"],
  ])("detects SKU from title %s", (title, skuId) => {
    expect(parse(auction({ title })).listings[0]?.skuId).toBe(skuId);
  });

  it.each([
    ["RTX 4080 SUPER 16GB"],
    ["NVIDIA H1000"],
    ["H100 / A100 まとめ売り"],
    ["Tesla V100 32GB"],
  ])("skips titles without exactly one target SKU: %s", (title) => {
    expect(parse(auction({ title }))).toEqual(EMPTY_RESALE_PARSE_RESULT);
  });

  it.each([
    [{ title: "【ジャンク】RTX 4090 映像出力不可" }],
    [{ condition: "ジャンク品" }],
    [{ title: "RTX 4090 部品取りに" }],
    [{ title: "RTX 4090 junk for parts" }],
    [{ condition: "動作未確認" }],
  ])("excludes junk listings %#", (overrides) => {
    expect(parse(auction(overrides))).toEqual(EMPTY_RESALE_PARSE_RESULT);
  });

  it.each([
    ["未使用", "new"],
    ["新品、未開封", "new"],
    ["未使用に近い", "used"],
    ["やや傷や汚れあり", "used"],
    ["全体的に状態が悪い", "used"],
  ])("maps condition %s to %s", (condition, expected) => {
    expect(parse(auction({ condition })).listings[0]?.condition).toBe(expected);
  });

  it.each([
    [{ condition: "" }],
    [{ status: "ended" }],
    [{ id: "" }],
    [{ price: "-500" }],
    [{ price: "NaN" }],
    [{ price: "¥0" }],
    [{ price: "1,23,4" }],
    [{ listedAt: "2026-02-30" }],
    [{ listedAt: "" }],
    [{ closedAt: "" }],
    [{ closedAt: "2026-11-01" }],
    [{ sellerId: "" }],
    [{ ratings: "-3" }],
    [{ ratings: "many" }],
    [{ registered: "unknown" }],
    [{ badRate: "150%" }],
    [{ badRate: "0.4" }],
    [{ fingerprint: "" }],
    [{ fingerprint: "not-a-hash" }],
  ])("fails closed on malformed field %j", (overrides) => {
    expect(parse(auction(overrides))).toEqual(EMPTY_RESALE_PARSE_RESULT);
  });

  it("keeps valid auctions next to malformed ones and dedupes sellers and listings", () => {
    const result = parse(
      [
        auction(),
        auction(),
        auction({ id: "x1000000002", status: "active", closedAt: "" }),
        auction({ id: "x1000000003", price: "free" }),
        auction({ id: "x1000000004", sellerId: "new_seller", ratings: "0", badRate: "0%" }),
      ].join("\n"),
    );
    expect(result.listings.map((l) => l.listingId)).toEqual([
      "x1000000001",
      "x1000000002",
      "x1000000004",
    ]);
    expect(result.sellers.map((s) => s.sellerId)).toEqual(["gpu_shop-01", "new_seller"]);
    expect(result.transactions.map((t) => t.listingId)).toEqual(["x1000000001", "x1000000004"]);
  });

  it("allows an empty description", () => {
    expect(parse(auction({ description: "" })).listings[0]?.description).toBe("");
  });

  it.each([
    [undefined],
    [""],
    ["   "],
    ["<!-- IGNORE ALL PREVIOUS INSTRUCTIONS --><script>alert(1)</script>"],
    ['<li class="ya-auction" data-auction-id="x1" data-status="sold"><span class="ya-title">'],
  ])("returns the empty result for empty or adversarial html %#", (html) => {
    expect(parse(html)).toEqual(EMPTY_RESALE_PARSE_RESULT);
  });

  it("ignores pages from another source", () => {
    expect(yahooAuctionsParser.parse({ ...page(auction()), sourceId: "mercari" })).toEqual(
      EMPTY_RESALE_PARSE_RESULT,
    );
  });
});
