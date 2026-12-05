import type { FetchedPage, GpuModelId, PageFetcher, SiteId } from "@c0mpiled/domain";

const EBAY_FIXTURES: Record<string, string> = {
  "rtx-4090": `
    <section>
      <article class="ebay-item" data-id="eb-4090-1">
        <h3 class="ebay-title">NVIDIA RTX 4090 Founders Edition 24GB Used</h3>
        <span class="ebay-price-usd">$1,720</span>
        <span class="ebay-shipping-usd">$30</span>
        <span class="ebay-seller-rating">99.4%</span>
        <span class="ebay-seller-reviews">420</span>
        <span class="ebay-condition">Pre-Owned</span>
      </article>
      <article class="ebay-item" data-id="eb-4090-2">
        <h3 class="ebay-title">ASUS ROG Strix RTX 4090 24GB</h3>
        <span class="ebay-price-usd">$1,980</span>
        <span class="ebay-shipping-usd">$40</span>
        <span class="ebay-seller-rating">98.8%</span>
        <span class="ebay-seller-reviews">185</span>
        <span class="ebay-condition">Used</span>
      </article>
      <article class="ebay-item" data-id="eb-4090-box">
        <h3 class="ebay-title">RTX 4090 Empty Box Only Collector</h3>
        <span class="ebay-price-usd">$95</span>
        <span class="ebay-shipping-usd">$15</span>
        <span class="ebay-seller-rating">99.0%</span>
        <span class="ebay-seller-reviews">90</span>
        <span class="ebay-condition">Used</span>
      </article>
    </section>
  `,
  "rtx-5090": `
    <section>
      <article class="ebay-item" data-id="eb-5090-1">
        <h3 class="ebay-title">MSI GeForce RTX 5090 32GB Ventus</h3>
        <span class="ebay-price-usd">$2,680</span>
        <span class="ebay-shipping-usd">$50</span>
        <span class="ebay-seller-rating">99.1%</span>
        <span class="ebay-seller-reviews">310</span>
        <span class="ebay-condition">Brand New</span>
      </article>
    </section>
  `,
};

const MERCARI_FIXTURES: Record<string, string> = {
  "rtx-4090": `
    <ul>
      <li class="mercari-card" data-item-id="mc-4090-1">
        <span class="mercari-title">RTX 4090 24GB 動作確認済み 美品</span>
        <span class="mercari-price-jpy">¥305,000</span>
        <span class="mercari-seller-rating">99.2%</span>
        <span class="mercari-seller-reviews">140</span>
        <span class="mercari-condition">目立った傷や汚れなし</span>
      </li>
      <li class="mercari-card" data-item-id="mc-4090-deal">
        <span class="mercari-title">MSI RTX 4090 Gaming X Trio 24GB</span>
        <span class="mercari-price-jpy">¥255,000</span>
        <span class="mercari-seller-rating">98.5%</span>
        <span class="mercari-seller-reviews">88</span>
        <span class="mercari-condition">目立った傷や汚れなし</span>
      </li>
      <li class="mercari-card" data-item-id="mc-4090-scam">
        <span class="mercari-title">RTX 4090 新品 即購入OK</span>
        <span class="mercari-price-jpy">¥110,000</span>
        <span class="mercari-seller-rating">62.0%</span>
        <span class="mercari-seller-reviews">1</span>
        <span class="mercari-condition">新品・未使用</span>
      </li>
    </ul>
  `,
  "rtx-5090": `
    <ul>
      <li class="mercari-card" data-item-id="mc-5090-1">
        <span class="mercari-title">RTX 5090 32GB 中古美品</span>
        <span class="mercari-price-jpy">¥468,000</span>
        <span class="mercari-seller-rating">99.5%</span>
        <span class="mercari-seller-reviews">210</span>
        <span class="mercari-condition">目立った傷や汚れなし</span>
      </li>
      <li class="mercari-card" data-item-id="mc-5090-deal">
        <span class="mercari-title">ASUS RTX 5090 TUF Gaming 32GB</span>
        <span class="mercari-price-jpy">¥405,000</span>
        <span class="mercari-seller-rating">99.0%</span>
        <span class="mercari-seller-reviews">64</span>
        <span class="mercari-condition">目立った傷や汚れなし</span>
      </li>
    </ul>
  `,
};

/**
 * Deterministic Fixture PageFetcher.
 * Swap this 1 file with a Firecrawl local / HTTP fetcher once live scraping is wired.
 */
export function createFixturePageFetcher(now = () => Date.now()): PageFetcher {
  return {
    name: "fixture-fetcher",
    async fetch(siteId: SiteId, gpuModelId: GpuModelId): Promise<FetchedPage> {
      const html =
        siteId === "ebay"
          ? (EBAY_FIXTURES[gpuModelId] ?? "")
          : siteId === "mercari"
            ? (MERCARI_FIXTURES[gpuModelId] ?? "")
            : "";

      return {
        siteId,
        gpuModelId,
        url: siteId === "ebay" ? "https://www.ebay.com" : `https://jp.mercari.com`,
        html,
        fetchedAt: now(),
      };
    },
  };
}
