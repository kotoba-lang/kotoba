# AIUEOS Pure-Kotoba Selfhost L2 Kernel MM/Sched & L5 Treble VINTF/HAL Cores

- **Linear Epic**: `KOTOBA-1045`
- **Track 2 (`kernel/abi`, L2)**: `KOTOBA-1048`
- **Track 3 (`ipc/hal/security`, L5)**: `KOTOBA-1049`
- **Handan TOC Scope**: `codex:KOTOBA-1045`
- **Execution Model**: Pure Kotoba compiled and executed natively via Amu selfhost (`zero C`, `zero assembly`, `zero .sh`, `zero .mjs`, zero JVM/Node/otehon fallback).
- **VM Assumption**: Android OS VM (`awai-vm-android` / Awai OS Android 17 Cuttlefish) only; Linux guest VM premises are retired (ADR-0011).

---

## 1. Modules Delivered

| Layer | Path | Namespace | Role | Kernel ELF64 Object |
|---|---|---|---|---|
| L2 | `os/aiueos/native/aosp_kernel_mm_sched.kotoba` | `aiueos.native.aosp-kernel-mm-sched` | C-free kernel core: `PMM` & CoW frame state machine (4 KiB granule, reserved/firmware exclusion, double-free/pinned refusal), Dual-ISA `VMM` (`mmap`/`mprotect`, `x86_64` 48-bit & `aarch64` `T0SZ=25` VA ceilings, strict W^X, guard pages), and Preemptive Priority/CFS SMP Scheduler (bounded fuel quantum, affinity & pinned migration refusal, priority-inversion guard, deterministic next-task selection) | `x86_64-aiueos-kernel-v1` (`38,176` B) |
| L5 | `os/aiueos/native/aosp_treble_hal_vintf.kotoba` | `aiueos.native.aosp-treble-hal-vintf` | Treble VINTF compatibility matrix & AIDL/HIDL version negotiation (`FCM` & ABI skew fail-closed) plus capability-gated HAL Service Broker for Graphics (`Gralloc`/`HWComposer`/`Vulkan` + W^X DMA-BUF), Audio (`AAudio`), Connectivity (`Wi-Fi`/`Bluetooth`/`eSIM` + Green-Cross `ADR-2608130100` egress-off + `ADR-0093` cred guard), and Sensors/Power/Thermal (`PrivacyGuard` + `kotoba.grant` + kill-switch) | `x86_64-aiueos-kernel-v1` (`22,166` B) |
| Test | `os/aiueos/native/aosp_l2_l5_test.kotoba` | `aiueos.native.aosp-l2-l5-test` | 12-suite selfhost positive + negative fail-closed executable gate (`main` returns `0` on full pass; `1..12` on first failing suite) | `aarch64-macos` selfhost native Mach-O |

Both production modules strictly obey the Amu `x86_64-aiueos-kernel-v1` bare-metal object constraints (`<= 8` exported symbols, `<= 5` scalar `:i64` parameters per function, zero `bit-shift-left`, zero internal calls to exported shims, zero heap allocation), allowing verbatim compilation to both host-native selfhost executables and bare-metal ELF64 `ET_REL` kernel objects.

---

## 2. Exact ABI Contracts & Error Codes

### 2.1 L2 — C-Free Kernel MM & Scheduler Core (`aosp_kernel_mm_sched.kotoba`)

**Exports (8)**: `pmm-pack-frame`, `pmm-step`, `vmm-user-va-limit`, `vmm-admit-mmap`, `vmm-admit-mprotect`, `sched-pack-task`, `sched-step-task`, `sched-select-next`.

#### Physical Memory Manager (`PMM`) & CoW Frame State Machine
- **Packed `frame-word` (bits `0..50`)** via `pmm-pack-frame [pfn state refcount flags]`:
  - bits `0..23`: `pfn` (`0..16777215`, 4 KiB granule -> up to 64 GiB physical RAM)
  - bits `24..26`: `state` (`0=FREE`, `1=ALLOC`, `2=COW_SHARED`, `3=RESERVED`, `4=PINNED`)
  - bits `27..42`: `refcount` (`0..65535`; enforces invariants: `FREE/RESERVED => 0`, `ALLOC => 1`, `COW_SHARED => >= 2`, `PINNED => >= 1`)
  - bits `43..50`: `flags` (`1=ZEROED`, `2=COW_DIRTY_FAULT`, `4=FIRMWARE_RSV`, `8=KERNEL_ONLY`)
