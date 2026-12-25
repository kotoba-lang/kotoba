// A loopback EN test deployment, one operating system process per replica.
//
//   npm ci && node devnet/run-devnet.mts [--out <evidence.json>]
//
// Starts four replica processes and one process for the agents, lets the
// agents run the scenario in engi/devnet/client.cljk, and prints (or writes)
// what each replica answered. No real money, no chain, no key on disk.
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { engiDir, kbbArgs } from "./kbb.mts";

const REPLICAS = 4;

export type Fork = { height: number; head: string; "claimed-prev": string; attempt: string; seq: number };
export type ReplicaAnswer = {
  did: string; pid: number; height: number; blockHash: string; stateRoot: string;
  heads: Record<string, { entry: string; seq: number } | null>;
  forks: Record<string, Fork[]>;
  balances: Record<string, number>;
  orderedBlocks: Array<{ height: number; blockHash: string; proposals: string[]; certificateSignatures: number }>;
  refusedBlocks: Array<{ height: number; proposer: string; refusal: { id?: string; reason: string } }>;
  equivocations: number;
};
export type Evidence = {
  schema: string; recordedAt: string; durationMs: number; command: string;
  processes: Array<{ role: string; pid: number; port?: number }>;
  chainId: string; clientPid: number;
  agents: Record<"alice" | "bob" | "carol", string>;
  creditLimits: Record<string, number>;
  entries: Record<"sharedHead" | "committedDebit" | "committedCredit" | "secondAdvanceFromSharedHead" | "overFloorDebit", string>;
  replicas: ReplicaAnswer[];
};

const start = (namespace: string, args: string): ChildProcess =>
  spawn(process.execPath,
    kbbArgs(`(require '[${namespace} :as n]) (do (n/main ${args}) nil)`, [path.join(engiDir, "devnet")]),
    { cwd: engiDir, stdio: ["ignore", "pipe", "inherit"] });

/** The first JSON line a process prints; rejects if it exits before that. */
const firstJson = (child: ChildProcess, name: string): Promise<any> => new Promise((resolve, reject) => {
  createInterface({ input: child.stdout! }).on("line", (line) => {
    if (line.startsWith("{")) resolve(JSON.parse(line)); else console.error(`${name}: ${line}`);
  });
  child.once("error", reject);
  child.once("exit", (code) => reject(new Error(`${name} exited with ${code} before it answered`)));
});

export async function runDevnet(): Promise<Evidence> {
  const began = Date.now();
  const children: ChildProcess[] = [];
  const stop = (): void => { for (const child of children) child.kill("SIGKILL"); };
  process.once("exit", stop);
  try {
    const replicas = await Promise.all(Array.from({ length: REPLICAS }, (_, i) => {
      const child = start("engi.devnet.replica", "");
      children.push(child);
      return firstJson(child, `replica ${i}`) as Promise<{ port: number; pid: number; did: string }>;
    }));
    const urls = replicas.map(({ port }) => `"http://127.0.0.1:${port}"`).join(" ");
    const client = start("engi.devnet.client", `[${urls}]`);
    children.push(client);
    const result = await firstJson(client, "client");
    return {
      schema: "kotoba.engi.ordered-devnet-run.v1",
      recordedAt: new Date(began).toISOString(),
      durationMs: Date.now() - began,
      command: "node devnet/run-devnet.mts",
      processes: [
        ...replicas.map(({ pid, port }) => ({ role: "replica", pid, port })),
        { role: "client", pid: result.clientPid },
      ],
      ...result,
    };
  } finally {
    stop();
    process.off("exit", stop);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const evidence = JSON.stringify(await runDevnet(), null, 2) + "\n";
  const out = process.argv.indexOf("--out");
  if (out > 0) fs.writeFileSync(process.argv[out + 1], evidence); else process.stdout.write(evidence);
}
