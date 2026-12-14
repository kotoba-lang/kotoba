# AIUEOS Pure-Kotoba Selfhost AArch64 Kernel Cores & `EM_AARCH64` Cross-ISA Proof

- **Linear Epic**: `KOTOBA-1045`
- **Track 2 (`os/aiueos/aarch64/` Pure-Kotoba Kernel Cores)**: `KOTOBA-1048` (Wave 2D — closing the `os/aiueos/aarch64/` 0-LOC `.kotoba` gap identified in Track 0 baseline)
- **Compiler Backend**: Track 1 (`KOTOBA-1047`) `--target aarch64-aiueos-kernel-v1 --artifact object` (`ELF64 ET_REL`, `EM_AARCH64 = 183`)
- **Execution Model**: Pure Kotoba compiled and executed natively via Amu selfhost (`zero C`, `zero assembly`, `zero .sh`, `zero .mjs`, zero JVM/Node/otehon fallback).
- **VM Assumption**: Android OS VM (`awai-vm-android` / Awai OS Cuttlefish) only; Linux guest VM premises are retired (ADR-0011).

---

## 1. Modules Delivered

| Path | Namespace | LOC | Source SHA-256 | Role | `aarch64-aiueos-kernel-v1` ELF64 Object |
|---|---|---:|---|---|---|
| `os/aiueos/aarch64/a64_boot_mmu_wx.kotoba` | `aiueos.aarch64.a64-boot-mmu-wx` | 355 | `87e2b5b1c5e0517cbeb3cf0ca964a5d8b5b058634e4e0437beca69c71a856c00` | EL2->EL1 handoff, MMU off->on sequence, 4KiB/16KiB stage-1 PTE builder & strict `W^X` auditor, `TTBR0`/`TTBR1`/`TCR_EL1`, 8/16-bit ASID rollover allocator, `DSB ISH`/`TLBI`/`ISB` sequencer | `15,220` B (`.text` `13,796` B) |
| `os/aiueos/aarch64/a64_el0_sched_gic.kotoba` | `aiueos.aarch64.a64-el0-sched-gic` | 314 | `f636992caecb55eed806b37de9347ec3bb526d675f01048faa978ca63ceb2330` | EL0 `SVC #0` ARM64 syscall trap-frame & user buffer validator, GICv3 distributor/redistributor router & spurious `>=1020` fail-closed ACK/EOI state machine, ARM Generic Timer (`CNTV_CTL_EL0`) & SMP preemption runqueue selector | `13,704` B (`.text` `12,252` B) |
| `os/aiueos/aarch64/a64_smp_barrier_probe.kotoba` | `aiueos.aarch64.a64-smp-barrier-probe` | 108 | `262748f0adea9f071796cde2833ccea8811b870e13eaff77c09daae58cde8288` | Hardware SMP barriers (`kernel-dmb-ish`, `kernel-dsb-sy`, `kernel-isb`) & bounded `u8`/`u16`/`u32`/`u64` + `kernel-subregion` MMIO probes for PL011 UART, GICv3 Distributor/Redistributor, SMP mailbox, and PTE fence ordering | `5,681` B (`.text` `4,240` B) |
| `os/aiueos/aarch64/a64_kernel_selfhost_test.kotoba` | `aiueos.aarch64.a64-kernel-selfhost-test` | 333 | `e19f6e991d270e937c5140d7462c3a6661b83d13797ac594a1fb09fc135fcf9e` | 7-suite native Amu selfhost verification binary (`aarch64-macos`) covering all positive paths, fail-closed negative cases, and logical barrier/window invariants | `aarch64-macos` selfhost Mach-O (`main` exit `0`) |

All three production kernel modules obey every Amu `aarch64-aiueos-kernel-v1` object constraint: `<= 8` exported symbols (each exports exactly 8), `<= 5` scalar `:i64` parameters per function (all 48-byte AAPCS64 short shims), zero internal calls to exported symbols (`E7106`), zero `bit-shift-left` (`E2101`), zero heap allocation, and zero callee-saved register (`x19..x28`) clobbers.

