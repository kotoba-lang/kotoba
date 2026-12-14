# AIUEOS Selfhost L6–L7 AOSP Runtime Compatibility Cores (`KOTOBA-1050`)

- **Linear Epic**: `KOTOBA-1045`
- **Track 4 Issue (`runtime`)**: `KOTOBA-1050`
- **Handan TOC Scope**: `codex:KOTOBA-1045`
- **VM Execution Premise**: Android OS VM only (`awai-vm-android`, ADR-0011); zero Linux guest VM (`awai-vm-linux` / Lima Linux) assumptions.
- **Language & Toolchain Posture**: 100% pure Kotoba compiled and executed natively via Amu selfhost (`amu-full-root.macho` + `kotoba-packager-root.macho`). Zero C, zero assembly, zero `.sh`, zero `.mjs`, and zero Otehon runtime fallback or release route.

---

## 1. Module Inventory & Target Compatibility

All three core modules satisfy Amu's strict bare-metal kernel-object profile (`<= 5` parameters per function, `<= 8` exported functions, no `bit-shift-left`, no internal calls to exported functions, zero heap allocation, and fail-closed negative `:i64` error codes) and compile cleanly to **both** `aarch64-macos` (via `KSL1` locked multi-module build) and `x86_64-aiueos-kernel-v1 --artifact object` (`ELF64 ET_REL EM_X86_64`).

| Layer | File | Namespace | Exports | `x86_64-aiueos-kernel-v1` ELF64 `ET_REL` |
|---|---|---|---|---|
| L6 | `lib/kotoba.aiueos/os/aiueos/native/aosp_bionic_elf_zygote.kotoba` | `aiueos.native.aosp-bionic-elf-zygote` | 7 | `17,000` bytes (`:text-bytes 15810`) |
| L7 | `lib/kotoba.aiueos/os/aiueos/native/aosp_dex_art_vm.kotoba` | `aiueos.native.aosp-dex-art-vm` | 8 | `24,040` bytes (`:text-bytes 22830`) |
| L7 | `lib/kotoba.aiueos/os/aiueos/native/aosp_apk_pkg_installer.kotoba` | `aiueos.native.aosp-apk-pkg-installer` | 6 | `9,373` bytes (`:text-bytes 8262`) |
| Test | `lib/kotoba.aiueos/os/aiueos/native/aosp_runtime_l6_l7_test.kotoba` | `aiueos.native.aosp-runtime-l6-l7-test` | 1 (`main`) | `aarch64-macos` native executable (`29,156` raw bytes) |

---

## 2. Exact ABI Layouts & Error Codes

### 2.1 L6 — `aiueos.native.aosp-bionic-elf-zygote`

#### Exported Functions (7)

1. **`admit-elf64-header [ident-word type-machine-eh ph-meta file-size] -> :i64`**
   - `ident-word`: bits `0..31` = `e_ident[0..3]` LE (`0x464c457f`), bits `32..39` = `EI_CLASS` (`2`), bits `40..47` = `EI_DATA` (`1`), bits `48..55` = `EI_VERSION` (`1`).
   - `type-machine-eh`: bits `0..15` = `e_type` (`2 = ET_EXEC`, `3 = ET_DYN`), bits `16..31` = `e_machine` (`62 = EM_X86_64`, `183 = EM_AARCH64`), bits `32..47` = `e_ehsize` (`64`).
   - `ph-meta`: bits `0..15` = `e_phentsize` (`56`), bits `16..31` = `e_phnum` (`1..64`), bits `32..62` = `e_phoff` (`>= 64`).
   - `file-size`: total ELF file size (`64 .. 268435456`).
   - Returns `0` on admission, or negative error code `-1001 .. -1010`.

