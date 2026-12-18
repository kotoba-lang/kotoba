# AIUEOS Pure-Kotoba Selfhost AOSP Compatibility Cores (L1–L4)

- **Linear Epic**: `KOTOBA-1045`
- **Track 2 (`kernel/abi`, L1 + L3)**: `KOTOBA-1048`
- **Track 3 (`ipc/hal/security`, L4)**: `KOTOBA-1049`
- **Execution Model**: Pure Kotoba compiled and executed natively via Amu selfhost (`zero C`, `zero assembly`, `zero .sh`, `zero .mjs`, zero JVM/Node/otehon fallback).
- **VM Assumption**: Android OS VM (`awai-vm-android` / Awai OS Cuttlefish) only; Linux guest VM premises are retired (ADR-0011).

---

## 1. Modules Delivered

| Layer | Path | Namespace | Role | Kernel ELF64 Object |
|---|---|---|---|---|
| L1 | `os/aiueos/native/aosp_avb2_ab.kotoba` | `aiueos.native.aosp-avb2-ab` | AVB 2.0 `vbmeta` header/rollback verifier + `boot_control` A/B slot state machine | `x86_64-aiueos-kernel-v1` (`18,486` B) |
| L3 | `os/aiueos/native/aosp_gki_syscall.kotoba` | `aiueos.native.aosp-gki-syscall` | Dual-ISA (`aarch64` + `x86_64`) GKI syscall router with W^X, `kotoba.grant` cap intersection, monotonic handle bounds, Green-Cross network gate | `x86_64-aiueos-kernel-v1` (`14,193` B) |
| L4 | `os/aiueos/native/aosp_binder_security.kotoba` | `aiueos.native.aosp-binder-security` | Binder IPC framing & ServiceManager isolation, Ashmem bounded admission & pin/unpin/purge, SELinux↔`kotoba.grant` 5-way bridge, KeyMint/Credential-Card (ADR-0093) gate | `x86_64-aiueos-kernel-v1` (`26,535` B) |
| Test | `os/aiueos/native/aosp_compat_core_test.kotoba` | `aiueos.native.aosp-compat-core-test` | 9-suite selfhost positive + negative fail-closed executable gate (`main` returns `0` on full pass) | `aarch64-macos` selfhost native Mach-O |

All three production modules obey the Amu `x86_64-aiueos-kernel-v1` bare-metal object constraints (`<= 8` exported symbols, `<= 5` scalar `:i64` parameters per function, zero internal calls to exported shims, zero heap allocation), allowing verbatim compilation to both host-native selfhost executables and bare-metal ELF64 kernel objects.

---

## 2. Exact ABI Contracts

### 2.1 L1 — AVB 2.0 + A/B Slot State Machine (`aosp_avb2_ab.kotoba`)

**Exports**: `avb-magic-from-bytes`, `avb-pack-layout`, `avb-pack-meta`, `avb-verify-policy`, `avb-verify-vbmeta`, `slot-pack`, `ab-slot-op`, `ab-boot-step`.

- **AVB 2.0 `vbmeta` Verifier**:
  - Magic `"AVB0"` = `(avb-magic-from-bytes 65 86 66 48)` = `0x41564230` (`1096172080`).
  - Header size: strictly `256` bytes (`AVB_VBMETA_IMAGE_HEADER_SIZE`).
  - Auth & aux blocks: both `> 0`, 64-byte aligned, `256 + auth_size + aux_size <= 65536`.
  - Version: `required_libavb_version_major == 1`, `minor in 0..3`.
  - Algorithms: `0` (`NONE`) always refused (`-104`); `1..3` (SHA-256 RSA 2048/4096/8192, digest 32B); `4..6` (SHA-512 RSA 2048/4096/8192, digest 64B); `7` (`AIUEOS_HYBRID_MLDSA65_ED25519`, digest 64B, PQ floor). When `require-pq = 1`, only `7` is admitted.
  - Flags: strictly `0` (any bit, including `HASHTREE_DISABLED=1` or `VERIFICATION_DISABLED=2`, fails closed with `-105`).
  - Rollback anti-downgrade: `rollback_loc in 0..31`, `stored_floor >= 0`, `rollback_index >= stored_floor` (regression fails closed with `-106`).