- **`pmm-step [fw op rsv-start rsv-end max-pfn]`**:
  - Ops: `1=ALLOC`, `2=COW_SHARE`, `3=COW_WRITE_FAULT`, `4=FREE`, `5=PIN`, `6=UNPIN`.
  - Unconditionally excludes null frame `pfn == 0`, low 1 MiB firmware frames (`pfn < 256`), explicit firmware/MMIO range `[rsv-start, rsv-end)`, `RESERVED` state, and `FIRMWARE_RSV` flag.
  - Error codes: `-201` (`ERR_PMM_INVALID_INPUT`), `-202` (`ERR_PMM_RESERVED_VIOLATION`), `-203` (`ERR_PMM_DOUBLE_FREE`), `-204` (`ERR_PMM_ALREADY_ALLOC`), `-205` (`ERR_PMM_COW_OVERFLOW`), `-206` (`ERR_PMM_PINNED_CONFLICT`), `-207` (`ERR_PMM_OUT_OF_RANGE`).

#### Dynamic Virtual Memory (`VMM`) / `mmap` / `mprotect` W^X & Guard Pages
- **`vmm-user-va-limit [isa]`**:
  - `1` (`ISA_AARCH64`, `T0SZ=25` 39-bit user VA): `0x0000_007F_FFFF_F000` (`549755809792`)
  - `2` (`ISA_X86_64`, 48-bit low canonical user VA): `0x0000_7FFF_FFFF_F000` (`140737488351232`)
  - Other ISA -> `-210` (`ERR_VMM_BAD_ISA`).
- **`vmm-admit-mmap [isa va len prot map-flags]`**:
  - `prot` (`0..7`): `0=PROT_NONE`, `1=PROT_READ`, `2=PROT_WRITE`, `4=PROT_EXEC`.
  - `map-flags` (`0..127`): `1=MAP_PRIVATE`, `2=MAP_SHARED` (mutually exclusive, one required), `4=MAP_ANONYMOUS`, `8=MAP_FIXED_NOREPLACE`, `16=MAP_GUARD_BOTH` (1 lower + 1 upper 4 KiB guard page), `32=MAP_STACK_GUARD` (1 lower 4 KiB guard page; forbids `PROT_EXEC`), `64=MAP_OVERLAP_HINT`.
  - Enforces 4 KiB alignment (`-212`), null-page/kernel-VA/ISA-ceiling bounds (`-213`), strict W^X & non-executable stack (`-214`), adjacent guard-page fit (`-215`), and non-overlap (`-216`). Returns reserved page count (`len/4096 + guard_pages`) on admit.
- **`vmm-admit-mprotect [isa va len old-vma-word new-prot]`**:
  - `old-vma-word` (`0..127`): `old_prot (0..2) | VMA_WAS_WRITABLE (8) | VMA_IS_GUARD_PAGE (16) | VMA_SEALED_IMMUTABLE (32) | VMA_IS_STACK (64)`.
  - Refuses guard-page modification (`-215`), sealed immutable modification (`-217`), `PROT_WRITE | PROT_EXEC` (`-214`), any `W -> X` transition including sticky `VMA_WAS_WRITABLE` (`-214`), and executable stacks (`-214`). Returns updated VMA word with sticky `VMA_WAS_WRITABLE` preserved.

#### Preemptive Priority / CFS-Style SMP Scheduler & Affinity Core
- **Packed `task-word` (bits `0..58`)** via `sched-pack-task [tid state prio-flags cpu-aff fuel-vrun]`:
  - `tid` (`1..4095`), `state` (`0=NEW`, `1=RUNNABLE`, `2=RUNNING`, `3=BLOCKED`, `4=PREEMPTED`, `5=EXITED`), `prio` (`0=IDLE`, `1=CFS_LOW`, `2=CFS_NORMAL`, `3=CFS_HIGH`, `4=RT_SOFT`, `5=RT_KERNEL_PINNED`), `cur_cpu` (`0..7`), `affinity_mask` (`1..255`), `pinned_flag` (`0|1`, mandatory `1` for `prio == 5`), `pi_boosted` (`0|1`), `fuel_remaining` (`0..16383`), `vruntime` (`0..16383`).
