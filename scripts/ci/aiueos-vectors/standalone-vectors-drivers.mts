// Independent vectors for 18 reproduced PCI/Virtio/RTL8125/ACPI AIUEOS `.o`
// objects (28 exported symbols, kotoba-lang/aiueos#406).
import { asciiBytes, type PreparedVector } from "./edn.mts";
import type { StandaloneSuite } from "./standalone-vectors.mts";

const u16Le = (b: Uint8Array, off: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint16(off, v & 0xffff, true);
};
const u32Le = (b: Uint8Array, off: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(off, v >>> 0, true);
};
const u64Le = (b: Uint8Array, off: number, v: bigint): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setBigUint64(off, v, true);
};
const scalar = (symbol: string, name: string, args: (number | bigint)[], expected: number | bigint): PreparedVector => ({
  vectorName: name,
  imageBytes: 16,
  patches: [],
  steps: [{ symbol, args: args.map(String), expected: BigInt(expected), expectMemory: [] }],
});

// MSI-X entry + virtio common cfg
const msixExp = new Uint8Array(16);
u32Le(msixExp, 0, 0xfee00000); u32Le(msixExp, 4, 0); u32Le(msixExp, 8, 0x41); u32Le(msixExp, 12, 0);
const msixCfgOk = new Uint8Array(56);
const msixCfgExp = new Uint8Array(56);
u16Le(msixCfgExp, 26, 3);

// Virtio PCI capabilities config (256 B)
const vcfg = new Uint8Array(256);
vcfg[6] = 0x10; // status capabilities list bit
vcfg[52] = 64;  // cap pointer
// common_cfg @64 (id=9, next=84, len=16, kind=1, bar=1, off=0x100, ext=64)
vcfg[64] = 9; vcfg[65] = 84; vcfg[66] = 16; vcfg[67] = 1; vcfg[68] = 1;
u32Le(vcfg, 72, 0x100); u32Le(vcfg, 76, 64);
// notify_cfg @84 (id=9, next=104, len=20, kind=2, bar=1, off=0x200, ext=8, mult=4)
vcfg[84] = 9; vcfg[85] = 104; vcfg[86] = 20; vcfg[87] = 2; vcfg[88] = 1;
u32Le(vcfg, 92, 0x200); u32Le(vcfg, 96, 8); u32Le(vcfg, 100, 4);
// device_cfg @104 (id=9, next=0, len=16, kind=4, bar=2, off=0x300, ext=16)
vcfg[104] = 9; vcfg[105] = 0; vcfg[106] = 16; vcfg[107] = 4; vcfg[108] = 2;
u32Le(vcfg, 112, 0x300); u32Le(vcfg, 116, 16);
const vcapsExp = new Uint8Array(64);
u32Le(vcapsExp, 0, 1); u32Le(vcapsExp, 4, 0x100); u32Le(vcapsExp, 8, 64);
u32Le(vcapsExp, 16, 1); u32Le(vcapsExp, 20, 0x200); u32Le(vcapsExp, 24, 8); u32Le(vcapsExp, 28, 4);
u32Le(vcapsExp, 32, 2); u32Le(vcapsExp, 36, 0x300); u32Le(vcapsExp, 40, 16);
u32Le(vcapsExp, 48, 1); u32Le(vcapsExp, 52, 1); u32Le(vcapsExp, 56, 1);

// Virtio negotiate cfg (56 B)
const vnegCfg = new Uint8Array(56);
u32Le(vnegCfg, 4, 1); // VERSION_1 bit
const vnegExp = new Uint8Array(56);
u32Le(vnegExp, 0, 1); u32Le(vnegExp, 4, 1); u32Le(vnegExp, 8, 0); u32Le(vnegExp, 12, 0); vnegExp[20] = 11;