2. **`admit-elf64-segment [seg-type-flags p-offset p-vaddr sizes-packed file-align-packed] -> :i64`**
   - `seg-type-flags`: bits `0..31` = `p_type` (`PT_LOAD=1`, `PT_DYNAMIC=2`, `PT_INTERP=3`, `PT_GNU_STACK=0x6474e551`, `PT_GNU_RELRO=0x6474e552`), bits `32..47` = `p_flags` (`PF_X=1`, `PF_W=2`, `PF_R=4`), bits `48..55` = `e_type` (`2 = ET_EXEC`, `3 = ET_DYN`).
   - `p-offset`, `p-vaddr`: non-negative segment file offset and virtual address (capped at canonical user max `0x00007ffffffff000`; `ET_EXEC` `PT_LOAD` also refuses null page `< 4096`).
   - `sizes-packed`: bits `0..29` = `p_filesz`, bits `30..59` = `p_memsz`.
   - `file-align-packed`: bits `0..29` = `file-size`, bits `30..59` = `p_align` (power-of-two; `PT_LOAD` requires `4096 <= p_align <= 2097152` and `p_offset mod p_align == p_vaddr mod p_align`).
   - **Strict W^X**: unconditionally refuses `PF_W | PF_X` (`3`) on every segment and refuses `PF_X` on `PT_DYNAMIC`, `PT_INTERP`, `PT_GNU_RELRO`, and `PT_GNU_STACK`.
   - Returns `0` on admission, or negative error code `-1020 .. -1027`.

3. **`admit-linker64-reloc [machine reloc-type dyn-flags target-seg-flags] -> :i64`**
   - Admits `EM_AARCH64` (`183`) relocations `{R_AARCH64_GLOB_DAT=1025, R_AARCH64_JUMP_SLOT=1026, R_AARCH64_RELATIVE=1027}` and `EM_X86_64` (`62`) relocations `{R_X86_64_GLOB_DAT=6, R_X86_64_JUMP_SLOT=7, R_X86_64_RELATIVE=8}`.
   - Rejects `DF_TEXTREL` (`0x4`), `DT_TEXTREL` (`0x100`), cross-architecture or unknown relocation types, executable target segments (`PF_X`), and non-writable target segments (`!PF_W`).
   - Returns `0` on admission, or negative error code `-1101 .. -1105`.

4. **`admit-ndk-symbol-version [ns-id api-level ver-ndx max-ver sym-flags] -> :i64`**
   - `ns-id`: `1..6` (`1=libc, 2=libm, 3=libdl, 4=liblog, 5=libz, 6=libandroid`).
   - `api-level`: `21..36` (Android 5.0 64-bit Bionic floor through Android 17 Awai OS ceiling).
   - `ver-ndx`: `2..max-ver` (rejects local/unversioned `<= 1` and out-of-bounds `> max-ver`).
   - `sym-flags`: bit `0` = private Bionic symbol (refused), bit `1` = weak (permitted), bits `2+` = refused.
   - Returns `0` on admission, or negative error code `-1110 .. -1114`.

5. **`zygote-reintersect-caps [parent-caps child-req policy-grant] -> :i64`**
   - Refuses negative masks or forbidden root/zygote capability bits (`child-req & ~0xffff != 0`).
   - Returns `(parent-caps & 0xffff) & child-req & (policy-grant & 0xffff)`.

6. **`zygote-state-transition [cur-state next-state priv-dropped caps-intersected raw-handles] -> :i64`**
   - Strictly ordered lifecycle: `IDLE(1) -> FORK_STAGED(2) -> PRIV_DROPPED(3) -> CAPS_INTERSECTED(4) -> CHILD_READY(5)`.
   - Enforces `raw-handles == 0` at every transition and prevents skipping privilege drop or capability re-intersection.

