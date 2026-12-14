# AIUEOS Pure-Kotoba Selfhost L8–L9 Framework, SurfaceFlinger, LineageOS 24.0 & Awai OS Meiji Cores

- **Linear Epic**: `KOTOBA-1045`
- **Track 5 (`framework/lineage`, L8–L9)**: `KOTOBA-1051`
- **Handan TOC Scope**: `codex:KOTOBA-1045`
- **Execution Model**: Pure Kotoba compiled and executed natively via Amu selfhost (`zero C`, `zero assembly`, `zero .sh`, `zero .mjs`, zero JVM/Node/otehon fallback).
- **VM Assumption**: Android OS VM (`awai-vm-android` / Awai OS Cuttlefish) only; Linux guest VM premises are retired (ADR-0011).

---

## 1. Modules Delivered

| Layer | Path | Namespace | Role | Kernel ELF64 Object |
|---|---|---|---|---|
| L8 | `os/aiueos/native/aosp_system_server_core.kotoba` | `aiueos.native.aosp-system-server-core` | SystemServer core: `ActivityManagerService` (FSM + intent/UID isolation), `PackageManagerService` (capability/signature ↔ `kotoba.grant`), `WindowManagerService` (z-layer, safe-area/insets, focus, anti-tapjacking) | `x86_64-aiueos-kernel-v1` (`24,008` B) |
| L8/L9 | `os/aiueos/native/aosp_surfaceflinger_lineage.kotoba` | `aiueos.native.aosp-surfaceflinger-lineage` | SurfaceFlinger/HWC retained layer composition gate, LineageOS 24.0 Trust/PrivacyGuard/A-B Updater policy gate, and Awai OS Meiji (`Awai Home`, `Itonami Store`, `Manimani Bots`, `Awai FS`) OSDK `ConfirmationPolicy` + Green-Cross + Credential-Card router | `x86_64-aiueos-kernel-v1` (`22,678` B) |
| Test | `os/aiueos/native/aosp_framework_l8_l9_test.kotoba` | `aiueos.native.aosp-framework-l8-l9-test` | 12-suite selfhost positive + negative fail-closed executable gate (`main` returns `0` on full pass; `1..12` on first failing suite) | `aarch64-macos` selfhost native Mach-O |

Both production modules strictly obey the Amu `x86_64-aiueos-kernel-v1` bare-metal object constraints (`<= 8` exported symbols, `<= 5` scalar `:i64` parameters per function, zero `bit-shift-left`, zero internal calls to exported shims, zero heap allocation), allowing verbatim compilation to both host-native selfhost executables and bare-metal ELF64 `ET_REL` kernel objects.

---

## 2. Exact ABI Contracts & Error Codes

### 2.1 L8 — SystemServer Core (`aosp_system_server_core.kotoba`)

**Exports (8)**: `ams-transition`, `ams-pack-intent`, `ams-admit-intent`, `pms-pack-pkg`, `pms-admit-caps`, `wms-pack-rect`, `wms-pack-win`, `wms-admit-focus`.

#### ActivityManagerService (`AMS`)
- **Lifecycle FSM (`ams-transition [cur-state next-state flags]`)**:
  - States: `0=NONE`, `1=CREATED`, `2=STARTED`, `3=RESUMED`, `4=PAUSED`, `5=STOPPED`, `6=DESTROYED` (terminal).
  - Flags: `1=AMS_FLAG_RESTART` (permits `STOPPED -> STARTED`), `2=AMS_FLAG_FORCE_FINISH` (permits `CREATED -> DESTROYED`).
  - Admitted edges: `0->1`, `1->2`, `1->6` (with `FORCE_FINISH`), `2->3`, `2->5`, `3->4`, `4->3`, `4->5`, `5->6`, `5->2` (with `RESTART`).
  - Returns `next-state` (`1..6`) on admit; fails closed on invalid states/flags (`-301`), illegal/skipped/backward/self transitions (`-302`), or any transition out of `DESTROYED` (`-303`).
