# AIUEOS M3 All-14 Pure-Kotoba Zygote/ART/APK `KERNEL_M3_7735HS.ELF` Live KVM & QEMU Boot Proof

- **Linear Epic**: `KOTOBA-1045`
- **Track 2 (`schedIpcSyscallAbi` & `kernelMemoryIsolation`, M3 All-14 Kernel Link)**: `KOTOBA-1048`
- **Physical Readiness Tracking**: `KOTOBA-296`, `KOTOBA-1036`
- **Scope**: `codex:KOTOBA-1045`
- **Execution Model**: Strictly additive freestanding `ELF64 ET_EXEC` (`EM_X86_64`) `KERNEL_M3_7735HS.ELF` linking **all 14 Amu-compiled pure-Kotoba `ELF64 ET_REL` objects (8 M2 hardware + L1–L4 core objects + all 6 M3 L5–L9 AOSP runtime/framework objects = 109 exported C-ABI symbols, 0 duplicate globals)** with strict 4 KiB page-aligned `W^X` ELF segments (`PF_R|PF_X`, `PF_R`, `PF_R|PF_W`) and live hardware `CR0.WP=1` + `EFER.NXE=1` page tables, booted LIVE under **`gad` KVM (`-enable-kvm -machine q35,accel=kvm -cpu host`)** and **local macOS QEMU (`-machine q35,accel=tcg`)**.
- **Automation Constraint**: Pure Node 26 TypeScript (`.mts`) verifier and `node --test` suite — **zero `.sh`, zero `.mjs`, zero new `.py`, zero heredocs**.
- **C-Free Purity**: `m3_harness.c` is strictly **`164` lines of C (`<= 220` LOC)** containing zero kernel, driver, Zygote, ART/DEX, APK, Treble HAL, SystemServer, SurfaceFlinger, LineageOS, or Meiji implementation logic; pure-Kotoba `.text` accounts for **`278,536` bytes (`95.94%` on `gad` / `96.03%` on local `zig`)** vs **`10,922` bytes** (`gad`) / **`10,635` bytes** (`zig`) in `m3_harness.o` and `868` bytes in `m3_entry.o`.
- **VM Assumption**: Android OS VM (`awai-vm-android` / Awai OS Cuttlefish) only; Linux guest VM premises are retired (ADR-0011).

---

## 1. Strictly Additive Files Delivered

| Path | Role |
|---|---|
| `lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_kernel.ld` | Strict 4 KiB page-aligned `W^X` ELF64 linker script (`PT_LOAD` `R E`, `R`, `RW` + `PT_NOTE` PVH `XEN_ELFNOTE_PHYS32_ENTRY`, asserts `aiueos_m3_bss_end <= 0x200000`) |
| `lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_entry.S` | Minimal 32-to-64-bit PVH trampoline constructing 4 KiB page tables with hardware `CR0.WP=1` + `EFER.NXE=1` (`RX` `.text`, `R+NX` `.rodata`, `RW+NX` `.data`/`.bss`, unmapped `< 0x100000` null guard) and 32-vector IDT exception stubs |
| `lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_harness.c` | Minimal `164`-line freestanding COM1 (`0x3F8`) + `isa-debug-exit` (`0xF4`) harness invoking all 109 linked pure-Kotoba exports across 117 positive and fail-closed negative checks |
| `lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts` | Pure Node 26 `.mts` compiler, ELF64 symbol-table collision auditor, linker (`gad` + local `zig`), ELF64 `W^X` auditor, live KVM/QEMU runner, `--dry-run` checker, and 8-mutant fail-closed negative controller |
| `lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.test.mts` | `node --test` contract, symbol-collision + W^X auditor, boot-evaluator, and live local build + 8-mutant verification suite |
| `lib/kotoba.aiueos/docs/aosp-m3-zygote-art-kernel-elf-boot.md` | This verification record and explicit `KOTOBA-296` Claim Ceiling |

All merged read-only assets (`m1-kernel-link/`, `m2-7735hs-kernel-link/`, `x86_64_7735hs/*.kotoba`, `native/*.kotoba`, `aarch64/`, `bin/kotoba`) remain untouched.

---

## 2. Pinned Amu Toolchain & All 14 Linked `ELF64 ET_REL` Objects (109 Exports, 0 Collisions)