- **`sched-step-task [tw op arg1 arg2]`**:
  - `1=ENQUEUE` (replenishes strictly bounded quantum `1..1024`), `2=TICK` (consumes `1..1024` ticks, advances priority-weighted `vruntime`, preemptively transitions `RUNNING -> PREEMPTED` at `fuel == 0`), `3=MIGRATE` (refuses pinned/kernel-RT `-224` and non-affinity CPU `-225`), `4=PI_GUARD` (boosts lock holder up to `RT_SOFT`, refuses kernel-RT waiter blocked on user task `-226`, restores base prio on release), `5=BLOCK`, `6=EXIT` (refuses exit while PI-boosted `-226`).
- **`sched-select-next [ta tb target-cpu]`**:
  - Deterministic SMP selector: filters runnable/preempted tasks with `fuel > 0`, valid `affinity_mask`, and pinned-CPU match; ranks by `(prio DESC, vruntime ASC, cache-warmth on target-cpu, tid ASC)`. Returns winning `tid` or `-227` (`ERR_SCHED_NO_RUNNABLE`).
- Error codes: `-220` (`ERR_SCHED_INVALID_TASK`), `-221` (`ERR_SCHED_INVALID_OP`), `-222` (`ERR_SCHED_ILLEGAL_STATE`), `-223` (`ERR_SCHED_BAD_QUANTUM`), `-224` (`ERR_SCHED_PINNED_MIGRATION`), `-225` (`ERR_SCHED_AFFINITY_DENIED`), `-226` (`ERR_SCHED_PI_VIOLATION`), `-227` (`ERR_SCHED_NO_RUNNABLE`).

---

### 2.2 L5 — Treble VINTF / AIDL / HIDL HAL Admission Core (`aosp_treble_hal_vintf.kotoba`)

**Exports (8)**: `vintf-pack-ver`, `vintf-pack-matrix`, `vintf-negotiate`, `hal-pack-gfx`, `hal-graphics-admit`, `hal-audio-admit`, `hal-connectivity-admit`, `hal-sensor-power-admit`.

#### VINTF Compatibility Matrix & Version Negotiation
- `vintf-pack-ver [transport domain major minor fcm]` (`transport`: `1=AIDL`, `2=HIDL`; `domain`: `1=GRAPHICS`, `2=AUDIO`, `3=CONNECTIVITY`, `4=SENSORS`, `5=POWER_THERMAL`).
- `vintf-pack-matrix [domain-trans min-maj max-maj min-min os-fcm]` (`domain-trans = domain | (allowed_transports * 16)` where `allowed_transports`: `1=AIDL_OK`, `2=HIDL_OK`, `3=BOTH`).
- `vintf-negotiate [vendor-w matrix-w abi-flags]` (`abi-flags`: `1=64BIT` required, `2=VNDK_LOCKED` required, `4=DEPRECATED` forbidden, `8=UNREVIEWED_BLOB` forbidden):
  - Enforces exact domain match (`-502`), transport allowlist & deprecation (`-503`), `os_fcm - 2 <= vendor_fcm <= os_fcm` + 64-bit/VNDK-locked/reviewed vendor ABI (`-505`), and AIDL (`minor == 0`, `major in [min, max]`) / HIDL (`major in [min, max]`, `minor >= min_minor`) version bounds (`-504`). Returns `major * 256 + minor` on admit.

#### Capability-Gated HAL Service Broker (`kotoba.grant` bitmask)
- Capability bits: `1=GFX_ALLOC`, `2=GFX_COMPOSE`, `4=AUDIO_OUT`, `8=AUDIO_IN`, `16=CONN_WIFI`, `32=CONN_BT`, `64=CONN_ESIM`, `128=GREEN_CROSS_NET` (`ADR-2608130100`), `256=SENSORS_IMU`, `512=SENSORS_BIO`, `1024=POWER_HINT`, `2048=THERMAL_READ`, `4096=THERMAL_THROTTLE`.
- **Graphics HAL (`hal-pack-gfx`, `hal-graphics-admit`)**:
  - Validates up to 8K resolution, exact pixel-format/bpp match (`RGBA_8888`, `RGBX_8888`, `RGB_565`, `RGBA_1010102`, `RGBA_FP16`, `NV12_YUV`), 64-byte aligned stride in `[width*bpp, width*bpp + 4096]`, 64 MiB surface byte budget (`<= 67108864`), and strict W^X non-executable valid DMA-BUF handles.
  - Errors: `-510` (invalid fmt/geom), `-511` (cap denied), `-512` (bad stride), `-513` (budget exceeded), `-514` (W^X DMA-BUF `PROT_EXEC`), `-515` (invalid/revoked DMA-BUF).