---

## 2. Exact ABI Contracts

### 2.1 `a64_boot_mmu_wx.kotoba` (`aiueos.aarch64.a64-boot-mmu-wx`)

**Exports (8)**: `a64-validate-el2-handoff`, `a64-mmu-transition-step`, `a64-build-pte`, `a64-audit-pte-wx`, `a64-validate-ttbr`, `a64-tcr-build`, `a64-asid-alloc`, `a64-tlbi-seq-step`.

- **EL2 -> EL1 Handoff (`a64-validate-el2-handoff`)**:
  - `SPSR_EL2`: requires `M[4:0] == 5` (`EL1h` AArch64 using `SP_EL1`), `DAIF[9:6] == 0xF` (all async exceptions masked during early EL1 vector setup), and zero reserved upper bits (canonical `0x3C5 = 965`); fails closed with `-201`.
  - `HCR_EL2`: requires `RW` (bit 31) `== 1` (AArch64 EL1), `VM` (bit 0) `== 0`, `FMO|IMO|AMO` (bits 3..5) `== 0`, and `TGE` (bit 27) `== 0`; fails closed with `-202`.
  - `SCTLR_EL1` (pre-MMU): requires `M=0`, `C=0`, `I=0`, and `SA=1` (bit 3); fails closed with `-203`.
- **MMU Off -> On Sequence (`a64-mmu-transition-step`)**:
  - Enforces strict phase order `0 (EL2_DROPPED) -> 1 (MMU_OFF) -> 2 (TABLES_READY) -> 3 (TLBI_SYNCED) -> 4 (MMU_ON)`.
  - Enabling the MMU (`phase 3 -> 4`) requires aligned non-zero `TTBR0_EL1` root PA (4KiB or 16KiB granule) and `SCTLR_EL1` bits `M|C|SA|I|WXN` all set (`WXN` bit 19 enforces hardware defense-in-depth W^X).
- **Stage-1 L3 PTE Construction & Independent W^X Audit (`a64-build-pte`, `a64-audit-pte-wx`)**:
  - Supports 4KiB (`granule=0`, align mask `0xFFF`) and 16KiB (`granule=1`, align mask `0x3FFF`) within 48-bit IPA (`< 2^48`). Unaligned/out-of-range PA fails closed with `-205`.
  - **Strict `W^X`**: any mapping with both `WRITE` and `EXEC` (or any raw PTE with `AP[2]==0` and `(PXN==0 || UXN==0)`) is unconditionally rejected with `-206`.
  - **Device NX**: Device-nGnRnE (`AttrIndx=0`) with execute permission is rejected with `-207`.
  - **User PXN (SMEP)**: User-accessible pages (`AP[1]==1`) always set `PXN=1`; raw PTEs with `AP[1]==1 && PXN==0` are rejected with `-209`.
- **8-bit / 16-bit ASID Rollover Allocator & TLBI Barrier Sequencer (`a64-asid-alloc`, `a64-tlbi-seq-step`)**:
  - Allocates ASIDs in `1..255` (8-bit) or `1..65535` (16-bit), reserving ASID `0` for kernel init. On rollover, wraps ASID to `1`, increments the 32-bit generation counter, and sets `need-tlbi-all` (bit 16); generation exhaustion fails closed with `-212`.
  - `a64-tlbi-seq-step` enforces ARMv8-A break-before-make order: `1 (WRITE_PTE) -> 2 (DSB_ISH_PRE) -> 3 (TLBI_VAE1IS/VMALLE1IS) -> 4 (DSB_ISH_POST) -> 5 (ISB)`; any skipped or reordered step fails closed with `-213`.

### 2.2 `a64_el0_sched_gic.kotoba` (`aiueos.aarch64.a64-el0-sched-gic`)

**Exports (8)**: `a64-validate-svc-frame`, `a64-validate-svc-user-buf`, `a64-gicv3-route-irq`, `a64-gicv3-ack-eoi`, `a64-gicv3-prio-admit`, `a64-timer-check-deadline`, `a64-sched-pack-task`, `a64-smp-select-next`.

