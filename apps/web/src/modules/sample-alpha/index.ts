import {
  asModuleId,
  asPositiveFiniteNumber,
  type FactoryModule,
  type ModuleInput,
  type ModuleOutput,
} from "../../contracts/index.js";

const MODULE_ID = asModuleId("sample-alpha");

export const sampleAlphaModule: FactoryModule = {
  id: MODULE_ID,
  version: "1.0.0",
  description:
    "Sample Layer C module (Alpha). Safe for autonomous factory updates.",
  evaluate(input: ModuleInput): ModuleOutput {
    const raw = input.payload["alphaScore"];
    if (typeof raw !== "number") {
      return {
        kind: "rejected",
        moduleId: MODULE_ID,
        reason: "Missing numeric payload.alphaScore",
      };
    }

    const value = asPositiveFiniteNumber(raw);
    if (value === null) {
      return {
        kind: "rejected",
        moduleId: MODULE_ID,
        reason: "payload.alphaScore must be a positive finite number",
      };
    }

    return {
      kind: "ok",
      moduleId: MODULE_ID,
      value,
      confidence: 0.95,
      label: "alpha-v1",
    };
  },
};

export default sampleAlphaModule;