- **Audio HAL (`hal-audio-admit`)**:
  - Validates AAudio PCM sample rates (`8000..192000` Hz), `1..8` channels, PCM bps (`2/3/4`), `OUT/IN/DUPLEX` capabilities, 16-frame aligned burst (`32..8192` frames), and `<= 256 KiB` burst buffer (`<= 262144` bytes).
  - Errors: `-520` (bad rate), `-521` (bad channels), `-522` (cap denied), `-523` (buffer bounds), `-524` (bad format/dir).
- **Connectivity HAL (`hal-connectivity-admit`)**:
  - Strictly enforces **Green-Cross default-deny egress-off (`ADR-2608130100`)**: admits `Wi-Fi` / `Bluetooth` / `eSIM` only when both the radio capability bit AND `CAP_HAL_GREEN_CROSS_NET (128)` survive `app_grant & host_policy` AND `gc_reviewed == 1`. Unconditionally refuses unreviewed fallback (`-534`) and raw credential export (`-535`, `ADR-0093`).
  - Errors: `-530` (invalid args), `-531` (radio cap denied), `-532` (Green-Cross egress-off deny), `-534` (unreviewed fallback), `-535` (credential export leak).
- **Sensors / Power / Thermal HAL (`hal-sensor-power-admit`)**:
  - Computes strict intersection `app_grant & host_policy & ~pg_deny` (PrivacyGuard can never widen `kotoba.grant`) plus hardware sensor kill-switch blocking IMU/Bio sensors while preserving Power/Thermal control.
  - Errors: `-540` (invalid args), `-541` (`kotoba.grant` denied), `-542` (`PrivacyGuard` deny), `-543` (hardware sensor kill-switch).

---

## 3. TCB Boundaries & Additive Scoping

- `lib/kotoba.aiueos/qualification/tcb-inventory.edn` pins legacy hosted `.cljk` files and JVM/Wasm classpath dependencies and is untouched.
- `lib/kotoba.aiueos/local-changes.json` is untouched so this PR remains 100% disjoint and conflict-free alongside `#1409` (L1–L4), `#1410` (L6–L7), and `#1411` (L8–L9).
- Decision-plane authority definitions remain owned by `lib/kotoba.grant`; these modules enforce deterministic L2 kernel MM/scheduler and L5 VINTF/HAL admission contracts aligned with `kotoba.grant`, Green-Cross (`ADR-2608130100`), and Credential Cards (`ADR-0093`).

---

## 4. Amu Selfhost Verification & Exact Observed Outputs

**Pinned macOS Apple Silicon Amu Selfhost Toolchain** (`kotoba-lang/amu` `seed/bootstrap/aarch64-macos/root.json`):
- Compiler `amu-full-root.macho` SHA-256: `5192c7e6e186d2750e37a13a40a9179c1d433f086de4bb12a2d504d4245dd988`
- Packager `kotoba-packager-root.macho` SHA-256: `45d1271c70ce2e4fb33113af25278c23af20f007a618e82782222f4b72e215f8`

### 4.1 Multi-Module Selfhost Native Suite (`aarch64-macos`)

Staged in scratch dir `/Volumes/Extreme SSD/261201-development/tmp/kotoba-l2l5-75592/` (deleted after verification) with FD 3 scoped to the scratch root and a `KSL1` source-lock (`sha256=d989be89fde0803fc883226b4b00589ec919161a18b48615fbc893a2118d2966`) covering all 3 modules:

```text
amu-full-root.macho check /suite/src/aiueos/native/aosp_l2_l5_test.kotoba \
  --source-path /suite/src --source-lock suite.ksl \
  --source-lock-sha256 d989be89fde0803fc883226b4b00589ec919161a18b48615fbc893a2118d2966
# -> ok

amu-full-root.macho compile /suite/src/aiueos/native/aosp_l2_l5_test.kotoba \
  --target aarch64-macos --output suite.kseed \
  --source-path /suite/src --source-lock suite.ksl \
  --source-lock-sha256 d989be89fde0803fc883226b4b00589ec919161a18b48615fbc893a2118d2966
# -> {:ok true, :target :aarch64-macos, :output "suite.kseed", :bytes 36749}

amu-full-root.macho extract-native suite.kseed --symbol main --output suite.raw
# -> {:ok true, :output "suite.raw", :offset 35620, :length 36720, :arity 0}

kotoba-packager-root.macho suite.macho suite.raw fs2-cli-stdio-general 35620
codesign --force --sign - suite.macho
./suite.macho   # with FD 3 = scratch dir
# -> exit code 0 (all 12 suites passed)
```

### 4.2 Negative Mutation Controls

Mutating security checks in isolated scratch copies produced deterministic non-zero exits:
- Weakening L2 VMM `PROT_WRITE | PROT_EXEC` W^X refusal (`-214`) -> exit `4` (Suite 4 caught regression).
- Weakening L2 Scheduler pinned kernel/RT CPU migration refusal (`-224`) -> exit `6` (Suite 6 caught regression).
- Weakening L5 Connectivity Green-Cross `ADR-2608130100` default egress-off refusal (`-532`) -> exit `11` (Suite 11 caught regression).

### 4.3 Bare-Metal Kernel Object Emission (`x86_64-aiueos-kernel-v1`)

```text
amu-full-root.macho compile aosp_kernel_mm_sched.kotoba \
  --target x86_64-aiueos-kernel-v1 --artifact object \
  --output aosp_kernel_mm_sched.o --fuel 4194304
# -> {:ok true, :target :x86_64-aiueos-kernel-v1, :format :elf64-rel, :text-bytes 36967, :bytes 38176}
# -> ELF 64-bit LSB relocatable, x86-64, version 1 (SYSV), not stripped
# -> sha256=936e2c768df0aa3fd9e4a4617aa9375e0f3d235a2d0e22d2125f98e0e645f168

amu-full-root.macho compile aosp_treble_hal_vintf.kotoba \
  --target x86_64-aiueos-kernel-v1 --artifact object \
  --output aosp_treble_hal_vintf.o --fuel 4194304
# -> {:ok true, :target :x86_64-aiueos-kernel-v1, :format :elf64-rel, :text-bytes 20940, :bytes 22166}
# -> ELF 64-bit LSB relocatable, x86-64, version 1 (SYSV), not stripped
# -> sha256=9e0caec876dcf4c7b18e142d3d1153362d8360c6729af98b68ba8c47eb34b162
```

---

## 5. Explicit Claim Ceiling

**What this work proves**:
- Pure Kotoba / Amu selfhost implementations of the L2 kernel MM/VMM/SMP scheduler decision & state-machine core (`PMM` + CoW frames, dual-ISA `mmap`/`mprotect` W^X & guard pages, preemptive priority/CFS SMP scheduler with affinity & PI guard) and the L5 Treble VINTF compatibility matrix & capability-gated HAL admission broker (Graphics/DMA-BUF, AAudio, Connectivity Green-Cross, Sensors/Power/Thermal PrivacyGuard).
- Deterministic native execution of all 12 positive and fail-closed negative test suites via pinned Amu selfhost compilation and execution (exit `0` + 3 negative mutation controls).
- Verbatim bare-metal ELF64 relocatable object (`ET_REL`) emission for both production modules under `--target x86_64-aiueos-kernel-v1 --artifact object`.

**What this work does NOT claim**:
- Bare-metal IRQ/APIC/GIC bring-up, hardware page-table walker writes (`CR3`/`TTBR0_EL1`), PCI/DMA hardware driver bring-up, or bare-metal register context switching.
- Hardware DRM/KMS/Vulkan driver execution, real ALSA/AAudio DSP audio pipelines, Wi-Fi/Bluetooth/eSIM modem firmware bring-up, or Android VTS/CTS compliance.
