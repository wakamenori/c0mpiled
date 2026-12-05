# RTX 4090 Resale Index (Japan) — dashboard demo

> **SAMPLE DATA**: every listing, deal and price is fictional and generated deterministically. It is not data from Mercari, Yahoo! Auctions or Amazon.

A market-terminal style dashboard for the resale price of one card, **GeForce RTX 4090**, in Japan, in JPY.

- Sources (fixed): Mercari (sold price), Yahoo! Auctions (winning bid), Amazon (new / used list price).
- Segment = condition (New / Used / Junk) × box & accessories (Any / Box + accessories / No box or missing parts).
- Index = median of closed deals (Mercari sold + Yahoo! Auctions winning bids) over the trailing 7 days, with `sample_count`. Amazon has no closed deals; its lowest new list price is shown as the new-price reference.

## Data model (`apps/web/src/modules/rtx4090-index/schema.ts`)

| Table | Contents |
|---|---|
| `sources` | master, 3 fixed rows |
| `skus` | master, 1 row (RTX 4090) |
| `listings` | item pages per source (active / sold) |
| `price_observations` | asks, current bids, Amazon list prices over time |
| `transactions` | closed deals: Mercari sold, Yahoo! Auctions winning bids |
| `index_segments` | sku × condition × packaging (JP, JPY) — 9 rows |
| `index_values` | daily value per segment with `sample_count` |

Row counts are printed in the page footer.

## Code

Placed in `apps/web` Layer C, following AGENTS.md:

- `apps/web/src/modules/rtx4090-index/schema.ts`, `sample-data.ts` — types, sample-data generator, queries. No `index.ts`, so it is not auto-registered as a `FactoryModule` and the Shadow baseline is unchanged.
- `apps/web/src/ui/App.tsx`, `apps/web/src/ui/gpu/*` — dashboard, SVG chart, formatting.

## Run

```bash
pnpm install
pnpm --filter @c0mpiled/web exec vite --port 5200   # http://localhost:5200/
```

Deep link: `?cond=new|used|junk&pack=any|complete|loose&range=1M|3M&book=active|sold`.

## 90-second demo path

1. Opens on Used · Any. Ticker shows every condition × box segment, plus the Amazon new reference.
2. Click **New · Boxed** → chart, listings, and by-source panel all switch; compare with Amazon's list price (dashed line).
3. Click **Junk · Loose** → the price collapses, deals scatter widely, Amazon shows no data.
4. Toggle **Box + accessories / No box** to show the box premium; toggle 1M/3M and Active asks / Recent deals.
