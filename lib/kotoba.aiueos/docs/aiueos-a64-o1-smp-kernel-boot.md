# AIUEOS AArch64 O1 kernel: `KERNEL_A64_O1.ELF` on QEMU virt with 4 cores (2026-12-19)

- **Linear**: `KOTOBA-1045`, gap node `os-aarch64-smp-kernel` (kotoba-lang `docs/stack-maturity-osdk/gap-toc.mts`)
- **Scope**: `codex:KOTOBA-1045`
- **Compiler**: Amu `9d1d20f7` (macOS root `ff9fab1b…`), `--target aarch64-aiueos-kernel-v1 --artifact object`
- **Claim ceiling**: QEMU TCG (gad, local) and QEMU HVF on a Lab LAN Mac mini. No bare-metal AArch64 boot; `KOTOBA-296` stays `physicalScorePct=0`, `requiresOwner=true`.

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
- three primitives: a PL011 byte for the O1 stage's output, the PSCI `CPU_ON` call (HVC), and the PSCI `SYSTEM_OFF` call (HVC `0x84000008`) that powers the guest off;
- a vector table whose every entry prints `AIUEOS_A64_FAULT` and powers off.

The kernel prints its own exit code, `AIUEOS_A64_EXIT code=85` (pass) or `code=87` (a check failed), and the verifier reads it from the serial. A fault line counts as code 86. The earlier semihosting exit does not run under HVF, so PSCI replaced it: PSCI works the same under TCG and HVF. PASS also needs QEMU to end on its own with status 0. A guest that never powers off is killed at the deadline and fails.

## Measured (2026-12-19)

The image is linked once with `zig ld.lld`. The same bytes boot on three hosts:

- gad: x86_64, so the aarch64 guest runs on TCG, not KVM;
- local macOS: TCG;
- jacob-lan, an inventoried Lab LAN Mac mini (Apple M4): HVF, hardware virtualization. Its 4 vCPUs run on real cores, so the SMP atomics and the lock run on real hardware cores.

| | value |
|---|---|
| `KERNEL_A64_O1.ELF` | `87,664` bytes, sha256 `e18ab2d887a605ff57e151a30e60f139855f7487fb0fb2890dffdfd2894b69bb` |
| PT_LOAD | `R-X` at `0x40200000` (77,180 B), `RW-` at `0x40400000` (81,920 B); no W+X segment |
| `.text` | Kotoba `73,000 B`, entry `4,144 B`, most of it the 2 KiB-aligned vector table (`94.63%` Kotoba) |

Every boot ran `qemu-system-aarch64 -M virt -smp 4 -m 512M -kernel KERNEL_A64_O1.ELF`. TCG added `-cpu cortex-a72 -accel tcg,thread=multi`; HVF added `-cpu host -accel hvf`.

| host | QEMU | exit line | QEMU status | wall |
|---|---|---|---|---|
| gad | 8.2.2, TCG | `85` PASS | `0` (PSCI off) | 0.29 s |
| local macOS | 11.1.3, TCG | `85` PASS | `0` | 0.25 s |
| jacob-lan (Apple M4) | 10.2.0, HVF | `85` PASS | `0` | 0.21 s |

The serial is the same bytes on all three, sha256 `6e082d00fd1bc3cf31c6268ef0a7f48c1282adcf6897fc735a69605a58f1576e`:

```text
AIUEOS_A64_KOTOBA_MMIO
AIUEOS_M3_O1_BOUNDARY_OK exports=24
AIUEOS_A64_SMP_OK counter=80000 plain=80000
AIUEOS_A64_O1_PASS cores=4 checks=51
AIUEOS_A64_EXIT code=85
```

Before an HVF boot, the verifier reads `vm_stat` on the host. It refuses to boot when the free, inactive, speculative and purgeable pages come to less than 1.5 GiB: the 1.0 GiB Splash guard plus the 512 MiB guest. jacob-lan had about 8.2 GiB. The run used no GUI, Keychain or TCC. The remote directory is removed after each boot, and no QEMU process was left running.

Mutants: each changes one source, and none reaches the PASS line. All four ran on gad (TCG) and on jacob-lan (HVF).

| mutant | change | gad TCG | jacob-lan HVF |
|---|---|---|---|
| `a64-wxn-off` | SCTLR without WXN | exit `87`, `AIUEOS_A64_MISMATCH id=2 got=4101 want=528389` | the same |
| `a64-text-writable` | the text block mapped writable | no exit line; killed at the deadline | the same |
| `a64-smp-unlocked` | the plain increment without the CAS lock | exit `87`, `id=7 got=64797 want=80000` | exit `87`, `id=7 got=79977 want=80000` |
| `o1-pte-wx` | M3's O1 PTE W^X refusal weakened | exit `87`, `AIUEOS_M3_MISMATCH o1.pwx_deny got=0 want=-603` | the same |

`a64-text-writable`: the CPU takes a Prefetch Abort on the first fetch after the MMU is on (seen under TCG: ESR `0x8600000e`, EC `0x21`, level-2 permission fault). The vector table is in the same block, so the fault handler cannot run either.

`a64-smp-unlocked`: on real cores under HVF the unlocked increment lost only 23 of 80,000 updates in this run, against about 15,000 under TCG. A run that loses none would pass this mutant. The locked kernel's result does not depend on that timing.

```text
node lib/kotoba.aiueos/os/aiueos/a64-o1-kernel-link/verify-a64-o1-smp-kernel.mts --verify-live --backend gad --run-all-mutants --amu <amu 9d1d20f7 root>
node lib/kotoba.aiueos/os/aiueos/a64-o1-kernel-link/verify-a64-o1-smp-kernel.mts --verify-live --backend hvf --hvf-host <Lab LAN host> --run-all-mutants --amu <amu 9d1d20f7 root>
node --test lib/kotoba.aiueos/os/aiueos/a64-o1-kernel-link/verify-a64-o1-smp-kernel.test.mts
```

## What this does not show

- **Bare-metal boot**: HVF runs the guest on real Apple cores, but QEMU still provides the virt machine: PL011, PSCI and the memory map. No AArch64 board has booted this image on its own. That is a separate owner-gated part under KOTOBA-296.
- **TLB maintenance**: the kernel turns the MMU on from reset without a `TLBI`, which the object route does not emit. QEMU starts with empty TLBs; a real core needs the invalidate.
- **Caches**: the tables are written before the caches are on, and QEMU does not model caches.
- **Exceptions, interrupts and EL0**: no handler beyond the fault line and power-off, no GIC, no timer interrupt, no EL0.
- **UEFI**: the existing UEFI loader and C kernel in `aarch64/` are unchanged and not used here.
