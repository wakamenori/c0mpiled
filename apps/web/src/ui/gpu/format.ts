export function jpy(value: number): string {
  return `¥${Math.round(value).toLocaleString("ja-JP")}`;
}

export function pct(value: number, digits = 1): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "±";
  return `${sign}${Math.abs(value).toFixed(digits)}%`;
}

export function trendClass(value: number): string {
  if (value > 0.005) return "up";
  if (value < -0.005) return "down";
  return "flat";
}

export function arrow(value: number): string {
  if (value > 0.005) return "▲";
  if (value < -0.005) return "▼";
  return "■";
}
