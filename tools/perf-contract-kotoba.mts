/**
 * Deterministic N / 10N Analysis & IR Performance Contract (KOTOBA-1120 / AWAI-4729 §7.4).
 *
 * Implements `perf-kotoba-compile-sir-kexe` using pure deterministic operation counts
 * (AST passes, semantic passes, IR passes, reads, writes, IR nodes, quadratic re-analyses)
 * rather than noisy wall-clock timers. Wall-clock time is preserved explicitly as
 * "unmeasured" (AWAI-18).
 *
 * Pure module: zero node:fs sync I/O and zero polling timers (ratchet-sync-io-and-polling).
 * Zero external npm dependencies; Node built-ins + existing repo .mts exports only.
 */
import { createHash } from "node:crypto";

import {
  analyzeKotobaSource,
  computeSemanticTokens,
  type SExprNode,
} from "./kotoba-lsp-server.mts";

export const PERF_CONTRACT_ID = "perf-kotoba-compile-sir-kexe" as const;
export const PERF_CONTRACT_SCHEMA = "kotoba.perf-contract.kotoba-analysis.v1" as const;

export const PERF_BUDGETS = {
  maxPassesPerModule: 4,
  maxReadsPerModule: 2,
  maxTenNRatio: 10.5,
  maxQuadraticReanalyses: 0,
} as const;

export interface ModuleSourceProvider {
  readSource(moduleId: string): string;
}

export interface ModuleArtifactSink {
  writeArtifact(moduleId: string, irDigest: string, irBytes: Uint8Array): void;
}

export interface PerfOperationCounters {
  readonly moduleCount: number;
  readonly astPasses: number;
  readonly semanticPasses: number;
  readonly irPasses: number;
  readonly totalPasses: number;
  readonly fileReads: number;
  readonly fileWrites: number;
  readonly irNodes: number;
  readonly quadraticReanalyses: number;
  readonly passesPerModule: number;
  readonly readsPerModule: number;
  readonly wallClockMs: "unmeasured";
}

export interface CompiledKotobaModule {
  readonly moduleId: string;
  readonly namespaceName: string | null;
  readonly sourceSha256: string;
  readonly irDigest: string;
  readonly irBytes: Uint8Array;
  readonly irNodeCount: number;
  readonly semanticTokenCount: number;
  readonly importedDigests: readonly string[];
}

export interface BatchCompileResult {
  readonly contractId: typeof PERF_CONTRACT_ID;
  readonly schema: typeof PERF_CONTRACT_SCHEMA;
  readonly modules: readonly CompiledKotobaModule[];
  readonly counters: PerfOperationCounters;
}

export interface PerfContractViolation {
  readonly code:
    | "invalid-module-scale"
    | "passes-per-module-exceeded"
    | "reads-per-module-exceeded"
    | "quadratic-reanalysis"
    | "scaling-ratio-exceeded"
    | "wall-clock-coerced";
  readonly message: string;
}

export interface PerfContractEvaluation {
  readonly contractId: typeof PERF_CONTRACT_ID;
  readonly ok: boolean;
  readonly violations: readonly PerfContractViolation[];
  readonly ratios: {
    readonly totalPassesRatio: number | "unmeasured";
    readonly fileReadsRatio: number | "unmeasured";
    readonly irNodesRatio: number | "unmeasured";
  };
}

/**
 * Generates a valid pure `.kotoba` module for deterministic N/10N DAG benchmarks.
 */
export function generateSyntheticKotobaModule(index: number, depNs?: string): string {
  const padded = String(index).padStart(3, "0");
  const reqClause = depNs !== undefined ? `\n  (:require [${depNs} :as dep])` : "";
  const bodyExpr = depNs !== undefined ? `(+ x (dep/step ${index}))` : `(+ x ${index})`;
  return [
    `; Synthetic N/10N analysis benchmark module ${padded} (KOTOBA-1120).`,
    `(ns bench.mod-${padded}${reqClause})`,
    ``,
    `(defn step`,
    `  "Deterministic pure benchmark function for module ${padded}."`,
    `  [x]`,
    `  ${bodyExpr})`,
    ``,
  ].join("\n");
}

/**
 * Counts all S-expression AST nodes iteratively (no recursion depth risk).
 */
export function countAstNodes(forms: readonly SExprNode[]): number {
  let count = 0;
  const stack: SExprNode[] = [...forms];
  while (stack.length > 0) {
    const node = stack.pop()!;
    count += 1;
    if (
      node.kind === "list" ||
      node.kind === "vector" ||
      node.kind === "map" ||
      node.kind === "set"
    ) {
      for (const child of node.items) {
        stack.push(child);
      }
    } else if (node.kind === "reader" && node.target !== undefined) {
      stack.push(node.target);
    }
  }
  return count;
}

