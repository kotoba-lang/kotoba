# AIUEOS Pure-Kotoba UEFI PE32+ Boot (`os-uefi-pe32-boot`)

- **Date**: 2027-01-01 (UTC)
- **Tracking**: `KOTOBA-1045`, `KOTOBA-1088` (4/4 Done)
- **Pinned Amu**: `2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` (`amu#2070` aarch64 `.bss`/`.high_bss` arrays + `amu#2072` dual-ISA `kernel-try-lock-u32`/`unlock-u32` & locked multi-module `--artifact object`; supersedes `82ca08ccff611789fca24fcb090d844c1f3ff35d` / `amu#2068`, `7f96480cd14804c1313c2f0710367f8f8f242323` / `amu#2057`, `7f0cc5bfe83b008040be46c618e3ae47d6fde31d` / `amu#2056` / `amu#2055` / `amu#2053` / `amu#1976`)
- **ADR 0400 Owner-Hold**: Unchanged (`requiresOwner: true`). Output ports `0xe9` / `0xf4` remain refused with `E7107`; `os/aiueos/uefi/loader-probe.kotoba` and `os/aiueos/uefi/boot-fixture.kotoba` are preserved unmodified as the ADR 0400 negative control.

## Artifacts Built With Pinned Amu `7f0cc5bf`

Verified via `tools/aiueos-uefi-pe32-boot.test.mts` composing the seven unmodified modules in `os/aiueos/kotoba/aiueos/{uefi/{console,elf,exit,fs,integrity,memory},lib/sha256_stream}.kotoba` with `--source-path /lib --source-lock ... --source-lock-sha256 ... --fuel 16777216`:

| Artifact | Source | Target | Bytes | SHA-256 |
| --- | --- | --- | ---: | --- |
| `BOOTX64.EFI` | `os/aiueos/uefi/loader-firmware.kotoba` | `x86_64-aiueos-uefi-v1` (PE32+ EFI app, Subsystem=10, Entry=`0x1000`, zero `callq *0x38(%rdi)`) | `133,120` | `8c3c802efd6f2756c20b01c5408fa6670e4f8992c216802d2df2b785577ac947` |
| `KERNEL.ELF` (boot fixture) | `os/aiueos/uefi/boot-fixture-firmware.kotoba` | `x86_64-aiueos-kernel-v1` (`--artifact image --fuel 32768`) | `110,872` | `e8cbf5f80a582e8b28a63f361c413fcb1164c39e55a18bec50b4025907169491` |

`loader-firmware.kotoba` gates segment placement and `memory/copy-mem` fail-closed on `fadmit == 0`, so a corrupt ELF on the ESP produces `esp 0 0 3 0 0 2` and `boot 0 0 ... 0 0` without copying un-admitted segments.

## Live `gad` OVMF 2024.02 KVM Boot Verdicts

Command profile: `qemu-system-x86_64 -enable-kvm -m 256 -machine q35` with `/usr/share/OVMF/OVMF_CODE_4M.fd` + `/usr/share/OVMF/OVMF_VARS_4M.fd`, `fat:rw:boot`, `-display none -net none -no-reboot`.

### Positive Boot (`QEMU_RC=0`, zero `xstat`, `ExitBootServices` + `ResetSystem(EfiResetShutdown)`)

```text
AIUEOS LOADER
entry  0000000000101000
verdict 0 2 5 24 23 41
page 1
window 0 4 3 6 7
digest 0 4
esp 0 0 3 0 0 0
boot 1 1 0 110872 110872 1052672 1081344 1052672 1081344
map 0 6144 48
parked 1
```

### Corrupt-ELF Negative Control (`e_ident[1]` `0x45 -> 0x46`, `QEMU_RC=0`, zero `xstat`)

```text
AIUEOS LOADER
entry  0000000000101000
verdict 0 2 5 24 23 41
page 1
window 0 4 3 6 7
digest 0 4
esp 0 0 3 0 0 2
boot 0 0 0 110872 110872 1052672 1081344 0 0
map 0 6144 48
parked 1
```

### Compile-Time Negative Controls

- `uefi/loader-probe.kotoba` (`0xe9`/`0xf4`): refused with `E7107` (no output written; ADR 0400 intact).
- Missing `--source-lock`, wrong `--source-lock-sha256`, and `--unpinned`: refused with `E6015` (no output written).
- Foreign artifact check: zero `.c`/`.S`/`.o`/`.obj`/`.a`/`.so` files in loader output.