- **Intent Resolution & UID Isolation (`ams-pack-intent`, `ams-admit-intent`)**:
  - `ams-pack-intent [kind target-uid target-exported req-flags]` packs bits `0..40` (`kind`: `1=EXPLICIT`, `2=IMPLICIT`, `3=SYSTEM_BROADCAST`; `target-uid`: `0..1048575`; `target-exported`: `0|1`; `req-flags`: `1=NEW_TASK`, `2=FOREGROUND_LAUNCH`, `4=BACKGROUND_LAUNCH`, `8=CROSS_UID_GRANT`, `16=RESOLVED_MATCH`).
  - `grant-mask` (`kotoba.grant`): `0x01=START_ACTIVITY`, `0x02=IMPLICIT_RESOLVE`, `0x04=BG_ACTIVITY_LAUNCH`, `0x08=CROSS_UID_LAUNCH`, `0x10=SYSTEM_BROADCAST`, `0x20=FG_TAKEOVER`.
  - Refuses malformed inputs (`-304`), missing base `START_ACTIVITY` (`-308`), cross-UID foreground hijacking / unprivileged system-broadcast spoofing / missing cross-UID grant (`-305`), cross-UID access to non-exported private components (`-306`), ungranted background activity launches (`-307`), and unresolved or ungranted implicit intents (`-309`). Returns `0` on admit.

#### PackageManagerService (`PMS`)
- **`pms-pack-pkg [pkg-id sig-hash16 req-normal req-dangerous req-sig]`**: packs bits `0..51`.
- **`pms-admit-caps [pkg-word platform-sig16 grant-normal grant-dangerous grant-sig]`**:
  - Default-deny fail-closed against `kotoba.grant` bitmaps: refuses unsigned packages (`sig-hash16 == 0` -> `-310`), invalid inputs (`-311`), ungranted dangerous permissions (`-312`), platform signature mismatch on signature-level permissions (`-313`), ungranted signature permissions (`-314`), and ungranted normal permissions (`-315`).
  - Returns non-negative packed effective intersection word `eff_normal | (eff_dangerous << 8) | (eff_sig << 16)` on admit.

#### WindowManagerService (`WMS`)
- **`wms-pack-rect [x y w h]`**: packs four 14-bit values (`0..16383`) into bits `0..55`; also encodes `input-word = (wms-pack-rect pt-x pt-y input-kind focused-win-id)` where `input-kind` is `1=FOCUS_ACTIVATE`, `2=TOUCH_DOWN`, `3=KEY_EVENT`.
- **`wms-pack-win [win-id uid z-layer win-flags opacity]`**: packs bits `0..57`.
  - Z-layer tiers: `1..99` app windows (must stay inside safe-area insets), `100..199` overlay tier (requires `uid == 1000` or `TRUSTED_OVERLAY | GRANT_OVERLAY`), `200..255` critical tier (`uid == 1000` only).
  - `win-flags`: `1=VISIBLE`, `2=FOCUSABLE`, `4=TOUCHABLE`, `8=TRUSTED_OVERLAY`, `16=OBSCURED_BY_OVERLAY`, `32=FILTER_TOUCHES`, `64=SECURE_SURFACE`, `128=GRANT_OVERLAY`.
- **`wms-admit-focus [win-word rect-word safe-word display-word input-word]`**:
  - Returns routed `win-id` (`1..4095`) on admit.
  - Refuses malformed/zero-size descriptors (`-320`), z-layer out of `1..255` (`-321`), unprivileged overlay/critical z-layer (`-322`), display overflow (`-323`), app safe-area inset violation (`-324`), invisible / zero-opacity / obscured / translucent (`opacity < 128` non-system) / untrusted-overlay tapjacking (`-325`), non-focusable window (`-326`), key event focus mismatch (`-327`), and untouchable or out-of-bounds touch (`-328`).

---

### 2.2 L8/L9 — SurfaceFlinger + LineageOS 24.0 + Awai OS Meiji (`aosp_surfaceflinger_lineage.kotoba`)