7. **`zygote-cow-fork-admit [parent-gen inherited-handles uid-gid-packed caps-packed cid-packed] -> :i64`**
   - Aligned with Kotoba Fast Sandbox (`KOTOBA-1041`): monotonic generation `next-gen = parent-gen + 1 <= 192`, `inherited-handles == 0`.
   - `uid-gid-packed`: bits `0..19` = `parent-uid` (must be `0`), bits `20..39` = `child-uid` (`10000..999999`), bits `40..59` = `child-gid` (`10000..999999`).
   - `caps-packed`: bits `0..19` = `parent-caps`, bits `20..39` = `child-req-caps`, bits `40..59` = `policy-grant-caps`.
   - `cid-packed`: bits `0..29` = `parent-cid` (`> 0`), bits `30..59` = `child-cid` (`> 0` and `!= parent-cid`, enforcing fresh re-intersected `AdmissionCID`).
   - On admission returns positive packed descriptor: `bits 0..7 = next-gen`, `bits 8..23 = effective-caps`, `bits 24..27 = 5 (CHILD_READY)`.

#### L6 Error Code Table

| Code | Constant | Meaning |
|---|---|---|
| `-1001` | `ERR-ELF-MAGIC` | Invalid `\x7fELF` magic |
| `-1002` | `ERR-ELF-CLASS` | Not `ELFCLASS64` (`2`) |
| `-1003` | `ERR-ELF-ENDIAN` | Not `ELFDATA2LSB` (`1`) |
| `-1004` | `ERR-ELF-IDENT-VER` | Invalid `EI_VERSION` (`!= 1`) |
| `-1005` | `ERR-ELF-TYPE` | `e_type` not `ET_EXEC` (`2`) or `ET_DYN` (`3`) |
| `-1006` | `ERR-ELF-MACHINE` | `e_machine` not `EM_X86_64` (`62`) or `EM_AARCH64` (`183`) |
| `-1007` | `ERR-ELF-EHSIZE` | `e_ehsize != 64` |
| `-1008` | `ERR-ELF-PHENTSIZE` | `e_phentsize != 56` |
| `-1009` | `ERR-ELF-PHNUM` | `e_phnum < 1` or `> 64` |
| `-1010` | `ERR-ELF-PHOFF-BOUNDS` | Program header table out of file bounds |
| `-1020` | `ERR-SEG-TYPE` | Unsupported segment type |
| `-1021` | `ERR-SEG-FLAGS-UNKNOWN` | Unknown segment flag bits outside `PF_R\|PF_W\|PF_X` |
| `-1022` | `ERR-SEG-WX-VIOLATION` | Strict W^X violation (`PF_W \| PF_X`) |
| `-1023` | `ERR-SEG-EXEC-NONCODE` | `PF_X` set on non-code segment (`PT_DYNAMIC`, `PT_INTERP`, `PT_GNU_STACK`, `PT_GNU_RELRO`) |
| `-1024` | `ERR-SEG-SIZE-ORDER` | `p_filesz > p_memsz`, oversized `p_memsz`, or empty `PT_LOAD` |
| `-1025` | `ERR-SEG-FILE-BOUNDS` | `p_offset + p_filesz > file-size` |
| `-1026` | `ERR-SEG-VADDR-BOUNDS` | Virtual address out of user bounds or `ET_EXEC` null page |
| `-1027` | `ERR-SEG-ALIGN` | Non-power-of-two alignment or `p_offset mod p_align != p_vaddr mod p_align` |
| `-1101` | `ERR-RELOC-TEXTREL` | Forbidden `DF_TEXTREL` or `DT_TEXTREL` present |
| `-1102` | `ERR-RELOC-MACHINE` | Unsupported relocation machine |
| `-1103` | `ERR-RELOC-TYPE` | Unknown or cross-architecture relocation type |
| `-1104` | `ERR-RELOC-TARGET-EXEC` | Relocation target segment is executable |
| `-1105` | `ERR-RELOC-TARGET-NOT-WRITABLE` | Relocation target segment lacks `PF_W` |
| `-1110` | `ERR-NDK-NAMESPACE` | Disallowed NDK library namespace |
| `-1111` | `ERR-NDK-API-LEVEL` | Unsupported NDK API level (`< 21` or `> 36`) |
| `-1112` | `ERR-NDK-SYM-VER-LOCAL` | Local/unversioned symbol index (`<= 1`) |
| `-1113` | `ERR-NDK-SYM-VER-OOB` | Symbol version index exceeds `max-ver` |
| `-1114` | `ERR-NDK-SYM-FLAGS` | Private/internal or unknown symbol flag bit |
| `-1201` | `ERR-ZYGOTE-GEN-NEGATIVE` | Negative parent fork generation |
| `-1202` | `ERR-ZYGOTE-GEN-CAP` | Monotonic fork generation exceeds cap (`> 192`) |
| `-1203` | `ERR-ZYGOTE-RAW-HANDLE-LEAK` | Non-zero raw handle inheritance across fork |
| `-1204` | `ERR-ZYGOTE-PARENT-NOT-ROOT` | Parent UID is not Zygote (`uid != 0`) |
| `-1205` | `ERR-ZYGOTE-CHILD-UID-PRIV` | Child UID not dropped to unprivileged app range (`10000..999999`) |
| `-1206` | `ERR-ZYGOTE-CHILD-GID-PRIV` | Child GID not dropped to unprivileged app range (`10000..999999`) |
| `-1207` | `ERR-ZYGOTE-CAP-FORBIDDEN` | Forbidden root/zygote capability bit requested |
| `-1208` | `ERR-ZYGOTE-CID-MISSING` | Missing parent or child `AdmissionCID` |
| `-1209` | `ERR-ZYGOTE-CID-NOT-REINTERSECTED` | Child reused parent `AdmissionCID` without re-intersection |
| `-1210` | `ERR-ZYGOTE-STATE-INVALID` | Illegal or out-of-order Zygote state transition |

