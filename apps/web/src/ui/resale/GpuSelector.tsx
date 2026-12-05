import { AS_OF, SKUS } from "./market.js";
import { longDate } from "./format.js";
import { SEGMENTS } from "./useResaleData.js";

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
        <span className="sample">
          SAMPLE DATA · All listings, sales and prices are fictional · As of {longDate(AS_OF)}
        </span>
      </header>

      <nav className="chips" aria-label="GPU">
        {SKUS.map((g) => (
          <button
            key={g.id}
            className={g.id === skuId ? "chip on" : "chip"}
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
            className={s.id === segId ? "chip on" : "chip"}
            onClick={() => onSeg(s.id)}
          >
            {s.label}
          </button>
        ))}
      </nav>
    </>
  );
}
