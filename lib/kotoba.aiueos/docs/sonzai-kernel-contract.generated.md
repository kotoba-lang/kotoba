<!-- GENERATED FILE: DO NOT EDIT BY HAND.
     Source: lib/kotoba.aiueos/os/aiueos/sonzai-oac/aiueos_kernel_contract.kotoba
     Ontology CID: bafyreiffqselfoqvq6svz2n42pdy4mjwxos7btlrfb3bah4bactt345e6q
     Driver: tools/sonzai-aiueos-driver.mts -->
# AIUEOS M3 Kernel Contract (OaC-Driven Design Projection)

- **Ontology Module**: `aiueos.kernel.m3.contract`
- **Schema Version**: `kotoba/oac/v1`
- **Ontology CID (`:cid/ontology`)**: `bafyreiffqselfoqvq6svz2n42pdy4mjwxos7btlrfb3bah4bactt345e6q` (`31068` DAG-CBOR bytes)
- **Canonical Source SHA-256**: `038794859805a19c8046a90d8805cdd32830d58619e2d97de9fb1a5044199a7b`
- **M3 Scope**: `17` pure-Kotoba `ELF64 ET_REL` modules, `133` C-ABI exports, `40` fail-closed negative mutation controls
- **Harness**: Amu-compiled Kotoba (`harness/*.kotoba`); C = `0/220` LOC, QEMU exit code = `85`, expected serial markers = `11`

## KOTOBA-296 Physical Claim Ceiling

| Field | Value |
| --- | --- |
| `physicalScorePct` | `0` |
| `strictHardwareVerified` | `false` |
| `requiresOwnerPhysicalGate` | `true` |
| `devicePassCounted` | `false` |

## 1. All 17 Pure-Kotoba Kernel Modules (133 Exports)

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
| 15 | `o1_pmm_vmm_pt_wx` | O1-C-FREE-BOUNDARY | 8 | `246ee94a17539bf1...` | `lib/kotoba.aiueos/os/aiueos/native/o1_pmm_vmm_pt_wx.kotoba` |
| 16 | `o1_smp_irq_sched` | O1-C-FREE-BOUNDARY | 8 | `a7a07cfb1f1b2bee...` | `lib/kotoba.aiueos/os/aiueos/native/o1_smp_irq_sched.kotoba` |
| 17 | `o1_gki_binder_grant_dispatch` | O1-C-FREE-BOUNDARY | 8 | `cab59fc414a4f04c...` | `lib/kotoba.aiueos/os/aiueos/native/o1_gki_binder_grant_dispatch.kotoba` |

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
| `:aiueos/o1-pte-verify-wx` | 5 | `:grant/mmu-wx` | `:host-grant-intersection` | Dual-ISA O1 dynamic PMM/VMM/PTE hardware W^X verifier. |
| `:aiueos/o1-smp-context-switch` | 5 | `:grant/smp-sched` | `:host-grant-intersection` | Preemptive SMP context-switch and affinity admission boundary. |
| `:aiueos/o1-oac-stage-verdict` | 5 | `:grant/kernel-verdict` | `:host-grant-intersection` | Pure-Kotoba O1 kernel stage-verdict orchestrator replacing C verdict logic. |

