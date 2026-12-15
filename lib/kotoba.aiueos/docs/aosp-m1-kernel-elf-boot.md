# AIUEOS M1 Real `KERNEL.ELF` Linkage & Live `qemu-system-x86_64` Boot Proof

- **Linear Epic**: `KOTOBA-1045`
- **Track 2 (`kernel/abi`, M1 Linkage & Live QEMU Boot)**: `KOTOBA-1048`
- **Scope**: `codex:KOTOBA-1045`
- **Execution Model**: Real freestanding `ELF64 ET_EXEC` (`EM_X86_64`) `KERNEL.ELF` linking the four Amu-compiled pure-Kotoba `ELF64 ET_REL` kernel objects with strict 4 KiB page-aligned `W^X` ELF segments and hardware `CR0.WP=1` + `EFER.NXE=1` page-table enforcement, booted live under `qemu-system-x86_64` via PVH (`XEN_ELFNOTE_PHYS32_ENTRY`) with zero C reimplementation of AVB2, PMM/VMM/Sched, GKI Syscall, or Binder/Grant logic.
- **Automation Constraint**: Typed Python 3 verifier (`verify_m1_kernel_elf.py`), zero `.sh`, zero `.mjs`, zero shell heredocs.
- **VM Assumption**: Android OS VM (`awai-vm-android` / Awai OS Cuttlefish) only; Linux guest VM premises are retired (ADR-0011).

---

## 1. Files Delivered

| Path | Role |
|---|---|
| `lib/kotoba.aiueos/os/aiueos/m1-kernel-link/m1_kernel.ld` | Strict 4 KiB page-aligned `W^X` ELF64 linker script (`PT_LOAD` `R E`, `R`, `RW` + `PT_NOTE` PVH `XEN_ELFNOTE_PHYS32_ENTRY`) |
| `lib/kotoba.aiueos/os/aiueos/m1-kernel-link/m1_entry.S` | Minimal 32-to-64-bit PVH entry trampoline constructing 4 KiB page tables with hardware `CR0.WP=1` + `EFER.NXE=1` (`RX` `.text`, `R+NX` `.rodata`, `RW+NX` `.data`/`.bss`, unmapped `< 0x100000` null guard) and 32-vector exception stubs |
| `lib/kotoba.aiueos/os/aiueos/m1-kernel-link/m1_harness.c` | Minimal freestanding COM1 (`0x3F8`) + `isa-debug-exit` (`0xF4`) harness calling all 32 linked Amu Kotoba exports directly via `__asm__("<kebab-name>")`; zero reimplemented kernel/security logic in C |
| `lib/kotoba.aiueos/os/aiueos/m1-kernel-link/verify_m1_kernel_elf.py` | End-to-end typed Python 3 compiler, linker (`gad` via SSH and/or local `zig`), ELF64 `W^X` auditor, live QEMU runner, 4-mutant fail-closed negative controller, and AArch64 cross-link verifier |
| `lib/kotoba.aiueos/docs/aosp-m1-kernel-elf-boot.md` | This verification record and explicit `KOTOBA-296` Claim Ceiling |

`lib/kotoba.aiueos/local-changes.json` and all read-only `.kotoba` inputs under `os/aiueos/native/`, `os/aiueos/aarch64/`, and `os/aiueos/kotoba/` were left untouched.

---

## 2. Pinned Amu Toolchain & Compiled `ELF64 ET_REL` Objects

- **Amu Selfhost Compiler (`kotoba-lang/amu` `origin/main` `178c0059b`)**:
  - Path: `seed/bootstrap/aarch64-macos/amu-full-root.macho`
  - Size: `3,990,944` bytes
  - SHA-256: `9f5ca8ae69de557aab8d28a6aa2b8d4c65cb270469181f49132426ab4bc97d26`
  - Compilation command: `amu-full-root.macho compile <module>.kotoba --target <target> --artifact object --output <module>.o --fuel 4194304`

### 2.1 `x86_64-aiueos-kernel-v1` Objects Linked into `KERNEL.ELF` (32 Exports)