/**
 * Compiles/analyzes a batch of `.kotoba` modules into canonical SHA-256 IR artifacts in O(1)/module.
 * Each module in `moduleIds` is read once, parsed once, projected once, and encoded once.
 * Declared intra-batch `:require` dependencies are resolved topologically via memoization.
 */
export function compileKotobaBatch(
  moduleIds: readonly string[],
  provider: ModuleSourceProvider,
  sink?: ModuleArtifactSink,
  options: { readonly resolveNamespace?: (ns: string) => string | undefined } = {},
): BatchCompileResult {
  const uniqueIds = [...new Set(moduleIds)];
  const moduleSet = new Set(uniqueIds);
  const visitCounts = new Map<string, number>();
  const compiledMap = new Map<string, CompiledKotobaModule>();
  const inProgress = new Set<string>();
  const orderedOutput: CompiledKotobaModule[] = [];

  const resolveNs =
    options.resolveNamespace ??
    ((ns: string): string | undefined => {
      if (moduleSet.has(ns)) return ns;
      const asPath = `${ns.replaceAll(".", "/")}.kotoba`;
      if (moduleSet.has(asPath)) return asPath;
      return undefined;
    });

  let astPasses = 0;
  let semanticPasses = 0;
  let irPasses = 0;
  let fileReads = 0;
  let fileWrites = 0;
  let irNodes = 0;
  let quadraticReanalyses = 0;

  const compileOne = (id: string): CompiledKotobaModule => {
    const existing = compiledMap.get(id);
    if (existing !== undefined) {
      return existing;
    }
    if (inProgress.has(id)) {
      throw new Error(`Cyclic module require detected involving '${id}'`);
    }

    inProgress.add(id);
    const prevVisits = visitCounts.get(id) ?? 0;
    visitCounts.set(id, prevVisits + 1);
    if (prevVisits >= 1) {
      quadraticReanalyses += 1;
    }

    const source = provider.readSource(id);
    fileReads += 1;

    // Pass 1: lex, parse, and analyze Kotoba AST (fail closed on syntax/error diagnostics)
    const analysis = analyzeKotobaSource(source);
    astPasses += 1;
    const errorDiags = analysis.diagnostics.filter((d) => d.severity === 1);
    if (analysis.hasDelimiterErrors || errorDiags.length > 0) {
      throw new Error(
        `Analysis errors in ${id}: ${JSON.stringify(errorDiags.map((d) => `${d.code}: ${d.message}`))}`,
      );
    }

    // Resolve intra-batch dependencies in O(1) via memoized compiledMap
    const importedDigests: string[] = [];
    for (const req of analysis.requires) {
      const depId = resolveNs(req.targetNs);
      if (depId !== undefined && moduleSet.has(depId)) {
        const depCompiled = compileOne(depId);
        importedDigests.push(depCompiled.irDigest);
      }
    }
    importedDigests.sort();

    // Pass 2: semantic token projection & AST/symbol IR node count
    const semTokens = computeSemanticTokens(analysis);
    semanticPasses += 1;
    const semanticTokenCount = semTokens.data.length / 5;
    const irNodeCount = countAstNodes(analysis.forms) + analysis.symbols.length;

    // Pass 3: deterministic IR serialization & SHA-256 content digest
    const canonicalPayload = {
      schema: PERF_CONTRACT_SCHEMA,
      moduleId: id,
      namespaceName: analysis.namespaceName ?? null,
      sourceSha256: analysis.sha256,
      importedDigests,
      exportedSymbols: [...analysis.exports].sort(),
      declaredCapabilities: [...analysis.declaredCapabilities].sort(),
      irNodeCount,
      semanticTokenCount,
    };
    const irBytes = new TextEncoder().encode(JSON.stringify(canonicalPayload));
    const irDigest = `sha256:${createHash("sha256").update(irBytes).digest("hex")}`;
    irPasses += 1;
    irNodes += irNodeCount;

    if (sink !== undefined) {
      sink.writeArtifact(id, irDigest, irBytes);
    }
    fileWrites += 1;

    const compiled: CompiledKotobaModule = {
      moduleId: id,
      namespaceName: analysis.namespaceName ?? null,
      sourceSha256: analysis.sha256,
      irDigest,
      irBytes,
      irNodeCount,
      semanticTokenCount,
      importedDigests,
    };

    inProgress.delete(id);
    compiledMap.set(id, compiled);
    orderedOutput.push(compiled);
    return compiled;
  };

  for (const id of uniqueIds) {
    compileOne(id);
  }

  const moduleCount = uniqueIds.length;
  const totalPasses = astPasses + semanticPasses + irPasses;
  const counters: PerfOperationCounters = {
    moduleCount,
    astPasses,
    semanticPasses,
    irPasses,
    totalPasses,
    fileReads,
    fileWrites,
    irNodes,
    quadraticReanalyses,
    passesPerModule: moduleCount > 0 ? totalPasses / moduleCount : 0,
    readsPerModule: moduleCount > 0 ? fileReads / moduleCount : 0,
    wallClockMs: "unmeasured",
  };

  return {
    contractId: PERF_CONTRACT_ID,
    schema: PERF_CONTRACT_SCHEMA,
    modules: orderedOutput,
    counters,
  };
}

