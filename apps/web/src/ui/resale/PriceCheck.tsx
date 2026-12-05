import { useState } from "react";
import { jpy } from "./format.js";
import { POSITION_LABELS, pricePosition, type Market } from "./price-position.js";

export function PriceCheck({ market }: { market: Market }) {
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<number | null>(null);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const price = Number(text.replace(/[^\d]/g, ""));
    setChecked(price > 0 ? price : null);
  }

  const position = checked === null ? null : pricePosition(checked, market);
  const diff = checked === null ? 0 : market.typical - checked;
  return (
    <section className="card">
      <h3>Found one somewhere else?</h3>
      <p className="lead small">Enter its price to see where it lands.</p>
      <form className="check" onSubmit={onSubmit}>
        <input
          inputMode="numeric"
          placeholder="¥ 240,000"
          aria-label="Listing price in yen"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit">Check</button>
      </form>
      {checked !== null && position !== null ? (
        <p className={`verdict v-${position}`} role="status">
          <b>{POSITION_LABELS[position]}</b> · {jpy(Math.abs(diff))} {diff >= 0 ? "below" : "above"}{" "}
          typical
          {position === "too_low" ? ". Prices this low usually mean a scam." : ""}
        </p>
      ) : null}
    </section>
  );
}
