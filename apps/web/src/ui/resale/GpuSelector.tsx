import type { ResaleSkuId } from "@c0mpiled/domain";
import { longDate } from "./format.js";
import { SEGMENTS, SKU_NAMES } from "./useResaleData.js";

const CHIPS: readonly ResaleSkuId[] = [
  "rtx4090",
  "b300",
  "b200",
  "h200",
  "h100",
  "a100",
  "rtxpro6000",
];

const BADGE = {
  padding: "2px 8px",
  marginRight: 8,
  borderRadius: 4,
  background: "var(--text)",
  color: "var(--bg)",
  fontWeight: 700,
  letterSpacing: "0.06em",
} as const;

interface Props {
  readonly skuId: ResaleSkuId;
  readonly segId: string;
  readonly asOfDate: string | null;
  readonly onSku: (id: string) => void;
  readonly onSeg: (id: string) => void;
}

export function GpuSelector({ skuId, segId, asOfDate, onSku, onSeg }: Props) {
  return (
    <>
      <header className="top">
        <span className="brand">Used GPU Prices</span>
        <span className="sample" role="note">
          <strong style={BADGE}>SAMPLE DATA</strong>
          All listings, sales and prices are fictional
          {asOfDate === null ? "" : ` · As of ${longDate(asOfDate)}`}
        </span>
      </header>

      <nav className="chips" aria-label="GPU model">
        {CHIPS.map((id) => (
          <button
            key={id}
            type="button"
            className={id === skuId ? "chip on" : "chip"}
            aria-pressed={id === skuId}
            onClick={() => onSku(id)}
          >
            {SKU_NAMES[id]}
          </button>
        ))}
      </nav>
      <nav className="chips sub" aria-label="Condition">
        {SEGMENTS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={s.id === segId ? "chip on" : "chip"}
            aria-pressed={s.id === segId}
            onClick={() => onSeg(s.id)}
          >
            {s.label}
          </button>
        ))}
      </nav>
    </>
  );
}
