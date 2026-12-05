# GPU Resale Index — dashboard demo

> **SAMPLE DATA**: all sellers, listings, quantities and prices are fictional and generated deterministically. They are not real market prices.

A market-terminal style dashboard for the **secondary-market (used) price of GPU cards**, in USD per card.
Segment = model × form factor (SXM/PCIe) × memory × condition (Like New / Used / For Parts) × region (Tokyo / US / EU).
Index value = median ask across sellers in that segment.

The code lives in `apps/web` (Layer C), following AGENTS.md:

| Path | What |
|---|---|
| `apps/web/src/modules/gpu-resale-index/market.ts` | Sample data generator + index (median) calculation. Not named `index.ts`, so it is not auto-registered as a `FactoryModule` and the Shadow baseline is unchanged. |
| `apps/web/src/ui/App.tsx` | Dashboard: ticker, hero quote, history chart (1M/3M), seller listings, regional spread |
| `apps/web/src/ui/gpu/*` | SVG price chart, number formatting |
| `apps/web/src/index.css` | Styles |

This folder only holds this note and screenshots.

## Run

```bash
pnpm install
pnpm --filter @c0mpiled/web exec vite --port 5200   # http://localhost:5200/
```

Deep link for demos: `http://localhost:5200/?sku=b200-sxm&cond=Like+New&region=US&range=3M`
(sku: h100-sxm, h100-pcie, h200-sxm, b200-sxm, a100-sxm, a100-pcie, l40s-pcie).

## 90-second demo path

1. Open on H100 SXM 80GB · Used · Tokyo. The ticker shows every model's price and 1-day change.
2. Click B200 in the ticker → chart, listings and regional spread all switch (B200 trending up, H100/A100 trending down).
3. Switch Condition to For Parts → prices collapse to ~40%, sellers' asks spread wider.
4. Click EU / US in the regional spread → Tokyo carries a premium over the US.
5. Toggle 1M / 3M on the chart.