- **A/B `boot_control` Slot Word (9 bits; `-1` invalid)**:
  - `bits 0..3`: `priority` (`0..15`, `0` = unbootable); `bits 4..6`: `tries_remaining` (`0..7`); `bit 7`: `successful_boot` (`0..1`); `bit 8`: `valid_marker` (`1`).
  - Bootable iff `valid && priority > 0 && (successful == 1 || tries > 0)`.
  - `ab-slot-op` (`op=1 SELECT`, `2 ATTEMPT`, `3 MARK_SUCCESSFUL`, `4 MARK_UNBOOTABLE`, `5 SET_ACTIVE_PAIR`, `6 IS_BOOTABLE`).
  - `ab-boot-step`: scrubs exhausted unconfirmed slots (`tries == 0 && successful == 0`) to unbootable `(0,0,0)`, selects highest-priority bootable slot (tie-breaking on `successful == 1`, then Slot A), decrements unconfirmed tries, and sets `fallback_occurred` (bit 32) on automatic rollback.
- **Error codes**: `-101` bad magic, `-102` bad header size, `-103` bad block layout, `-104` unsupported/unsigned alg, `-105` tampered flags, `-106` rollback regression, `-107` invalid rollback spec, `-108` bad version, `-109` bad digest length, `-110` invalid slot id, `-111` corrupt metadata, `-112` no bootable slot, `-113` invalid transition.

### 2.2 L3 — Linux/GKI Syscall Capability-Gated Router (`aosp_gki_syscall.kotoba`)

**Exports**: `syscall-canonical-id`, `syscall-required-cap`, `wx-check`, `handle-pack`, `handle-admit`, `handle-advance-gen`, `grant-intersect`, `syscall-route`.

| Canonical ID | Syscall | `aarch64` (`isa=1`) | `x86_64` (`isa=2`) | Required Capability Bit(s) |
|---:|---|---:|---:|---|
| 1 | `read` | 63 | 0 | `0x0001` (`CAP_IO_READ`) + valid handle |
| 2 | `write` | 64 | 1 | `0x0002` (`CAP_IO_WRITE`) + valid handle |
| 3 | `openat` | 56 | 257 | `0x0004` (`CAP_FS_OPEN`) |
| 4 | `close` | 57 | 3 | `0x0008` (`CAP_HANDLE_LIFECYCLE`) + valid handle |
| 5 | `mmap` | 222 | 9 | `0x0010` (`CAP_MEM_MAP`) + W^X |
| 6 | `mprotect` | 226 | 10 | `0x0020` (`CAP_MEM_PROT`) + W^X |
| 7 | `munmap` | 215 | 11 | `0x0010` (`CAP_MEM_MAP`) |
| 8 | `brk` | 214 | 12 | `0x0040` (`CAP_MEM_HEAP`) |
| 9 | `ioctl` | 29 | 16 | `0x0080` (`CAP_DEVICE_IOCTL`) + valid handle |
| 10 | `futex` | 98 | 202 | `0x0100` (`CAP_SYNC_FUTEX`) |
| 11 | `epoll_create1` | 20 | 291 | `0x0200` (`CAP_EVENT_POLL`) |
| 12 | `epoll_ctl` | 21 | 233 | `0x0200` (`CAP_EVENT_POLL`) + valid handle |
| 13 | `epoll_pwait` | 22 | 281 | `0x0200` (`CAP_EVENT_POLL`) + valid handle |
| 14 | `clone` | 220 | 56 | `0x0400` (`CAP_PROC_SPAWN`) |
| 15 | `exit_group` | 94 | 231 | `0x0800` (`CAP_PROC_EXIT`) |
| 16 | `clock_gettime` | 113 | 228 | `0x1000` (`CAP_CLOCK_READ`) |
| 17 | `getpid` | 172 | 39 | `0x2000` (`CAP_PROC_IDENTITY`) |
| 18 | `getuid` | 174 | 102 | `0x2000` (`CAP_PROC_IDENTITY`) |
| 19 | `socket` | 198 | 41 | `0x14000` (`CAP_NET_EGRESS \| CAP_GREEN_CROSS_NET_REVIEWED`) |
| 20 | `seccomp` | 277 | 317 | `0x8000` (`CAP_SANDBOX_SECCOMP`) |

