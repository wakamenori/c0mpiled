import type { FactoryModule } from "../contracts/index.js";
import { sampleAlphaModule } from "./sample-alpha/index.js";
import { sampleBetaModule } from "./sample-beta/index.js";

/**
 * Registry of all Layer C modules inside apps/web.
 * Each module lives in its own folder under `apps/web/src/modules/<module-id>/`
 * and may only import from `../../contracts/index.js`.
 */
export const registeredModules: readonly FactoryModule[] = [
  sampleAlphaModule,
  sampleBetaModule,
];

export { sampleAlphaModule, sampleBetaModule };
