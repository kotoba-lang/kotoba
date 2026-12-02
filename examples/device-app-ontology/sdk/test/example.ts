import { readFileSync } from "node:fs";
import { DeviceAppClient, DeviceId, ScopeId, SnapshotBasis } from "../generated/typescript/index";

const [executable, deviceId, scopeId, root, snapshot, source] = process.argv.slice(2);
const client = new DeviceAppClient(executable);
const basis = new SnapshotBasis(root, readFileSync(snapshot, "utf8"), readFileSync(source, "utf8"));
const scope = new ScopeId(scopeId);

if (deviceId === "--wrong-type") {
  try {
    // @ts-expect-error ScopeId cannot stand in for DeviceId.
    client.installedApps(scope, scope, basis);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    console.log("PASS_TYPESCRIPT_WRONG_TYPE");
    process.exit(0);
  }
  throw new Error("ScopeId accepted as DeviceId");
}

const result = client.installedApps(new DeviceId(deviceId), scope, basis);
console.log(JSON.stringify(result.kind === "ok" ? { ok: result.apps } : { error: result.error }));