- **EL0 `SVC #0` Trap Frame & User Buffer Bounds (`a64-validate-svc-frame`, `a64-validate-svc-user-buf`)**:
  - `ESR_EL1`: requires `EC[31:26] == 0x15` (`SVC64`), `IL[25] == 1` (`-301`), and `ISS[15:0] == 0` (`SVC #0`, `-302`).
  - `SPSR_EL1`: requires `M[4:0] == 0` (`EL0t` AArch64 — blocks EL1/EL2/EL3 privilege escalation and AArch32 with `-303`) and unmasked EL0 `DAIF[9:6] == 0` (`-304`).
  - `ELR_EL1` (4B aligned) and `SP_EL0` (16B aligned) must lie in `[4096, 2^47)` (`TTBR0` user VA range; `-305` / `-306`). `x8` syscall number must lie in `0..462` (`-307`).
  - User buffer arguments (`x0..x5`) enforce non-null guard page, `<= 1 GiB` length, no kernel-space wrap past `2^47` (`-308`), and requested alignment (`-309`).
- **GICv3 Distributor / Redistributor Routing & ACK/EOI (`a64-gicv3-route-irq`, `a64-gicv3-ack-eoi`, `a64-gicv3-prio-admit`)**:
  - Classifies `0..15` (SGI, Redistributor), `16..31` (PPI, Redistributor, e.g., PPI 27 `CNTV`), and `32..1019` (SPI, Distributor, e.g., SPI 33 PL011 UART).
  - Spurious / special INTIDs (`>= 1020`, including `1020..1023`, or `< 0`) are unconditionally refused fail-closed (`-310`) in both routing and ACK/EOI (never written to `ICC_EOIR1_EL1`).
  - Enforces Non-Secure Group 1 (`-311`), priority bounds `0..240` (`-312`), `ICC_PMR_EL1` masking (`prio < pmr`, `-313`), nesting depth `< 16` (`-315`), EOI underflow (`-316`), and strict active-IRQ EOI matching (`-317`).
- **ARM Generic Timer & SMP Preemption Selector (`a64-timer-check-deadline`, `a64-sched-pack-task`, `a64-smp-select-next`)**:
  - Evaluates `CNTV_CTL_EL0` (`ENABLE`, `IMASK`, `ISTATUS`) against `(CNTVCT_EL0, CNTV_CVAL_EL0)`, returning `2` (`TIMER_PREEMPT_FIRE`) iff enabled, unmasked, and `cntvct >= cval`, and refusing inconsistent `ISTATUS=1` with `cntvct < cval` (`-321`).
  - Selects next runnable task across current + candidate descriptors respecting 16-bit CPU affinity bitmaps (`0..15`), priority ordering (`0..139`), timeslice exhaustion, round-robin fairness on preemption tick, and idle (`0`) fallback.

### 2.3 `a64_smp_barrier_probe.kotoba` (`aiueos.aarch64.a64-smp-barrier-probe`)

**Exports (8)**: `a64-barrier-dmb-ish`, `a64-barrier-dsb-sy`, `a64-barrier-isb`, `a64-pl011-tx-ordered`, `a64-gicd-config-4k`, `a64-gicr-subregion-16k`, `a64-smp-mailbox-u16-u64`, `a64-tlbi-fence-sequence`.

- Directly emits ARMv8-A hardware memory/instruction synchronization barriers (`kernel-dmb-ish`, `kernel-dsb-sy`, `kernel-isb`) and fail-closed bounded MMIO window accesses (`u8`/`u16`/`u32`/`u64` loads & stores across `512B`, `4KiB`, and `16KiB` tiers plus `kernel-subregion` narrowing) trapping to `brk #0` (`0xD4200000`) before touching memory on null base, misaligned offset, or out-of-bounds index.

---

## 3. Verification & Exact Measured Outputs

