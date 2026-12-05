import type { ResaleSourceId } from "@c0mpiled/domain";

const SOURCE_NAMES: Readonly<Record<ResaleSourceId, string>> = {
  mercari: "Mercari",
  yahoo_auctions: "Yahoo! Auctions",
  amazon: "Amazon",
};

export function SourceTag({ id }: { id: ResaleSourceId }) {
  return <span className="src">{SOURCE_NAMES[id]}</span>;
}
