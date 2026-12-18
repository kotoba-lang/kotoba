# AIUEOS M2 All-8 Pure-Kotoba ELF64 `KERNEL_M2_7735HS.ELF` Live KVM & QEMU Boot Proof

- **Linear Epic**: `KOTOBA-1045`
- **Track 2 (`schedIpcSyscallAbi` & `kernelMemoryIsolation`, M2 All-8 Kernel Link)**: `KOTOBA-1048`
- **Physical Readiness Tracking**: `KOTOBA-296`, `KOTOBA-1036`
- **Scope**: `codex:KOTOBA-1045`
- **Execution Model**: Strictly additive freestanding `ELF64 ET_EXEC` (`EM_X86_64`) `KERNEL_M2_7735HS.ELF` linking **all 8 Amu-compiled pure-Kotoba `ELF64 ET_REL` kernel & 7735HS hardware subsystem objects (64 exported C-ABI symbols)** with strict 4 KiB page-aligned `W^X` ELF segments (`PF_R|PF_X`, `PF_R`, `PF_R|PF_W`) and live hardware `CR0.WP=1` + `EFER.NXE=1` page tables, booted LIVE under **`gad` KVM (`-enable-kvm -machine q35,accel=kvm -cpu host`)** and **local macOS QEMU (`-machine q35,accel=tcg`)**.
- **Automation Constraint**: Pure Node 26 TypeScript (`.mts`) verifier and `node --test` suite — **zero `.sh`, zero `.mjs`, zero new `.py`, zero heredocs**.
- **C-Free Purity**: `m2_harness.c` is strictly **`113` lines of C (`<= 120` LOC)** containing zero kernel, driver, NVMe/GPT, networking, GPU/HID, AVB2, VMM/Sched, GKI, or Binder implementation logic; every decision is computed live by the 64 linked Amu Kotoba exports.
- **VM Assumption**: Android OS VM (`awai-vm-android` / Awai OS Cuttlefish) only; Linux guest VM premises are retired (ADR-0011).

---

## 1. Strictly Additive Files Delivered

| Path | Role |
|---|---|
| `lib/kotoba.aiueos/os/aiueos/m2-7735hs-kernel-link/m2_kernel.ld` | Strict 4 KiB page-aligned `W^X` ELF64 linker script (`PT_LOAD` `R E`, `R`, `RW` + `PT_NOTE` PVH `XEN_ELFNOTE_PHYS32_ENTRY`, asserts `bss_end <= 0x200000`) |
| `lib/kotoba.aiueos/os/aiueos/m2-7735hs-kernel-link/m2_entry.S` | Minimal 32-to-64-bit PVH trampoline constructing 4 KiB page tables with hardware `CR0.WP=1` + `EFER.NXE=1` (`RX` `.text`, `R+NX` `.rodata`, `RW+NX` `.data`/`.bss`, unmapped `< 0x100000` null guard) and 32-vector IDT exception stubs |
| `lib/kotoba.aiueos/os/aiueos/m2-7735hs-kernel-link/m2_harness.c` | Ultra-minimal `113`-line freestanding COM1 (`0x3F8`) + `isa-debug-exit` (`0xF4`) harness invoking all 64 linked pure-Kotoba exports across 64 positive and fail-closed negative assertions |
| `lib/kotoba.aiueos/os/aiueos/m2-7735hs-kernel-link/verify-m2-7735hs-kernel-elf.mts` | Pure Node 26 `.mts` compiler, linker (`gad` + local `zig`), ELF64 `W^X` auditor, live KVM/QEMU runner, `--dry-run` checker, and 5-mutant fail-closed negative controller |
| `lib/kotoba.aiueos/os/aiueos/m2-7735hs-kernel-link/verify-m2-7735hs-kernel-elf.test.mts` | `node --test` contract, W^X auditor, boot-evaluator, and live local build + 5-mutant verification suite |
| `lib/kotoba.aiueos/docs/aosp-m2-7735hs-kernel-elf-boot.md` | This verification record and explicit `KOTOBA-296` Claim Ceiling |

All merged read-only assets (`m1-kernel-link/`, `x86_64_7735hs/*.kotoba`, `native/*.kotoba`, `aarch64/`, `lib/kotoba.aiueos/local-changes.json`, `bin/kotoba`) remain untouched.

---

