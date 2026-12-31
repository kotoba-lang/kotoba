// Argument builders for core, flat-record, relay, RTL8125, browser, and IME
// AIUEOS contracts (matches os/aiueos/scripts/verify-admissions.cljk,
// KOTOBA-1047 device-worker-digest, and JUN-708 relay-hello native ABIs).
import { createHash } from "node:crypto";
import path from "node:path";
import {
  asciiBytes,
  asBigInt,
  asMap,
  asNum,
  asStr,
  asVec,
  beBytes,
  type ContractSpec,
  ednBytes,
  type EdnValue,
  hasKey,
  hexToBytes,
  kwName,
  mapGet,
  type MemoryExpect,
  type MemoryPatch,
  messageBytes,
  type PreparedVector,
  putSlot,
  writeAt,
  writeBe,
  writeLe,
} from "./edn.mts";

const fullPatch = (image: Uint8Array): MemoryPatch[] =>
  image.length > 0 ? [{ offset: 0, bytes: image }] : [];

const digestTokens = (v: EdnValue): bigint[] => {
  const tokVal = mapGet(v, "tokens");
  const kw = kwName(tokVal);
  if (kw === "range-100-163") return Array.from({ length: 64 }, (_, i) => BigInt(100 + i));
  if (kw === "range-1-20") return Array.from({ length: 20 }, (_, i) => BigInt(1 + i));
  return asVec(tokVal).map((x) => asBigInt(x));
};

const prepareRegions = (contract: EdnValue, v: EdnValue, spec: ContractSpec): PreparedVector => {
  const mem = mapGet(mapGet(contract, "verification"), "memory");
  const imgBytes = asNum(mapGet(mem, "image-bytes"));
  const regions = mapGet(mem, "regions");
  const name = kwName(mapGet(v, "name")) ?? "unnamed";
  const regionAt = (key: string): number => {
    const val = mapGet(regions, key);
    if (val === undefined) throw new Error(`${spec.contractFile}:${name}: unknown region :${key}`);
    return asNum(val);
  };
  const patches: MemoryPatch[] = asVec(mapGet(v, "seed")).map((entry) => ({
    offset: asNum(mapGet(entry, "offset")),
    bytes: ednBytes(entry),
  }));
  const args = asVec(mapGet(v, "args")).map((a): string => {
    const kw = kwName(a);
    if (kw !== undefined) return `@${regionAt(kw)}`;
    if (typeof a === "object" && a !== null && a.kind === "vec") {
      const reg = kwName(a.items[0]);
      if (reg === undefined) throw new Error(`${spec.contractFile}:${name}: invalid region offset arg`);
      return `@${regionAt(reg) + asNum(a.items[1])}`;
    }
    return String(asBigInt(a));
  });
  // JUN-708 native ABI appends mac-length (6) after mac.
  if (spec.contractFile === "relay-hello-v1.edn") args.push("6");
  const expectMemory: MemoryExpect[] = asVec(mapGet(v, "expect-memory")).map((e) => ({
    label: kwName(mapGet(e, "label")) ?? "mem",
    offset: asNum(mapGet(e, "offset")),
    bytes: ednBytes(e),
  }));
  let imageBytes = imgBytes;
  for (const p of patches) imageBytes = Math.max(imageBytes, p.offset + p.bytes.length);
  for (const e of expectMemory) imageBytes = Math.max(imageBytes, e.offset + e.bytes.length);
  return {
    vectorName: name,
    imageBytes,
    patches,
    steps: [{ symbol: spec.symbol, args, expected: asBigInt(mapGet(v, "expected")), expectMemory }],
  };
};