- **Enforced Invariants**:
  - Unknown syscall → `-38` (`-ENOSYS`); invalid ISA or `prot` outside `0..7` → `-22` (`-EINVAL`).
  - Ungranted capability bitmap intersection → `-1` (`-EPERM`).
  - W^X on `mmap`/`mprotect`: `(prot & 6) == 6` (`PROT_WRITE | PROT_EXEC`) → `-13` (`-EACCES`).
  - Monotonic handles: `handle_id in 1..max_handles` (`max_handles in 1..4096`, rejects `0`), `handle_gen == slot_gen >= 1`, `handle-advance-gen` never wraps past `65535` (returns `-1` to retire slot, eliminating ABA reuse); violations → `-9` (`-EBADF`).
  - Green-Cross (`ADR-2608130100`): `socket` fails closed (`-1`) even under `0xFFFF` unless explicit `0x14000` (`CAP_NET_EGRESS | CAP_GREEN_CROSS_NET_REVIEWED`) is granted.

### 2.3 L4 — Binder, Ashmem, SELinux↔`kotoba.grant`, KeyMint (`aosp_binder_security.kotoba`)

**Exports**: `binder-pack-tx`, `binder-pack-payload`, `binder-pack-endpoint`, `binder-verify-tx`, `ashmem-admit`, `selinux-pack-grant`, `selinux-grant-decide`, `keymint-gate`.

- **Binder IPC & ServiceManager**: validates magic `"BN"` (`0x424E`), proto v1, code `1..0xFFFFFF`, flags subset of `TF_ONE_WAY | TF_ACCEPT_FDS`, 4B-aligned `data_size <= 1 MiB`, 8B-aligned `offsets_size <= min(64 KiB, data_size)`, handle `0` for ServiceManager vs `1..1024` for services, strict UID↔domain binding across domains `1..6` (`UNTRUSTED_APP`, `ISOLATED_APP`, `PRIV_APP`, `HAL_SERVICE`, `SYSTEM_SERVER`, `KEYMINT_TEE`), and cross-domain anti-escalation (`-201..-204`).
- **Ashmem**: `0 < size <= 64 MiB` page-aligned (`4096`), W^X (`prot & 6 != 6`), `CAP_MEM_MAP` (`0x10`), strict state machine `UNALLOCATED(0) -> PINNED(1) <-> UNPINNED(2) -> PURGED(3)`; refuses purging pinned regions (`-216`) and pinning purged regions (`-215`).
- **SELinux↔`kotoba.grant` 5-Way Bridge**: evaluates `(scontext, tcontext, tclass, perm, kotoba.grant & profile)`. Production profile (`1`) strictly forbids wildcards (`0`, `255`, `grant_mask=0xFFFF`, `wildcard_flag=1` → `-220`); default-deny (`-221`); revocation / missing grant bit → `-222`; `export_raw` (`64`) unconditionally denied.
- **KeyMint / StrongBox Credential Card (`ADR-0093`)**: admits `GENERATE(1)`, `SIGN(2)`, `ATTEST(3)`, `DESTROY(4)` on opaque slot handles `1..256` with strict owner-domain isolation and approved algorithm floor (`ECDSA_P256`, `ED25519`, `ML_DSA_65`, `HYBRID_X25519_MLKEM768`). Unconditionally refuses `KM_OP_EXPORT_RAW(5)` or `FLAG_EXPORT_MATERIAL` with `-230` (`KEY_EXPORT_FORBIDDEN`) across every domain including `SYSTEM_SERVER` and `KEYMINT_TEE`.

---

## 3. TCB Boundaries & Pinning

- `lib/kotoba.aiueos/qualification/tcb-inventory.edn` pins legacy hosted `.cljk` files and JVM/Wasm classpath dependencies; it is intentionally untouched by this pure-Kotoba native addition.
- All five new files are pinned by exact SHA-256 under `"added"` in `lib/kotoba.aiueos/local-changes.json` and audited by `scripts/check-library-local-changes-pins.py --root lib/kotoba.aiueos`.
- Decision-plane authority definitions stay owned by `lib/kotoba.grant`; these modules enforce deterministic kernel/OS admission contracts aligned with `kotoba.grant`, Green-Cross (`ADR-2608130100`), and Credential Cards (`ADR-0093`).

---

## 4. Amu Selfhost Verification & Exact Measured Outputs

**Pinned macOS Apple Silicon Amu Selfhost Toolchain** (`kotoba-lang/amu` `seed/bootstrap/aarch64-macos/root.json`):
- Compiler `amu-full-root.macho` SHA-256: `5192c7e6e186d2750e37a13a40a9179c1d433f086de4bb12a2d504d4245dd988`
- Packager `kotoba-packager-root.macho` SHA-256: `45d1271c70ce2e4fb33113af25278c23af20f007a618e82782222f4b72e215f8`

### 4.1 Multi-Module Selfhost Native Suite (`aarch64-macos`)