## 2. Pinned Amu Toolchain & All 8 Linked `ELF64 ET_REL` Objects (64 Exports)

- **Amu Selfhost Compiler (`seed/bootstrap/aarch64-macos/amu-full-root.macho`)**:
  - Size: `3,990,944` bytes
  - SHA-256: `febbf19f438ebde5800ef5e30ce0b4f6e5563fe1cd5c12f2525043990fc856b2`
  - Compile flags: `--target x86_64-aiueos-kernel-v1 --artifact object --fuel 4194304`

| # | Module (`x86_64-aiueos-kernel-v1`) | Source SHA-256 | `.text` Bytes | Object Bytes | Object SHA-256 | Exports |
|---:|---|---|---:|---:|---|---:|
| 1 | `acpi_pcie_ecam.o` (`#1414`) | `ee8ffdd0924ec8b4b04306a154bdff9c3e2aad6c8f7653cc7a2d2b809818cd86` | `17,134` | `18,360` | `906c6bf73be5fddb62cf153990fb85e64c6ce13d9db40fdbe1c6310cbdbc398b` | 8 |
| 2 | `nvme_gpt14.o` (`#1414`) | `01609e178c4c4c8477ad11c483a26689affaa0c8721b5f9476796872d44f8c50` | `19,874` | `21,111` | `c5aeb1ac24e476253a2f7f319ed0c54c166597f248de3acd26e15e9472b5dd21` | 8 |
| 3 | `net_r8169_e1000e_tcp.o` (`#1414`) | `50c940f1573793701874303b4c45905b4aba3b7fe59990b168fad8edc8461969` | `22,232` | `23,453` | `1e594a23acab0509cff7e0b6b5d9af43ce1072841a4ec06756cdd31cec8a5eed` | 8 |
| 4 | `gpu_gop_amdgpu_hid.o` (`#1414`) | `bc68a32efb3d145f939b86d34173661d9dee3ecaff6f419424a98af26a292170` | `14,650` | `15,890` | `d0d740b88d462614de8e23bd7ac8bf7faa913a2e0ebf2ae8a584634433456bd7` | 8 |
| 5 | `aosp_avb2_ab.o` (`#1417`) | `4b85a7c7e1592cd87af16cd440e938264a2de3255da1176a55245a4327693e36` | `17,282` | `18,486` | `9164accbcc06d80aa03e0adce0ff4cd69505d91ef8bf11e57985e8e8513e1a2f` | 8 |
| 6 | `aosp_kernel_mm_sched.o` (`#1417`) | `5c5fb2c957d2892d8d3a6b71a84b602960b6b45e5fdeec0513bfdac8ba99d309` | `36,967` | `38,176` | `936e2c768df0aa3fd9e4a4617aa9375e0f3d235a2d0e22d2125f98e0e645f168` | 8 |
| 7 | `aosp_gki_syscall.o` (`#1417`) | `ee45a54fe294a32a5c5093e735e33ba3218042dc8e6eb4065cc7dc53f4e6fa4c` | `12,985` | `14,193` | `5a9fdce84de680417334115e293c17941d463de213a4800aca42b5bf65c2e7ea` | 8 |
| 8 | `aosp_binder_security.o` (`#1417`) | `3897fac9c5298622772d123bb0a040b603c3af71221330db3b0b8a84588d2ca7` | `25,313` | `26,535` | `03163ea1ebf5361a6224256322c4c87c1328d430fba7e7fe67fbf9e1a5434a5e` | 8 |
| **Total** | **8 Pure-Kotoba Objects** | — | **`166,437`** | **`176,204`** | — | **64** |

---

## 3. Measured `KERNEL_M2_7735HS.ELF` Digests & `readelf -Wl` / `readelf -WS` W^X Verification

Verification command:
```text
node lib/kotoba.aiueos/os/aiueos/m2-7735hs-kernel-link/verify-m2-7735hs-kernel-elf.mts --verify-live --backend both --run-all-mutants
```

