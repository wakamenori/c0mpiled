import { sourceName, type SourceId } from "./market.js";

export function SourceTag({ id }: { id: SourceId }) {
  return <span className="src">{sourceName(id)}</span>;
}
