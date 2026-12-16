<!-- GENERATED FILE: DO NOT EDIT BY HAND.
     Source: lib/kotoba.aiueos/os/aiueos/sonzai-oac/aiueos_kernel_contract.kotoba
     Ontology CID: bafyreidx4g26fgbsaxp2x2tbjuix7ast4rwvlvarkbol2tdpauondne2ce
     Driver: tools/sonzai-aiueos-driver.mts -->
# AIUEOS M3 Kernel Contract (OaC-Driven Design Projection)

- **Ontology Module**: `aiueos.kernel.m3.contract`
- **Schema Version**: `kotoba/oac/v1`
- **Ontology CID (`:cid/ontology`)**: `bafyreidx4g26fgbsaxp2x2tbjuix7ast4rwvlvarkbol2tdpauondne2ce` (`17427` DAG-CBOR bytes)
- **Canonical Source SHA-256**: `7ba11191859d6ede1ec4fb8ca235ba16ad7b1d55c9a0ac9c403938d229a1b953`
- **M3 Scope**: `14` pure-Kotoba `ELF64 ET_REL` modules, `109` C-ABI exports, `8` fail-closed negative mutation controls
- **Harness Ceiling**: `m3_harness.c` = `164/220` LOC, QEMU exit code = `85`, expected serial markers = `10`

## KOTOBA-296 Physical Claim Ceiling

| Field | Value |
| --- | --- |
| `physicalScorePct` | `0` |
| `strictHardwareVerified` | `false` |
| `requiresOwnerPhysicalGate` | `true` |
| `devicePassCounted` | `false` |

## 1. All 14 Pure-Kotoba Kernel Modules (109 Exports)

| # | Module | Layer | Exports | Source SHA-256 | Source Path |
| ---: | --- | --- | ---: | --- | --- |
| 1 | `acpi_pcie_ecam` | M2-7735HS | 8 | `ee8ffdd0924ec8b4...` | `lib/kotoba.aiueos/os/aiueos/x86_64_7735hs/acpi_pcie_ecam.kotoba` |
| 2 | `nvme_gpt14` | M2-7735HS | 8 | `01609e178c4c4c84...` | `lib/kotoba.aiueos/os/aiueos/x86_64_7735hs/nvme_gpt14.kotoba` |
| 3 | `net_r8169_e1000e_tcp` | M2-7735HS | 8 | `50c940f157379370...` | `lib/kotoba.aiueos/os/aiueos/x86_64_7735hs/net_r8169_e1000e_tcp.kotoba` |
| 4 | `gpu_gop_amdgpu_hid` | M2-7735HS | 8 | `bc68a32efb3d145f...` | `lib/kotoba.aiueos/os/aiueos/x86_64_7735hs/gpu_gop_amdgpu_hid.kotoba` |
| 5 | `aosp_avb2_ab` | M1-M2-AOSP-L1-L4 | 8 | `4b85a7c7e1592cd8...` | `lib/kotoba.aiueos/os/aiueos/native/aosp_avb2_ab.kotoba` |
| 6 | `aosp_kernel_mm_sched` | M1-M2-AOSP-L1-L4 | 8 | `5c5fb2c957d2892d...` | `lib/kotoba.aiueos/os/aiueos/native/aosp_kernel_mm_sched.kotoba` |
| 7 | `aosp_gki_syscall` | M1-M2-AOSP-L1-L4 | 8 | `ee45a54fe294a32a...` | `lib/kotoba.aiueos/os/aiueos/native/aosp_gki_syscall.kotoba` |
| 8 | `aosp_binder_security` | M1-M2-AOSP-L1-L4 | 8 | `3897fac9c5298622...` | `lib/kotoba.aiueos/os/aiueos/native/aosp_binder_security.kotoba` |
| 9 | `aosp_bionic_elf_zygote` | M3-AOSP-L5-L9 | 7 | `c2f374d957c5e7fc...` | `lib/kotoba.aiueos/os/aiueos/native/aosp_bionic_elf_zygote.kotoba` |
| 10 | `aosp_dex_art_vm` | M3-AOSP-L5-L9 | 8 | `a0c1fbd5667f28b7...` | `lib/kotoba.aiueos/os/aiueos/native/aosp_dex_art_vm.kotoba` |
| 11 | `aosp_apk_pkg_installer` | M3-AOSP-L5-L9 | 6 | `c9378f34d989a459...` | `lib/kotoba.aiueos/os/aiueos/native/aosp_apk_pkg_installer.kotoba` |
| 12 | `aosp_treble_hal_vintf` | M3-AOSP-L5-L9 | 8 | `41979174504d1afa...` | `lib/kotoba.aiueos/os/aiueos/native/aosp_treble_hal_vintf.kotoba` |
| 13 | `aosp_system_server_core` | M3-AOSP-L5-L9 | 8 | `e816e6b3167cf7ab...` | `lib/kotoba.aiueos/os/aiueos/native/aosp_system_server_core.kotoba` |
| 14 | `aosp_surfaceflinger_lineage` | M3-AOSP-L5-L9 | 8 | `f4b2ce11815e3469...` | `lib/kotoba.aiueos/os/aiueos/native/aosp_surfaceflinger_lineage.kotoba` |

