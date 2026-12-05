import type { ResaleCondition, ResaleSkuId, ResaleSourceId } from "@c0mpiled/domain";

export const SKU_NAMES: Readonly<Record<ResaleSkuId, string>> = {
  rtx4090: "RTX 4090",
  rtxpro6000: "RTX PRO 6000",
  a100: "A100",
  h100: "H100",
  h200: "H200",
  b200: "B200",
  b300: "B300",
};

export const SKU_ORDER = Object.keys(SKU_NAMES) as readonly ResaleSkuId[];

export const SOURCE_NAMES: Readonly<Record<ResaleSourceId, string>> = {
  mercari: "Mercari",
  yahoo_auctions: "Yahoo! Auctions",
  amazon: "Amazon",
};

export const CONDITIONS = [
  { id: "new", label: "New" },
  { id: "used", label: "Used" },
] as const satisfies readonly { readonly id: ResaleCondition; readonly label: string }[];

export const RANGES = [
  { id: "1M", days: 30 },
  { id: "3M", days: 90 },
  { id: "ALL", days: null },
] as const;
export type RangeId = (typeof RANGES)[number]["id"];