---

### 2.2 L7 — `aiueos.native.aosp-dex-art-vm`

#### Exported Functions (8)

1. **`admit-dex-header [magic-u64 endian-hdr-packed file-size link-packed data-packed] -> :i64`**
   - `magic-u64`: LE 64-bit magic word for `"dex\n035\0"` (`0x003533300a786564`), `"dex\n039\0"` (`0x003933300a786564`), or `"dex\n041\0"` (`0x003134300a786564`).
   - `endian-hdr-packed`: bits `0..31` = `endian_tag` (`0x12345678`), bits `32..47` = `header_size` (`112`).
   - `file-size`: `112 .. 67108864` (64 MiB cap).
   - `link-packed`: bits `0..29` = `link_size`, bits `30..59` = `link_off` (if `link_size == 0` then `link_off == 0`; else `[link_off, link_off + link_size) <= file-size`).
   - `data-packed`: bits `0..29` = `data_off` (`>= 112`, 4-byte aligned), bits `30..59` = `data_size` (`> 0`, `data_off + data_size <= file-size`).

2. **`admit-dex-section [count offset entry-size max-count file-size] -> :i64`**
   - Enforces `(count == 0 && offset == 0)` or `(1 <= count <= max-count, offset >= 112, offset mod 4 == 0, offset + count * entry-size <= file-size)`.

3. **`dex-pack-meta [code-len reg-count fuel] -> :i64`**
   - Packs `bits 0..7 = code-len`, `bits 8..15 = reg-count`, `bits 16..31 = fuel`.

4. **`dex-exec [code0 code1 code-len reg-count fuel] -> :i64`**
   - Executes up to 8 authentic 16-bit Dalvik code units packed LE in `code0` (units `0..3`) and `code1` (units `4..7`) over 8 zero-initialized 16-bit signed registers (`v0..v7`) within `fuel` steps (`1..65535`).
   - Admitted opcodes (16):
     - `0x00` `nop` (`10x`), `0x01` `move` (`12x`), `0x0e` `return-void` (`10x`), `0x0f` `return` (`11x`),
     - `0x12` `const/4` (`11n`), `0x13` `const/16` (`21s`), `0x28` `goto` (`10t`),
     - `0x32` `if-eq` (`22t`), `0x33` `if-ne` (`22t`), `0x34` `if-lt` (`22t`, signed comparison),
     - `0x90` `add-int` (`23x`), `0x91` `sub-int` (`23x`), `0x92` `mul-int` (`23x`),
     - `0x95` `and-int` (`23x`), `0x96` `or-int` (`23x`), `0x97` `xor-int` (`23x`).
   - On halt returns non-negative tagged result: `bits 0..15 = raw u16 return value`, `bit 16 = 1 iff return-void`, `bits 20..35 = remaining fuel`. On any fault returns negative error `-2101 .. -2109`.