## Dual-ISA & Kernel Object Reproduction Under Amu `7f0cc5bf`

- **`aosp_avb2_ab.kotoba`** (`KOTOBA-1088` #4 `__nm-even` eliminated):
  - `x86_64-aiueos-kernel-v1`: **PASS**, `18,486 B`, `sha256=9164accbcc06d80aa03e0adce0ff4cd69505d91ef8bf11e57985e8e8513e1a2f` (`ET_REL`).
  - `aarch64-aiueos-kernel-v1`: **PASS**, `14,932 B`, `sha256=af92c2184f2e03165b2d91786a3e8819fd40f391708daa2a4d6f72a11418ca52` (`ET_REL`).
- **`o1_*_live.kotoba` honest status** (unchanged on `aarch64-aiueos-kernel-v1`):
  - All 5 compile cleanly on `x86_64-aiueos-kernel-v1`.
  - On `aarch64-aiueos-kernel-v1`: `o1_pmm_vmm_live.kotoba` returns `E2101 unknown or unsupported form 'kernel-fence-full'`; `o1_binder_ashmem_live.kotoba`, `o1_selinux_keymint_live.kotoba`, `o1_smp_sched_live.kotoba`, and `o1_vfs_proc_sys_dev_live.kotoba` return `E7102 unsupported object profile or code limit; detail 1`.
- **`check-kernel-objects-reproduce.py`**:
  - Moved from `136 reproduced / 27 notReproduced` (on `ce982703`) to **`155 reproduced / 8 notReproduced`** (`+19` newly byte-identical objects: `aes128-gcm`, `aes128-gcm-selftest`, `browser-frame2`, `browser-ime`, `device-worker-canonical`, `ecdsa-p256`, `ecdsa-p256-public`, `ecdsa-p256-sign`, `hkdf-sha256`, `msr-read`, `msr-write`, `pci-config-read`, `rsa2048`, `rtl8125-program`, `rtl8125-ring-build`, `rtl8125-rx-poll`, `rtl8125-tx-submit`, `tls13-record`, `x25519`).
  - Rebuilt 3 optional Qwen35 parity objects (`+95 B` each, not linked in default `KERNEL.ELF`) and updated their SHA-256 pins in `os/aiueos/scripts/build-uefi.sh`:
    - `qwen35-attention.o`: `41,804 -> 41,899 B` (`00f0538cde9d4c368bd50317603e4235ed9e3d2382689ff5a1a5843a222adead`)
    - `qwen35-norm.o`: `21,988 -> 22,083 B` (`f3f4d9d7930d04810fb05262aee6a7ecd993731e0e98840476deea15b88970a7`)
    - `qwen35-rope.o`: `12,601 -> 12,696 B` (`865bd02f2e23c5266da60299714b637ec1f79a4c89ea38126e40adfb81937507`)

## KOTOBA-1088 Wave 3 (`amu#2057`, `7f96480c`) Verification

Verified via `tools/aiueos-k1088-5files.test.mts` against pinned `amu 7f96480cd14804c1313c2f0710367f8f8f242323` (155/155 previously reproduced kernel objects remain byte-identical; `BOOTX64.EFI` `133,120 B` and boot-fixture `KERNEL.ELF` `110,872 B` remain byte-identical to `7f0cc5bf`):

- `aiueos/network_bootstrap.kotoba`: `check` `rc=0` (`ok`), `aarch64-macos` `217,888 B`; profile-0 scalar `x86_64-linux` remains fail-closed (`E7102`, zero output).
- `aiueos/session/live.kotoba`: `check` `rc=0` (`ok`), `wasm32-browser` `167,068 B`, `aarch64-macos` `185,340 B`; profile-0 scalar `x86_64-linux` remains fail-closed (`E7102`, zero output).
- `qwen35-detokenize.kotoba` (unmodified, `--fuel 250000000`): `x86_64-aiueos-kernel-v1` `19,081 B` (`51feaf84f010126a02fc0090b5eda9ba1c57a5aa4ff9707f144c914bacdf7dc7`, `AIUEOS_KOTOBA_OBJECT_OK`, `exports=cp-byte,aiueos-qwen35-detokenize,main`), `aarch64-aiueos-kernel-v1` `14,697 B` (`ET_REL`).
- `qwen35-vocab-index-build.kotoba` (1 TOCTOU `let`-binding `nlen` in `needle-st`, `--fuel 250000000`): `x86_64-aiueos-kernel-v1` `27,990 B` (`fbdf119f825287b8ffa2c9174600dddf820f2bc5ec413c3019abe76ac498becf`, `AIUEOS_KOTOBA_OBJECT_OK`), `aarch64-aiueos-kernel-v1` `21,392 B` (`ET_REL`). Reintroducing the duplicate unbound `(u32-at wb wl 104)` load is refused fail-closed with `E7106` (zero output).
- `qwen35-tokenize.kotoba` (3 TOCTOU `let`-bindings `nlen`/`ilen`/`ilen` in `needle-st`/`do-chunk`/`split-n`, `--fuel 250000000`): `x86_64-aiueos-kernel-v1` `73,151 B` (`629cb238c01a12beaaf1eef200a9ddb2e70afd31aa45f10bb4352678b5004534`, `AIUEOS_KOTOBA_OBJECT_OK`), `aarch64-aiueos-kernel-v1` `57,512 B` (`ET_REL`).
- Committed `qwen35-{detokenize,vocab-index-build,tokenize}.o` remain intentionally kept at their existing bytes so full `KERNEL.ELF` stays below the `2 MiB` (`2,097,152 B`) `KERNEL_BUFFER_SIZE` limit (`7f96480c` emits `+73,423 B` larger `.text` across the three objects).

## Honest Boundaries (`KOTOBA-296`)

- This milestone executes on `gad` OVMF 2024.02 KVM / QEMU only — physical hardware remains unverified:
  - `physicalScorePct=0`
  - `strictHardwareVerified=false`
  - `hardwareDrivers <= 15`
  - `requiresOwnerPhysicalGate=true`
- `uefi/main.c` and `uefi/model_slots.{c,h}` remain in place for the full `KERNEL.ELF` UEFI smoke profile (`build-uefi.sh` / `smoke-qemu-uefi.sh`).

## KOTOBA-1048 Pure-Kotoba 12-Module Hardening Slice (2027-01-02)

Built with pinned `amu 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` (`bin/amu-linux-x86_64` on `gad@gad`), extending `os/aiueos/uefi/loader-firmware.kotoba` from 7 to 12 pure-Kotoba modules (zero new C, zero new asm, zero embedded public/test keys, ADR 0400 `E7107` unchanged):

- Added 5 pure-Kotoba modules under `os/aiueos/kotoba/aiueos/uefi/`:
  - `acpi.kotoba`: ACPI RSDP v2 / XSDT / SDT checksums, `< 2^52` address sanity, `< 1 GiB` low-identity check (mirrors `main.c` `retain_acpi_graph`).
  - `gop.kotoba`: GOP framebuffer mode validation with overflow-safe stride/height bounds (mirrors `main.c:1726-1748`).
  - `boot_info.kotoba`: 232-byte `struct aiueos_boot_info` (v3–v6) builder and validator matching `include/boot_info.h`.
  - `update_gate.kotoba`: KOTOBA-1129 fail-closed signed-update policy gate and canonical manifest line validator with zero embedded public or test keys (`no-key=1`, `test-key=2`).
  - `model_slots.kotoba`: IEEE 802.3 CRC32 (`0xedb88320`), 512-byte anchor/record validation, generation fallback, and begin-write planning (mirrors `uefi/model_slots.c`).
- Hardened `os/aiueos/uefi/loader-firmware.kotoba`:
  - Fail-closed pre-read guard: `fs/read-into`, `AllocateAddress`, and `memory/copy-mem` execute only when `fadmit == 0`, `esphdr == 0`, and `0 < flen == klen <= 114688` (28-page buffer).
  - Live ESP header SHA-256 verification (`integrity/verify` on `fbuf`, printed as `esphdr <r>`).
  - Live 232-byte `aiueos_boot_info` construction and validation (`binfo 0 3 2`).
  - `BOOTX64.EFI`: `223,232 B`, `sha256=f2dda14924c813c2f43a588d89f0ea4e50e2f11557ed2e9491578ac51fac3a2d` (PE32+ Subsystem=10, Entry=`0x1000`, zero `call *0x38(%rdi)`, zero qualification/test RSA modulus bytes).
  - `KERNEL.ELF` fixture: `110,872 B`, `sha256=e8cbf5f80a582e8b28a63f361c413fcb1164c39e55a18bec50b4025907169491` (unchanged).
- Live `gad@gad` OVMF 2024.02 KVM receipt (`QEMU_RC=0`, zero `xstat`):
  - Positive boot: `esp 0 0 3 0 0 0`, `esphdr 0`, `boot 1 1 0 110872 110872 1052672 1081344 1052672 1081344`, `acpi 0 2 3 5 1`, `gop 0 1 2 3 4 5 6`, `update 1 2 3 4 0 0 2 3 4`, `slots 1 0 7 4 0 7 10 11 2 0`, `binfo 0 3 2`, `map 0 6144 48`, `parked 1`.
  - Corrupt ELF magic (`e_ident[1]` `0x45 -> 0x46`): `esp 0 0 3 0 0 2`, `esphdr 4`, `boot 0 0 1 0 110872 0 0 0 0`.
  - Tampered header byte (`buf[15] ^= 1`, valid ELF structure): `esp 0 0 3 0 0 0`, `esphdr 4`, `boot 0 0 1 0 110872 0 0 0 0`.
  - Oversized `KERNEL.ELF` (`114,689 B` = 28 pages + 1 byte): `esphdr 0`, `boot 1 0 1 0 114689 0 0 0 0`.
  - Compile-time negative controls: `loader-probe.kotoba` refused `E7107`; missing/wrong/`--unpinned` source-lock refused `E6015`.
  - Mutant battery: `7/7` killed on live OVMF KVM (`M1-elf-magic`, `M2-update-testkey`, `M3-update-nokey`, `M4-slots-crc`, `M5-acpi-csum`, `M6-gop-stride`, `M7-binfo-magic`).
- Honest remaining blockers (`os-uefi-pe32-boot` stays `open`, zero score change, `KOTOBA-296` `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareGateScore=0`, `hardwareDrivers<=15`):
  - `uefi/main.c` (`1,805 L`) and `uefi/model_slots.{c,h}` (`397 + 79 = 476 L`) remain in place while `build-uefi.sh` links the full `KERNEL.ELF` smoke profile and `local/kotoba-1129-fail-closed-update-key` lands separately.
  - Full-file streaming SHA-256 over the full 110,872 B (and 4 MiB) ESP payload, NVMe BlockIO/DevicePath protocol wiring, H1/H2/H3 write paths with production key provisioning, and physical 7735HS P5 hardware verification remain open.

## KOTOBA-1048 Full-Payload Streaming SHA-256 & Parity Hardening Slice (2027-01-02)

Built with pinned `amu 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` (`bin/amu-linux-x86_64` on `gad@gad`, `--fuel 134217728`; zero new C, zero new asm, zero new `.sh`/`.mjs`, zero embedded public/test keys, ADR 0400 `E7107` unchanged; all 11 unmodified library modules incl. `sha256_stream.kotoba` and `integrity.kotoba` left untouched):

- **4 KiB chunked ESP read (`fs/page-window`)**: `read-chunks-loop` / `read-chunk-step` reads `\EFI\AIUEOS\KERNEL.ELF` into the 28-page (`114,688 B`) `kbuf` in `<= 4096 B` calls, validating every chunk with `fs/read-reason` and failing closed on any error or short read.
- **Full-payload streaming SHA-256 (`espsha <r>`)**: `verify-stream-payload` hashes the exact `kbuf[0..klen)` bytes in place (zero TOCTOU re-read) using unmodified `aiueos.lib.sha256-stream` (`sha/sha-init` -> O(1)-stack `hash-full-chunks` 4 KiB / 64-block loop -> `hash-tail-blocks` 64-byte blocks -> 1-byte `copy-tail-1b` tail into `st+360` -> FIPS 180-4 short/long padding -> `sha/sha-block` -> `integrity/digest-differs`). `AllocateAddress` (`s0`, `s1`) and `memory/copy-mem` (`c0`, `c1`) are strictly gated on `payload-ok = read-ok && espsha == 0`.
  - Note: initial `--fuel 16777216` exhausted fuel (`#UD`) during the 1,733-block full-payload SHA-256; `--fuel 134217728` passes comfortably (`~11.9 s` for build + 9 live OVMF KVM boots).
- **`model_slots` parity tightening**: added `(< off 0) 1` negative-offset guard in `model_slots.kotoba:record-reason` (matching `anchor-reason`; without it `off = -1` trapped OVMF instead of returning clause `1`), plus `slots2` verdicts covering negative offset, dual-valid generation selection, none-valid `-1` sentinel, and zero / oversize / `INT64_MAX` generation begin-write refusals.
- **Artifacts**:
  - `BOOTX64.EFI`: `237,568 B`, `sha256=d82326c24d0cef673fe2514e809ca2a1dd5abb0e57455f837c8665ee2fdfa6e5` (PE32+ Subsystem=10, Entry=`0x1000`, zero `call *0x38(%rdi)`, zero qualification/test RSA modulus bytes).
  - `KERNEL.ELF` fixture: `110,872 B`, `sha256=e8cbf5f80a582e8b28a63f361c413fcb1164c39e55a18bec50b4025907169491` (header 176 B SHA-256 `2750ab8e079a2f13978992639971437de20d728e381c6b953b73264c4041acdc`).
- **Live `gad@gad` OVMF 2024.02 KVM receipt** (`QEMU_RC=0`, zero `xstat`):
  - Positive boot: `esp 0 0 3 0 0 0`, `esphdr 0`, `espsha 0`, `boot 1 1 0 110872 110872 1052672 1081344 1052672 1081344`, `acpi 0 2 3 5 1`, `gop 0 1 2 3 4 5 6`, `update 1 2 3 4 0 0 2 3 4`, `slots 1 0 7 4 0 7 10 11 2 0`, `slots2 1 1 1 0 0 0`, `binfo 0 3 2`, `map 0 6144 48`, `parked 1`.
  - Negative controls (all fail closed):
    - First byte (`[0] ^= 1`): `esp 0 0 3 0 0 2`, `esphdr 4`, `espsha 1`, `boot 0 0 1 0 110872 0 0 0 0`.
    - ELF magic (`[1] = 'F'`): `esp 0 0 3 0 0 2`, `esphdr 4`, `espsha 1`, `boot 0 0 1 0 110872 0 0 0 0`.
    - Header byte (`[15] ^= 1`): `esp 0 0 3 0 0 0`, `esphdr 4`, `espsha 1`, `boot 0 0 1 0 110872 0 0 0 0`.
    - Post-header chunk 0 (`[176] ^= 1`): `esphdr 0`, `espsha 4`, `boot 1 0 0 110872 110872 0 0 0 0`.
    - Mid-payload (`[55436] ^= 1`): `esphdr 0`, `espsha 4`, `boot 1 0 0 110872 110872 0 0 0 0`.
    - Tail partial-chunk start (`[110592] ^= 1`): `esphdr 0`, `espsha 4`, `boot 1 0 0 110872 110872 0 0 0 0`.
    - Final byte (`[110871] ^= 1`): `esphdr 0`, `espsha 4`, `boot 1 0 0 110872 110872 0 0 0 0`.
    - Oversized (`114,689 B`): `esphdr 0`, `espsha 1`, `boot 1 0 1 0 114689 0 0 0 0`.
  - Compile-time negative controls: `loader-probe.kotoba` refused `E7107`; missing/wrong/`--unpinned` source-lock refused `E6015`.
  - Mutant battery (`12/12` killed on live OVMF KVM): `M1-elf-magic`, `M2-update-testkey`, `M3-update-nokey`, `M4-slots-crc`, `M5-acpi-csum`, `M6-gop-stride`, `M7-binfo-magic`, `M8-payload-header-only` (missed mid-payload tamper, returned `espsha 0` on `KERNEL-MID.ELF`), `M9-payload-skip-tail` (`espsha 4` on positive), `M10-payload-skip-tail-blocks` (`espsha 4` on positive), `M11-payload-skip-mid-chunk` (`espsha 4` on positive), `M12-slots-neg-offset` (trapped/timed out on `off = -1` without `(< off 0) 1`).
- **Honest remaining blockers** (`os-uefi-pe32-boot` stays `open`, `KOTOBA-296` `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareGateScore=0`, `hardwareDrivers<=15`):
  - Full 4 MiB ESP payload streaming (current `kbuf` is 28 pages = `114,688 B`), NVMe BlockIO/DevicePath protocol wiring, H1/H2/H3 production write paths (and `local/kotoba-1129-fail-closed-update-key` owner gate on `item:1806`), `uefi/main.c` (`1,805 L`) + `uefi/model_slots.{c,h}` (`397 + 79 = 476 L`) cutover, and physical 7735HS P5 hardware verification.

## KOTOBA-1048 4 MiB Streaming SHA-256 & `EFI_BLOCK_IO_PROTOCOL` / `DevicePath` Slice (2027-01-02)

Built with pinned `amu 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` (`bin/amu-linux-x86_64`, `sha256=e3bc4819460ddcbf14a17d597ec4d24964212f8ad48418d6abc6eab75803111d`, on `gad@gad`, `--fuel 1610612736`; zero new C, zero new asm, zero new `.sh`/`.mjs`, zero embedded public/test keys, ADR 0400 `E7107` unchanged; `uefi/main.c` and `uefi/model_slots.{c,h}` retained intact; all 12 prior library modules untouched):

- **Added 13th pure-Kotoba module `os/aiueos/kotoba/aiueos/uefi/block_io.kotoba`** (mirroring `uefi/main.c:145-198, 1347-1420`, `uefi/model_slots.c`, `hw-probe/main.c:22-25, 344-352`):
  - `block-size-reason`: strict power-of-two `512` / `4096` validator parameterized by `required-block-size` (fails closed on 4Kn under 512e contract with clause `5`, rejects `<= 0` / `> 65536` / non-pow2 / unsupported sizes).
  - `media-id-reason`, `transfer-reason`, `media-fields-reason`, `media-reason`: overflow-free `EFI_BLOCK_IO_MEDIA` validation (`MediaPresent`, `logical_partition`, `removable_media`, `ReadOnly` write refusal, `MediaId` consistency, `last_block < 0` / `UINT64_MAX` / `INT64_MAX` refusal, `io_align` check).
  - `io-range-reason`: overflow-free LBA range (`count - 1 > last-block - lba`), signed 64-bit byte-count overflow refusal, and buffer alignment check.
  - `dp-node-length`, `dp-walk`, `dp-reason`, `dp-nvme-reason`: bounded `EFI_DEVICE_PATH_PROTOCOL` traversal (max `4096 B`, max depth, node length `>= 4`, HardDrive `>= 42 B`, NVMe NS `>= 16 B`, terminator `0x7f/0xff`, End Instance `0x7f/0x01`, zero OOB read).
  - `block-io-handle`, `device-path-handle`: UEFI `HandleProtocol` wrappers for `964E5B21-6459-11D2-8E39-00A0C969723B` and `09576E91-6D3F-11D2-8E39-00A0C969723B`.
- **Scaled full-payload streaming SHA-256 to 4 MiB ceiling (`4,194,304 B`, `1,024` pages)**:
  - Raised `kbuf` in `os/aiueos/uefi/loader-firmware.kotoba` from `28` pages (`114,688 B`) to `1,024` pages (`4,194,304 B`), matching `uefi/main.c:24` `KERNEL_BUFFER_SIZE`.
  - Wired optional `\EFI\AIUEOS\STREAM4M.BIN` (`sha256=50c3d1c16b221e55ad8f1d5e05a63641d833307608c0d4d05822baed414a850b`) reusing `kbuf` after `KERNEL.ELF` segment copy through the exact same `read-chunks-loop` (1,024 × 4 KiB chunks) and `verify-stream-payload` (65,536 SHA-256 blocks + padding block) via unmodified `aiueos.lib.sha256-stream`.
  - Measured `--fuel` sweep on `gad@gad` OVMF 2024.02 KVM (`-m 256`, `q35`): `256M`/`512M`/`640M`/`768M` trapped (exhausted fuel); `1073741824` (`1 Gi`) passed in `4.55 s` (`PROBE4M 4194304 4194304 0 0`); `loader-firmware.kotoba` builds with `--fuel 1610612736` (`1.5 Gi`).
- **Artifacts**:
  - `BOOTX64.EFI`: `280,576 B`, `sha256=187c3326f1c65a604eb383e65b0dbb078ba3dcd2417dd0132ff28fe36b246a4b` (PE32+ Subsystem=10, Entry=`0x1000`, zero `call *0x38(%rdi)`, zero qualification/test RSA modulus bytes — `KOTOBA-1129` clean).
  - `KERNEL.ELF` fixture: `110,872 B`, `sha256=e8cbf5f80a582e8b28a63f361c413fcb1164c39e55a18bec50b4025907169491` (unchanged).
  - `STREAM4M.BIN` fixture: `4,194,304 B`, `sha256=50c3d1c16b221e55ad8f1d5e05a63641d833307608c0d4d05822baed414a850b`.
- **Live `gad@gad` OVMF 2024.02 KVM receipt** (`QEMU_RC=0`, zero `xstat`):
  - `110 KiB` positive boot (`1.57 s`, `STREAM4M.BIN` absent): `esp 0 0 3 0 0 0`, `esphdr 0`, `espsha 0`, `boot 1 1 0 110872 110872 1052672 1081344 1052672 1081344`, `s4m 0 0 0`, `acpi 0 2 3 5 1`, `gop 0 1 2 3 4 5 6`, `update 1 2 3 4 0 0 2 3 4`, `slots 1 0 7 4 0 7 10 11 2 0`, `slots2 1 1 1 0 0 0`, `bio 0 1 0 0 0 5 1 3 2 0 4 4 5 6`, `bio2 0 1 2 3 0 6 1 4 5 0`, `dp 0 0 5 2 3 4 6 6 7 4 4`, `binfo 0 3 2`, `map 0 6144 48`, `parked 1`.
  - `4 MiB` positive boot (`7.65 s`, `STREAM4M.BIN` present): `espsha 0`, `s4m 1 4194304 0`, `bio 0 1 0 0 0 5 1 3 2 0 4 4 5 6`, `bio2 0 1 2 3 0 6 1 4 5 0`, `dp 0 0 5 2 3 4 6 6 7 4 4`, `parked 1`.
  - `110 KiB` negative controls (`8/8` pass): first byte (`[0]`), ELF magic (`[1]='F'`), header byte (`[15]`), post-header (`[176]`), mid-payload (`[55436]`), tail chunk (`[110592]`), final byte (`[110871]`), and oversized `KERNEL.ELF` (`4,194,305 B` = `4 MiB + 1 B` -> `espsha 1`, `boot 1 0 1 0 4194305 0 0 0 0`).
  - `4 MiB` negative controls (`4/4` pass): chunk-1 (`[4096]`, `s4m 1 4194304 4`), mid (`[2097152]`, `s4m 1 4194304 4`), tail (`[4194303]`, `s4m 1 4194304 4`), oversized (`4,194,305 B`, `s4m 1 0 3`).
  - Compile-time negative controls (`4/4` pass): `loader-probe.kotoba` refused `E7107`; missing/bad-digest/`--unpinned` source-lock refused `E6015`.
  - Mutant battery (`19/19` runtime-killed on live OVMF KVM): `M1-elf-magic`, `M2-update-testkey`, `M3-update-nokey`, `M4-slots-crc`, `M5-acpi-csum`, `M6-gop-stride`, `M7-binfo-magic`, `M8-payload-header-only`, `M9-payload-skip-tail`, `M10-payload-skip-tail-blocks`, `M11-payload-skip-mid-chunk`, `M12-slots-neg-offset`, `M13-bio-pow2`, `M14-bio-4kn-512e`, `M15-bio-lba-wrap`, `M16-bio-ro-write`, `M17-dp-oob-len`, `M18-dp-missing-term`, `M19-s4m-skip-mid`.
- **Honest remaining blockers** (`os-uefi-pe32-boot` stays `open`, zero score change, `KOTOBA-296` `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareGateScore=0`, `hardwareDrivers<=15`):
  - Real `KERNEL.ELF` (`~2.1 MiB` full kernel, not the `110 KiB` boot fixture) has not yet been booted directly by pure-Kotoba `BOOTX64.EFI`.
  - Live NVMe `DevicePath` bytes (not just `BlockIo->Media`) walk in firmware wrapper + H1/H2/H3 production key provisioning & write paths (`KOTOBA-1129`).
  - `uefi/main.c` (`1,875 L`) and `uefi/model_slots.{c,h}` (`397 + 79 = 476 L`) cutover, and physical 7735HS P5 hardware verification.