// Virtio queue setup cfg (56 B) + rec (56 B)
const vqCfg = new Uint8Array(56);
u16Le(vqCfg, 24, 16); u16Le(vqCfg, 30, 3);
const vqRec = new Uint8Array(56);
u64Le(vqRec, 0, 1n); u64Le(vqRec, 8, 8n); u64Le(vqRec, 16, 0x1000n); u64Le(vqRec, 24, 0x2000n);
u64Le(vqRec, 32, 0x3000n); u64Le(vqRec, 40, 4n); u64Le(vqRec, 48, 64n);

// Virtq ring post rec (48 B) + used (4096 B)
const vrRec = new Uint8Array(48);
u64Le(vrRec, 0, 2n); u64Le(vrRec, 8, 0x4000n); u64Le(vrRec, 16, 512n);
u64Le(vrRec, 24, 1n); u64Le(vrRec, 32, 3n); u64Le(vrRec, 40, 5n | (6n << 16n));
const vrDescExp = new Uint8Array(16);
u64Le(vrDescExp, 0, 0x4000n); u32Le(vrDescExp, 8, 512); u16Le(vrDescExp, 12, 1); u16Le(vrDescExp, 14, 3);
const vrUsed = new Uint8Array(4096);
u16Le(vrUsed, 2, 9);
u32Le(vrUsed, 4, 0); u32Le(vrUsed, 8, 24);
u32Le(vrUsed, 12, 2); u32Le(vrUsed, 16, 12);

// GPU/KBD reap buffers
const gpuRespOk = new Uint8Array(24);
u32Le(gpuRespOk, 0, 0x1100);
const gpuRespBad = new Uint8Array(24);
u32Le(gpuRespBad, 0, 0x1200);
const kbdEvent = new Uint8Array(4096);
u16Le(kbdEvent, 0, 1); u16Le(kbdEvent, 2, 30); u32Le(kbdEvent, 4, 1);

// RTL8125 ARP & rings
const localMac = Uint8Array.from([0x52, 0x54, 0x00, 0x12, 0x34, 0x56]);
const peerMac = Uint8Array.from([0x52, 0x54, 0x00, 0xaa, 0xbb, 0xcc]);
const localIp = 0x0a00020f;
const peerIp = 0x0a000202;
const makeRtlArp = (op: number, srcMac: Uint8Array, dstMac: Uint8Array, srcIp: number, dstIp: number): Uint8Array => {
  const f = new Uint8Array(42);
  f.set(dstMac, 0); f.set(srcMac, 6);
  f[12] = 0x08; f[13] = 0x06; f[15] = 1; f[16] = 0x08; f[18] = 6; f[19] = 4; f[21] = op;
  f.set(srcMac, 22);
  new DataView(f.buffer).setUint32(28, srcIp >>> 0, false);
  if (op === 2) f.set(dstMac, 32);
  new DataView(f.buffer).setUint32(38, dstIp >>> 0, false);
  return f;
};
const rtlArpReq = makeRtlArp(1, peerMac, new Uint8Array(6).fill(0xff), peerIp, localIp);
const rtlArpReplyExp = makeRtlArp(2, localMac, peerMac, localIp, peerIp);

const rxRingExp = new Uint8Array(32);
u64Le(rxRingExp, 16, 0x50000n); u32Le(rxRingExp, 28, 0xc0000000 | 1522);
const txRingExp = new Uint8Array(32);
u64Le(txRingExp, 8, 0x60000n); u32Le(txRingExp, 0, 0x40000000);
const rxPollOk = new Uint8Array(32);
u32Le(rxPollOk, 28, (1 << 25) | (1 << 24) | 64);
const rxPollOwn = new Uint8Array(32);
u32Le(rxPollOwn, 28, 0x80000000);
const rxPollErr = new Uint8Array(32);
u32Le(rxPollErr, 28, (1 << 25) | (1 << 24) | (1 << 20) | 64);
const txSubmitExp = new Uint8Array(32);
u32Le(txSubmitExp, 0, 0xf0000000 | 64); u64Le(txSubmitExp, 8, 0x70000n);

