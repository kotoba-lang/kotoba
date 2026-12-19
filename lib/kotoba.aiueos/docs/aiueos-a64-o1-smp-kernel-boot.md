# AIUEOS AArch64 O1 kernel: `KERNEL_A64_O1.ELF` on QEMU virt with 4 cores (2026-12-19)

- **Linear**: `KOTOBA-1045`, gap node `os-aarch64-smp-kernel` (kotoba-lang `docs/stack-maturity-osdk/gap-toc.mts`)
- **Scope**: `codex:KOTOBA-1045`
- **Compiler**: Amu `9d1d20f7` (macOS root `ff9fab1b…`), `--target aarch64-aiueos-kernel-v1 --artifact object`
- **Claim ceiling**: QEMU TCG only. No physical AArch64 device; `KOTOBA-296` stays `physicalScorePct=0`, `requiresOwner=true`.

## What it is

`KERNEL_A64_O1.ELF` is an AArch64 EL1 kernel linked from Amu-compiled Kotoba objects. It boots with QEMU's `-kernel` on the `virt` machine with 4 cores. Every decision in it is Kotoba:

| object | source | what it does |
|---|---|---|
| `o1_pmm_vmm_pt_wx`, `o1_smp_irq_sched`, `o1_gki_binder_grant_dispatch` | `native/` | the O1 boundary modules M3 links on x86_64, from the same source files |
| `m3_harness_o1_a`, `m3_harness_o1_b` | `m3-zygote-art-kernel-link/harness/` | M3's generated O1 boundary stage (28 checks), from the same files |
| `o1_a64_smp_kernel` | `native/o1_a64_smp_kernel.kotoba` | the identity map and MMU, SMP atomics, system registers, PL011 MMIO |
| `a64_harness_main` | `a64-o1-kernel-link/harness/`, generated | core 0's main and the work of cores 1..3; 23 kernel checks |

The kernel module (`o1_a64_smp_kernel`) does the following:

- **MMU and W^X.** It builds a 39-bit identity map (4 KiB granule) in a window the entry hands in.
  - 0..1 GiB is one Device-nGnRnE block holding the PL011 and the rest of virt's MMIO. It is never executable.
  - 1..2 GiB is RAM in 2 MiB Normal write-back blocks. Only the block holding the kernel text (`0x40200000`) is executable, and it is read-only. Every other block is writable and never executable.
  - It writes MAIR, TCR and TTBR0 and sets `SCTLR_EL1.M | C | I | WXN` through `kernel-sysreg-write` (amu ADR 0416). Every core does this.
- **SMP.** Each core runs 20,000 rounds of an atomic counter increment (`kernel-atomic-fetch-add64`) and a plain increment under a `kernel-atomic-cas64` spin lock, released with `kernel-atomic-store-rel`. Core 0 joins on a done count read with `kernel-atomic-load-acq`.
- **System registers per core.** It reads `MPIDR_EL1`, writes `TPIDR_EL1` = `0xA0 + Aff0` and reads it back, and reads `CNTVCT_EL0` twice to check it does not go backwards.
- **PL011 MMIO.** It writes the banner `AIUEOS_A64_KOTOBA_MMIO` to the data register with `kernel-store-u32` and `kernel-dsb-sy`.

`a64-o1-kernel-link/a64_entry.S` (75 code lines) does only what the object route cannot express:

- the vector base;
- stacks, and zeroing `.bss`;
- the entry of cores 1..3 started by PSCI `CPU_ON`;
- three primitives: a PL011 byte for the O1 stage's output, the PSCI `CPU_ON` call (HVC), and the semihosting exit that gives QEMU the kernel's exit code;
- a vector table whose every entry exits with code 86.

## Measured (2026-12-19)

The image is linked once with `zig ld.lld`. The same bytes boot on gad and locally. gad is x86_64, so an aarch64 guest runs on TCG, not KVM.

| | value |
|---|---|
| `KERNEL_A64_O1.ELF` | `87,544` bytes, sha256 `4908887d497d74c3b000913674c06174b7cb8ca2f371deabeb14dc558a7baaeb` |
| PT_LOAD | `R-X` at `0x40200000` (76,920 B), `RW-` at `0x40400000` (81,920 B); no W+X segment |
| `.text` | Kotoba `72,740 B`, entry `4,144 B`, most of it the 2 KiB-aligned vector table (`94.61%` Kotoba) |

Both boots ran with `qemu-system-aarch64 -M virt -cpu cortex-a72 -smp 4 -m 512M -semihosting-config enable=on,target=native -accel tcg,thread=multi`.

| host | QEMU | exit | serial |
|---|---|---|---|
| gad | 8.2.2, TCG | `85` PASS | sha256 `58c4197b…` |
| local macOS | 11.1.3, TCG | `85` PASS | the same bytes |

```text
AIUEOS_A64_KOTOBA_MMIO
AIUEOS_M3_O1_BOUNDARY_OK exports=24
AIUEOS_A64_SMP_OK counter=80000 plain=80000
AIUEOS_A64_O1_PASS cores=4 checks=51
```

Mutants: each changes one source, and none reaches the PASS line. All four ran on gad.

| mutant | change | result |
|---|---|---|
| `a64-wxn-off` | SCTLR without WXN | exit `87`, `AIUEOS_A64_MISMATCH id=2 got=4101 want=528389` |
| `a64-text-writable` | the text block mapped writable | no exit. The CPU takes a Prefetch Abort on the first fetch after the MMU is on: ESR `0x8600000e`, EC `0x21`, level-2 permission fault. The vector table is in the same block, so it can no longer run. |
| `a64-smp-unlocked` | the plain increment without the CAS lock | exit `87`, `AIUEOS_A64_MISMATCH id=7 got=63768 want=80000` |
| `o1-pte-wx` | M3's O1 PTE W^X refusal weakened | exit `87`, `AIUEOS_M3_MISMATCH o1.pwx_deny got=0 want=-603` |

```text
node lib/kotoba.aiueos/os/aiueos/a64-o1-kernel-link/verify-a64-o1-smp-kernel.mts --verify-live --backend both --run-all-mutants --amu <amu 9d1d20f7 root>
node --test lib/kotoba.aiueos/os/aiueos/a64-o1-kernel-link/verify-a64-o1-smp-kernel.test.mts
```

## What this does not show

- **Physical hardware**: no AArch64 board or device; KOTOBA-296.
- **TLB maintenance**: the kernel turns the MMU on from reset without a `TLBI`, which the object route does not emit. QEMU starts with empty TLBs; a real core needs the invalidate.
- **Caches**: the tables are written before the caches are on, and QEMU does not model caches.
- **Exceptions, interrupts and EL0**: no handler beyond exit-86, no GIC, no timer interrupt, no EL0.
- **UEFI**: the existing UEFI loader and C kernel in `aarch64/` are unchanged and not used here.
