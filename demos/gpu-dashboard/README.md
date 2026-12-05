# GPU 中古相場ダッシュボード（デモ）

> **SAMPLE DATA**：出品・成約・価格はすべて生成した架空のデータです。メルカリ・ヤフオク・Amazon の実際の価格ではありません。

仕様は [`docs/product-spec.md`](../../docs/product-spec.md)。コードは AGENTS.md のルールに沿って `apps/web` の Layer C に置いています。

コードは main の構成（`apps/web/src/ui/**` が Layer C）に合わせて `apps/web/src/ui/resale/` にまとめています。相方の GPU Market 画面は `/` のまま、この画面は `#/resale` で開きます（右下の切り替えボタンで行き来できる）。

- `schema.ts`：データモデルの型（sources / skus / sellers / listings / price_observations / transactions / index_segments / index_values / listing_risk_scores）
- `sample-data.ts`：サンプルデータの生成と指数の計算
- `risk-score.ts`（＋ `risk-score.test.ts`）：怪しい出品の判定（5つのサインで 0〜100 点、61 点以上は危険として指数から除外）
- `market.ts`：判定関数をサンプルデータに渡してつなぐ
- `ResaleApp.tsx`、`PriceChart.tsx`、`format.ts`：画面

## 起動

```bash
pnpm install
pnpm --filter @c0mpiled/web exec vite --port 5200   # http://localhost:5200/#/resale
```

URL で初期表示を指定できる：`http://localhost:5200/?gpu=h100&seg=used&range=ALL&check=240000#/resale`
（gpu：b300 / b200 / h200 / h100 / a100 / rtxpro6000 / rtx4090、seg：new / used）

## 90秒デモの流れ

1. 開くと `RTX 4090 · Used` の今日の相場、前日比・3か月比、Amazon新品比が表示される。
2. 上部のチップで `H100` などに切り替える → 相場・価格帯バー・グラフ・一覧が切り替わる。
3. 状態を `New` / `Used` で切り替える → 選択中の GPU の New / Used 相場に切り替わる。
4. 下の最近の成約・出品中一覧を見る → `OK` かつ相場より安い出品だけが強調される。怪しい出品には `High risk 100` などのバッジと1行理由が出て、指数から除外されている（H100 では評価0件で3台出品している出品者が出る）。