## 2. Strict 4096-Byte Page-Aligned W^X Segments

| Segment | Flags | Linker Phdr | 4 KiB Aligned | Writable | Executable |
| --- | --- | --- | --- | --- | --- |
| `PT_LOAD[0].text` | `R E` | `FLAGS(5)` | true | false | true |
| `PT_LOAD[1].rodata` | `R` | `FLAGS(4)` | true | false | false |
| `PT_LOAD[2].data` | `RW` | `FLAGS(6)` | true | true | false |
| `PT_NOTE` | `R` | `FLAGS(4)` | false | false | false |

## 3. SELinux / `kotoba.grant` & Kernel Action Contracts

| Action | Params | Required Capabilities | Authority Source | Meaning |
| --- | ---: | --- | --- | --- |
| `:aiueos/selinux-grant-decide` | 5 | `:grant/selinux-intersect` | `:host-grant-intersection` | 5-way SELinux <-> kotoba.grant capability intersection refusing prod wildcards (-220) and raw key export (-221/-230). |
| `:aiueos/keymint-gate` | 5 | `:grant/keymint-slot` | `:host-grant-intersection` | ADR-0093 opaque slot handle gate unconditionally refusing raw key export (-230). |
| `:aiueos/syscall-route` | 5 | `:grant/syscall-route` | `:host-grant-intersection` | Dual-ISA GKI syscall capability router enforcing W^X and Green-Cross egress-off. |

## 4. All 8 Mandatory Negative Mutation Controls

| # | Mutant ID | Target | Expected Fail Marker | Description |
| ---: | --- | --- | --- | --- |
| 1 | `zygote-uid-priv` | `aosp_bionic_elf_zygote` | `AIUEOS_M3_ZYGOTE_PRIV_FAIL` | Weaken Zygote child UID >= 10000 privilege drop refusal (-1205) to admit privileged UID 9999. |
| 2 | `dex-unknown-op` | `aosp_dex_art_vm` | `AIUEOS_M3_DEX_ART_VM_FAIL` | Weaken Dalvik VM unknown opcode refusal (-2109) to return 0. |
| 3 | `dex-fuel-exhaust` | `aosp_dex_art_vm` | `AIUEOS_M3_DEX_ART_VM_FAIL` | Weaken Dalvik VM fuel exhaustion refusal (-2104) to return 0. |
| 4 | `apk-v1-only` | `aosp_apk_pkg_installer` | `AIUEOS_M3_APK_INSTALLER_FAIL` | Weaken APK v1-only JAR signing refusal (-3010) to admit v1-only as v2. |
| 5 | `treble-vintf-domain` | `aosp_treble_hal_vintf` | `AIUEOS_M3_TREBLE_HAL_FAIL` | Weaken Treble VINTF HAL domain mismatch refusal (-502) to admit mismatched domain. |
| 6 | `elf-wx-rwx` | `m3_kernel_elf` | `W^X VIOLATION` | Inject PF_R|PF_W|PF_X on PT_LOAD[0] to confirm pre-boot ELF W^X auditor refuses RWX segments. |
| 7 | `gpt-crc32` | `nvme_gpt14` | `AIUEOS_M3_M2_HW_FAIL` | Weaken GPT header CRC32 mismatch refusal (-324) to admit corrupted GPT. |
| 8 | `amdgpu-bar-wx` | `gpu_gop_amdgpu_hid` | `AIUEOS_M3_M2_HW_FAIL` | Weaken AMDGPU MMIO/VRAM BAR W^X PROT_EXEC refusal (-520) to admit RWX BAR. |
