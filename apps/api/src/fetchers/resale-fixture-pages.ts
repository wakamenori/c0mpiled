import type { IsoDate, ResaleFetchedPage } from "@c0mpiled/domain";

const DAY_MS = 86_400_000;
/** 12:00 JST, so the Amazon parser dates its listings on `asOf`. */
const FETCH_HOUR_UTC = 3;

function daysBefore(asOf: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${asOf}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
}

function slashed(date: IsoDate): string {
  return date.replaceAll("-", "/");
}

function mercariItem(item: {
  readonly id: string;
  readonly status: "sold" | "on_sale";
  readonly title: string;
  readonly priceJpy: string;
  readonly listedAt: IsoDate;
  readonly soldAt?: IsoDate;
  readonly fingerprint: string;
  readonly description: string;
  readonly seller: string;
  readonly reviews: string;
  readonly registered: string;
  readonly badRate: string;
}): string {
  return `
      <li class="mercari-item" data-item-id="${item.id}" data-status="${item.status}">
        <span class="mercari-title">${item.title}</span>
        <span class="mercari-price">¥${item.priceJpy}</span>
        <span class="mercari-condition">目立った傷や汚れなし</span>
        <span class="mercari-listed-at">${item.listedAt}</span>
        ${item.soldAt ? `<span class="mercari-sold-at">${item.soldAt}</span>` : ""}
        <span class="mercari-image-fingerprint">${item.fingerprint}</span>
        <div class="mercari-description">${item.description}</div>
        <div class="mercari-seller" data-seller-id="${item.seller}">
          <span class="mercari-seller-reviews">${item.reviews}</span>
          <span class="mercari-seller-registered">${item.registered}</span>
          <span class="mercari-seller-bad-rate">${item.badRate}</span>
        </div>
      </li>`;
}

function yahooAuction(item: {
  readonly id: string;
  readonly status: "sold" | "active";
  readonly title: string;
  readonly priceJpy: string;
  readonly listedAt: IsoDate;
  readonly closedAt?: string;
  readonly seller: string;
  readonly ratings: string;
  readonly registered: string;
  readonly badRate: string;
  readonly fingerprint: string;
  readonly description: string;
}): string {
  return `
      <li class="ya-auction" data-auction-id="${item.id}" data-status="${item.status}">
        <h3 class="ya-title">${item.title}</h3>
        <span class="ya-condition">目立った傷や汚れなし</span>
        <span class="ya-price">¥${item.priceJpy}</span>
        <time class="ya-listed-at">${item.listedAt}</time>
        ${item.closedAt ? `<time class="ya-closed-at">${item.closedAt}</time>` : ""}
        <div class="ya-seller">
          <span class="ya-seller-id">${item.seller}</span>
          <span class="ya-seller-ratings">${item.ratings}</span>
          <span class="ya-seller-registered">${item.registered}</span>
          <span class="ya-seller-bad-rate">${item.badRate}</span>
        </div>
        <span class="ya-image-fingerprint">${item.fingerprint}</span>
        <p class="ya-description">${item.description}</p>
      </li>`;
}

function amazonCard(asin: string, title: string, priceJpy: string): string {
  return `<div data-asin="${asin}" data-index="1" data-component-type="s-search-result" class="s-result-item">
      <img class="s-image" src="https://m.media-amazon.com/images/I/${asin}.jpg" alt="">
      <h2 class="a-size-mini"><a href="/dp/${asin}"><span class="a-text-normal">${title}</span></a></h2>
      <span class="a-price" data-a-size="xl"><span class="a-offscreen">￥${priceJpy}</span></span>
    </div>`;
}

/**
 * Saved Mercari / Yahoo! Auctions / Amazon search-result snippets, dated
 * relative to `asOf`, that every ingest runs through the registered resale parsers.
 */