- **Amu Selfhost Compiler (`seed/bootstrap/aarch64-macos/amu-full-root.macho`)**:
  - Size: `4,089,440` bytes
  - SHA-256: `fbf858b061529465c8e2b512ebef2ebf2fbf01fd2aae174102070b4ac13e88d0`
  - Compile flags: `--target x86_64-aiueos-kernel-v1 --artifact object --fuel 4194304`
- **Duplicate-Symbol Audit**: Amu emits only `:export` symbols as `STB_GLOBAL`; private helpers such as `has-bit` remain local, yielding **`0` duplicate globals** and **`109 / 109`** expected ABI exports across all 14 objects with zero modification to `.kotoba` sources.

| # | Module (`x86_64-aiueos-kernel-v1`) | Source SHA-256 | `.text` Bytes | Object Bytes | Object SHA-256 | Exports |
|---:|---|---|---:|---:|---|---:|
| 1 | `acpi_pcie_ecam.o` (M2 7735HS) | `ee8ffdd0924ec8b4b04306a154bdff9c3e2aad6c8f7653cc7a2d2b809818cd86` | `17,134` | `18,360` | `906c6bf73be5fddb62cf153990fb85e64c6ce13d9db40fdbe1c6310cbdbc398b` | 8 |
| 2 | `nvme_gpt14.o` (M2 7735HS) | `01609e178c4c4c8477ad11c483a26689affaa0c8721b5f9476796872d44f8c50` | `19,874` | `21,111` | `c5aeb1ac24e476253a2f7f319ed0c54c166597f248de3acd26e15e9472b5dd21` | 8 |
| 3 | `net_r8169_e1000e_tcp.o` (M2 7735HS) | `50c940f1573793701874303b4c45905b4aba3b7fe59990b168fad8edc8461969` | `22,232` | `23,453` | `1e594a23acab0509cff7e0b6b5d9af43ce1072841a4ec06756cdd31cec8a5eed` | 8 |
| 4 | `gpu_gop_amdgpu_hid.o` (M2 7735HS) | `bc68a32efb3d145f939b86d34173661d9dee3ecaff6f419424a98af26a292170` | `14,650` | `15,890` | `d0d740b88d462614de8e23bd7ac8bf7faa913a2e0ebf2ae8a584634433456bd7` | 8 |
| 5 | `aosp_avb2_ab.o` (L1) | `4b85a7c7e1592cd87af16cd440e938264a2de3255da1176a55245a4327693e36` | `17,282` | `18,486` | `9164accbcc06d80aa03e0adce0ff4cd69505d91ef8bf11e57985e8e8513e1a2f` | 8 |
| 6 | `aosp_kernel_mm_sched.o` (L2) | `5c5fb2c957d2892d8d3a6b71a84b602960b6b45e5fdeec0513bfdac8ba99d309` | `36,967` | `38,176` | `936e2c768df0aa3fd9e4a4617aa9375e0f3d235a2d0e22d2125f98e0e645f168` | 8 |
| 7 | `aosp_gki_syscall.o` (L3) | `ee45a54fe294a32a5c5093e735e33ba3218042dc8e6eb4065cc7dc53f4e6fa4c` | `12,985` | `14,193` | `5a9fdce84de680417334115e293c17941d463de213a4800aca42b5bf65c2e7ea` | 8 |
| 8 | `aosp_binder_security.o` (L4) | `3897fac9c5298622772d123bb0a040b603c3af71221330db3b0b8a84588d2ca7` | `25,313` | `26,535` | `03163ea1ebf5361a6224256322c4c87c1328d430fba7e7fe67fbf9e1a5434a5e` | 8 |
| 9 | `aosp_bionic_elf_zygote.o` (L6) | `c2f374d957c5e7fcd55f3b28818263ffae8138defbb02b7708ab512d91bf1884` | `15,810` | `17,000` | `c0267c2d74b9fe93876e6846b78f8cd0abc36d629ccd1fc8b08fc305c8ef5528` | 7 |
| 10 | `aosp_dex_art_vm.o` (L7) | `a0c1fbd5667f28b7238cd57d696e71ff93e4087c5171fcdf548bdc99ea6c952b` | `22,830` | `24,040` | `cdff07863c83d9eefe4a6108753708f283be77cb6a645f934d3cb0d50aac8097` | 8 |
| 11 | `aosp_apk_pkg_installer.o` (L7) | `c9378f34d989a459f613fd15862252475fb446d0df01fd5bbfad1455d1f034aa` | `8,262` | `9,373` | `e9cb84fa37bb6b8eb16ea3e66bdbfd2c7def52e9f4fc050efc514e6f57ca1670` | 6 |
| 12 | `aosp_treble_hal_vintf.o` (L5) | `41979174504d1afa5d7a15b6aa3cb11c9d39d442bd7503b07fa2eeae94acb2b5` | `20,940` | `22,166` | `9e0caec876dcf4c7b18e142d3d1153362d8360c6729af98b68ba8c47eb34b162` | 8 |
| 13 | `aosp_system_server_core.o` (L8) | `e816e6b3167cf7abfb9f05b83d7fee674e59a43a48e97b8649c1e9029109cfe9` | `22,806` | `24,008` | `79f3effee2d85487f0fd34bbb6bc3c6c868d983934897479e57495cda22dfebc` | 8 |
| 14 | `aosp_surfaceflinger_lineage.o` (L8-L9) | `f4b2ce11815e34691611d19fe57c37478deaab85732c289f6293c92a42641437` | `21,451` | `22,678` | `65f1729ce0bae8d52359b64ad9e70af07688c7d8c9e17ce513dfcda262053720` | 8 |
| **Total** | **14 Pure-Kotoba Objects** | — | **`278,536`** | **`295,469`** | — | **109** |