**Exports (8)**: `sf-pack-layer`, `sf-pack-frame`, `sf-compose-admit`, `lineage-trust-score`, `lineage-privacy-guard`, `lineage-updater-admit`, `meiji-pack-action`, `meiji-osdk-route`.

#### SurfaceFlinger / HWC Retained Layer Composition Gate
- Aligned with `aiueos.compositor` and `browser-frame` sealed buffer handoff.
- `sf-pack-layer [id-or-flags x y w h]` (bits `0..55`; `x,y,w,h in 0..4095`). For `damage-word`, low byte carries `comp-flags`: `1=SF_FLAG_BROWSER_FRAME`, `2=SF_FLAG_COMPOSITOR_CAP`, `4=SF_FLAG_BUFFER_SEALED`.
- `sf-pack-frame [fb-w fb-h prot handle-id frame-seq]` (bits `0..58`).
- `vsync-word`: `delta_us (bits 0..19) | (period_us << 20) | (jitter_pct << 40)` where `period_us in 4000..33334`, `jitter_pct in 0..25`.
- **`sf-compose-admit [layer-word damage-word frame-word prev-seq vsync-word]`**:
  - Returns exact clipped damage intersection area in pixels (`>= 0`, `0` on disjoint no-op) on admit.
  - Refuses invalid/zero dimensions or vsync config (`-401`), invalid buffer handle `0` (`-402`), W^X / executable / unreadable buffer (`prot == 0`, `(prot & 6) == 6`, or `(prot & 4) != 0` -> `-403`), missing compositor cap or unsealed `browser-frame` (`-404`), framebuffer bounds / 64 MiB pixel cap overflow (`-405`), non-monotonic `frame_seq != prev_seq + 1` (`-406`), and vsync cadence out-of-band (`delta_us * 100` outside `period_us * (100 +/- jitter_pct)` -> `-407`).

#### LineageOS 24.0 Trust / PrivacyGuard / A-B Updater Policy Gate
- **`lineage-trust-score [avb-state selinux-mode patch-age-days hw-attest bootloader-locked]`**:
  - Returns deterministic security posture score `0..100` (`100` = AVB Green + SELinux Enforcing + patch `<= 30d` + StrongBox/PQ + locked bootloader).
  - Refuses out-of-range inputs (`-410`), AVB RED or Green-on-unlocked spoof (`-411`), SELinux disabled/permissive (`-412`), unlocked bootloader (`-413`), and stale patch `> 180` days (`-414`).
- **`lineage-privacy-guard [app-grant-mask pg-deny-mask req-ops sensor-kill-switch]`**:
  - Capability bits (`0..255`): `1=CAMERA`, `2=MIC`, `4=LOCATION`, `8=CLIPBOARD_READ`, `16=CLIPBOARD_WRITE`, `32=NETWORK_EGRESS`, `64=SENSORS_BODY`, `128=CONTACTS_STORAGE`. Global sensor kill-switch blocks `0x47` (`71`).
  - Always computes the stricter intersection `app_grant & ~pg_deny & ~kill_mask`; PrivacyGuard can never widen `kotoba.grant`. Returns effective allow mask on admit, or `-410` (bad input), `-415` (`kotoba.grant` missing), `-416` (global sensor kill-switch), `-417` (PrivacyGuard deny override).
- **`lineage-updater-admit [cur-slot target-slot pkg-word trust-score]`**:
  - `pkg-word`: `new_build_seq (0..15) | (cur_build_seq << 16) | (sig_alg << 32) | (ota_flags << 36)`.
  - Returns `target-slot` (`0|1`) on admit. Refuses invalid input (`-410`), targeting active running slot (`-418`), trust score `< 70` (`-419`), missing PQ-hybrid signature floor (`sig_alg != 2` `ML-DSA-65 + Ed25519` -> `-420`), and rollback/replay/downgrade-flag/missing preconditions (`-421`).