5. **`dex-exec-with-regs [code0 code1 regs-lo regs-hi meta] -> :i64`**
   - Same bounded VM with caller-supplied initial register banks (`regs-lo` = `v0..v3`, `regs-hi` = `v4..v7`).

6. **`dex-result-value [res] -> :i64`**, **`dex-result-fuel [res] -> :i64`**, **`dex-result-void? [res] -> :i64`**
   - Unpack signed 16-bit return value, remaining fuel, or void flag (passing through negative errors unchanged).

#### L7 DEX/VM Error Code Table

| Code | Constant | Meaning |
|---|---|---|
| `-2001` | `ERR-DEX-MAGIC` | Unrecognized DEX magic (must be 035, 039, or 041) |
| `-2002` | `ERR-DEX-ENDIAN` | Wrong endian tag (`!= 0x12345678`) |
| `-2003` | `ERR-DEX-HEADER-SIZE` | `header_size != 112` |
| `-2004` | `ERR-DEX-FILE-SIZE` | Truncated (`< 112`) or oversized (`> 64 MiB`) DEX |
| `-2005` | `ERR-DEX-LINK-INVARIANT` | Violated `link_size`/`link_off` invariant |
| `-2006` | `ERR-DEX-DATA-BOUNDS` | Misaligned or out-of-bounds `data` section |
| `-2010` | `ERR-DEX-SEC-ARGS` | Invalid negative/zero section arguments |
| `-2011` | `ERR-DEX-SEC-EMPTY-OFFSET` | Empty section (`count == 0`) with non-zero offset |
| `-2012` | `ERR-DEX-SEC-COUNT-CAP` | Section entry count exceeds `max-count` |
| `-2013` | `ERR-DEX-SEC-ALIGN` | Section offset not 4-byte aligned |
| `-2014` | `ERR-DEX-SEC-BOUNDS` | Section extends outside `[112, file-size]` |
| `-2101` | `ERR-VM-BAD-CODE-LEN` | `code-len` outside `1..8` |
| `-2102` | `ERR-VM-BAD-REG-COUNT` | `reg-count` outside `1..8` |
| `-2103` | `ERR-VM-BAD-FUEL` | Initial fuel outside `1..65535` |
| `-2104` | `ERR-VM-FUEL-EXHAUSTED` | Fuel exhausted prior to `return` / `return-void` |
| `-2105` | `ERR-VM-PC-OOB` | Program counter out of bounds / fallthrough without return |
| `-2106` | `ERR-VM-TRUNCATED-INSN` | Two-unit instruction truncated at end of code stream |
| `-2107` | `ERR-VM-REG-OOB` | Register operand `>= reg-count` |
| `-2108` | `ERR-VM-BAD-JUMP` | Branch target outside `[0, code-len)` |
| `-2109` | `ERR-VM-UNKNOWN-OPCODE` | Opcode not in the admitted 16-opcode core set |

---

### 2.3 L7 — `aiueos.native.aosp-apk-pkg-installer`

#### Exported Functions (6)

1. **`admit-apk-sig-block [magic-first magic-second leading-size trailing-size apk-size] -> :i64`**
   - Validates 16-byte `"APK Sig Block 42"` magic (`magic-first = 0x20676953204b5041`, `magic-second = 0x3234206b636f6c42`), size-pair equality (`leading-size == trailing-size`), minimum block size (`>= 36`), maximum cap (`<= 16 MiB`), and APK file containment (`apk-size >= leading-size + 8`).