export function resaleFixturePages(asOf: IsoDate): readonly ResaleFetchedPage[] {
  const fetchedAt = Date.parse(`${asOf}T00:00:00Z`) + FETCH_HOUR_UTC * 3_600_000;
  const day = (n: number) => daysBefore(asOf, n);

  return [
    {
      sourceId: "mercari",
      skuId: "h100",
      url: "https://jp.mercari.com/search?keyword=H100",
      fetchedAt,
      html: mercariItem({
        id: "m900",
        status: "sold",
        title: "NVIDIA H100 80GB PCIe 中古",
        priceJpy: "4,250,000",
        listedAt: day(5),
        soldAt: day(1),
        fingerprint: "ABCDEF0123456789",
        description: "研究室で使用。動作確認済み。",
        seller: "lab01",
        reviews: "320",
        registered: "2020/02/01",
        badRate: "0.5%",
      }),
    },
    {
      sourceId: "mercari",
      skuId: "rtx4090",
      url: "https://jp.mercari.com/search?keyword=RTX4090",
      fetchedAt,
      html: [
        mercariItem({
          id: "m910",
          status: "sold",
          title: "MSI GeForce RTX 4090 24GB SUPRIM X",
          priceJpy: "276,000",
          listedAt: day(4),
          soldAt: day(2),
          fingerprint: "1A2B3C4D5E6F7081",
          description: "ゲーム用に半年使用。元箱あり。",
          seller: "gamer88",
          reviews: "154",
          registered: "2021/07/15",
          badRate: "0.0%",
        }),
        mercariItem({
          id: "m911",
          status: "on_sale",
          title: "ASUS TUF RTX 4090 24GB",
          priceJpy: "281,000",
          listedAt: day(1),
          fingerprint: "9F8E7D6C5B4A3921",
          description: "動作確認済み。付属品すべてあり。",
          seller: "pcshop_k",
          reviews: "612",
          registered: "2019/11/03",
          badRate: "0.3%",
        }),
      ].join(""),
    },
    {
      sourceId: "yahoo_auctions",
      skuId: "h100",
      url: "https://auctions.yahoo.co.jp/closedsearch/closedsearch?p=H100",
      fetchedAt,
      html: yahooAuction({
        id: "y900",
        status: "sold",
        title: "NVIDIA H100 80GB PCIe",
        priceJpy: "4,180,000",
        listedAt: day(7),
        closedAt: `${slashed(day(2))} 21:30`,
        seller: "dc_outlet",
        ratings: "1,204",
        registered: "2019年4月1日",
        badRate: "0.4%",
        fingerprint: "0123456789ABCDEF",
        description: "データセンター撤去品。元箱なし。",
      }),
    },
    {
      sourceId: "yahoo_auctions",
      skuId: "rtx4090",
      url: "https://auctions.yahoo.co.jp/closedsearch/closedsearch?p=RTX4090",
      fetchedAt,
      html: [
        yahooAuction({
          id: "y910",
          status: "sold",
          title: "玄人志向 GeForce RTX 4090 24GB",
          priceJpy: "272,500",
          listedAt: day(6),
          closedAt: `${slashed(day(1))} 22:10`,
          seller: "akiba_parts",
          ratings: "2,310",
          registered: "2016年9月12日",
          badRate: "0.2%",
          fingerprint: "AB12CD34EF56A789",
          description: "マイニング未使用。ベンチマーク確認済み。",
        }),
        yahooAuction({
          id: "y911",
          status: "active",
          title: "GIGABYTE RTX 4090 GAMING OC 24GB",
          priceJpy: "268,000",
          listedAt: day(2),
          seller: "tokyo_gpu",
          ratings: "487",
          registered: "2020年1月20日",
          badRate: "0.6%",
          fingerprint: "FEDCBA9876543210",
          description: "現在入札受付中。ノークレームでお願いします。",
        }),
      ].join(""),
    },
    {
      sourceId: "amazon",
      skuId: "h100",
      url: "https://www.amazon.co.jp/s?k=h100",
      fetchedAt,
      html: amazonCard("B0H100TEST", "NVIDIA H100 PCIe 80GB サーバー用 GPU", "5,280,000"),
    },
    {
      sourceId: "amazon",
      skuId: "rtx4090",
      url: "https://www.amazon.co.jp/s?k=rtx4090",
      fetchedAt,
      html: amazonCard(
        "B0RTX4090A",
        "NVIDIA GeForce RTX 4090 24GB Founders Edition 国内正規品",
        "339,800",
      ),
    },
  ];
}