**Pinned macOS Apple Silicon Amu Selfhost Toolchain** (Track 1 `seed/bootstrap/aarch64-macos/root.json`):
- Compiler `amu-full-root.macho` SHA-256: `0e449e317fa5b16c88755ba792476999f08622d05e6c7da6d3795b9cd7ad20aa` (`3,974,528` B)
- Packager `kotoba-packager-root.macho` SHA-256: `da5e7105106786b2396dd09a70c1b66d8bab9820537e2d598fd13f87a58a16bd` (`280,928` B)

### 3.1 Native Selfhost Test Suite (`aarch64-macos`) + 3 Negative Mutation Controls

Staged under `/Volumes/Extreme SSD/261201-development/tmp/wave2d-a64-<pid>/` with FD 3 scoped to the scratch root and a `KSL1` source lock covering `a64_boot_mmu_wx.kotoba`, `a64_el0_sched_gic.kotoba`, and `a64_kernel_selfhost_test.kotoba`:

| Run | Mutation / Control | `kseed` Bytes | `kseed` SHA-256 | Exit Code | Verdict |
|---|---|---:|---|---:|---|
| Positive (`pos-suite`) | None (unmodified sources) | `20,153` | `d3e219d1c737dee0b1215b4862adf167b3bbff2f7d70be4c4e8a74740a8b4c08` | `0` | All 7 suites PASS |
| Mutation 1 (`mut-rwx`) | Weakened `W^X` guard in `a64_boot_mmu_wx.kotoba` (permitted RWX PTE) | `20,153` | `91dc733f3c1a7739d598a481597c671bebe759cd7acb1ca0ea7e04db80a47986` | `2` | Caught by Suite 2 (fail-closed) |
| Mutation 2 (`mut-svc-priv`) | Weakened EL0t `SPSR_EL1` mode check in `a64_el0_sched_gic.kotoba` (allowed EL1/EL2 escalation) | `20,137` | `66e740d1891e877f91d3c73bf10abe9918e48fa119b3eb5acb9b808e42507fce` | `4` | Caught by Suite 4 (fail-closed) |
| Mutation 3 (`mut-gic-spurious`) | Weakened GICv3 spurious IRQ `>= 1020` refusal in `a64_el0_sched_gic.kotoba` | `20,153` | `0f4c2b8d23fb9a6748241bc85a87960358f31859aab8304b039530336cfee920` | `5` | Caught by Suite 5 (fail-closed) |

### 3.2 Cross-ISA `ELF64 ET_REL` (`EM_AARCH64 = 183`) Emission (`--fuel 4194304`)

Compiled all three production modules via:
`amu-full-root.macho compile <module>.kotoba --target aarch64-aiueos-kernel-v1 --artifact object --output <module>.o --fuel 4194304`

| Object | ELF Header | Total Bytes | `.text` Bytes | SHA-256 | Exports / Relocations |
|---|---|---:|---:|---|---|
| `a64_boot_mmu_wx.o` | `ELF64 LE`, `ET_REL (1)`, `EM_AARCH64 (183)`, 7 sections | `15,220` | `13,796` | `039c030890bca23a5de03b9b7c951660ba8d9d6f39af50678c02a3d9d6b02034` | `8` global + local `context` (80B); `16` relocs (`8` `R_AARCH64_ADR_PREL_PG_HI21` [275], `8` `R_AARCH64_ADD_ABS_LO12_NC` [277]) |
| `a64_el0_sched_gic.o` | `ELF64 LE`, `ET_REL (1)`, `EM_AARCH64 (183)`, 7 sections | `13,704` | `12,252` | `dac3ea2d9f79b848f26533f8c4fd89634cf4c53ef524900f9126e10f78ae85fb` | `8` global + local `context` (80B); `16` relocs (`8` `R_AARCH64_ADR_PREL_PG_HI21` [275], `8` `R_AARCH64_ADD_ABS_LO12_NC` [277]) |
| `a64_smp_barrier_probe.o` | `ELF64 LE`, `ET_REL (1)`, `EM_AARCH64 (183)`, 7 sections | `5,681` | `4,240` | `c943b84908c93b83f8d23ee15ce5db01b3691fcd2dfacbe49f30a41b3526078e` | `8` global + local `context` (80B); `16` relocs (`8` `R_AARCH64_ADR_PREL_PG_HI21` [275], `8` `R_AARCH64_ADD_ABS_LO12_NC` [277]) |