const prepareBrowserImeV2 = (
  contract: EdnValue,
  v: EdnValue,
  spec: ContractSpec,
  dictSlot: number,
): PreparedVector => {
  const mem = mapGet(mapGet(contract, "verification"), "memory");
  const imgBytes = asNum(mapGet(mem, "image-bytes"));
  const dictBytes = asNum(mapGet(mem, "dictionary-bytes"));
  const clipOff = imgBytes + dictBytes;
  const totalBytes = clipOff + 260;
  const name = kwName(mapGet(v, "name")) ?? "unnamed";
  const patches: MemoryPatch[] = [];
  for (const s of asVec(mapGet(v, "seed"))) {
    patches.push({ offset: asNum(mapGet(s, "offset")), bytes: hexToBytes(asStr(mapGet(s, "hex"))) });
  }
  for (const dp of asVec(mapGet(v, "dictionary-patch"))) {
    const pair = asVec(dp);
    patches.push({ offset: imgBytes + asNum(pair[0]), bytes: hexToBytes(asStr(pair[1])) });
  }
  const clipHex = mapGet(v, "clipboard");
  if (typeof clipHex === "string") {
    patches.push({ offset: clipOff, bytes: hexToBytes(clipHex) });
  }
  const named = (x: EdnValue): string => {
    const kw = kwName(x);
    if (kw === "surface") return "@0";
    if (kw === "dictionary") return `@${imgBytes}`;
    if (kw === "dictionary-bytes") return String(dictBytes);
    if (kw === "clipboard") return `@${clipOff}`;
    return String(asBigInt(x));
  };
  const steps = asVec(mapGet(v, "steps")).map((st) => {
    const a = asVec(mapGet(st, "args"));
    let args: string[];
    if (a.length === 2) {
      args = ["@0", "8192", `@${imgBytes}`, String(dictBytes), String(4n * asBigInt(a[0]) + asBigInt(a[1]))];
    } else if (a.length === 4) {
      args = [named(a[0]), named(a[1]), `@${imgBytes}`, String(dictBytes), String(4n * asBigInt(a[2]) + asBigInt(a[3]))];
    } else if (a.length === 6) {
      args = [named(a[0]), named(a[1]), named(a[2]), named(a[3]), String(4n * asBigInt(a[4]) + asBigInt(a[5]))];
    } else {
      args = a.map(named);
    }
    const expectMemory: MemoryExpect[] = asVec(mapGet(st, "expect-memory")).map((e) => ({
      label: kwName(mapGet(e, "label")) ?? "mem",
      offset: asNum(mapGet(e, "offset")),
      bytes: hexToBytes(asStr(mapGet(e, "hex"))),
    }));
    return { symbol: spec.symbol, args, expected: asBigInt(mapGet(st, "expected")), expectMemory };
  });
  return {
    vectorName: name,
    imageBytes: totalBytes,
    copyFileSlot: { slot: dictSlot, offset: imgBytes },
    patches,
    steps,
  };
};