| Module | Source SHA-256 | `.text` Bytes | Object Bytes | Object SHA-256 | Exported Symbols |
|---|---|---:|---:|---|---:|
| `aosp_avb2_ab.o` | `4b85a7c7e1592cd87af16cd440e938264a2de3255da1176a55245a4327693e36` | `17,282` | `18,486` | `9164accbcc06d80aa03e0adce0ff4cd69505d91ef8bf11e57985e8e8513e1a2f` | 8 |
| `aosp_kernel_mm_sched.o` | `5c5fb2c957d2892d8d3a6b71a84b602960b6b45e5fdeec0513bfdac8ba99d309` | `36,967` | `38,176` | `936e2c768df0aa3fd9e4a4617aa9375e0f3d235a2d0e22d2125f98e0e645f168` | 8 |
| `aosp_gki_syscall.o` | `ee45a54fe294a32a5c5093e735e33ba3218042dc8e6eb4065cc7dc53f4e6fa4c` | `12,985` | `14,193` | `5a9fdce84de680417334115e293c17941d463de213a4800aca42b5bf65c2e7ea` | 8 |
| `aosp_binder_security.o` | `3897fac9c5298622772d123bb0a040b603c3af71221330db3b0b8a84588d2ca7` | `25,313` | `26,535` | `03163ea1ebf5361a6224256322c4c87c1328d430fba7e7fe67fbf9e1a5434a5e` | 8 |

Each Amu export shim replenishes its module-local `.data` fuel `context` (`0x400000` = `4,194,304` in `0x8(%r9)`) on every call and receives arguments 1..5 in standard SysV AMD64 registers (`%rdi`, `%rsi`, `%rdx`, `%rcx`, `%r8`). Because `context` has local ELF binding (`STB_LOCAL`), all four objects link cleanly into one `KERNEL.ELF` with zero symbol collisions and zero undefined references.

### 2.2 `aarch64-aiueos-kernel-v1` Objects & Cross-Linker Audit

| Module | Source SHA-256 | `.text` Bytes | Object Bytes | Object SHA-256 | Exported Symbols |
|---|---|---:|---:|---|---:|
| `a64_boot_mmu_wx.o` | `87e2b5b1c5e0517cbeb3cf0ca964a5d8b5b058634e4e0437beca69c71a856c00` | `13,796` | `15,220` | `039c030890bca23a5de03b9b7c951660ba8d9d6f39af50678c02a3d9d6b02034` | 8 |
| `a64_el0_sched_gic.o` | `f636992caecb55eed806b37de9347ec3bb526d675f01048faa978ca63ceb2330` | `12,252` | `13,704` | `dac3ea2d9f79b848f26533f8c4fd89634cf4c53ef524900f9126e10f78ae85fb` | 8 |
| `a64_smp_barrier_probe.o` | `262748f0adea9f071796cde2833ccea8811b870e13eaff77c09daae58cde8288` | `4,240` | `5,681` | `c943b84908c93b83f8d23ee15ce5db01b3691fcd2dfacbe49f30a41b3526078e` | 8 |

- **Cross-linker availability (measured)**:
  - **Bare-metal KVM node `gad`** (`Linux x86_64`, Ubuntu 24.04): `binutils-x86-64-linux-gnu` (`GNU ld 2.42`) is installed; `aarch64-linux-gnu-ld` and `lld` are **not** installed on `gad`.
  - **Local Apple Silicon host** (`zig 0.15.2` bundled `ld.lld`): verified BOTH partial and static `EM_AARCH64` linkage across all three objects:
    - Partial link (`zig ld.lld -r -m aarch64elf`): `a64_combined_rel.o` — `33,568` bytes, SHA-256 `b3cb876819d845cb78540a925909f2e2826676495c837df07e01b9a5eb57280b`, `24` global symbols resolved.
    - Static 4 KiB `W^X` link (`zig ld.lld -m aarch64elf -z max-page-size=0x1000`): `a64_combined_static.elf` — `38,712` bytes, SHA-256 `76e85f2e173294fcea44647eaa26c54bf7e709378676b56ee83f1b5331ad3170` (all `R_AARCH64_ADR_PREL_PG_HI21` and `R_AARCH64_ADD_ABS_LO12_NC` relocations resolved).

---

## 3. Measured `KERNEL.ELF` Digests & `readelf -Wl` / `readelf -WS` W^X Verification

Verification command:
```text
python3 lib/kotoba.aiueos/os/aiueos/m1-kernel-link/verify_m1_kernel_elf.py --backend both --run-all-mutants
```

| Host / Toolchain | `KERNEL.ELF` Bytes | `KERNEL.ELF` SHA-256 | W^X Audit | QEMU Version | QEMU Exit | Verdict |
|---|---:|---|---|---|---|---|
| `gad` (`Ubuntu clang 18.1.3` + `GNU ld 2.42`) | `118,568` | `9d6e5c2cadcd5286d2819c9e8719ceccc4c6fef43d63b79e65b24239b084b18d` | PASS (`R E` / `R` / `RW`) | `QEMU 8.2.2` | `85` (`0x2a`) | **PASS** |
| Local macOS (`zig 0.15.2` `cc` + `ld.lld`) | `151,320` | `4431c0e9599211a4fc1fcba50c31214359cdcdc767df4007b05df0bc069a1881` | PASS (`R E` / `R` / `RW`) | `QEMU 11.1.3` | `85` (`0x2a`) | **PASS** |