### 3.3 Decoded AArch64 Machine Opcodes in `a64_smp_barrier_probe.o`

Verified independently by both a raw 32-bit little-endian instruction decoder and Apple LLVM `objdump -dr`:

| Raw Word (LE) | AArch64 Mnemonic | Verified Count in `a64_smp_barrier_probe.o` | Purpose |
|---|---|---:|---|
| `0xd5033bbf` | `dmb ish` | `4` | Inner Shareable full data memory barrier (`kernel-dmb-ish`) |
| `0xd5033f9f` | `dsb sy` | `6` | Full-system data synchronization barrier (`kernel-dsb-sy`) |
| `0xd5033fdf` | `isb` | `4` | Instruction synchronization barrier (`kernel-isb`) |
| `0xd4200000` | `brk #0` | `27` | Fail-closed trap (`8` function fuel guards + `18` bounded MMIO window guards + `1` `kernel-subregion` guard) |

Bounded MMIO windows decoded in `a64_smp_barrier_probe.o` (`18` windows + `1` subregion):
- **512B tier**: `load u32`, `store u32`, `load u8` (PL011); `load u32`, `store u32` (`GICR_WAKER` subregion); `store u64`, `store u16`, `store u8`, `load u16`, `load u64` (SMP mailbox).
- **4KiB tier**: `store u32`, `store u8`, `store u64`, `load u32` (GICv3 Distributor); `store u64`, `load u64` (PTE fence update).
- **16KiB tier**: `load u16`, `store u16` (GICv3 Redistributor) + `1` `kernel-subregion` narrowing (`offset=64, sublen=128`).
- All three `.o` objects passed AAPCS64 callee-saved register checks (zero writes to `x19..x28`).

### 3.4 Source-Pin Audit

`python3 scripts/check-library-local-changes-pins.py --root lib/kotoba.aiueos` returned `PASS_SOURCE_PIN_AUDIT` (`files: 360`, `added: 1349`, `uniquePaths: 1692`) with `lib/kotoba.aiueos/local-changes.json` left untouched so parallel Wave 2 PRs remain conflict-free.

---

## 4. `KOTOBA-296` Claim Ceiling

**`devicePassCounted = false`**

**What this work proves**:
1. Pure-Kotoba selfhost implementations of AArch64 EL2->EL1 boot/MMU/W^X, EL0 `SVC #0` trap/GICv3/Generic Timer/SMP scheduler, and hardware SMP barrier + bounded MMIO window kernel cores under `lib/kotoba.aiueos/os/aiueos/aarch64/` (closing the Track 0 0-LOC `.kotoba` gap).
2. Native Amu selfhost execution on `aarch64-macos` passing all 7 test suites (exit `0`) plus 3 deterministic fail-closed negative mutation controls (exits `2`, `4`, `5`).
3. Cross-ISA `ELF64 ET_REL` (`EM_AARCH64 = 183`) binary emission for all three production modules via Track 1's `--target aarch64-aiueos-kernel-v1 --artifact object`, with independently decoded `dmb ish` (`0xd5033bbf`), `dsb sy` (`0xd5033f9f`), `isb` (`0xd5033fdf`), `brk #0` (`0xd4200000`), bounded `u8`/`u16`/`u32`/`u64` + subregion guards, and AAELF64 relocations (`R_AARCH64_ADR_PREL_PG_HI21`, `R_AARCH64_ADD_ABS_LO12_NC`).

**What this work does NOT claim**:
- Linking these `ELF64 ET_REL` objects into an AArch64 `KERNEL.ELF` image or booting an ARM64 QEMU / Cuttlefish / physical ARM64 EL1 kernel (`devicePassCounted = false`).
- Real hardware `MSR`/`MRS`/`TLBI`/`ERET` execution, physical GICv3/PL011 register I/O, or real EL0 userspace process execution.
- Android CTS, VTS, GKI ABI compliance, or physical device qualification.