function safeRatio(high: number, low: number): number | "unmeasured" {
  if (!Number.isFinite(high) || !Number.isFinite(low) || low <= 0) {
    return "unmeasured";
  }
  return high / low;
}

/**
 * Evaluates deterministic N vs 10N performance contract invariants (fail-closed).
 */
export function evaluatePerfContractN10N(
  runN: PerfOperationCounters,
  run10N: PerfOperationCounters,
): PerfContractEvaluation {
  const violations: PerfContractViolation[] = [];

  if (runN.moduleCount <= 0 || run10N.moduleCount !== runN.moduleCount * 10) {
    violations.push({
      code: "invalid-module-scale",
      message: `Expected 10N scale (${runN.moduleCount} -> ${runN.moduleCount * 10}), got ${runN.moduleCount} -> ${run10N.moduleCount}`,
    });
  }
  if (runN.passesPerModule > PERF_BUDGETS.maxPassesPerModule) {
    violations.push({
      code: "passes-per-module-exceeded",
      message: `N passes/module ${runN.passesPerModule} exceeds budget ${PERF_BUDGETS.maxPassesPerModule}`,
    });
  }
  if (run10N.passesPerModule > PERF_BUDGETS.maxPassesPerModule) {
    violations.push({
      code: "passes-per-module-exceeded",
      message: `10N passes/module ${run10N.passesPerModule} exceeds budget ${PERF_BUDGETS.maxPassesPerModule}`,
    });
  }
  if (runN.readsPerModule > PERF_BUDGETS.maxReadsPerModule) {
    violations.push({
      code: "reads-per-module-exceeded",
      message: `N reads/module ${runN.readsPerModule} exceeds budget ${PERF_BUDGETS.maxReadsPerModule}`,
    });
  }
  if (run10N.readsPerModule > PERF_BUDGETS.maxReadsPerModule) {
    violations.push({
      code: "reads-per-module-exceeded",
      message: `10N reads/module ${run10N.readsPerModule} exceeds budget ${PERF_BUDGETS.maxReadsPerModule}`,
    });
  }
  if (
    runN.quadraticReanalyses > PERF_BUDGETS.maxQuadraticReanalyses ||
    run10N.quadraticReanalyses > PERF_BUDGETS.maxQuadraticReanalyses
  ) {
    violations.push({
      code: "quadratic-reanalysis",
      message: `Quadratic re-analysis detected (N=${runN.quadraticReanalyses}, 10N=${run10N.quadraticReanalyses})`,
    });
  }
  if (runN.wallClockMs !== "unmeasured" || run10N.wallClockMs !== "unmeasured") {
    violations.push({
      code: "wall-clock-coerced",
      message: "Wall-clock timer must remain 'unmeasured' under deterministic count contract (AWAI-18)",
    });
  }

  const totalPassesRatio = safeRatio(run10N.totalPasses, runN.totalPasses);
  const fileReadsRatio = safeRatio(run10N.fileReads, runN.fileReads);
  const irNodesRatio = safeRatio(run10N.irNodes, runN.irNodes);

  for (const [label, ratio] of [
    ["totalPasses", totalPassesRatio],
    ["fileReads", fileReadsRatio],
    ["irNodes", irNodesRatio],
  ] as const) {
    if (ratio === "unmeasured") {
      violations.push({
        code: "scaling-ratio-exceeded",
        message: `${label} ratio is unmeasured (cannot verify <= ${PERF_BUDGETS.maxTenNRatio}x)`,
      });
    } else if (ratio > PERF_BUDGETS.maxTenNRatio) {
      violations.push({
        code: "scaling-ratio-exceeded",
        message: `${label} 10N/N ratio ${ratio.toFixed(3)} exceeds budget ${PERF_BUDGETS.maxTenNRatio}x`,
      });
    }
  }

  return {
    contractId: PERF_CONTRACT_ID,
    ok: violations.length === 0,
    violations,
    ratios: { totalPassesRatio, fileReadsRatio, irNodesRatio },
  };
}
