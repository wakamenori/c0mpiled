# Demo video (Remotion)

A 70-second English demo: a suspicious Mercari listing arrives, the dashboard checks it and hides it, and a 3× price "sale" is trimmed as an outlier. See [STORYBOARD.md](STORYBOARD.md).

```bash
cd video
npm install
npx playwright install chromium
npm run capture   # runs the real app locally and re-films every shot -> public/, src/captured.json
npm run studio    # preview
npm run render    # -> out/c0mpiled-demo.mp4
```

- `scripts/capture.mjs` is the only capture script. After the UI redesign lands, run it again. If class names changed, edit its `SEL` block.
- `scripts/demo-api.ts` runs `apps/api` (createApp, runResaleIngest, Mercari parser, rules-v1 scorer) on in-memory SQLite and adds `POST /demo/mercari` to ingest one listing page. Nothing is posted to the real Mercari.
- Skills live in `.claude/skills` (Remotion official skills and EveryInc/product-launch-video), pinned in `skills-lock.json`.
- Screenshots, recordings and renders are git-ignored.
- License: Remotion is free for individuals and companies of up to 3 people. Larger companies need a Company License (https://www.remotion.dev/docs/license).
