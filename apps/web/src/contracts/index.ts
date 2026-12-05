/**
 * apps/web/src/contracts (Layer B - Protected)
 *
 * Single Source of Truth (SSOT) for domain types, branded primitives,
 * and Layer C module boundaries.
 *
 * Layer C modules (`apps/web/src/modules/*`) may ONLY import from `contracts/`.
 */

declare const brandSymbol: unique symbol;
type Brand<T, Name extends string> = T & { readonly [brandSymbol]: Name };

export type ModuleId = Brand<string, "ModuleId">;
export type PositiveFiniteNumber = Brand<number, "PositiveFiniteNumber">;

export function asModuleId(raw: string): ModuleId {
  const normalized = raw.trim();
  if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(normalized)) {
    throw new Error(
      `Invalid ModuleId "${raw}". Expected lowercase kebab-case (2-48 chars).`,
    );
  }
  return normalized as ModuleId;
}

export function asPositiveFiniteNumber(
  raw: number,
): PositiveFiniteNumber | null {
  if (!Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  return raw as PositiveFiniteNumber;
}

export interface ModuleInput {
  readonly requestId: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export type ModuleOutput =
  | {
      readonly kind: "ok";
      readonly moduleId: ModuleId;
      readonly value: PositiveFiniteNumber;
      readonly confidence: number; // 0..1
      readonly label: string;
    }
  | {
      readonly kind: "rejected";
      readonly moduleId: ModuleId;
      readonly reason: string;
    };

export interface FactoryModule {
  readonly id: ModuleId;
  readonly version: string;
  readonly description: string;
  evaluate(input: ModuleInput): ModuleOutput;
}

export interface AggregateSummary {
  readonly requestId: string;
  readonly status: "healthy" | "degraded" | "circuit_open";
  readonly aggregatedValue: PositiveFiniteNumber | null;
  readonly acceptedCount: number;
  readonly rejectedCount: number;
  readonly outputs: readonly ModuleOutput[];
}
