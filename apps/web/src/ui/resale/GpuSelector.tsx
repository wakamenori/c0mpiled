import { AS_OF, SKUS } from "./market.js";
import { longDate } from "./format.js";
import { SEGMENTS } from "./useResaleData.js";

const CHIP_ORDER = ["rtx4090", "b300", "b200", "h200", "h100", "a100", "rtxpro6000"];
const CHIPS = SKUS.toSorted((a, b) => CHIP_ORDER.indexOf(a.id) - CHIP_ORDER.indexOf(b.id));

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
  readonly skuId: string;
  readonly segId: string;
  readonly onSku: (id: string) => void;
  readonly onSeg: (id: string) => void;
}

export function GpuSelector({ skuId, segId, onSku, onSeg }: Props) {
  return (
    <>
      <header className="top">
        <span className="brand">Used GPU Prices</span>
        <span className="sample" role="note">
          <strong style={BADGE}>SAMPLE DATA</strong>
          All listings, sales and prices are fictional · As of {longDate(AS_OF)}
        </span>
      </header>

      <nav className="chips" aria-label="GPU model">
        {CHIPS.map((g) => (
          <button
            key={g.id}
            type="button"
            className={g.id === skuId ? "chip on" : "chip"}
            aria-pressed={g.id === skuId}
            onClick={() => onSku(g.id)}
          >
            {g.name}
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
