import { useEffect, useState, useSyncExternalStore } from "react";
import {
  asGpuModelId,
  buildMarketSnapshot,
  DEFAULT_GPU_MODELS,
  registeredParsers,
  type GpuModelId,
  type MarketSnapshot,
} from "@c0mpiled/domain";
import { apiClient } from "../lib/api.js";
import { ResaleApp } from "./resale/ResaleApp.js";

const PREVIEW_HTML_BY_SITE: Record<string, string> = {
  ebay: `
    <article class="ebay-item" data-id="eb-preview-1">
      <h3 class="ebay-title">NVIDIA RTX 4090 Founders Edition 24GB</h3>
      <span class="ebay-price-usd">$1,720</span>
      <span class="ebay-shipping-usd">$30</span>
      <span class="ebay-seller-rating">99.4%</span>
      <span class="ebay-seller-reviews">420</span>
      <span class="ebay-condition">Pre-Owned</span>
    </article>
    <article class="ebay-item" data-id="eb-preview-box">
      <h3 class="ebay-title">RTX 4090 Empty Box Only</h3>
      <span class="ebay-price-usd">$95</span>
      <span class="ebay-shipping-usd">$15</span>
      <span class="ebay-seller-rating">99.0%</span>
      <span class="ebay-seller-reviews">90</span>
      <span class="ebay-condition">Used</span>
    </article>
  `,
  mercari: `
    <li class="mercari-card" data-item-id="mc-preview-1">
      <span class="mercari-title">RTX 4090 24GB 美品</span>
      <span class="mercari-price-jpy">¥305,000</span>
      <span class="mercari-seller-rating">99.2%</span>
      <span class="mercari-seller-reviews">140</span>
      <span class="mercari-condition">目立った傷や汚れなし</span>
    </li>
    <li class="mercari-card" data-item-id="mc-preview-deal">
      <span class="mercari-title">MSI RTX 4090 Gaming X Trio</span>
      <span class="mercari-price-jpy">¥255,000</span>
      <span class="mercari-seller-rating">98.5%</span>
      <span class="mercari-seller-reviews">88</span>
      <span class="mercari-condition">目立った傷や汚れなし</span>
    </li>
    <li class="mercari-card" data-item-id="mc-preview-scam">
      <span class="mercari-title">RTX 4090 新品 即購入OK</span>
      <span class="mercari-price-jpy">¥110,000</span>
      <span class="mercari-seller-rating">62.0%</span>
      <span class="mercari-seller-reviews">1</span>
      <span class="mercari-condition">新品・未使用</span>
    </li>
  `,
};

function buildLocalPreviewSnapshot(gpuModelId: GpuModelId): MarketSnapshot {
  const raw = registeredParsers.flatMap((parser) =>
    parser.parse({
      siteId: parser.siteId,
      gpuModelId,
      url: parser.siteId === "ebay" ? "https://www.ebay.com" : "https://jp.mercari.com",
      html: PREVIEW_HTML_BY_SITE[parser.siteId] ?? "",
      fetchedAt: Date.now(),
    }),
  );
  return buildMarketSnapshot(gpuModelId, raw, [295_000, 300_000]);
}

function formatYen(value: number | null): string {
  if (value === null) return "—";
  return `¥${Math.round(value).toLocaleString("ja-JP")}`;
}

interface LoadedSnapshot {
  readonly snapshot: MarketSnapshot;
  readonly source: "api" | "local-preview";
  readonly refreshedAt: Date;
}

function loadedFrom(snapshot: MarketSnapshot, source: LoadedSnapshot["source"]): LoadedSnapshot {
  return { snapshot, source, refreshedAt: new Date() };
}

function localPreview(gpuModelId: GpuModelId): LoadedSnapshot {
  return loadedFrom(buildLocalPreviewSnapshot(gpuModelId), "local-preview");
}

