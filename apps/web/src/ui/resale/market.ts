// Wires the listing-risk module into the GPU index sample data.
// The risk scorer is injected so sample-data.ts stays independent of the scoring rules.
import { setRiskScorer } from "./sample-data.js";
import { scoreListing } from "./risk-score.js";

setRiskScorer((input) => {
  const r = scoreListing(input);
  return { score: r.score, level: r.level, reason: r.reason, ruleVersion: r.ruleVersion };
});

export * from "./sample-data.js";
export { LEVEL_LABEL } from "./risk-score.js";