Staged in scratch dir `/Volumes/Extreme SSD/261201-development/tmp/kotoba-t23-<pid>/` with FD 3 scoped to the scratch root and a `KSL1` source-lock covering all 4 modules:

```text
amu-full-root.macho check /suite/src/aiueos/native/aosp_compat_core_test.kotoba \
  --source-path /suite/src --source-lock suite.ksl --source-lock-sha256 <lock_sha>
# -> ok

amu-full-root.macho compile /suite/src/aiueos/native/aosp_compat_core_test.kotoba \
  --target aarch64-macos --output suite.kseed \
  --source-path /suite/src --source-lock suite.ksl --source-lock-sha256 <lock_sha>
# -> {:ok true, :target :aarch64-macos, :output "suite.kseed", :bytes 36941}

amu-full-root.macho extract-native suite.kseed --symbol main --output suite.raw
# -> {:ok true, :output "suite.raw", :offset 35544, :length 36912, :arity 0}

kotoba-packager-root.macho suite-unsigned.macho suite.raw fs2-cli-stdio-general 35544
codesign --force --sign - suite.macho
./suite.macho   # with FD 3 = scratch dir
# -> exit code 0 (all 9 suites passed)
```

### 4.2 Negative Mutation Controls

Mutating security checks in isolated scratch copies produced deterministic non-zero failures:
- Weakening L1 AVB rollback anti-downgrade (`< rollback-index stored-floor`) → exit `2` (Suite 2 caught regression).
- Weakening L3 W^X enforcement (`(= (bit-and prot 6) 6)`) → exit `5` (Suite 5 caught regression).
- Weakening L4 KeyMint `KEY_EXPORT_FORBIDDEN` guard (`ADR-0093`) → exit `9` (Suite 9 caught regression).

### 4.3 Bare-Metal Kernel Object Emission (`x86_64-aiueos-kernel-v1`)

```text
amu-full-root.macho compile aosp_avb2_ab.kotoba --target x86_64-aiueos-kernel-v1 --artifact object --output aosp_avb2_ab.o --fuel 4194304
# -> {:ok true, :target :x86_64-aiueos-kernel-v1, :format :elf64-rel, :text-bytes 17282, :bytes 18486}
# -> sha256=9164accbcc06d80aa03e0adce0ff4cd69505d91ef8bf11e57985e8e8513e1a2f (ELF64)

amu-full-root.macho compile aosp_gki_syscall.kotoba --target x86_64-aiueos-kernel-v1 --artifact object --output aosp_gki_syscall.o --fuel 4194304
# -> {:ok true, :target :x86_64-aiueos-kernel-v1, :format :elf64-rel, :text-bytes 12985, :bytes 14193}
# -> sha256=5a9fdce84de680417334115e293c17941d463de213a4800aca42b5bf65c2e7ea (ELF64)

amu-full-root.macho compile aosp_binder_security.kotoba --target x86_64-aiueos-kernel-v1 --artifact object --output aosp_binder_security.o --fuel 4194304
# -> {:ok true, :target :x86_64-aiueos-kernel-v1, :format :elf64-rel, :text-bytes 25313, :bytes 26535}
# -> sha256=03163ea1ebf5361a6224256322c4c87c1328d430fba7e7fe67fbf9e1a5434a5e (ELF64)
```

---

## 5. Explicit Claim Ceiling

**What this work proves**:
- Pure Kotoba / Amu selfhost implementations of the L1 AVB 2.0 + A/B slot state machine, L3 dual-ISA GKI syscall capability-gated router, and L4 Binder / Ashmem / SELinux↔`kotoba.grant` / KeyMint Credential-Card gate.
- Deterministic execution of all positive and fail-closed negative controls via native Amu selfhost compilation and execution (exit `0` + 3 mutation controls).
- Verbatim bare-metal ELF64 relocatable object (`ET_REL`) emission for all three core modules under `--target x86_64-aiueos-kernel-v1 --artifact object`.

**What this work does NOT claim**:
- Full AIUEOS UEFI/Cuttlefish kernel boot with these objects linked into `KERNEL.ELF` yet.
- Real cryptographic RSA/Ed25519/ML-DSA-65 signature verification, NVMe partition I/O, real hardware page-table manipulation, real Binder kernel driver ioctls, real Ashmem shared-memory page allocation, or hardware StrongBox/TEE execution.
- Android CTS, VTS, GKI ABI compliance, or physical device qualification.
