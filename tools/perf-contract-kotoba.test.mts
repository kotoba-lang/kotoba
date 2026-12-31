/**
 * Unit & contract tests for perf-kotoba-compile-sir-kexe (KOTOBA-1120 / AWAI-4729 §7.4).
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  PERF_BUDGETS,
  PERF_CONTRACT_ID,
  compileKotobaBatch,
  evaluatePerfContractN10N,
  generateSyntheticKotobaModule,
  type PerfOperationCounters,
} from "./perf-contract-kotoba.mts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");

function writeSyntheticDag(dir: string, count: number): string[] {
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const padded = String(i).padStart(3, "0");
    const id = `bench/mod-${padded}.kotoba`;
    const prevNs = i > 0 ? `bench.mod-${String(i - 1).padStart(3, "0")}` : undefined;
    const abs = join(dir, id);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, generateSyntheticKotobaModule(i, prevNs), "utf8");
    ids.push(id);
  }
  return ids;
}

describe("perf-kotoba-compile-sir-kexe — N/10N deterministic operation contract", () => {
  it("satisfies <=4 passes/module, <=2 reads/module, and <=10.5x scaling for N=10 vs 10N=100", () => {
    const tmpN = mkdtempSync(join(tmpdir(), "kotoba-perf-10-"));
    const tmp10N = mkdtempSync(join(tmpdir(), "kotoba-perf-100-"));
    try {
      const ids10 = writeSyntheticDag(tmpN, 10);
      const ids100 = writeSyntheticDag(tmp10N, 100);
      const reversedIds100 = [...ids100].reverse();

      const emitted10 = new Map<string, string>();
      const res10 = compileKotobaBatch(
        ids10,
        { readSource: (id) => readFileSync(join(tmpN, id), "utf8") },
        { writeArtifact: (id, digest) => emitted10.set(id, digest) },
      );

      const emitted100 = new Map<string, string>();
      const res100 = compileKotobaBatch(
        reversedIds100,
        { readSource: (id) => readFileSync(join(tmp10N, id), "utf8") },
        { writeArtifact: (id, digest) => emitted100.set(id, digest) },
      );

      assert.equal(res10.contractId, PERF_CONTRACT_ID);
      assert.equal(res10.modules.length, 10);
      assert.equal(res100.modules.length, 100);
      assert.equal(emitted10.size, 10);
      assert.equal(emitted100.size, 100);
      for (const m of res10.modules) assert.match(m.irDigest, /^sha256:[0-9a-f]{64}$/);
      for (const m of res100.modules) assert.match(m.irDigest, /^sha256:[0-9a-f]{64}$/);

      // Repeat-run digest determinism across order-independent DAG compilation
      const res10Repeat = compileKotobaBatch([...ids10].reverse(), {
        readSource: (id) => readFileSync(join(tmpN, id), "utf8"),
      });
      const map1 = new Map(res10.modules.map((m) => [m.moduleId, m.irDigest]));
      const map2 = new Map(res10Repeat.modules.map((m) => [m.moduleId, m.irDigest]));
      assert.deepEqual(map1, map2);

      // Exact N=10 and 10N=100 counter checks
      assert.equal(res10.counters.passesPerModule, 3);
      assert.equal(res10.counters.readsPerModule, 1);
      assert.equal(res10.counters.fileWrites, 10);
      assert.equal(res10.counters.quadraticReanalyses, 0);
      assert.equal(res10.counters.wallClockMs, "unmeasured");

      assert.equal(res100.counters.passesPerModule, 3);
      assert.equal(res100.counters.readsPerModule, 1);
      assert.equal(res100.counters.fileWrites, 100);
      assert.equal(res100.counters.quadraticReanalyses, 0);
      assert.equal(res100.counters.wallClockMs, "unmeasured");

      const evalResult = evaluatePerfContractN10N(res10.counters, res100.counters);
      assert.equal(evalResult.ok, true, JSON.stringify(evalResult.violations));
      assert.equal(evalResult.ratios.totalPassesRatio, 10);
      assert.equal(evalResult.ratios.fileReadsRatio, 10);
      assert.ok(typeof evalResult.ratios.irNodesRatio === "number");
      assert.ok(evalResult.ratios.irNodesRatio <= PERF_BUDGETS.maxTenNRatio);
      assert.ok(evalResult.ratios.totalPassesRatio <= PERF_BUDGETS.maxTenNRatio);
    } finally {
      rmSync(tmpN, { recursive: true, force: true });
      rmSync(tmp10N, { recursive: true, force: true });
    }
  });

  it("analyzes 10 real repository .kotoba modules within per-module pass/read budgets deterministically", () => {
    const repoModules = [
      "src/demo.kotoba",
      "src/kotoba/cli.kotoba",
      "src/kotoba/cli_exec.kotoba",
      "src/bb_edn_sweep.kotoba",
      "src/demo_actor_host_sha256.kotoba",
      "examples/reference-math.kotoba",
      "examples/device-app-ontology/wire.kotoba",
      "examples/kbb/probe_fuel.kotoba",
      "examples/kbb/probe_str.kotoba",
      "examples/kbb/probe_str_pure.kotoba",
    ];

    const run1 = compileKotobaBatch(repoModules, {
      readSource: (rel) => readFileSync(join(repoRoot, rel), "utf8"),
    });
    const run2 = compileKotobaBatch([...repoModules].reverse(), {
      readSource: (rel) => readFileSync(join(repoRoot, rel), "utf8"),
    });

    assert.equal(run1.counters.moduleCount, 10);
    assert.ok(run1.counters.passesPerModule <= PERF_BUDGETS.maxPassesPerModule);
    assert.ok(run1.counters.readsPerModule <= PERF_BUDGETS.maxReadsPerModule);
    assert.equal(run1.counters.quadraticReanalyses, 0);
    assert.equal(run1.counters.wallClockMs, "unmeasured");

    const map1 = new Map(run1.modules.map((m) => [m.moduleId, m.irDigest]));
    const map2 = new Map(run2.modules.map((m) => [m.moduleId, m.irDigest]));
    assert.deepEqual(map1, map2);
  });

  it("fails closed on quadratic re-analysis, excess passes/reads, invalid scale, ratio overshoot, and coerced wall-clock timers", () => {
    const baseN: PerfOperationCounters = {
      moduleCount: 10,
      astPasses: 10,
      semanticPasses: 10,
      irPasses: 10,
      totalPasses: 30,
      fileReads: 10,
      fileWrites: 10,
      irNodes: 120,
      quadraticReanalyses: 0,
      passesPerModule: 3,
      readsPerModule: 1,
      wallClockMs: "unmeasured",
    };

    const quadratic10N: PerfOperationCounters = {
      moduleCount: 100,
      astPasses: 10000,
      semanticPasses: 100,
      irPasses: 100,
      totalPasses: 10200,
      fileReads: 5050,
      fileWrites: 100,
      irNodes: 1200,
      quadraticReanalyses: 4950,
      passesPerModule: 102,
      readsPerModule: 50.5,
      wallClockMs: "unmeasured",
    };
    const quadEval = evaluatePerfContractN10N(baseN, quadratic10N);
    assert.equal(quadEval.ok, false);
    assert.ok(quadEval.violations.some((v) => v.code === "quadratic-reanalysis"));
    assert.ok(quadEval.violations.some((v) => v.code === "scaling-ratio-exceeded"));

    const excessPerModule: PerfOperationCounters = {
      ...baseN,
      astPasses: 20,
      semanticPasses: 20,
      totalPasses: 50,
      fileReads: 30,
      passesPerModule: 5,
      readsPerModule: 3,
    };
    const excess10N: PerfOperationCounters = {
      ...excessPerModule,
      moduleCount: 100,
      astPasses: 200,
      semanticPasses: 200,
      irPasses: 100,
      totalPasses: 500,
      fileReads: 300,
      fileWrites: 100,
      irNodes: 1200,
    };
    const excessEval = evaluatePerfContractN10N(excessPerModule, excess10N);
    assert.equal(excessEval.ok, false);
    assert.ok(excessEval.violations.some((v) => v.code === "passes-per-module-exceeded"));
    assert.ok(excessEval.violations.some((v) => v.code === "reads-per-module-exceeded"));

    const badScale = evaluatePerfContractN10N(baseN, {
      ...baseN,
      moduleCount: 50,
      astPasses: 50,
      semanticPasses: 50,
      irPasses: 50,
      totalPasses: 150,
      fileReads: 50,
      fileWrites: 50,
      irNodes: 600,
    });
    assert.equal(badScale.ok, false);
    assert.ok(badScale.violations.some((v) => v.code === "invalid-module-scale"));

    const ratioOvershoot = evaluatePerfContractN10N(baseN, {
      ...baseN,
      moduleCount: 100,
      astPasses: 100,
      semanticPasses: 100,
      irPasses: 100,
      totalPasses: 300,
      fileReads: 100,
      fileWrites: 100,
      irNodes: 1300,
    });
    assert.equal(ratioOvershoot.ok, false);
    assert.ok(ratioOvershoot.violations.some((v) => v.code === "scaling-ratio-exceeded"));

    const coercedWallClock = { ...baseN, wallClockMs: 0 } as unknown as PerfOperationCounters;
    const wallEval = evaluatePerfContractN10N(coercedWallClock, {
      ...baseN,
      moduleCount: 100,
      astPasses: 100,
      semanticPasses: 100,
      irPasses: 100,
      totalPasses: 300,
      fileReads: 100,
      fileWrites: 100,
      irNodes: 1200,
    });
    assert.equal(wallEval.ok, false);
    assert.ok(wallEval.violations.some((v) => v.code === "wall-clock-coerced"));
  });

  it("rejects cyclic module requires and unbalanced delimiter syntax errors fail-closed", () => {
    const cycleSources: Readonly<Record<string, string>> = {
      "bench/mod-001.kotoba": generateSyntheticKotobaModule(1, "bench.mod-002"),
      "bench/mod-002.kotoba": generateSyntheticKotobaModule(2, "bench.mod-001"),
    };
    assert.throws(
      () => compileKotobaBatch(["bench/mod-001.kotoba", "bench/mod-002.kotoba"], { readSource: (id) => cycleSources[id]! }),
      /Cyclic module require/,
    );

    assert.throws(
      () => compileKotobaBatch(["bad.kotoba"], { readSource: () => "(ns bad\n(defn f [x] (+ x 1)" }),
      /Analysis errors/,
    );
  });
});