// ACPI DMAR (64 B: 48 header + 16 DRHD)
const dmarOk = new Uint8Array(64);
dmarOk[36] = 39; // host address width
u16Le(dmarOk, 48, 0); u16Le(dmarOk, 50, 16); dmarOk[52] = 1;
u64Le(dmarOk, 56, 0xfed90000n);
const dmarExp = new Uint8Array(32);
dmarExp[0] = 1; dmarExp[1] = 1; u64Le(dmarExp, 8, 0xfed90000n); u32Le(dmarExp, 16, 1);

// ACPI MADT (44 + 8 + 8 + 12 + 10 = 82 B)
const madtOk = new Uint8Array(82);
madtOk[44] = 0; madtOk[45] = 8; madtOk[47] = 0; u32Le(madtOk, 48, 1); // CPU 0 enabled
madtOk[52] = 0; madtOk[53] = 8; madtOk[55] = 1; u32Le(madtOk, 56, 1); // CPU 1 enabled
madtOk[60] = 1; madtOk[61] = 12; u32Le(madtOk, 64, 0xfec00000); u32Le(madtOk, 68, 0); // IOAPIC
madtOk[72] = 2; madtOk[73] = 10; u32Le(madtOk, 76, 2); // ISO irq 0 -> gsi 2
const madtHeadExp = new Uint8Array(20);
u32Le(madtHeadExp, 0, 2); u32Le(madtHeadExp, 4, 2); u32Le(madtHeadExp, 8, 2);
u32Le(madtHeadExp, 12, 0xfec00000); u32Le(madtHeadExp, 16, 0);

// ACPI table header (36 B)
const acpiApic = new Uint8Array(36);
acpiApic.set(asciiBytes("APIC"), 0);
u32Le(acpiApic, 4, 36);

