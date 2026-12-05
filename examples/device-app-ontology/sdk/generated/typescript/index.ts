// Generated from schema 7d3f2f0e6d97d085f83daaf47bd64b7b177fd2027ccb6f70f366b0d918c56dd6 and fixture ed46054657e61250b0402b8d1826ae421becd06b5333ac2c49cbc6be4df786a8.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

export const WIRE_VERSION = "device-app-ontology/wire/v0.1";
export type QueryError = "basis-mismatch" | "unknown-version" | "invalid-inventory" | "unobserved" | "incomplete" | "invalid-relation" | "provenance-mismatch";
const errors = new Set<string>(["basis-mismatch", "unknown-version", "invalid-inventory", "unobserved", "incomplete", "invalid-relation", "provenance-mismatch"]);
const MAX_OUTPUT = 256 * 1024;

export class DeviceId {
  readonly kind = "DeviceId";
  constructor(public readonly value: string) {
    if (typeof value !== "string") throw new TypeError("expected a string identifier");
  }
}

export class ScopeId {
  readonly kind = "ScopeId";
  constructor(public readonly value: string) {
    if (typeof value !== "string") throw new TypeError("expected a string identifier");
  }
}

export class SnapshotBasis {
  constructor(public readonly root: string, public readonly snapshot: string, public readonly source: string) {
  }
}

export class Provenance {
  constructor(public readonly sourceBlockCid: string, public readonly path: string, public readonly issuer: string, public readonly device: string, public readonly scope: string, public readonly dataRootCid: string) {
  }
}

export class InstalledApp {
  constructor(public readonly appId: string, public readonly releaseCid: string, public readonly installationId: string, public readonly provenance: Provenance) {
  }
}

export type Result =
  | { readonly kind: "ok"; readonly apps: readonly InstalledApp[] }
  | { readonly kind: "error"; readonly error: QueryError };

export class TransportError extends Error {}

function cell(value: string): string {
  if (value.length % 2 !== 0 || /[^0-9a-f]/.test(value)) {
    throw new TransportError("invalid v0.1 response cell");
  }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.from(value, "hex"));
}

function parse(output: Buffer): Result {
  const lines = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(output).split("\n");
  if (lines.pop() !== "") throw new TransportError("truncated v0.1 response");
  const header = lines.shift()?.split("\t");
  if (header?.[0] === WIRE_VERSION && header[1] === "error" &&
      header.length === 3 && lines.length === 0 && errors.has(header[2])) {
    return { kind: "error", error: header[2] as QueryError };
  }
  if (header?.[0] !== WIRE_VERSION || header[1] !== "ok" || header.length !== 2 || lines.length > 8) {
    throw new TransportError("unexpected v0.1 response header");
  }
  return { kind: "ok", apps: lines.map((line) => {
    const parts = line.split("\t");
    if (parts[0] !== "row" || parts.length !== 10) {
      throw new TransportError("invalid v0.1 response row");
    }
    return new InstalledApp(cell(parts[1]), cell(parts[2]), cell(parts[3]), new Provenance(cell(parts[4]), cell(parts[5]), cell(parts[6]), cell(parts[7]), cell(parts[8]), cell(parts[9])));
  }) };
}

export class DeviceAppClient {
  private readonly executable: string;

  constructor(executable: string) {
    this.executable = resolve(executable);
  }

  installedApps(device: DeviceId, scope: ScopeId, basis: SnapshotBasis): Result {
    if (!(device instanceof DeviceId) || !(scope instanceof ScopeId) || !(basis instanceof SnapshotBasis)) {
      throw new TypeError("expected DeviceId, ScopeId and SnapshotBasis");
    }
    const values = [device.value, scope.value, basis.root, basis.snapshot, basis.source];
    if (values.some((value) => typeof value !== "string")) throw new TypeError("wire arguments must be strings");
    try {
      const result = spawnSync(this.executable, ["--wire", WIRE_VERSION, ...values], {
        env: { PATH: "/nonexistent", LANG: "C", KEXE_ALLOW: "37,38" },
        stdio: ["ignore", "pipe", "pipe"], maxBuffer: MAX_OUTPUT, timeout: 15_000, killSignal: "SIGKILL",
      });
      if (result.error || result.status !== 0 || result.stderr.length !== 0) {
        throw new TransportError("local native process refused or exceeded bounds");
      }
      return parse(result.stdout);
    } catch (error) {
      if (error instanceof TransportError) throw error;
      throw new TransportError("local native transport failed", { cause: error });
    }
  }
}