| Host / Toolchain | Accel | `KERNEL_M2_7735HS.ELF` Bytes | SHA-256 | W^X Audit | QEMU Version | Exit | Verdict |
|---|---|---:|---|---|---|---|---|
| `gad` (`Ubuntu clang 18.1.3` + `GNU ld 2.42`) | **Hardware KVM (`-enable-kvm`)** | `194,144` | `e0da77cc51d76048049feec723264da5613d511a3bfc67e08ee98486a40073ec` | PASS (`R E` / `R` / `RW`) | `QEMU 8.2.2` | `85` (`0x2a`) | **PASS** |
| Local macOS (`zig 0.15.2` `cc` + `ld.lld`) | TCG (`-machine q35,accel=tcg`) | `222,408` | `69521993667faad3b479d8467f185b38196cd05d7c4be2c1a65e9fcc8a527dd2` | PASS (`R E` / `R` / `RW`) | `QEMU 11.1.3` | `85` (`0x2a`) | **PASS** |

### 3.1 Verbatim `readelf -Wl` (`gad` `KERNEL_M2_7735HS.ELF`)

```text
Elf file type is EXEC (Executable file)
Entry point 0x100000
There are 4 program headers, starting at offset 64

Program Headers:
  Type           Offset   VirtAddr           PhysAddr           FileSiz  MemSiz   Flg Align
  LOAD           0x001000 0x0000000000100000 0x0000000000100000 0x02a931 0x02a931 R E 0x1000
  LOAD           0x02c000 0x000000000012b000 0x000000000012b000 0x0014db 0x0014db R   0x1000
  LOAD           0x02e000 0x000000000012d000 0x000000000012d000 0x0002a8 0x00d204 RW  0x1000
  NOTE           0x02c000 0x000000000012b000 0x000000000012b000 0x000014 0x000014 R   0x4

 Section to Segment mapping:
  Segment Sections...
   00     .text
   01     .note.Xen .rodata
   02     .data .bss
   03     .note.Xen
```

### 3.2 Verbatim `readelf -WS` (`gad` `KERNEL_M2_7735HS.ELF`)

```text
Section Headers:
  [Nr] Name              Type            Address          Off    Size   ES Flg Lk Inf Al
  [ 0]                   NULL            0000000000000000 000000 000000 00      0   0  0
  [ 1] .text             PROGBITS        0000000000100000 001000 02a931 00  AX  0   0 4096
  [ 2] .note.Xen         NOTE            000000000012b000 02c000 000014 00   A  0   0  4
  [ 3] .rodata           PROGBITS        000000000012c000 02d000 0004db 00   A  0   0 4096
  [ 4] .data             PROGBITS        000000000012d000 02e000 0002a8 00  WA  0   0 4096
  [ 5] .bss              NOBITS          000000000012e000 02e2a8 00c204 00  WA  0   0 4096
  [ 6] .symtab           SYMTAB          0000000000000000 02e2a8 000a68 18      7  36  8
  [ 7] .strtab           STRTAB          0000000000000000 02ed10 0006cc 00      0   0  1
  [ 8] .shstrtab         STRTAB          0000000000000000 02f3dc 00003e 00      0   0  1
```

---

## 4. Verbatim Live KVM & QEMU COM1 Serial Transcript

Captured identically from BOTH `gad` KVM (`-enable-kvm -machine q35,accel=kvm -cpu host`) and local macOS QEMU (`-machine q35,accel=tcg -cpu max`):

```text
AIUEOS_M2_7735HS_BOOT hw_wx=4k_wp_nxe objects=8 exports=64
AIUEOS_M2_ACPI_PCIE_OK exports=8
AIUEOS_M2_NVME_GPT14_OK exports=8
AIUEOS_M2_NET_TLS_OK exports=8
AIUEOS_M2_GPU_HID_OK exports=8
AIUEOS_M2_AVB2_OK exports=8
AIUEOS_M2_MM_SCHED_OK exports=8
AIUEOS_M2_GKI_BINDER_OK exports=16
AIUEOS_M2_7735HS_PASS objects=8 exports=64 checks=64
```

---

## 5. Fail-Closed Negative Mutation Boots (`5 / 5` Trapped on `gad` KVM & Local macOS)