#### Awai OS Meiji Selfhost Contract Router
- Covers `1=Awai Home` (`network.awai.home`), `2=Itonami Store` (`network.awai.store`), `3=Manimani Bots` (`network.itonami.app`), `4=Awai FS` (`network.awai.fs`).
- **`meiji-pack-action [app-id reversibility blast-radius egress-flags cred-flags]`** (bits `0..31`).
- **`meiji-osdk-route [action-word grant-mask host-consent green-cross-reviewed]`**:
  - Enforces **Credential Cards host-keystore-only (`ADR-0093`)**: `CRED_EXPORT_TO_PROMPT (2)` and `CRED_EXPORT_RAW_SECRET (4)` unconditionally refused (`-423`) regardless of consent tier or grants.
  - Enforces **Green-Cross (`ADR-2608130100`) & `AWAI-4100`**: unreviewed fallback provider (`-425`), research-only image model (`-426`), and default egress-off unless BOTH `green-cross-reviewed == 1` AND `MEIJI_GRANT_EGRESS_ALLOWED (16)` (`-427`).
  - Enforces per-app `kotoba.grant` (`1/2/4/8`) and opaque Credential Card handle grant (`32`) (`-424`).
  - Computes deterministic OSDK `ConfirmationPolicy` tier (`1=1-click-apply`, `2=double-confirm`, `3=host-auth`):
    - `3` (`host-auth`) when `reversibility == 2` (irreversible), `blast_radius == 2` (system/external), `EGRESS_EXTERNAL_NET`, or `CRED_USE_OPAQUE_CARD`.
    - `2` (`double-confirm`) when `reversibility == 1` or `blast_radius == 1` without tier-3 triggers.
    - `1` (`1-click-apply`) when reversible, local-single, zero egress, zero credential card.
  - Refuses `host_consent < required_tier` with `-428`; returns `required_tier` (`1..3`) on admit.

---

## 3. TCB Boundaries & Additive Scoping

