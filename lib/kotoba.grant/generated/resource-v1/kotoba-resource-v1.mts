// Generated from lib/kotoba.grant/resources/aiueos/resource_ontology_v1.edn by scripts/gen_resource_ontology.py. Do not edit.

export const VERSION = "kotoba.resource.v1";

export const RESOURCE_KINDS = [
  "app/install",
  "app/launch",
  "app/local-state",
  "app/run-foreground",
  "audit/write",
  "awai-fs/delete",
  "awai-fs/read",
  "awai-fs/write",
  "clipboard/read",
  "clipboard/write",
  "clock/monotonic",
  "clock/now",
  "cpu/fuel",
  "device/info",
  "device/io",
  "display/capture",
  "display/frame",
  "display/host",
  "dma/map",
  "dom/event",
  "dom/render",
  "file/pick",
  "file/save-as",
  "framebuffer/present",
  "fs/open",
  "fs/read",
  "fs/write",
  "hash/sha256",
  "host/execute",
  "http/get-stream",
  "http/post",
  "identity/sign",
  "identity/verify",
  "inference/local",
  "input/event",
  "irq/subscribe",
  "kagi/reveal",
  "kagi/sign",
  "keyboard/host",
  "keyboard/key",
  "keyboard/type",
  "log/read",
  "log/write",
  "memory/pages",
  "microphone/capture",
  "mmio/map",
  "model/download",
  "net/connect",
  "net/fetch",
  "net/local",
  "net/state",
  "object/compare-and-set-ref",
  "object/get-stream",
  "object/put-block",
  "pci/config",
  "pointer/click",
  "pointer/host",
  "pointer/move",
  "pointer/wheel",
  "process/spawn",
  "random/bytes",
  "service/operation",
  "share/send",
  "storage/kv",
  "topic/publish",
  "topic/subscribe",
  "window/focus",
] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export const CATEGORIES = [
  "compute",
  "device",
  "sensor",
  "surface",
  "data",
  "network",
  "identity",
  "external-service",
  "lifecycle",
  "system",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const EFFECT_CLASSES = [
  "device-io",
  "network",
  "persistent-write",
  "process-spawn",
  "secrets",
  "storage",
] as const;
export type EffectClass = (typeof EFFECT_CLASSES)[number];

export const PLATFORMS = [
  "grant-code",
  "aiueos-guest",
  "aiueos-manifest",
  "awai-descriptor",
  "awai-tauri",
  "awai-android-permission",
  "awai-selinux",
] as const;
export type Platform = (typeof PLATFORMS)[number];

export const RESOURCE_KIND_INFO: Readonly<Record<ResourceKind, { readonly category: Category; readonly status: "existing" | "proposed" }>> = {
  "app/install": { category: "lifecycle", status: "proposed" },
  "app/launch": { category: "lifecycle", status: "proposed" },
  "app/local-state": { category: "data", status: "proposed" },
  "app/run-foreground": { category: "lifecycle", status: "proposed" },
  "audit/write": { category: "system", status: "existing" },
  "awai-fs/delete": { category: "data", status: "proposed" },
  "awai-fs/read": { category: "data", status: "proposed" },
  "awai-fs/write": { category: "data", status: "proposed" },
  "clipboard/read": { category: "data", status: "existing" },
  "clipboard/write": { category: "data", status: "existing" },
  "clock/monotonic": { category: "system", status: "existing" },
  "clock/now": { category: "system", status: "existing" },
  "cpu/fuel": { category: "compute", status: "proposed" },
  "device/info": { category: "device", status: "proposed" },
  "device/io": { category: "device", status: "existing" },
  "display/capture": { category: "surface", status: "proposed" },
  "display/frame": { category: "surface", status: "existing" },
  "display/host": { category: "surface", status: "existing" },
  "dma/map": { category: "device", status: "existing" },
  "dom/event": { category: "surface", status: "existing" },
  "dom/render": { category: "surface", status: "existing" },
  "file/pick": { category: "data", status: "proposed" },
  "file/save-as": { category: "data", status: "proposed" },
  "framebuffer/present": { category: "surface", status: "existing" },
  "fs/open": { category: "data", status: "existing" },
  "fs/read": { category: "data", status: "existing" },
  "fs/write": { category: "data", status: "existing" },
  "hash/sha256": { category: "system", status: "existing" },
  "host/execute": { category: "compute", status: "existing" },
  "http/get-stream": { category: "network", status: "existing" },
  "http/post": { category: "network", status: "existing" },
  "identity/sign": { category: "identity", status: "existing" },
  "identity/verify": { category: "identity", status: "existing" },
  "inference/local": { category: "compute", status: "proposed" },
  "input/event": { category: "surface", status: "existing" },
  "irq/subscribe": { category: "device", status: "existing" },
  "kagi/reveal": { category: "identity", status: "existing" },
  "kagi/sign": { category: "identity", status: "existing" },
  "keyboard/host": { category: "surface", status: "existing" },
  "keyboard/key": { category: "surface", status: "existing" },
  "keyboard/type": { category: "surface", status: "existing" },
  "log/read": { category: "system", status: "existing" },
  "log/write": { category: "system", status: "existing" },
  "memory/pages": { category: "compute", status: "proposed" },
  "microphone/capture": { category: "sensor", status: "proposed" },
  "mmio/map": { category: "device", status: "existing" },
  "model/download": { category: "external-service", status: "proposed" },
  "net/connect": { category: "network", status: "proposed" },
  "net/fetch": { category: "network", status: "existing" },
  "net/local": { category: "network", status: "proposed" },
  "net/state": { category: "network", status: "proposed" },
  "object/compare-and-set-ref": { category: "network", status: "existing" },
  "object/get-stream": { category: "network", status: "existing" },
  "object/put-block": { category: "network", status: "existing" },
  "pci/config": { category: "device", status: "existing" },
  "pointer/click": { category: "surface", status: "existing" },
  "pointer/host": { category: "surface", status: "existing" },
  "pointer/move": { category: "surface", status: "existing" },
  "pointer/wheel": { category: "surface", status: "existing" },
  "process/spawn": { category: "compute", status: "existing" },
  "random/bytes": { category: "system", status: "existing" },
  "service/operation": { category: "external-service", status: "proposed" },
  "share/send": { category: "data", status: "proposed" },
  "storage/kv": { category: "data", status: "existing" },
  "topic/publish": { category: "network", status: "existing" },
  "topic/subscribe": { category: "network", status: "existing" },
  "window/focus": { category: "surface", status: "existing" },
};

export const EFFECTS: Readonly<Record<EffectClass, ReadonlyArray<ResourceKind>>> = {
  "device-io": ["device/io", "pci/config", "dma/map", "irq/subscribe", "mmio/map"],
  "network": ["net/fetch", "http/get-stream", "object/get-stream", "object/put-block", "object/compare-and-set-ref"],
  "persistent-write": ["storage/kv", "fs/write", "object/put-block", "object/compare-and-set-ref", "awai-fs/write", "awai-fs/delete"],
  "process-spawn": ["process/spawn", "host/execute"],
  "secrets": ["kagi/reveal", "kagi/sign"],
  "storage": ["storage/kv", "fs/open", "fs/read", "fs/write", "awai-fs/read", "awai-fs/write", "awai-fs/delete"],
};

/** Who acts: a person (DID), device, node, app, dapp, bot, component or guest. */
export interface Principal {
  readonly "principal/id": string;
  readonly "principal/kind": string;
  readonly "principal/authenticated?": boolean;
  readonly "principal/account"?: string;
  readonly "principal/tenant"?: string;
  readonly "principal/authn-method"?: string;
  readonly "principal/assurance"?: "anonymous" | "low" | "substantial" | "high";
  readonly "principal/delegator"?: string;
}

/** A concrete instance of a kind: a topic id, a kagi:// reference, a store, an endpoint origin, a device node. grant's own resource selectors ([:object/id "bafy..."] in :grant/resources) are unchanged. */
export interface Resource {
  readonly "resource/kind": ResourceKind;
  readonly "resource/id": string;
}

/** An action on a kind and its effect classes. grant.authority's :intent/action and the descriptor's operations project onto it. */
export interface Operation {
  readonly "operation/kind": ResourceKind;
  readonly "operation/action": string;
  readonly "operation/effects": ReadonlyArray<EffectClass>;
}

/** subject x actions x resources, with audience, tenant, validity, parent and limits. */
export interface Grant {
  readonly "grant/id": string;
  readonly "grant/subject": string;
  readonly "grant/actions": ReadonlyArray<string>;
  readonly "grant/resources": ReadonlyArray<unknown>;
  readonly "grant/audience"?: string;
  readonly "grant/tenant"?: string;
  readonly "grant/not-before"?: number;
  readonly "grant/expires-at"?: number;
  readonly "grant/revoked?"?: boolean;
  readonly "grant/parent"?: string;
  readonly "grant/limits"?: Record<string, unknown>;
}

/** A record of what the user was shown and approved: operation, service, endpoint, data categories. It records an approval; it never creates or broadens one. Consent itself stays with the canonical client-runtime broker (each-operation). */
export interface Consent {
  readonly "consent/principal": string;
  readonly "consent/operation": Operation;
  readonly "consent/service": string;
  readonly "consent/endpoint": string;
  readonly "consent/data-categories": ReadonlyArray<string>;
  readonly "consent/disclosure-cid": string;
  readonly "consent/at": number;
}

/** allow, deny or challenge with a reason. The aiueos policy shapes (:grant / :deny) are unified in Phase 2. */
export interface Decision {
  readonly "decision/status": "allow" | "deny" | "challenge";
  readonly "decision/reason": string;
  readonly "decision/detail"?: unknown;
  readonly "decision/missing"?: unknown;
  readonly "decision/grant-ids"?: ReadonlyArray<string>;
  readonly "decision/runtime-capability-spec"?: Record<string, unknown>;
  readonly "decision/trust-policy-cid"?: string;
  readonly "decision/trust-intent-cid"?: string;
  readonly "decision/trust-epoch-cid"?: string;
  readonly "decision/trust-basis-cid"?: string;
  readonly "decision/trust-claim-cids"?: ReadonlyArray<string>;
}

/** The record of a decision and its outcome; CIDs point at intent, code and policy. */
export interface Receipt {
  readonly "receipt/intent-cid": string;
  readonly "receipt/principal": string;
  readonly "receipt/actor": string;
  readonly "receipt/code-cid": string;
  readonly "receipt/policy-cid": string;
  readonly "receipt/grant-cids": ReadonlyArray<string>;
  readonly "receipt/decision": Decision;
  readonly "receipt/outcome": Record<string, unknown>;
  readonly "receipt/basis": unknown;
  readonly "receipt/provider": string;
  readonly "receipt/at": number;
}

/** A kind bound to a platform term: an aiueos host import, an Android permission, an SELinux type, a Tauri capability. The crosswalk's mapped entries are PlatformBindings (source -> platform, term, maps-to -> kinds). */
export interface PlatformBinding {
  readonly "binding/platform": Platform;
  readonly "binding/term": string;
  readonly "binding/kinds": ReadonlyArray<ResourceKind>;
  readonly "binding/source-rev"?: string;
}

/** A limit on a kind: memory pages, fuel, host calls, storage bytes. :aiueos/quota, :aiueos/limits, :grant/limits and the descriptor's quota-bytes project onto it. */
export interface Quota {
  readonly "quota/kind": ResourceKind;
  readonly "quota/limit": number;
  readonly "quota/unit": "pages" | "fuel" | "calls" | "bytes" | "count";
}
