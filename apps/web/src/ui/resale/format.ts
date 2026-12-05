export function jpy(value: number): string {
  return `¥${Math.round(value).toLocaleString("ja-JP")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-05" -> "Dec 5" */
export function shortDate(date: string): string {
  const [, m, d] = date.split("-");
  return `${MONTHS[Number(m) - 1] ?? m} ${Number(d)}`;
}

/** "2026-12-05" -> "Dec 5, 2026" */
export function longDate(date: string): string {
  return `${shortDate(date)}, ${date.slice(0, 4)}`;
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

export function signedYen(v: number): string {
  return v >= 0 ? `+${jpy(v)}` : `−${jpy(-v)}`;
}
