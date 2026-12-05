import type { FactoryModule } from "../contracts/index.js";

/**
 * Conflict-free auto-discovery registry for Layer C modules
 * (Principle: Separate Before Serializing Shared State).
 *
 * Adding a new module only requires creating
 * `apps/web/src/modules/<module-id>/index.ts` with a default `FactoryModule` export.
 * No shared registry file edits are needed, preventing merge conflicts across parallel PRs.
 */
const discovered = import.meta.glob<{ default: FactoryModule }>("./*/index.ts", {
  eager: true,
});

export const registeredModules: readonly FactoryModule[] = Object.entries(
  discovered,
)
  .toSorted(([a], [b]) => a.localeCompare(b))
  .map(([, mod]) => mod.default);
