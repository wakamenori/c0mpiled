import {
  asModuleId,
  asPositiveFiniteNumber,
  type FactoryModule,
  type ModuleInput,
  type ModuleOutput,
} from "../../contracts/index.js";

const MODULE_ID = asModuleId("sample-beta");

export const sampleBetaModule: FactoryModule = {
  id: MODULE_ID,
  version: "1.0.0",
  description:
    "Sample Layer C module (Beta). Safe for autonomous factory updates.",
  evaluate(input: ModuleInput): ModuleOutput {
    const raw = input.payload["betaScore"];
    if (typeof raw !== "number") {
      return {
        kind: "rejected",
        moduleId: MODULE_ID,
        reason: "Missing numeric payload.betaScore",
      };
    }

    const value = asPositiveFiniteNumber(raw);
    if (value === null) {
      return {
        kind: "rejected",
        moduleId: MODULE_ID,
        reason: "payload.betaScore must be a positive finite number",
      };
    }

    return {
      kind: "ok",
      moduleId: MODULE_ID,
      value,
      confidence: 0.9,
      label: "beta-v1",
    };
  },
};

export default sampleBetaModule;