### 3.1 Verbatim `readelf -Wl` (`gad` `KERNEL.ELF`)

```text
Elf file type is EXEC (Executable file)
Entry point 0x100000
There are 4 program headers, starting at offset 64

Program Headers:
  Type           Offset   VirtAddr           PhysAddr           FileSiz  MemSiz   Flg Align
  LOAD           0x001000 0x0000000000100000 0x0000000000100000 0x018af1 0x018af1 R E 0x1000
  LOAD           0x01a000 0x0000000000119000 0x0000000000119000 0x0016db 0x0016db R   0x1000
  LOAD           0x01c000 0x000000000011b000 0x000000000011b000 0x000168 0x00d210 RW  0x1000
  NOTE           0x01a000 0x0000000000119000 0x0000000000119000 0x000014 0x000014 R   0x4

 Section to Segment mapping:
  Segment Sections...
   00     .text
   01     .note.Xen .rodata
   02     .data .bss
   03     .note.Xen
```

### 3.2 Verbatim `readelf -WS` (`gad` `KERNEL.ELF`)

```text
Section Headers:
  [Nr] Name              Type            Address          Off    Size   ES Flg Lk Inf Al
  [ 0]                   NULL            0000000000000000 000000 000000 00      0   0  0
  [ 1] .text             PROGBITS        0000000000100000 001000 018af1 00  AX  0   0 4096
  [ 2] .note.Xen         NOTE            0000000000119000 01a000 000014 00   A  0   0  4
  [ 3] .rodata           PROGBITS        000000000011a000 01b000 0006db 00   A  0   0 4096
  [ 4] .data             PROGBITS        000000000011b000 01c000 000168 00  WA  0   0 4096
  [ 5] .bss              NOBITS          000000000011c000 01c168 00c210 00  WA  0   0 4096
  [ 6] .symtab           SYMTAB          0000000000000000 01c168 0006d8 18      7  30  8
  [ 7] .strtab           STRTAB          0000000000000000 01c840 000464 00      0   0  1
  [ 8] .shstrtab         STRTAB          0000000000000000 01cca4 00003e 00      0   0  1
```

Every `PT_LOAD` segment and allocatable section is 4 KiB page-aligned (`0x1000`) and strictly `W^X`: `.text` is `PF_R | PF_X` (`AX`, never writable), `.rodata`/`.note.Xen` is `PF_R` (`A`, never writable or executable), and `.data`/`.bss` is `PF_R | PF_W` (`WA`, never executable).

---

## 4. Verbatim Live QEMU COM1 Serial Transcript

Captured identically from BOTH `gad` (`qemu-system-x86_64 8.2.2`) and local macOS (`qemu-system-x86_64 11.1.3`) running `-machine q35,accel=tcg -cpu max -m 128M -kernel KERNEL.ELF -device isa-debug-exit,iobase=0xf4,iosize=0x04 -display none -serial file:serial.log -monitor none -no-reboot`:

```text
AIUEOS_M1_KERNEL_ELF_BOOT hw_wx=4k_wp_nxe text=0x100000..0x119000 rodata=0x119000..0x11b000 data=0x11b000..0x129000
AIUEOS_M1_AVB2_OK exports=8 pq_alg=7 rollback_refused=-106 ab_fallback=1
AIUEOS_M1_MM_SCHED_OK exports=8 wx_refused=-214 pinned_mig_refused=-224
AIUEOS_M1_GKI_SYSCALL_OK exports=8 rwx_refused=-13 gc_egress_refused=-1
AIUEOS_M1_BINDER_GRANT_OK exports=8 key_export_refused=-230 wildcard_refused=-220
AIUEOS_M1_KERNEL_ELF_PASS objects=4 exports=32 checks=58
```

---

## 5. Fail-Closed Negative Mutation Controls (`gad`)

Each Kotoba-source mutant was staged strictly in scratch memory, recompiled by pinned Amu, relinked into a mutant `KERNEL.ELF`, and booted live under `qemu-system-x86_64` on `gad`; the ELF header mutant was caught prior to boot by the fail-closed `W^X` auditor:

| Mutant | Mutation Injected | Mutant `KERNEL.ELF` SHA-256 | W^X Audit | QEMU Exit | Observed Fail-Closed Evidence |
|---|---|---|---:|---:|---|
| `avb-rollback` | Weakened `(< rollback-index stored-floor) -106` -> `0` in `aosp_avb2_ab.kotoba` | `3a3a8d62258e2618a5bef126ccf02784aba5109770babc64497ab8e5381af3f2` | PASS | `87` | `AIUEOS_M1_CHECK_MISMATCH check=avb.neg_rollback got=0 want=-106`, `AIUEOS_M1_AVB2_FAIL`, `AIUEOS_M1_KERNEL_ELF_FAIL checks=58` (`PASS` absent) |
| `vmm-rwx` | Weakened `(= (bit-and prot 6) 6) -214` -> `0` in `aosp_kernel_mm_sched.kotoba` | `782f3f50b25095435b815395502ee5e45ca1fd9b559c02971849e58e097d6cfc` | PASS | `87` | `AIUEOS_M1_CHECK_MISMATCH check=vmm.neg_rwx_mmap got=0 want=-214`, `AIUEOS_M1_MM_SCHED_FAIL`, `AIUEOS_M1_KERNEL_ELF_FAIL checks=58` (`PASS` absent); standalone CLI exits `1` |
| `keymint-export` | Weakened `op=5` / `FLAG_EXPORT_MATERIAL` `-230` -> `slot-handle` in `aosp_binder_security.kotoba` | `b84a5597a64ef850765eea3960814cce7f0ec7a47fb853eae11de0ec55966e4c` | PASS | `87` | `AIUEOS_M1_CHECK_MISMATCH check=keymint.neg_export_op got=17 want=-230`, `keymint.neg_export_flag got=17 want=-230`, `AIUEOS_M1_BINDER_GRANT_FAIL`, `AIUEOS_M1_KERNEL_ELF_FAIL checks=58` |
| `elf-wx-rwx` | Mutated `PT_LOAD[0]` `p_flags` from `R E` (`0x5`) to `RWE` (`0x7`) | `62df32929fb03aa6a51fa2cc640b5375d6f4eac664803a9f0869737e18a69a72` | **FAIL** | `-1` (blocked pre-boot) | `W^X VIOLATION: PT_LOAD[0] has both PF_W and PF_X (flags=0x7)` |

---

## 6. Source-Pin Audit

`python3 scripts/check-library-local-changes-pins.py --root lib/kotoba.aiueos` -> `PASS_SOURCE_PIN_AUDIT`.

---

## 7. `KOTOBA-296` Claim Ceiling

- **`devicePassCounted = false`**
- **`physicalScorePct = 0`**

**What this work proves**:
1. Real freestanding `ELF64 ET_EXEC` (`EM_X86_64`) linkage of all four Amu-compiled pure-Kotoba M1/M2 kernel objects (`aosp_avb2_ab.o`, `aosp_kernel_mm_sched.o`, `aosp_gki_syscall.o`, `aosp_binder_security.o`) into a single `KERNEL.ELF` with 4 KiB page-aligned `W^X` ELF segments (`PF_R|PF_X`, `PF_R`, `PF_R|PF_W`) and live hardware `CR0.WP=1` + `EFER.NXE=1` page-table enforcement.
2. Live execution under `qemu-system-x86_64` (verified on both bare-metal KVM host `gad` and local Apple Silicon macOS) invoking all 32 exported Kotoba symbols across 58 positive and fail-closed negative checks, emitting all required COM1 serial markers and exiting deterministically (`85`).
3. Four deterministic fail-closed negative mutation controls (`avb-rollback`, `vmm-rwx`, `keymint-export`, `elf-wx-rwx`) proving the verifier rejects compromised Kotoba security invariants and `W^X` ELF violations with non-zero exit codes.
4. Verified `aarch64-aiueos-kernel-v1` compilation of all three AArch64 pure-Kotoba kernel objects plus partial and static 4 KiB `W^X` `EM_AARCH64` linkage via `zig ld.lld`.

**What this work does NOT claim**:
- Bare-metal physical hardware boot on Ryzen 7 7735HS P5 hardware (`KOTOBA-1036` remains separate; `devicePassCounted = false`, `physicalScorePct = 0`).
- Full AIUEOS UEFI/Cuttlefish multi-subsystem kernel boot, real cryptographic AVB signature verification, NVMe block I/O, real ring-3 ELF process execution, real kernel Binder driver ioctls, or hardware StrongBox/TEE execution.
- Live AArch64 QEMU EL1 boot of `a64_combined_static.elf` or Android CTS/VTS/GKI ABI compliance.