2. **`admit-apk-sig-scheme [scheme-id pair-len payload-avail v1-only-flag] -> :i64`**
   - Admits APK Signature Scheme v2 (`0x7109871a` -> returns `2`) and v3 (`0xf05368c0` -> returns `3`).
   - Strictly refuses v1-only (`v1-only-flag != 0` or `scheme-id == 1`), unsigned (`scheme-id == 0`), unknown scheme IDs, and truncated ID-value pairs (`pair-len < 8` or `pair-len + 8 > payload-avail`).

3. **`admit-pkg-upgrade [installed-ver new-ver installed-signer new-signer scheme-rot-packed] -> :i64`**
   - `scheme-rot-packed`: bits `0..7` = admitted scheme (`2` or `3`), bits `8..15` = verified key-rotation proof flag (`0` or `1`).
   - Enforces anti-downgrade (`new-ver >= installed-ver`, `new-ver >= 1`) and signer-digest pinning (mismatched signer on in-place upgrade requires BOTH `rot-valid == 1` AND `sig-scheme == 3`).

4. **`pkg-intersect-permissions [requested-perms grant-bitmap strict-mode] -> :i64`**
   - Green-Cross dangerous permission bitmap:
     - bit `0` (`1`): `INTERNET`
     - bit `1` (`2`): `READ_EXTERNAL_STORAGE`
     - bit `2` (`4`): `CAMERA`
     - bit `3` (`8`): `RECORD_AUDIO`
     - bit `4` (`16`): `ACCESS_FINE_LOCATION`
   - Default-deny against `kotoba.grant`: `strict-mode = 1` refuses if any requested dangerous permission is missing (`-3204`); `strict-mode = 0` attenuates to `requested-perms & grant-bitmap`. Unknown bits outside `0x1f` fail closed (`-3201` / `-3202`).

5. **`pkg-install-admit [sig-scheme ver-packed signer-match-rot perms-requested grant-bitmap] -> :i64`**
   - One-shot PackageInstaller admission gate combining signature scheme, anti-downgrade (`ver-packed`: bits `0..29` = `installed-ver`, bits `30..59` = `new-ver`), signer pinning/v3 rotation (`signer-match-rot`: bit 0 = signer match, bit 1 = v3 rotation proof valid, bit 2 = strict permission mode), and Green-Cross permission gate.

6. **`pkg-state-transition [cur-state next-state sig-ok upgrade-ok perms-ok] -> :i64`**
   - Strictly ordered installer FSM: `INIT(1) -> SIG_VERIFIED(2) -> VERSION_CHECKED(3) -> PERMS_ADMITTED(4) -> COMMITTED(5)`.

#### L7 APK/PackageInstaller Error Code Table

| Code | Constant | Meaning |
|---|---|---|
| `-3001` | `ERR-APK-SIG-MAGIC` | Invalid `"APK Sig Block 42"` magic |
| `-3002` | `ERR-APK-SIG-SIZE-MISMATCH` | Leading uint64 block size != trailing uint64 block size |
| `-3003` | `ERR-APK-SIG-TRUNCATED` | Block size `< 36` bytes |
| `-3004` | `ERR-APK-SIG-OVERSIZED` | Block size `> 16 MiB` |
| `-3005` | `ERR-APK-SIZE-BOUNDS` | APK smaller than `leading-size + 8` or `> 1 GiB` |
| `-3010` | `ERR-APK-V1-ONLY-REFUSED` | v1-only JAR signing refused |
| `-3011` | `ERR-APK-UNSIGNED` | Unsigned APK refused |
| `-3012` | `ERR-APK-SCHEME-UNKNOWN` | Unknown signature scheme ID |
| `-3013` | `ERR-APK-PAIR-TRUNCATED` | Truncated ID-value pair inside signing block |
| `-3101` | `ERR-PKG-VERSION-INVALID` | Negative installed version or non-positive new version |
| `-3102` | `ERR-PKG-DOWNGRADE` | Anti-downgrade refusal (`new-ver < installed-ver`) |
| `-3103` | `ERR-PKG-UNSIGNED` | Missing new signer digest (`<= 0`) |
| `-3104` | `ERR-PKG-INSTALL-STATE-INCONSISTENT` | Inconsistent installed version vs installed signer |
| `-3105` | `ERR-PKG-SIGNER-MISMATCH` | Signer mismatch on in-place update without rotation proof |
| `-3106` | `ERR-PKG-ROTATION-REQUIRES-V3` | Signer rotation attempted under v2 instead of v3 |
| `-3107` | `ERR-PKG-SCHEME-INVALID` | Invalid admitted signature scheme (`!= 2` and `!= 3`) |
| `-3201` | `ERR-PKG-PERM-UNKNOWN` | Unknown or out-of-range requested permission bit |
| `-3202` | `ERR-PKG-GRANT-INVALID` | Invalid `kotoba.grant` bitmap |
| `-3203` | `ERR-PKG-STRICT-MODE-INVALID` | `strict-mode` not `0` or `1` |
| `-3204` | `ERR-PKG-PERM-DENIED` | Requested dangerous permission absent from `kotoba.grant` |
| `-3210` | `ERR-PKG-STATE-INVALID` | Illegal or out-of-order PackageInstaller state transition |