export const STANDALONE_SUITES_DRIVERS: readonly StandaloneSuite[] = [
  {
    spec: { contractFile: "standalone:msix-entry", objectFile: "msix-entry.o", symbol: "kotoba_aiueos_msix_program", arity: 7, kind: "single" },
    vectors: [
      { vectorName: "program-ok", imageBytes: 128, patches: [{ offset: 64, bytes: msixCfgOk }], steps: [{ symbol: "kotoba_aiueos_msix_program", args: ["@0", "16", "@64", "56", String(0xfee00000), String(0x41), "3"], expected: 1n, expectMemory: [{ label: "entry", offset: 0, bytes: msixExp }, { label: "cfg", offset: 64, bytes: msixCfgExp }] }] },
      { vectorName: "vector-2048-refused", imageBytes: 128, patches: [], steps: [{ symbol: "kotoba_aiueos_msix_program", args: ["@0", "16", "@64", "56", String(0xfee00000), String(0x41), "2048"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:pci-bar-kind", objectFile: "pci-bar.o", symbol: "kotoba_aiueos_pci_bar_kind", arity: 2, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_pci_bar_kind", "mem32", [0xfeb00000, 0], 1),
      scalar("kotoba_aiueos_pci_bar_kind", "mem64-bar0", [0xfeb00004, 0], 2),
      scalar("kotoba_aiueos_pci_bar_kind", "mem64-bar5-refused", [0xfeb00004, 5], 0),
      scalar("kotoba_aiueos_pci_bar_kind", "io-refused", [0xc001, 0], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:pci-bar-value", objectFile: "pci-bar.o", symbol: "kotoba_aiueos_pci_bar_value", arity: 2, kind: "single" },
    vectors: [scalar("kotoba_aiueos_pci_bar_value", "combine-64", [0xfeb00004, 0x12], (0x12n << 32n) | 0xfeb00000n)],
  },
  {
    spec: { contractFile: "standalone:pci-bar-base", objectFile: "pci-bar.o", symbol: "kotoba_aiueos_pci_bar_base", arity: 3, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_pci_bar_base", "valid-64", [0xfeb00004, 0x12, 0], (0x12n << 32n) | 0xfeb00000n),
      scalar("kotoba_aiueos_pci_bar_base", "all-f-refused", [0xfffffff0, 0, 0], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:pci-bar-size", objectFile: "pci-bar.o", symbol: "kotoba_aiueos_pci_bar_size", arity: 3, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_pci_bar_size", "size-32-64k", [0xffff0000, 0, 1], 0x10000),
      scalar("kotoba_aiueos_pci_bar_size", "size-64-1m", [0xfff00004, 0xffffffff, 2], 0x100000),
    ],
  },
  {
    spec: { contractFile: "standalone:pci-present", objectFile: "pci-enum.o", symbol: "kotoba_aiueos_pci_present", arity: 1, kind: "single" },
    vectors: [scalar("kotoba_aiueos_pci_present", "present", [0x812510ec], 1), scalar("kotoba_aiueos_pci_present", "absent", [0xffffffff], 0)],
  },
  {
    spec: { contractFile: "standalone:pci-functions", objectFile: "pci-enum.o", symbol: "kotoba_aiueos_pci_functions", arity: 1, kind: "single" },
    vectors: [scalar("kotoba_aiueos_pci_functions", "single", [0], 1), scalar("kotoba_aiueos_pci_functions", "multi", [0x80], 8)],
  },
  {
    spec: { contractFile: "standalone:pci-virtio-driver", objectFile: "pci-enum.o", symbol: "kotoba_aiueos_virtio_driver", arity: 1, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_virtio_driver", "rng", [0x10441af4], 2),
      scalar("kotoba_aiueos_virtio_driver", "blk", [0x10421af4], 3),
      scalar("kotoba_aiueos_virtio_driver", "gpu", [0x10501af4], 5),
      scalar("kotoba_aiueos_virtio_driver", "non-virtio", [0x812510ec], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:pci-virtio-probe-result", objectFile: "pci-enum.o", symbol: "kotoba_aiueos_virtio_probe_result", arity: 6, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_virtio_probe_result", "all-four", [1, 1, 1, 1, 1, 1], 15),
      scalar("kotoba_aiueos_virtio_probe_result", "rng-only", [1, 0, 0, 0, 1, 1], 2),
      scalar("kotoba_aiueos_virtio_probe_result", "none", [0, 0, 0, 0, 0, 0], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:pci-rtl8125", objectFile: "pci-enum.o", symbol: "kotoba_aiueos_pci_rtl8125", arity: 1, kind: "single" },
    vectors: [scalar("kotoba_aiueos_pci_rtl8125", "match", [0x812510ec], 1), scalar("kotoba_aiueos_pci_rtl8125", "other", [0x10411af4], 0)],
  },
  {
    spec: { contractFile: "standalone:virtio-cap-valid", objectFile: "virtio-cap-valid.o", symbol: "kotoba_aiueos_virtio_cap_valid", arity: 5, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_virtio_cap_valid", "valid", [64, 16, 1, 0x100, 64], 1),
      scalar("kotoba_aiueos_virtio_cap_valid", "overflow", [64, 16, 1, 0xfffffff0, 32], 0),
      scalar("kotoba_aiueos_virtio_cap_valid", "bad-bar", [64, 16, 6, 0, 64], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:virtio-caps", objectFile: "virtio-caps.o", symbol: "kotoba_aiueos_virtio_caps_find", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "find-three-caps", imageBytes: 384, patches: [{ offset: 0, bytes: vcfg }], steps: [{ symbol: "kotoba_aiueos_virtio_caps_find", args: ["@0", "256", "@256", "64"], expected: 1n, expectMemory: [{ label: "caps", offset: 256, bytes: vcapsExp }] }] },
      { vectorName: "bad-len-refused", imageBytes: 384, patches: [], steps: [{ symbol: "kotoba_aiueos_virtio_caps_find", args: ["@0", "128", "@256", "64"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:virtio-negotiate", objectFile: "virtio-negotiate.o", symbol: "kotoba_aiueos_virtio_negotiate", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "version-1-ok", imageBytes: 64, patches: [{ offset: 0, bytes: vnegCfg }], steps: [{ symbol: "kotoba_aiueos_virtio_negotiate", args: ["@0", "56"], expected: 1n, expectMemory: [{ label: "cfg", offset: 0, bytes: vnegExp }] }] },
      { vectorName: "no-version-1-refused", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_virtio_negotiate", args: ["@0", "56"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:virtio-queue", objectFile: "virtio-queue.o", symbol: "kotoba_aiueos_virtio_queue_setup", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "setup-ok", imageBytes: 128, patches: [{ offset: 0, bytes: vqCfg }, { offset: 64, bytes: vqRec }], steps: [{ symbol: "kotoba_aiueos_virtio_queue_setup", args: ["@0", "56", "@64", "56"], expected: 13n, expectMemory: [] }] },
      { vectorName: "bad-len", imageBytes: 128, patches: [], steps: [{ symbol: "kotoba_aiueos_virtio_queue_setup", args: ["@0", "32", "@64", "56"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:virtio-window", objectFile: "virtio-window.o", symbol: "kotoba_aiueos_virtio_window", arity: 3, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_virtio_window", "valid", [0x10000000, 0x200, 0x40], 0x10000200),
      scalar("kotoba_aiueos_virtio_window", "zero-bar", [0, 0x200, 0x40], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:virtq-post", objectFile: "virtq-ring.o", symbol: "kotoba_aiueos_virtq_post", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "post-slot-2", imageBytes: 8320, patches: [{ offset: 8192, bytes: vrRec }], steps: [{ symbol: "kotoba_aiueos_virtq_post", args: ["@0", "4096", "@4096", "4096", "@8192", "48"], expected: 1n, expectMemory: [{ label: "desc", offset: 32, bytes: vrDescExp }] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:virtq-used-index", objectFile: "virtq-ring.o", symbol: "kotoba_aiueos_virtq_used_index", arity: 2, kind: "single" },
    vectors: [{ vectorName: "read-idx-9", imageBytes: 4096, patches: [{ offset: 0, bytes: vrUsed }], steps: [{ symbol: "kotoba_aiueos_virtq_used_index", args: ["@0", "4096"], expected: 9n, expectMemory: [] }] }],
  },
  {
    spec: { contractFile: "standalone:virtq-used-elem", objectFile: "virtq-ring.o", symbol: "kotoba_aiueos_virtq_used_elem", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "read-slot-1", imageBytes: 4096, patches: [{ offset: 0, bytes: vrUsed }], steps: [{ symbol: "kotoba_aiueos_virtq_used_elem", args: ["@0", "4096", "1"], expected: (2n << 32n) | 12n, expectMemory: [] }] },
      { vectorName: "slot-511-refused", imageBytes: 4096, patches: [], steps: [{ symbol: "kotoba_aiueos_virtq_used_elem", args: ["@0", "4096", "511"], expected: -1n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:gpu-reap", objectFile: "gpu-reap.o", symbol: "kotoba_aiueos_gpu_reap", arity: 7, kind: "single" },
    vectors: [
      { vectorName: "ok-response", imageBytes: 4200, patches: [{ offset: 0, bytes: vrUsed }, { offset: 4096, bytes: gpuRespOk }], steps: [{ symbol: "kotoba_aiueos_gpu_reap", args: ["@0", "4096", "@4096", "24", "0", "64", String(0x1100)], expected: 2n, expectMemory: [] }] },
      { vectorName: "wrong-expect-5", imageBytes: 4200, patches: [{ offset: 0, bytes: vrUsed }, { offset: 4096, bytes: gpuRespBad }], steps: [{ symbol: "kotoba_aiueos_gpu_reap", args: ["@0", "4096", "@4096", "24", "0", "64", String(0x1100)], expected: 5n, expectMemory: [] }] },
      { vectorName: "id-2-cursor-1", imageBytes: 4200, patches: [{ offset: 0, bytes: vrUsed }, { offset: 4096, bytes: gpuRespOk }], steps: [{ symbol: "kotoba_aiueos_gpu_reap", args: ["@0", "4096", "@4096", "24", "1", "64", String(0x1100)], expected: 1n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:kbd-reap", objectFile: "kbd-reap.o", symbol: "kotoba_aiueos_kbd_reap", arity: 7, kind: "single" },
    vectors: [
      { vectorName: "key-down-30", imageBytes: 12288, patches: [{ offset: 0, bytes: vrUsed }, { offset: 8192, bytes: kbdEvent }], steps: [{ symbol: "kotoba_aiueos_kbd_reap", args: ["@0", "4096", "@4096", "4096", "@8192", "4096", String(1 << 16)], expected: 2n + 30n * 4n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:rtl8125-arp-request", objectFile: "rtl8125-arp.o", symbol: "kotoba_aiueos_rtl8125_arp_request", arity: 8, kind: "single" },
    vectors: [
      { vectorName: "valid-req", imageBytes: 128, patches: [{ offset: 0, bytes: rtlArpReq }, { offset: 64, bytes: localMac }, { offset: 80, bytes: peerMac }], steps: [{ symbol: "kotoba_aiueos_rtl8125_arp_request", args: ["@0", "42", "@64", "6", "@80", "6", String(localIp), String(peerIp)], expected: 1n, expectMemory: [] }] },
      { vectorName: "wrong-ip", imageBytes: 128, patches: [{ offset: 0, bytes: rtlArpReq }, { offset: 64, bytes: localMac }, { offset: 80, bytes: peerMac }], steps: [{ symbol: "kotoba_aiueos_rtl8125_arp_request", args: ["@0", "42", "@64", "6", "@80", "6", String(localIp + 1), String(peerIp)], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:rtl8125-arp-reply", objectFile: "rtl8125-arp.o", symbol: "kotoba_aiueos_rtl8125_arp_reply", arity: 8, kind: "single" },
    vectors: [
      { vectorName: "build-reply", imageBytes: 128, patches: [{ offset: 64, bytes: localMac }, { offset: 80, bytes: peerMac }], steps: [{ symbol: "kotoba_aiueos_rtl8125_arp_reply", args: ["@0", "42", "@64", "6", "@80", "6", String(localIp), String(peerIp)], expected: 42n, expectMemory: [{ label: "arp-reply", offset: 0, bytes: rtlArpReplyExp }] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:rtl8125-ring-build", objectFile: "rtl8125-ring-build.o", symbol: "kotoba_aiueos_rtl8125_ring_build", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "tx-ring", imageBytes: 256, patches: [], steps: [{ symbol: "kotoba_aiueos_rtl8125_ring_build", args: ["@0", "32", String(0x60000), "0", "1522"], expected: 0n, expectMemory: [{ label: "tx", offset: 0, bytes: txRingExp }] }] },
      { vectorName: "rx-ring", imageBytes: 256, patches: [], steps: [{ symbol: "kotoba_aiueos_rtl8125_ring_build", args: ["@0", "32", String(0x50000), "1", "1522"], expected: 0n, expectMemory: [{ label: "rx", offset: 0, bytes: rxRingExp }] }] },
      { vectorName: "unaligned-refused", imageBytes: 256, patches: [], steps: [{ symbol: "kotoba_aiueos_rtl8125_ring_build", args: ["@16", "32", String(0x50000), "1", "1522"], expected: 1n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:rtl8125-rx-poll", objectFile: "rtl8125-rx-poll.o", symbol: "kotoba_aiueos_rtl8125_rx_poll", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "rx-64-returns-60", imageBytes: 256, patches: [{ offset: 0, bytes: rxPollOk }], steps: [{ symbol: "kotoba_aiueos_rtl8125_rx_poll", args: ["@0", "32", "1522"], expected: 60n, expectMemory: [] }] },
      { vectorName: "rx-owned-by-nic", imageBytes: 256, patches: [{ offset: 0, bytes: rxPollOwn }], steps: [{ symbol: "kotoba_aiueos_rtl8125_rx_poll", args: ["@0", "32", "1522"], expected: 0n, expectMemory: [] }] },
      { vectorName: "rx-error-minus-6", imageBytes: 256, patches: [{ offset: 0, bytes: rxPollErr }], steps: [{ symbol: "kotoba_aiueos_rtl8125_rx_poll", args: ["@0", "32", "1522"], expected: -6n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:rtl8125-tx-submit", objectFile: "rtl8125-tx-submit.o", symbol: "kotoba_aiueos_rtl8125_tx_submit", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "tx-submit-ok", imageBytes: 8192, patches: [], steps: [{ symbol: "kotoba_aiueos_rtl8125_tx_submit", args: ["@4096", "4096", "@0", "32", String(0x70000), "64"], expected: 0n, expectMemory: [{ label: "desc", offset: 0, bytes: txSubmitExp }, { label: "doorbell", offset: 4096 + 144, bytes: Uint8Array.from([1, 0]) }] }] },
      { vectorName: "tx-busy-returns-5", imageBytes: 8192, patches: [{ offset: 0, bytes: rxPollOwn.subarray(28, 32) }], steps: [{ symbol: "kotoba_aiueos_rtl8125_tx_submit", args: ["@4096", "4096", "@0", "32", String(0x70000), "64"], expected: 5n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:acpi-dmar-parse", objectFile: "acpi-dmar-parse.o", symbol: "kotoba_aiueos_acpi_dmar_parse", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "valid-dmar", imageBytes: 128, patches: [{ offset: 0, bytes: dmarOk }], steps: [{ symbol: "kotoba_aiueos_acpi_dmar_parse", args: ["@0", "64", "@64", "32"], expected: 1n, expectMemory: [{ label: "dmar", offset: 64, bytes: dmarExp }] }] },
      { vectorName: "short-dmar", imageBytes: 128, patches: [], steps: [{ symbol: "kotoba_aiueos_acpi_dmar_parse", args: ["@0", "47", "@64", "32"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:acpi-madt-parse", objectFile: "acpi-madt-parse.o", symbol: "kotoba_aiueos_acpi_madt_parse", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "valid-madt", imageBytes: 1280, patches: [{ offset: 0, bytes: madtOk }], steps: [{ symbol: "kotoba_aiueos_acpi_madt_parse", args: ["@0", "82", "@128", "1056"], expected: 1n, expectMemory: [{ label: "madt", offset: 128, bytes: madtHeadExp }] }] },
      { vectorName: "short-madt", imageBytes: 1280, patches: [], steps: [{ symbol: "kotoba_aiueos_acpi_madt_parse", args: ["@0", "43", "@128", "1056"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:acpi-table-valid", objectFile: "acpi-table-valid.o", symbol: "kotoba_aiueos_acpi_table_valid", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "valid-apic", imageBytes: 64, patches: [{ offset: 0, bytes: acpiApic }], steps: [{ symbol: "kotoba_aiueos_acpi_table_valid", args: ["@0", "36", String(0x41504943), "16384"], expected: 1n, expectMemory: [] }] },
      { vectorName: "wrong-sig", imageBytes: 64, patches: [{ offset: 0, bytes: acpiApic }], steps: [{ symbol: "kotoba_aiueos_acpi_table_valid", args: ["@0", "36", String(0x444d4152), "16384"], expected: 0n, expectMemory: [] }] },
      { vectorName: "over-16k", imageBytes: 64, patches: [{ offset: 0, bytes: acpiApic }], steps: [{ symbol: "kotoba_aiueos_acpi_table_valid", args: ["@0", "16385", String(0x41504943), "65536"], expected: 0n, expectMemory: [] }] },
    ],
  },
];