- `lib/kotoba.aiueos/qualification/tcb-inventory.edn` pins legacy hosted `.cljk` files and JVM/Wasm classpath dependencies and is untouched.
- `lib/kotoba.aiueos/local-changes.json` is untouched so this PR remains strictly additive and conflict-free alongside concurrent Track 2/3 (PR #1409) and Track 4 worktrees; `scripts/check-library-local-changes-pins.py --root lib/kotoba.aiueos` continues to pass.
- Decision-plane authority definitions remain owned by `lib/kotoba.grant`; these modules enforce deterministic L8–L9 admission contracts aligned with `kotoba.grant`, Green-Cross (`ADR-2608130100`), Credential Cards (`ADR-0093`), and `AWAI-4100`.

---

## 4. Amu Selfhost Verification & Exact Observed Outputs

**Pinned macOS Apple Silicon Amu Selfhost Toolchain** (`kotoba-lang/amu` `seed/bootstrap/aarch64-macos/root.json`):
- Compiler `amu-full-root.macho` SHA-256: `5192c7e6e186d2750e37a13a40a9179c1d433f086de4bb12a2d504d4245dd988`
- Packager `kotoba-packager-root.macho` SHA-256: `45d1271c70ce2e4fb33113af25278c23af20f007a618e82782222f4b72e215f8`

### 4.1 Multi-Module Selfhost Native Suite (`aarch64-macos`)

Staged in scratch dir `/Volumes/Extreme SSD/261201-development/tmp/kotoba-t5-<pid>/` with FD 3 scoped to the scratch root and a `KSL1` source-lock (`sha256=672a2e1773fed42234c2ebb1a48f6233079e4e174a2353df66397307cdbcce5a`) covering all 3 modules:

```text
amu-full-root.macho check /suite/src/aiueos/native/aosp_framework_l8_l9_test.kotoba \
  --source-path /suite/src --source-lock suite.ksl \
  --source-lock-sha256 672a2e1773fed42234c2ebb1a48f6233079e4e174a2353df66397307cdbcce5a
# -> ok

amu-full-root.macho compile /suite/src/aiueos/native/aosp_framework_l8_l9_test.kotoba \
  --target aarch64-macos --output suite.kseed \
  --source-path /suite/src --source-lock suite.ksl \
  --source-lock-sha256 672a2e1773fed42234c2ebb1a48f6233079e4e174a2353df66397307cdbcce5a
# -> {:ok true, :target :aarch64-macos, :output "suite.kseed", :bytes 26629}

amu-full-root.macho extract-native suite.kseed --symbol main --output suite.raw
# -> {:ok true, :output "suite.raw", :offset 25500, :length 26600, :arity 0}

kotoba-packager-root.macho suite.macho suite.raw fs2-cli-stdio-general 25500
codesign --force --sign - suite.macho
./suite.macho   # with FD 3 = scratch dir
# -> exit code 0 (all 12 suites passed)
```

### 4.2 Negative Mutation Controls

Mutating security checks in isolated scratch copies produced deterministic non-zero exits:
- Weakening L8 WMS obscured-overlay tapjacking check (`input-kind == 2`) -> exit `5` (Suite 5 caught regression).
- Weakening L8 SurfaceFlinger W^X / `PROT_EXEC` framebuffer check -> exit `7` (Suite 7 caught regression).
- Weakening L9 Awai OS Meiji `ADR-0093` prompt/raw credential-export refusal -> exit `12` (Suite 12 caught regression).

### 4.3 Bare-Metal Kernel Object Emission (`x86_64-aiueos-kernel-v1`)

```text
amu-full-root.macho compile aosp_system_server_core.kotoba \
  --target x86_64-aiueos-kernel-v1 --artifact object \
  --output aosp_system_server_core.o --fuel 4194304
# -> {:ok true, :target :x86_64-aiueos-kernel-v1, :format :elf64-rel, :text-bytes 22806, :bytes 24008}
# -> ELF 64-bit LSB relocatable, x86-64, version 1 (SYSV), not stripped
# -> sha256=79f3effee2d85487f0fd34bbb6bc3c6c868d983934897479e57495cda22dfebc

amu-full-root.macho compile aosp_surfaceflinger_lineage.kotoba \
  --target x86_64-aiueos-kernel-v1 --artifact object \
  --output aosp_surfaceflinger_lineage.o --fuel 4194304
# -> {:ok true, :target :x86_64-aiueos-kernel-v1, :format :elf64-rel, :text-bytes 21451, :bytes 22678}
# -> ELF 64-bit LSB relocatable, x86-64, version 1 (SYSV), not stripped
# -> sha256=65f1729ce0bae8d52359b64ad9e70af07688c7d8c9e17ce513dfcda262053720
```

---

## 5. Explicit Claim Ceiling

**What this work proves**:
- Pure Kotoba / Amu selfhost implementations of the L8 SystemServer policy/state-machine core (AMS, PMS, WMS), L8 SurfaceFlinger/HWC retained layer composition gate, L8/L9 LineageOS 24.0 Trust / PrivacyGuard / A-B Updater policy gate, and L9 Awai OS Meiji (`Awai Home`, `Itonami Store`, `Manimani Bots`, `Awai FS`) OSDK `ConfirmationPolicy` + Green-Cross (`ADR-2608130100`) + Credential Cards (`ADR-0093`) router.
- Deterministic native execution of all 12 positive and fail-closed negative test suites via pinned Amu selfhost compilation and execution (exit `0` + 3 negative mutation controls).
- Verbatim bare-metal ELF64 relocatable object (`ET_REL`) emission for both production modules under `--target x86_64-aiueos-kernel-v1 --artifact object`.

**What this work does NOT claim**:
- Full Android `system_server` runtime, Binder/AIDL service hosting, process/Zygote spawning, real APK verification, or real input/display event loops.
- Full SurfaceFlinger GPU/Vulkan/Wayland rendering pipeline, hardware composer (HWC) display submission, or real OTA block streaming.
- Full Awai Home / Itonami Store / Manimani Bots / Awai FS UI or runtime completion, Android CTS/VTS compliance, or physical device qualification.