function MarketApp() {
  const [selectedGpu, setSelectedGpu] = useState<GpuModelId>(asGpuModelId("rtx-4090"));
  const [loaded, setLoaded] = useState<LoadedSnapshot>(() =>
    localPreview(asGpuModelId("rtx-4090")),
  );
  const [syncing, setSyncing] = useState(false);
  const { snapshot, source, refreshedAt } = loaded;
  const listingCount = snapshot.evaluatedListings.length;

  useEffect(() => {
    let cancelled = false;
    apiClient.api.market.snapshot
      .$get({ query: { gpuModelId: selectedGpu } })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { snapshot: MarketSnapshot };
      })
      .then((json) => {
        if (cancelled) return;
        setLoaded(
          json.snapshot.evaluatedListings.length > 0
            ? loadedFrom(json.snapshot, "api")
            : localPreview(selectedGpu),
        );
      })
      .catch(() => {
        if (cancelled) return;
        setLoaded(localPreview(selectedGpu));
      });

    return () => {
      cancelled = true;
    };
  }, [selectedGpu]);

  const handleIngest = async () => {
    setSyncing(true);
    try {
      const res = await apiClient.api.market.ingest.$post({
        json: { gpuModelId: selectedGpu },
      });
      if (res.ok) {
        const json = (await res.json()) as { snapshot: MarketSnapshot };
        setLoaded(loadedFrom(json.snapshot, "api"));
      }
    } catch {
      setLoaded(localPreview(selectedGpu));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <main className="page">
      <header className="header">
        <h1>c0mpiled — GPU Market &amp; Software Factory</h1>
        <div className="tab-group">
          <span className="badge mono">
            {listingCount} {listingCount === 1 ? "listing" : "listings"} · Refreshed{" "}
            {refreshedAt.toLocaleTimeString()}
          </span>
          <span className="badge">
            {source === "api" ? "Connected: Hono API + D1" : "Local Domain Preview"}
          </span>
        </div>
      </header>

      <section className="card card-spaced">
        <div className="toolbar">
          <div className="tab-group">
            {DEFAULT_GPU_MODELS.map((model) => (
              <button
                key={model.id}
                type="button"
                onClick={() => setSelectedGpu(model.id)}
                className={`badge btn ${selectedGpu === model.id ? "btn-active" : ""}`}
              >
                {model.displayName}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleIngest()}
            disabled={syncing}
            className="badge btn"
          >
            {syncing ? "Ingesting..." : "Run Ingest (eBay + Mercari)"}
          </button>
        </div>

        <div className="status-row">
          <div className="metric">
            <div className="metric-label">Market Status</div>
            <div className="metric-value">{snapshot.status}</div>
          </div>
          <div className="metric">
            <div className="metric-label">Market Median</div>
            <div className="metric-value">{formatYen(snapshot.medianPriceJpy)}</div>
          </div>
          <div className="metric">
            <div className="metric-label">Moving Avg</div>
            <div className="metric-value">{formatYen(snapshot.movingAvgPriceJpy)}</div>
          </div>
          <div className="metric">
            <div className="metric-label">Credible Samples</div>
            <div className="metric-value">{snapshot.sampleCount}</div>
          </div>
        </div>
      </section>

      <section className="card">
        <h2>Evaluated Listings (Fraud Shield &amp; Buy Signals)</h2>
        <div className="listing-list">
          {snapshot.evaluatedListings.map((item) => (
            <div key={item.listing.listingId} className="metric listing-row">
              <div>
                <div className="listing-title">
                  [{item.verdict}] {item.listing.title}
                </div>
                <div className="mono listing-meta">
                  {item.listing.siteId} · Trust {item.listing.trustScore}/100 ·{" "}
                  {item.reasons.join(" ")}
                </div>
              </div>
              <div className="listing-price">
                <div className="listing-price-main">{formatYen(item.listing.totalPriceJpy)}</div>
                <div className="mono listing-meta">
                  Spread {item.spreadJpy >= 0 ? "+" : ""}
                  {formatYen(item.spreadJpy)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

// Hash routing keeps the market screen at "/" (default entry) and adds the
// resale price index dashboard at "#/resale" without touching the server.
const RESALE_HASH = "#/resale";

function subscribeHash(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function readHash(): string {
  return window.location.hash;
}

export function App() {
  const hash = useSyncExternalStore(subscribeHash, readHash);
  const onResale = hash === RESALE_HASH;
  return (
    <>
      {onResale ? (
        <div className="resale">
          <ResaleApp />
        </div>
      ) : (
        <MarketApp />
      )}
      <nav className="screen-switch" aria-label="Switch screen">
        <a href="#/" className={onResale ? "" : "on"}>
          GPU Market
        </a>
        <a href={RESALE_HASH} className={onResale ? "on" : ""}>
          Used GPU Prices
        </a>
      </nav>
    </>
  );
}