---

## 3. TCB & Explicit Claim Ceiling

### What This Evidence Proves
1. Pure Kotoba/Amu selfhost L6/L7 runtime admission, state-machine, and bounded Dalvik bytecode interpreter logic compiles cleanly with the pinned loaderless Amu selfhost root (`amu-full-root.macho` + `kotoba-packager-root.macho`) with zero C, zero assembly, zero `.sh`/`.mjs`, and zero hosted language runtime fallback.
2. All 122 positive and fail-closed negative test assertions execute natively on Apple Silicon (`aarch64-macos`, exit `0`), with a verified mutation negative control (`exit=122`).
3. All three core modules independently emit valid bare-metal `x86_64-aiueos-kernel-v1` `ELF64 ET_REL` relocatable objects (`e_machine = EM_X86_64`).

### What This Evidence Does NOT Claim Yet
- Does **not** claim full Dalvik/ART standard library (`java.*`/`android.*`), garbage-collected heap, exception dispatch, invoke/virtual method resolution, or JIT/AOT compilation.
- Does **not** claim full JNI bridge, real Bionic `linker64` ELF page mapping / GOT patching in a live address space, or cryptographic verification of raw APK ZIP/PKCS#7/v2/v3 Merkle trees over disk bytes.
- Does **not** claim booting a real Android APK inside AIUEOS yet; integration with lower layers (Track 2/3 L1–L4 AOSP core, kernel loader, and `awai-vm-android` runtime host) remains separate follow-on work under Epic `KOTOBA-1045`.

---

## 4. Observed Verification Commands & Outputs

### Pinned Tool Identities (Apple Silicon `aarch64-macos`)
- `amu-full-root.macho`: `sha256=5192c7e6e186d2750e37a13a40a9179c1d433f086de4bb12a2d504d4245dd988`
- `kotoba-packager-root.macho`: `sha256=45d1271c70ce2e4fb33113af25278c23af20f007a618e82782222f4b72e215f8`

### Source Digests Verified
- `aosp_bionic_elf_zygote.kotoba`: `17,469` bytes, `sha256=c2f374d957c5e7fcd55f3b28818263ffae8138defbb02b7708ab512d91bf1884`
- `aosp_dex_art_vm.kotoba`: `16,837` bytes, `sha256=a0c1fbd5667f28b7238cd57d696e71ff93e4087c5171fcdf548bdc99ea6c952b`
- `aosp_apk_pkg_installer.kotoba`: `11,701` bytes, `sha256=c9378f34d989a459f613fd15862252475fb446d0df01fd5bbfad1455d1f034aa`
- `aosp_runtime_l6_l7_test.kotoba`: `25,926` bytes, `sha256=df0b0885e32e23996ee03b3b6c2c4e616705b85c92217a7257790841f36bb325`