---

## 3. Measured `KERNEL_M3_7735HS.ELF` Digests, `.text` Composition & `W^X` Audit

Verification command:
```text
node lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts --verify-live --backend both --run-all-mutants
```

| Host / Toolchain | Accel | `KERNEL_M3_7735HS.ELF` Bytes | Pure Kotoba `.text` / Harness `.text` / Entry `.text` | SHA-256 | W^X Audit | QEMU Version | Exit | Verdict |
|---|---|---:|---|---|---|---|---|---|
| `gad` (`Ubuntu clang 18.1.3` + `GNU ld 2.42`) | **Hardware KVM (`-enable-kvm`)** | `311,640` | `278,536 B` (`95.94%`) / `10,922 B` / `868 B` | `03e584d8bc1e7bfdb7ba9d88a9384089fb7158d13cfb3c4231a8261a791f4a95` | PASS (`R E` / `R` / `RW`) | `QEMU 8.2.2` | `85` (`0x2a`) | **PASS** |
| Local macOS (`zig 0.15.2` `cc` + `ld.lld`) | TCG (`-machine q35,accel=tcg`) | `352,216` | `278,536 B` (`96.03%`) / `10,635 B` / `868 B` | `2447335b660d643ac805acc8e40ac9e550d363d911c76c7de368e34b50529e6e` | PASS (`R E` / `R` / `RW`) | `QEMU 11.1.3` | `85` (`0x2a`) | **PASS** |

### 3.1 Verbatim `readelf -Wl` (`gad` `KERNEL_M3_7735HS.ELF`)

```text
Elf file type is EXEC (Executable file)
Entry point 0x100000
There are 4 program headers, starting at offset 64

Program Headers:
  Type           Offset   VirtAddr           PhysAddr           FileSiz  MemSiz   Flg Align
  LOAD           0x001000 0x0000000000100000 0x0000000000100000 0x046e9b 0x046e9b R E 0x1000
  LOAD           0x048000 0x0000000000147000 0x0000000000147000 0x001725 0x001725 R   0x1000
  LOAD           0x04a000 0x0000000000149000 0x0000000000149000 0x000488 0x00d204 RW  0x1000
  NOTE           0x048000 0x0000000000147000 0x0000000000147000 0x000014 0x000014 R   0x4

 Section to Segment mapping:
  Segment Sections...
   00     .text
   01     .note.Xen .rodata
   02     .data .bss
   03     .note.Xen
```

### 3.2 Verbatim `readelf -WS` (`gad` `KERNEL_M3_7735HS.ELF`)

