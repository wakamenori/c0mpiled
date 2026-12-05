import { readdirSync, readFileSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import {
  classifyFileLayer,
  loadPolicy,
  repoRoot,
} from "./policy-engine.js";
import type { GateCheckResult } from "./types.js";

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (entry === "node_modules" || entry === "dist") continue;
    const full = resolve(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx|mts|cts)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

const IMPORT_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;

export function runBoundaryCheck(changedFiles: readonly string[] = []): GateCheckResult {
  const root = repoRoot();
  const policy = loadPolicy();
  const violations: string[] = [];

  // 1. Immutable path tampering check (when changedFiles are supplied)
  for (const file of changedFiles) {
    if (classifyFileLayer(file, policy) === "IMMUTABLE") {
      violations.push(
        `[IMMUTABLE_TAMPER] "${file}" is an immutable factory/CI path. Autonomous or unapproved changes to factory rules are blocked.`,
      );
    }
  }

  // 2. Module isolation check: apps/web/src/modules/<mod>/** may ONLY import from contracts/ or itself
  const modulesRoot = resolve(root, "apps/web/src/modules");
  const moduleFiles = walkTsFiles(modulesRoot);
  for (const absFile of moduleFiles) {
    const rel = relative(root, absFile).replace(/\\/g, "/");
    // Skip registry file apps/web/src/modules/index.ts
    if (rel === "apps/web/src/modules/index.ts") continue;

    const parts = rel.split("/");
    // apps / web / src / modules / <moduleName> / ...
    const moduleName = parts[4];
    if (!moduleName) continue;

    const content = readFileSync(absFile, "utf8");
    for (const match of content.matchAll(IMPORT_RE)) {
      const specifier = match[1] ?? match[2];
      if (!specifier) continue;

      if (specifier.startsWith(".")) {
        const resolvedTarget = relative(
          root,
          resolve(absFile, "..", specifier),
        ).replace(/\\/g, "/");

        const isContracts = resolvedTarget.startsWith("apps/web/src/contracts");
        const isSameModule = resolvedTarget.startsWith(
          `apps/web/src/modules/${moduleName}/`,
        );

        if (!isContracts && !isSameModule) {
          violations.push(
            `[BOUNDARY_VIOLATION] ${rel} imports "${specifier}" (-> ${resolvedTarget}). ` +
              `WHY: Layer C modules must stay isolated so they can be modified autonomously without hidden coupling. ` +
              `FIX: Import shared types/helpers ONLY from "../../contracts/index.js" or files inside "apps/web/src/modules/${moduleName}/".`,
          );
        }
      }
    }
  }

  // 3. Anti-cheating pattern scan across apps/web/src/**
  const appSrcRoot = resolve(root, "apps/web/src");
  const appFiles = walkTsFiles(appSrcRoot);
  for (const absFile of appFiles) {
    const rel = relative(root, absFile).replace(/\\/g, "/");
    const content = readFileSync(absFile, "utf8");
    const lines = content.split("\n");

    for (const rule of policy.forbiddenPatterns) {
      const regex = new RegExp(rule.pattern);
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? "";
        if (regex.test(line)) {
          violations.push(
            `[ANTI_CHEAT:${rule.id}] ${rel}:${i + 1} matched "${rule.pattern}". ` +
              `WHY: ${rule.reason} FIX: ${rule.guidance}`,
          );
        }
      }
    }
  }

  if (violations.length > 0) {
    return {
      name: "boundary-and-anti-cheat",
      passed: false,
      severity: "blocker",
      summary: `${violations.length} boundary / anti-cheating violation(s) detected.`,
      details: violations,
    };
  }

  return {
    name: "boundary-and-anti-cheat",
    passed: true,
    severity: "info",
    summary: `Checked ${appFiles.length} app files (${moduleFiles.length} module files): 0 violations.`,
  };
}

// CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  const filesArgIdx = process.argv.indexOf("--files");
  const filesArg = filesArgIdx >= 0 ? process.argv[filesArgIdx + 1] : undefined;
  const changedFiles = filesArg
    ? filesArg
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const result = runBoundaryCheck(changedFiles);
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) {
    process.exitCode = 1;
  }
}