## 4. All 40 Mandatory Negative Mutation Controls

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
| 9 | `o1-pte-wx` | `o1_pmm_vmm_pt_wx` | `AIUEOS_M3_O1_BOUNDARY_FAIL` | Weaken O1 PTE W^X RWX refusal (-603) to admit writable+executable PTE. |
| 10 | `o1-irq-spurious` | `o1_smp_irq_sched` | `AIUEOS_M3_O1_BOUNDARY_FAIL` | Weaken O1 spurious/OOB IRQ INTID refusal (-701) to admit spurious INTID 1023. |
| 11 | `o1-binder-wildcard` | `o1_gki_binder_grant_dispatch` | `AIUEOS_M3_O1_BOUNDARY_FAIL` | Weaken O1 Binder/kotoba.grant production wildcard refusal (-220) to admit wildcard. |
| 12 | `pmw-overlap-accept` | `o1_pmm_vmm_cfree` | `AIUEOS_M3_PMM_VMM_CF_FAIL` | Weaken PMW overlap refusal (-705) to admit a mapping over an existing VMA. |
| 13 | `pml-sticky-w2x` | `o1_pmm_vmm_live` | `AIUEOS_M3_PMM_VMM_LIVE_FAIL` | Weaken live PMM/VMM sticky W->X refusal (-809) to admit RO->RX upgrade after write. |
| 14 | `pml-cow-no-split` | `o1_pmm_vmm_live` | `AIUEOS_M3_PMM_VMM_LIVE_FAIL` | Weaken live CoW write-fault clone to overwrite parent frame in place without splitting. |
| 15 | `sxs-preempt-lock-holder` | `o1_smp_sched_live` | `AIUEOS_M3_SMP_SYSCALL_FAIL` | Weaken #1466 lock-holder-while-timer-masked guard so tick preempts a lock holder. |
| 16 | `sxs-fd-aba-reuse` | `o1_smp_sched_live` | `AIUEOS_M3_SMP_SYSCALL_FAIL` | Weaken monotonic FD generation check to allow stale ABA handle reuse. |
| 17 | `bnd-grant-bypass` | `o1_binder_ashmem_live` | `AIUEOS_M3_BINDER_ASHMEM_FAIL` | Weaken Binder Grant/revocation gate so a revoked process can send transactions. |
| 18 | `bnd-ashmem-purge-pinned` | `o1_binder_ashmem_live` | `AIUEOS_M3_BINDER_ASHMEM_FAIL` | Weaken Ashmem purge refusal so a pinned shared-memory region can be purged. |
| 19 | `skm-neverallow-bypass` | `o1_selinux_keymint_live` | `AIUEOS_M3_SELINUX_KEYMINT_FAIL` | Weaken SELinux neverallow enforcement so a pre-existing allow rule bypasses neverallow. |
| 20 | `skm-keymint-export-raw` | `o1_selinux_keymint_live` | `AIUEOS_M3_SELINUX_KEYMINT_FAIL` | Weaken ADR-0093 KeyMint raw key-material export refusal (-230). |
| 21 | `vfs-ro-write-bypass` | `o1_vfs_proc_sys_dev_live` | `AIUEOS_M3_VFS_PROC_SYS_DEV_FAIL` | Weaken VFS read-only mount and immutable inode write refusal (-30 -EROFS). |
| 22 | `vfs-path-escape-bypass` | `o1_vfs_proc_sys_dev_live` | `AIUEOS_M3_VFS_PROC_SYS_DEV_FAIL` | Weaken VFS parent-traversal jail-root and NO_DOTDOT escape refusal (-18 -EXDEV). |
| 23 | `avb-sig-verify-bypass` | `o1_avb2_ab_live` | `AIUEOS_M3_AVB2_AB_FAIL` | Weaken AVB2 RSA-2048 signature verification gate so untrusted vbmeta_x is admitted. |
| 24 | `avb-rollback-floor-bypass` | `o1_avb2_ab_live` | `AIUEOS_M3_AVB2_AB_FAIL` | Weaken AVB2 anti-rollback floor enforcement so rollback index 2 passes floor 3. |
| 25 | `ins-ro-prop-overwrite` | `o1_init_netstack_live` | `AIUEOS_M3_INIT_NETSTACK_FAIL` | Weaken PID 1 ro.* write-once property immutability refusal (-1515). |
| 26 | `ins-egress-default-bypass` | `o1_init_netstack_live` | `AIUEOS_M3_INIT_NETSTACK_FAIL` | Weaken Green-Cross default-egress-off gate (-1520). |
| 27 | `bnk-textrel-bypass` | `o1_bionic_linker_live` | `AIUEOS_M3_BIONIC_LINKER_FAIL` | Weaken Bionic linker DT_TEXTREL/DF_TEXTREL refusal (-1612). |
| 28 | `bnk-relro-write-bypass` | `o1_bionic_linker_live` | `AIUEOS_M3_BIONIC_LINKER_FAIL` | Weaken Bionic linker post-RELRO seal GOT immutability refusal (-1621). |
| 29 | `zaa-zygote-uid-priv-bypass` | `o1_zygote_art_apk_live` | `AIUEOS_M3_ZYGOTE_ART_APK_FAIL` | Weaken Zygote child UID >= 10000 privilege drop refusal (-1731). |
| 30 | `zaa-apk-downgrade-bypass` | `o1_zygote_art_apk_live` | `AIUEOS_M3_ZYGOTE_ART_APK_FAIL` | Weaken APK anti-downgrade version monotonicity refusal (-1712). |
| 31 | `thl-dmabuf-wx-bypass` | `o1_treble_hal_live` | `AIUEOS_M3_TREBLE_HAL_LIVE_FAIL` | Weaken Gralloc DMA-BUF W^X PROT_EXEC refusal (-1813). |
| 32 | `thl-conn-egress-bypass` | `o1_treble_hal_live` | `AIUEOS_M3_TREBLE_HAL_LIVE_FAIL` | Weaken Connectivity HAL Green-Cross default-egress-off gate (-1820). |
| 33 | `sys-pms-dangerous-bypass` | `o1_system_server_live` | `AIUEOS_M3_SYSTEM_SERVER_LIVE_FAIL` | Weaken PMS runtime dangerous permission default-deny refusal (-1913). |
| 34 | `sys-wms-tapjack-bypass` | `o1_system_server_live` | `AIUEOS_M3_SYSTEM_SERVER_LIVE_FAIL` | Weaken WMS cross-UID overlay anti-tapjacking refusal (-1935). |
| 35 | `wvw-egress-default-bypass` | `o1_webview_live` | `AIUEOS_M3_WEBVIEW_LIVE_FAIL` | Weaken WebView Green-Cross default-egress-off and origin allowlist gate (-2022). |
| 36 | `wvw-ssrf-private-bypass` | `o1_webview_live` | `AIUEOS_M3_WEBVIEW_LIVE_FAIL` | Weaken WebView SSRF private/loopback/CGNAT/metadata IPv4 refusal (-2021). |
| 37 | `awa-pq-sig-bypass` | `o1_awai_apps_live` | `AIUEOS_M3_AWAI_APPS_LIVE_FAIL` | Weaken Awai app PQ-hybrid ML-DSA-65 + Ed25519 signature floor refusal (-2111). |
| 38 | `awa-grant-isolation-bypass` | `o1_awai_apps_live` | `AIUEOS_M3_AWAI_APPS_LIVE_FAIL` | Weaken Awai/Meiji session kotoba.grant intersection isolation gate (-2133). |
| 39 | `enl-hardening-bypass` | `o1_ext_native_libs_live` | `AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_FAIL` | Weaken external native .so 7-bit ELF and supply-chain hardening gate (-2215). |
| 40 | `enl-seccomp-escape-bypass` | `o1_ext_native_libs_live` | `AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_FAIL` | Weaken external native sandbox seccomp execve/ptrace/socket/dev escape refusal (-2230). |
