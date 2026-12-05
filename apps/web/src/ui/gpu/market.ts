// Wires the listing-risk module into the GPU index sample data.
// Modules may not import each other, so the UI layer composes them.
import { setRiskScorer } from "../../modules/gpu-index/sample-data.js";
import { scoreListing } from "../../modules/listing-risk/score.js";

setRiskScorer((input) => {
  const r = scoreListing(input);
  return { score: r.score, level: r.level, reason: r.reason, ruleVersion: r.ruleVersion };
});

export * from "../../modules/gpu-index/sample-data.js";
export { LEVEL_LABEL } from "../../modules/listing-risk/score.js";
