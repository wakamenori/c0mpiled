# c0mpiled demo video: storyboard

70 s · 1920×1080 · 30 fps · English · white background, black text, one blue accent (the app's) and red for risk.
It follows the 90 s pitch flow from the `taimen` workspace (problem → reference price → data integrity → close). The data-integrity beat is the centre of this cut. The Software Factory beat is left out because it needs a separate demo app.

Every screen comes from `npm run capture`, which runs the real app locally. The "Mercari post" is a listing in the real Mercari markup, ingested through the real `mercari-resale` parser and the `rules-v1` risk scorer. The demo does not post anything to the real Mercari site, and the video labels the listing as a demo listing.

| # | Time | Screen | On-screen text |
|---|------|--------|----------------|
| 1 | 0:00–0:07 | White title cards, one line at a time | "AI companies hold billions of dollars in GPUs." / "Every new generation pushes their price down." / "Oil has a reference price to hedge against. GPUs don't." |
| 2 | 0:07–0:16 | `before.png`: the dashboard. The camera eases from the full page onto the "Used RTX 4090 sells for ¥292,850" card. | "GPU Price Finder: one typical price per GPU, from real sold listings." → "A price is only as good as the data behind it." |
| 3 | 0:16–0:27 | A card built from the listing payload (title, price, seller, photo id, description with its English translation). Tag: "Demo listing · Mercari markup". | "A new RTX 4090 listing just went up on Mercari." |
| 4 | 0:27–0:41 | Four checks appear one by one beside the card. Each value comes from the API response. The score counts up to 100, then the "High risk" stamp lands. | Price: "40% of market" (¥118,000 vs typical ¥292,850) · Seller: "account 2 days old · 0 reviews" · Photo: "reused photo, same image as another seller's listing" · Description: "asks to contact via LINE" → "Risk score 100 · High risk" |
| 5 | 0:41–0:52 | `decision.webm`, a real screen recording: the feed scrolls to "⚠ 3 risky listings hidden" (it was 2 before the post), clicks "Show anyway", and the flagged ¥118,000 row appears with "High risk 100". | "Verdict: hidden from buyers. Never counted in the price." |
| 6 | 0:52–1:01 | Typical-price card before and after a ¥880,000 "sale" (about 3× the market) is ingested. | "Too high is caught too: a ¥880,000 'sale' is trimmed as an outlier." / "Typical price: ¥292,850 → ¥292,850" |
| 7 | 1:01–1:10 | White end card with the app name | "A GPU price you can trust." / "Next: GPU futures and hedging." / "GPU Price Finder · c0mpiled" |

Notes

- All numbers in scenes 2–6 are read from `src/captured.json`, so they stay correct after a re-capture.
- Swapping the UI: re-run `npm run capture` after the redesign lands. If class names change, update the `SEL` block at the top of `scripts/capture.mjs`. The scenes zoom to element boxes that are captured, not hard-coded.