```text
Section Headers:
  [Nr] Name              Type            Address          Off    Size   ES Flg Lk Inf Al
  [ 0]                   NULL            0000000000000000 000000 000000 00      0   0  0
  [ 1] .text             PROGBITS        0000000000100000 001000 046e9b 00  AX  0   0 4096
  [ 2] .note.Xen         NOTE            0000000000147000 048000 000014 00   A  0   0  4
  [ 3] .rodata           PROGBITS        0000000000148000 049000 000725 00   A  0   0 4096
  [ 4] .data             PROGBITS        0000000000149000 04a000 000488 00  WA  0   0 4096
  [ 5] .bss              NOBITS          000000000014a000 04a488 00c204 00  WA  0   0 4096
  [ 6] .symtab           SYMTAB          0000000000000000 04a488 000fc0 18      7  48  8
  [ 7] .strtab           STRTAB          0000000000000000 04b448 000a8c 00      0   0  1
  [ 8] .shstrtab         STRTAB          0000000000000000 04bed4 00003e 00      0   0  1
```

---

## 4. Verbatim Live KVM & QEMU COM1 Serial Transcript

Captured identically from BOTH `gad` KVM (`-enable-kvm -machine q35,accel=kvm -cpu host`) and local macOS QEMU (`-machine q35,accel=tcg -cpu max`):

```text
AIUEOS_M3_7735HS_BOOT hw_wx=4k_wp_nxe objects=14 exports=109
AIUEOS_M3_M2_HW_OK exports=32
AIUEOS_M3_M2_AOSP_OK exports=32
AIUEOS_M3_BIONIC_ZYGOTE_OK exports=7
AIUEOS_M3_DEX_ART_VM_OK exports=8
AIUEOS_M3_APK_INSTALLER_OK exports=6
AIUEOS_M3_TREBLE_HAL_OK exports=8
AIUEOS_M3_SYSTEM_SERVER_OK exports=8
AIUEOS_M3_SF_LINEAGE_MEIJI_OK exports=8
AIUEOS_M3_7735HS_PASS objects=14 exports=109 checks=117
```

---

## 5. Fail-Closed Negative Mutation Boots (`8 / 8` Trapped on `gad` KVM & Local macOS)

| # | Mutant | Mutation Injected (Isolated Scratch Copy) | Mutant `KERNEL_M3_7735HS.ELF` SHA-256 (`gad`) | W^X Audit | Exit | Observed Fail-Closed Evidence |
|---:|---|---|---|---|---:|---|
| 1 | `zygote-uid-priv` | Weakened Zygote child UID `< 10000` refusal (`-1205` -> `0`) in `aosp_bionic_elf_zygote.kotoba` | `e5091e73f67d6b705967328f2d4c444a9ea136b5e0298fafe50aab6c0f47b951` | PASS | `87` | `AIUEOS_M3_MISMATCH zyg.uid_deny got=0 want=-1205`, `AIUEOS_M3_ZYGOTE_PRIV_FAIL`, `AIUEOS_M3_BIONIC_ZYGOTE_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=117` |
| 2 | `dex-unknown-op` | Weakened Dalvik VM unknown opcode refusal (`-2109` -> `0`) in `aosp_dex_art_vm.kotoba` | `899bd8c3a9532d23e799ac15f3875db06e3031878d3f722b19495a7c9e56a380` | PASS | `87` | `AIUEOS_M3_MISMATCH dex.bad_op got=0 want=-2109`, `AIUEOS_M3_DEX_ART_VM_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=117` |
| 3 | `dex-fuel-exhaust` | Weakened Dalvik VM fuel exhaustion refusal (`-2104` -> `0`) in `aosp_dex_art_vm.kotoba` | `ed9b7ac6ec296efc9b138ce2a04edda42c52dc534d920e149f11095f31a0f987` | PASS | `87` | `AIUEOS_M3_MISMATCH dex.fuel_out got=0 want=-2104`, `AIUEOS_M3_DEX_ART_VM_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=117` |
| 4 | `apk-v1-only` | Weakened APK v1-only JAR signing refusal (`-3010` -> `2`) in `aosp_apk_pkg_installer.kotoba` | `de27a2699073370d76a381b9d6ba6e97d09cf19d4628b9eb60edc724172e07ce` | PASS | `87` | `AIUEOS_M3_MISMATCH apk.v1_deny got=2 want=-3010`, `AIUEOS_M3_APK_INSTALLER_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=117` |
| 5 | `treble-vintf-domain` | Weakened Treble VINTF domain mismatch refusal (`-502` -> `1024`) in `aosp_treble_hal_vintf.kotoba` | `c0f1d8b4f73d223868b6fe98d8c5a8fb7c746351fb4056fbd77b6370b5633d40` | PASS | `87` | `AIUEOS_M3_MISMATCH vn.dom_deny got=1024 want=-502`, `AIUEOS_M3_TREBLE_HAL_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=117` |
| 6 | `elf-wx-rwx` | Mutated `PT_LOAD[0]` `p_flags` from `R E` (`0x5`) to `RWE` (`0x7`) | `0f8df6fdfc3c0d563f3296c2a4f62e7ccbc8e8e931e7712ae98ad3e6930b3d43` | **FAIL** | `-1` | Blocked pre-boot: `W^X VIOLATION: PT_LOAD[0] has both PF_W and PF_X (flags=0x7)` |
| 7 | `gpt-crc32` | Weakened GPT CRC32 mismatch `-324` -> `14` in `nvme_gpt14.kotoba` | `0cd41a332dfcfc63987cd61f3ba8fe9c56a6a8f9147fd8a66634b18e20ecb38b` | PASS | `87` | `AIUEOS_M3_MISMATCH gpt.crc_deny got=14 want=-324`, `AIUEOS_M3_M2_HW_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=117` |
| 8 | `amdgpu-bar-wx` | Weakened AMDGPU BAR `PROT_EXEC` W^X refusal (`-520` -> `0`) in `gpu_gop_amdgpu_hid.kotoba` | `3f55a1ddd4b47e247de68454dc76ced18ee53edf7a244024e3fa980b64ad1a58` | PASS | `87` | `AIUEOS_M3_MISMATCH amd.bar_wx got=0 want=-520`, `AIUEOS_M3_M2_HW_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=117` |