### Bare-Metal Kernel Object Emission (`x86_64-aiueos-kernel-v1 --artifact object`, FD3 scoped)
Commands:
```text
amu-full-root.macho compile /aosp_bionic_elf_zygote.kotoba --target x86_64-aiueos-kernel-v1 --artifact object --output aosp_bionic_elf_zygote.o
amu-full-root.macho compile /aosp_dex_art_vm.kotoba        --target x86_64-aiueos-kernel-v1 --artifact object --output aosp_dex_art_vm.o
amu-full-root.macho compile /aosp_apk_pkg_installer.kotoba --target x86_64-aiueos-kernel-v1 --artifact object --output aosp_apk_pkg_installer.o
```
Observed outputs:
```text
[kobj-aosp_bionic_elf_zygote] exit=0
  stdout: {:ok true, :target :x86_64-aiueos-kernel-v1, :format :elf64-rel, :text-bytes 15810, :bytes 17000}
  ELF64 VERIFIED: aosp_bionic_elf_zygote.o bytes=17000 sha256=67d124597b79b5bdd000fdf69ef724ac9a7499bdf3ad1d2f5ebf46108125cc9a e_type=ET_REL(1) e_machine=EM_X86_64(62)
[kobj-aosp_dex_art_vm] exit=0
  stdout: {:ok true, :target :x86_64-aiueos-kernel-v1, :format :elf64-rel, :text-bytes 22830, :bytes 24040}
  ELF64 VERIFIED: aosp_dex_art_vm.o bytes=24040 sha256=a9c77fc56e75c8d0ee1e72f8e26266cc22dea0f4dbbd59f87d350e5966f2ec1a e_type=ET_REL(1) e_machine=EM_X86_64(62)
[kobj-aosp_apk_pkg_installer] exit=0
  stdout: {:ok true, :target :x86_64-aiueos-kernel-v1, :format :elf64-rel, :text-bytes 8262, :bytes 9373}
  ELF64 VERIFIED: aosp_apk_pkg_installer.o bytes=9373 sha256=9e405151b5f087eb40a4eae00e0cef6e568be126eab6a7ae64a30f7bfc6925db e_type=ET_REL(1) e_machine=EM_X86_64(62)
```

### Multi-Module Selfhost Build, Packaging & Native Execution (`aarch64-macos`, `KSL1` locked, FD3 scoped)
Commands:
```text
amu-full-root.macho check /t4/src/aiueos/native/aosp_runtime_l6_l7_test.kotoba --source-path /t4/src --source-lock t4.ksl --source-lock-sha256 <lock-sha256>
amu-full-root.macho compile /t4/src/aiueos/native/aosp_runtime_l6_l7_test.kotoba --target aarch64-macos --output t4.kseed --source-path /t4/src --source-lock t4.ksl --source-lock-sha256 <lock-sha256>
amu-full-root.macho extract-native t4.kseed --symbol main --output t4.raw
kotoba-packager-root.macho t4-unsigned.macho t4.raw fs2-cli-stdio-general 27920
codesign --force --sign - t4.macho
./t4.macho
```
Observed outputs:
```text
[check] exit=0
  stdout: ok
[compile-aarch64] exit=0
  stdout: {:ok true, :target :aarch64-macos, :output "t4.kseed", :bytes 29185}
[extract-native] exit=0
  stdout: {:ok true, :output "t4.raw", :offset 27920, :length 29156, :arity 0}
[package] exit=0
[run-native-tests] exit=0
ALL_122_NATIVE_CHECKS_PASSED: exit=0
```
Negative-control mutant (altering check #122 in a staged copy):
```text
[mut-compile] exit=0
  stdout: {:ok true, :target :aarch64-macos, :output "mut.kseed", :bytes 29193}
[mut-extract] exit=0
  stdout: {:ok true, :output "mut.raw", :offset 27928, :length 29164, :arity 0}
[mut-pack] exit=0
[mut-run] exit=122
MUTANT_CONTROL_VERIFIED: exit=122
```