| # | Mutant | Mutation Injected (Isolated Scratch Copy) | Mutant `KERNEL_M2_7735HS.ELF` SHA-256 (`gad`) | W^X Audit | Exit | Observed Fail-Closed Evidence |
|---:|---|---|---|---|---:|---|
| 1 | `nvme-4kn` | Weakened 4Kn (`4096B`) refusal `-310` -> `500118192` in `nvme_gpt14.kotoba` | `797d1262a9e6a68e2ceac4874c8e3265e3a76fb21d611b05a889c99a59732bf4` | PASS | `87` | `AIUEOS_M2_MISMATCH nvme.4kn_deny got=500118192 want=-310`, `AIUEOS_M2_NVME_GPT14_FAIL`, `AIUEOS_M2_7735HS_FAIL checks=64` |
| 2 | `gpt-crc32` | Weakened GPT CRC32 mismatch `-324` -> `14` in `nvme_gpt14.kotoba` | `5f8ef818adad943270b501e6c0149e20e910cf16030c3a65ab9a2955b7cb6a7c` | PASS | `87` | `AIUEOS_M2_MISMATCH gpt.hdr_crc_deny got=14 want=-324`, `AIUEOS_M2_NVME_GPT14_FAIL`, `AIUEOS_M2_7735HS_FAIL checks=64` |
| 3 | `elf-wx-rwx` | Mutated `PT_LOAD[0]` `p_flags` from `R E` (`0x5`) to `RWE` (`0x7`) | `d8992e03bec2f8792800b161ffc44bc53cd40d28b6ab1282c38ae40b486983c6` | **FAIL** | `-1` | Blocked pre-boot: `W^X VIOLATION: PT_LOAD[0] has both PF_W and PF_X (flags=0x7)` |
| 4 | `amdgpu-fw12` | Weakened 12th Yellow Carp blob refusal `-510` -> `12` in `gpu_gop_amdgpu_hid.kotoba` | `3e1009197231f14876d22a363d8063d20f7351135c819a213b3ad7e24916c065` | PASS | `87` | `AIUEOS_M2_MISMATCH amd.fw12_miss got=12 want=-510`, `AIUEOS_M2_GPU_HID_FAIL`, `AIUEOS_M2_7735HS_FAIL checks=64` |
| 5 | `binder-grant` | Weakened production SELinux/Binder wildcard grant refusal `-220` -> `1` in `aosp_binder_security.kotoba` | `df94534cd6448a00aa9a59bcbaa1048531e2d4c99c9acad88b33e8c84988eb3e` | PASS | `87` | `AIUEOS_M2_MISMATCH se.wc_deny got=1 want=-220`, `AIUEOS_M2_GKI_BINDER_FAIL`, `AIUEOS_M2_7735HS_FAIL checks=64` |

---

## 6. Source-Pin Audit

`python3 scripts/check-library-local-changes-pins.py --root lib/kotoba.aiueos` -> `PASS_SOURCE_PIN_AUDIT`.

---

## 7. `KOTOBA-296` Claim Ceiling (Explicit Physical Hardware Boundary)

- **`physicalScorePct = 0`**
- **`strictHardwareVerified = false`**
- **`requiresOwnerPhysicalGate = true`**
- **`devicePassCounted = false`**

**What this milestone proves**:
1. All 8 Amu-compiled pure-Kotoba `ELF64 ET_REL` objects (4 merged `#1414` 7735HS hardware subsystem cores + 4 merged `#1417` M1 AOSP kernel cores = 64 exported symbols) link cleanly with zero symbol collisions into a single 64-bit `W^X` (`4 KiB` `PT_LOAD`, `CR0.WP=1`, `EFER.NXE=1`) `KERNEL_M2_7735HS.ELF`.
2. `KERNEL_M2_7735HS.ELF` boots LIVE on bare-metal KVM node `gad` (`qemu-system-x86_64 -enable-kvm -machine q35,accel=kvm -cpu host`) and local macOS QEMU (`accel=tcg`), executing all 64 exported pure-Kotoba symbols across 64 checks and emitting all 9 required COM1 serial markers with exit `85`.
3. Five independent fail-closed negative mutation controls (`nvme-4kn`, `gpt-crc32`, `elf-wx-rwx`, `amdgpu-fw12`, `binder-grant`) are deterministically trapped non-zero (`5 / 5`).

**What this milestone does NOT claim**:
- Any physical hardware boot, flashing, or live MMIO/DMA execution on physical AMD Ryzen 7 7735HS hardware (`7735hs-609d34` and `glkvm.local` were NOT touched; `physicalScorePct = 0`, `strictHardwareVerified = false`, `requiresOwnerPhysicalGate = true`).
- Real cryptographic AVB signature verification, physical NVMe block I/O, physical NIC/AMDGPU/xHCI register I/O, or Android CTS/VTS certification.