export const resolveContractFile = (osDir: string, rel: string): string => {
  const trimmed = rel.replace(/^os\/aiueos\//, "");
  return path.join(osDir, trimmed);
};

export const prepareCoreVector = (
  contract: EdnValue,
  v: EdnValue,
  spec: ContractSpec,
  dictSlot = 0,
): PreparedVector | null => {
  const fmt = kwName(mapGet(contract, "format"));
  const mem = mapGet(mapGet(contract, "verification"), "memory");
  const name = kwName(mapGet(v, "name")) ?? "unnamed";

  if (
    fmt === "aiueos.flat-record/v1" ||
    fmt === "aiueos.relay-line/v1" ||
    fmt === "aiueos.rtl8125/v1" ||
    fmt === "aiueos.browser-frame/v1" ||
    fmt === "aiueos.browser-reduce/v1" ||
    fmt === "aiueos.browser-damage/v1" ||
    fmt === "aiueos.browser-frame2/v1"
  ) {
    return prepareRegions(contract, v, spec);
  }

  if (fmt === "aiueos.browser-ime/v2") {
    return prepareBrowserImeV2(contract, v, spec, dictSlot);
  }

  const imgBytes = asNum(mapGet(mem, "image-bytes"));

  if (fmt === "aiueos.sha256-stream/v1") {
    const stOff = asNum(mapGet(mem, "st-offset"));
    const srcOff = asNum(mapGet(mem, "src-offset"));
    const defaultStLen = asBigInt(mapGet(mapGet(contract, "st"), "bytes"), 512n);
    const msg = messageBytes(v);
    const steps = asVec(mapGet(v, "steps")).map((st) => {
      const sArgs = asVec(mapGet(st, "args")).map((x) => asBigInt(x));
      const mode = sArgs[0];
      const srcDelta = sArgs.length >= 2 ? Number(sArgs[1]) : 0;
      const srcLen = sArgs.length >= 3 ? sArgs[2] : 0n;
      const stLen = sArgs.length >= 4 ? sArgs[3] : defaultStLen;
      return {
        symbol: spec.symbol,
        args: [String(mode), `@${stOff}`, String(stLen), `@${srcOff + srcDelta}`, String(srcLen)],
        expected: asBigInt(mapGet(st, "expected")),
        expectMemory: asVec(mapGet(st, "expect-memory")).map((m) => ({
          label: kwName(mapGet(m, "label")) ?? "mem",
          offset: asNum(mapGet(m, "offset")),
          bytes: hexToBytes(asStr(mapGet(m, "hex"))),
        })),
      };
    });
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: msg.length > 0 ? [{ offset: srcOff, bytes: msg }] : [],
      steps,
    };
  }

  const image = new Uint8Array(imgBytes);
  const expected = asBigInt(mapGet(v, "expected"));
  const expectMemory: MemoryExpect[] = [];

  if (fmt === "aiueos.sha256-region/v1") {
    const stOff = asNum(mapGet(mem, "st-offset"));
    const srcOff = asNum(mapGet(mem, "src-offset"));
    const msg = messageBytes(v);
    writeAt(image, srcOff, msg);
    const stLen = hasKey(v, "st-len") ? asBigInt(mapGet(v, "st-len")) : asBigInt(mapGet(mapGet(contract, "st"), "bytes"), 512n);
    const srcLen = hasKey(v, "src-len") ? asBigInt(mapGet(v, "src-len")) : BigInt(msg.length);
    const dh = mapGet(v, "digest-hex");
    if (typeof dh === "string") expectMemory.push({ label: "digest", offset: stOff + 424, bytes: hexToBytes(dh) });
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: msg.length > 0 ? [{ offset: srcOff, bytes: msg }] : [],
      steps: [{ symbol: spec.symbol, args: [`@${stOff}`, String(stLen), `@${srcOff}`, String(srcLen)], expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.device-worker-digest/v1") {
    const stOff = asNum(mapGet(mem, "st-offset"));
    const tokOff = asNum(mapGet(mem, "tok-offset"));
    const tokens = digestTokens(v);
    const maxTokOff = asNum(mapGet(mapGet(mapGet(contract, "st"), "caller-writes"), "max-tokens"));
    const tokBuf = new Uint8Array(tokens.length * 4);
    for (let i = 0; i < tokens.length; i++) writeBe(tokBuf, i * 4, tokens[i], 4);
    const maxBuf = beBytes(asBigInt(mapGet(v, "max-tokens"), 0n), 4);
    const stLen = hasKey(v, "st-len") ? asBigInt(mapGet(v, "st-len")) : asBigInt(mapGet(mapGet(contract, "st"), "bytes"), 512n);
    const tokCount = hasKey(v, "tok-count") ? asBigInt(mapGet(v, "tok-count")) : BigInt(tokens.length);
    const tokBytes = tokCount > 0n ? tokCount * 4n : 0n;
    const dh = mapGet(v, "digest-hex");
    if (typeof dh === "string") expectMemory.push({ label: "digest", offset: stOff + 424, bytes: hexToBytes(dh) });
    const patches: MemoryPatch[] = [{ offset: stOff + maxTokOff, bytes: maxBuf }];
    if (tokBuf.length > 0) patches.push({ offset: tokOff, bytes: tokBuf });
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches,
      steps: [{ symbol: spec.symbol, args: [`@${stOff}`, String(stLen), `@${tokOff}`, String(tokBytes), String(tokCount)], expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.hkdf-sha256/v1") {
    const ctxOff = asNum(mapGet(mem, "ctx-offset"));
    const key = hexToBytes(asStr(mapGet(v, "key-hex")));
    const label = hexToBytes(asStr(mapGet(v, "label-hex")));
    const context = hexToBytes(asStr(mapGet(v, "context-hex")));
    writeAt(image, ctxOff, key);
    image[ctxOff + 96] = asNum(mapGet(v, "key-len-override"), key.length);
    image[ctxOff + 97] = asNum(mapGet(v, "label-len-override"), label.length);
    image[ctxOff + 98] = asNum(mapGet(v, "context-len-override"), context.length);
    image[ctxOff + 99] = asNum(mapGet(v, "out-len"), 32);
    writeAt(image, ctxOff + 112, label);
    writeAt(image, ctxOff + 128, context);
    const ctxLen = asBigInt(mapGet(v, "ctx-len"), asBigInt(mapGet(mapGet(contract, "ctx"), "bytes")));
    const mode = asBigInt(mapGet(v, "mode"));
    const outHex = mapGet(v, "expect-out-hex");
    if (typeof outHex === "string") expectMemory.push({ label: "out", offset: ctxOff + 64, bytes: hexToBytes(outHex) });
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: fullPatch(image),
      steps: [{ symbol: spec.symbol, args: [`@${ctxOff}`, String(ctxLen), String(mode)], expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.aes128-gcm/v1") {
    const ctxOff = asNum(mapGet(mem, "ctx-offset"));
    const dataOff = asNum(mapGet(mem, "data-offset"));
    const aad = hexToBytes(asStr(mapGet(v, "aad-hex")));
    const data = hexToBytes(asStr(mapGet(v, "data-hex")));
    const aadLen = asNum(mapGet(v, "aad-len-override"), aad.length);
    const dataLen = asBigInt(mapGet(v, "data-len-override"), BigInt(data.length));
    writeAt(image, ctxOff, hexToBytes(asStr(mapGet(v, "key-hex"))));
    writeAt(image, ctxOff + 16, hexToBytes(asStr(mapGet(v, "nonce-hex"))));
    image[ctxOff + 28] = aadLen;
    writeAt(image, ctxOff + 32, hexToBytes(asStr(mapGet(v, "tag-hex"))));
    writeAt(image, ctxOff + 64, aad);
    writeAt(image, dataOff, data);
    const ctxLen = asBigInt(mapGet(v, "ctx-len"), asBigInt(mapGet(mapGet(contract, "ctx"), "bytes")));
    const mode = asBigInt(mapGet(v, "mode"));
    const dataPtr = hasKey(v, "data-base-override") ? String(asBigInt(mapGet(v, "data-base-override"))) : `@${dataOff}`;
    const ed = mapGet(v, "expect-data-hex");
    if (typeof ed === "string") expectMemory.push({ label: "data", offset: dataOff, bytes: hexToBytes(ed) });
    const et = mapGet(v, "expect-tag-hex");
    if (typeof et === "string") expectMemory.push({ label: "tag", offset: ctxOff + 32, bytes: hexToBytes(et) });
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: fullPatch(image),
      steps: [{ symbol: spec.symbol, args: [`@${ctxOff}`, String(ctxLen), dataPtr, String(dataLen), String(mode)], expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.tls13-record/v1") {
    const ctxOff = asNum(mapGet(mem, "ctx-offset"));
    const recOff = asNum(mapGet(mem, "rec-offset"));
    const rec = hexToBytes(asStr(mapGet(v, "record-hex")));
    const pt = hexToBytes(asStr(mapGet(v, "plaintext-hex")));
    const mode = asNum(mapGet(v, "mode"));
    const fillBytes = mapGet(v, "record-fill-bytes");
    const recImgLen = fillBytes !== undefined ? asNum(fillBytes) : rec.length;
    const ptLen = asBigInt(mapGet(v, "plaintext-length-override"), BigInt(pt.length));
    const recLen = asBigInt(mapGet(v, "rec-len"), mode === 1 ? BigInt(22 + pt.length) : BigInt(recImgLen));
    writeAt(image, ctxOff, hexToBytes(asStr(mapGet(v, "key-hex"))));
    writeAt(image, ctxOff + 16, hexToBytes(asStr(mapGet(v, "iv-hex"))));
    writeBe(image, ctxOff + 48, asBigInt(mapGet(v, "sequence"), 0n), 8);
    image[ctxOff + 56] = asNum(mapGet(v, "content-type"), 0);
    writeBe(image, ctxOff + 58, ptLen, 2);
    writeAt(image, recOff, rec);
    if (mode === 1) writeAt(image, recOff + 5, pt);
    const ctxLen = asBigInt(mapGet(v, "ctx-len"), asBigInt(mapGet(mapGet(contract, "ctx"), "bytes")));
    const er = mapGet(v, "expect-record-hex");
    if (typeof er === "string") expectMemory.push({ label: "record", offset: recOff, bytes: hexToBytes(er) });
    const ep = mapGet(v, "expect-plaintext-hex");
    if (typeof ep === "string") expectMemory.push({ label: "plaintext", offset: recOff + 5, bytes: hexToBytes(ep) });
    const ect = mapGet(v, "expect-content-type");
    if (ect !== undefined) expectMemory.push({ label: "content-type", offset: ctxOff + 56, bytes: new Uint8Array([asNum(ect)]) });
    const epl = mapGet(v, "expect-plaintext-length");
    if (epl !== undefined) expectMemory.push({ label: "plaintext-length", offset: ctxOff + 58, bytes: beBytes(asBigInt(epl), 2) });
    const erl = mapGet(v, "expect-record-length");
    if (erl !== undefined) expectMemory.push({ label: "record-length", offset: ctxOff + 60, bytes: beBytes(asBigInt(erl), 2) });
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: fullPatch(image),
      steps: [{ symbol: spec.symbol, args: [`@${ctxOff}`, String(ctxLen), `@${recOff}`, String(recLen), String(mode)], expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.device-worker-canonical/v1") {
    const ctx = mapGet(contract, "ctx");
    const fixture = mapGet(contract, "fixture");
    const ctxOff = asNum(mapGet(mem, "ctx-offset"));
    const outOff = asNum(mapGet(mem, "out-offset"));
    const field = (k: string): EdnValue | undefined => (mapGet(v, k) !== undefined ? mapGet(v, k) : mapGet(fixture, k));
    const opCode = mapGet(v, "operation-code") ?? mapGet(mapGet(contract, "operations"), kwName(field("operation")) ?? "");
    const stopCode = mapGet(v, "stop-reason-code") ?? mapGet(mapGet(contract, "stop-reasons"), kwName(field("stop-reason")) ?? "");
    image[ctxOff + asNum(mapGet(mapGet(ctx, "protocol"), "offset"))] = asNum(field("protocol"));
    image[ctxOff + asNum(mapGet(mapGet(ctx, "operation"), "offset"))] = asNum(opCode);
    image[ctxOff + asNum(mapGet(mapGet(ctx, "stop-reason"), "offset"))] = asNum(stopCode);
    for (const [k, off] of asMap(mapGet(ctx, "numbers")).entries) {
      writeBe(image, ctxOff + asNum(off), asBigInt(field(kwName(k) ?? ""), 0n), 8);
    }
    for (const [k, specVal] of asMap(mapGet(ctx, "text")).entries) {
      const [off, width] = asVec(specVal);
      const s = asStr(field(kwName(k) ?? ""));
      if (s.length > 0 && s.length !== asNum(width)) throw new Error(`field ${kwName(k)} width mismatch`);
      writeAt(image, ctxOff + asNum(off), asciiBytes(s));
    }
    const ctxLen = asBigInt(mapGet(v, "ctx-len"), asBigInt(mapGet(ctx, "bytes")));
    const outCap = asBigInt(mapGet(v, "out-cap"), asBigInt(mapGet(mapGet(contract, "out"), "bytes")));
    const lines = asVec(mapGet(v, "expect-lines")).map((l) => asStr(l));
    if (lines.length > 0) {
      const joined = lines.join("\n");
      if (expected > 0n && BigInt(joined.length) !== expected) throw new Error(`${name}: expected length ${expected} != ${joined.length}`);
      expectMemory.push({ label: "canonical", offset: outOff, bytes: asciiBytes(joined) });
    }
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: fullPatch(image),
      steps: [{ symbol: spec.symbol, args: [`@${ctxOff}`, String(ctxLen), `@${outOff}`, String(outCap)], expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.install-intent-admit/v1") {
    const layout = mapGet(mapGet(contract, "envelope"), "layout");
    const cap = asVec(mapGet(v, "capacity"));
    const minGb = asBigInt(cap[0]), maxGb = asBigInt(cap[1]), probedGb = asBigInt(cap[2]);
    const now = asBigInt(mapGet(v, "now-ms"), 1757900000000n);
    const expires = now + asBigInt(mapGet(v, "expires-in-minutes"), 60n) * 60000n;
    const corrupt = kwName(mapGet(v, "corrupt"));
    const relDigest = new Uint8Array(32);
    if (corrupt === "intent-release-digest") relDigest[1] = 0xff;
    const salt = "0123456789abcdef";
    const boundSerial = mapGet(v, "serial");
    const probedSerial = hasKey(v, "probe-serial") ? asStr(mapGet(v, "probe-serial")) : asStr(boundSerial);
    const serialSlot = new Uint8Array(64).fill(32);
    writeAt(serialSlot, 0, asciiBytes(probedSerial));
    writeLe(image, asNum(mapGet(layout, "expires-ms")), expires, 8);
    writeLe(image, asNum(mapGet(layout, "now-ms")), now, 8);
    writeAt(image, asNum(mapGet(layout, "intent-release-disk-sha256")), relDigest);
    writeAt(image, asNum(mapGet(layout, "report-image-sha256")), new Uint8Array(32));
    putSlot(image, asNum(mapGet(layout, "intent-model")), asStr(mapGet(v, "model")));
    putSlot(image, asNum(mapGet(layout, "report-model")), asStr(mapGet(v, "probe-model")));
    putSlot(image, asNum(mapGet(layout, "intent-transport")), asStr(mapGet(v, "transport")));
    putSlot(image, asNum(mapGet(layout, "report-transport")), asStr(mapGet(v, "probe-transport")));
    writeLe(image, asNum(mapGet(layout, "report-target-bytes")), probedGb * 1000000000n, 8);
    writeLe(image, asNum(mapGet(layout, "intent-min-bytes")), minGb * 1000000000n, 8);
    writeLe(image, asNum(mapGet(layout, "intent-max-bytes")), maxGb * 1000000000n, 8);
    writeLe(image, asNum(mapGet(layout, "flags")), asBigInt(mapGet(v, "flags"), 0n), 8);
    if (typeof boundSerial === "string") {
      const digest = createHash("sha256").update(`${salt}:${boundSerial.trim()}`, "utf8").digest();
      writeAt(image, asNum(mapGet(layout, "intent-serial-digest")), new Uint8Array(digest));
    }
    const siOff = asNum(mapGet(layout, "serial-input"));
    writeAt(image, siOff, asciiBytes(`${salt}:`));
    writeAt(image, siOff + salt.length + 1, serialSlot);
    const callLen = corrupt === "image-length" ? imgBytes + 1 : imgBytes;
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: fullPatch(image),
      steps: [{ symbol: spec.symbol, args: ["@0", String(callLen)], expected, expectMemory }],
    };
  }

  return null;
};
