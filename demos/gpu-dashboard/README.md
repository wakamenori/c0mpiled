# GPU 中古相場ダッシュボード（デモ）

> **SAMPLE DATA**：出品・成約・価格はすべて生成した架空のデータです。メルカリ・ヤフオク・Amazon の実際の価格ではありません。

仕様は [`docs/product-spec.md`](../../docs/product-spec.md)。コードは AGENTS.md のルールに沿って `apps/web` の Layer C に置いています。

- `apps/web/src/modules/gpu-index/schema.ts`：データモデルの型（sources / skus / listings / price_observations / transactions / index_segments / index_values）
- `apps/web/src/modules/gpu-index/sample-data.ts`：サンプルデータの生成と指数の計算（`index.ts` ではないので FactoryModule としては登録されず、Shadow の基準は変わらない）
- `apps/web/src/modules/listing-risk/score.ts`（＋ `score.test.ts`）：怪しい出品の判定（5つのサインで 0〜100 点、61 点以上は危険として指数から除外）
- `apps/web/src/ui/gpu/market.ts`：上の2つのモジュールをつなぐ（モジュール同士は直接読み込めないため）
- `apps/web/src/ui/App.tsx`、`apps/web/src/ui/gpu/*`：画面

## 起動

```bash
pnpm install
pnpm --filter @c0mpiled/web exec vite --port 5200   # http://localhost:5200/
```

URL で初期表示を指定できる：`?gpu=h100&seg=junk&range=ALL&open=1`
（gpu：b300 / b200 / h200 / h100 / a100 / rtxpro6000 / rtx4090、seg：new / used-complete / used-loose / junk）

## 90秒デモの流れ

1. 開くと「RTX 4090 中古・付属品あり」の今日の相場、24時間・3か月の変化、新品比。
2. 右の一覧で H100 などを押す → 左の相場とグラフが切り替わる。
3. 左上で「ジャンク」に切り替える → 右の一覧も含めて全部ジャンクの相場になる。
4. 下の「出品の比較」を開く → 相場より安い出品が「相場より ¥x 安い」と出る。怪しい出品には「危険 100」などのバッジと理由（相場の45%・登録7日・評価0件・LINEでの連絡に誘導）が出て、指数から外れている。H100 では評価0件で3台出品している出品者が出る。