---

## 6. Source-Pin Audit

`python3 scripts/check-library-local-changes-pins.py --root lib/kotoba.aiueos --manifest lib/kotoba.aiueos/local-changes.json` -> `PASS_SOURCE_PIN_AUDIT`.

---

## 7. `KOTOBA-296` Claim Ceiling (Explicit Physical Hardware Boundary)

- **`physicalScorePct = 0`**
- **`strictHardwareVerified = false`**
- **`requiresOwnerPhysicalGate = true`**
- **`devicePassCounted = false`**

**What this milestone proves**:
1. All 14 Amu-compiled pure-Kotoba `ELF64 ET_REL` objects (8 M2 hardware + L1–L4 objects + all 6 M3 L5–L9 AOSP runtime/framework objects = 109 exported C-ABI symbols) link cleanly with zero duplicate global symbol collisions into a single 64-bit `W^X` (`4 KiB` `PT_LOAD`, `CR0.WP=1`, `EFER.NXE=1`) `KERNEL_M3_7735HS.ELF`.
2. `KERNEL_M3_7735HS.ELF` boots LIVE on bare-metal KVM node `gad` (`qemu-system-x86_64 -enable-kvm -machine q35,accel=kvm -cpu host`) and local macOS QEMU (`accel=tcg`), executing all 109 exported pure-Kotoba symbols (including live 16-opcode `dex-exec` Dalvik bytecode execution, Zygote CoW fork privilege drop, APK v2/v3 admission, Treble HAL VINTF, SystemServer AMS/PMS/WMS, and SurfaceFlinger/Lineage/Meiji) across 117 checks and emitting all 10 required COM1 serial markers with exit `85`.
3. Eight independent fail-closed negative mutation controls (`zygote-uid-priv`, `dex-unknown-op`, `dex-fuel-exhaust`, `apk-v1-only`, `treble-vintf-domain`, `elf-wx-rwx`, `gpt-crc32`, `amdgpu-bar-wx`) are deterministically trapped non-zero (`8 / 8`).

**What this milestone does NOT claim**:
- Any physical hardware boot, flashing, or live MMIO/DMA execution on physical AMD Ryzen 7 7735HS hardware (`7735hs-609d34` and `glkvm.local` were NOT touched; `physicalScorePct = 0`, `strictHardwareVerified = false`, `requiresOwnerPhysicalGate = true`).
- Real cryptographic APK/AVB RSA/ML-DSA verification, physical NVMe/NIC/AMDGPU register I/O, or Android CTS/VTS certification.
