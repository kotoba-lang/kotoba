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

## KOTOBA-1048 Live Discovery, `ExitBootServices` Retry & Real `kernel-jump-to` Handoff Slice (2027-01-02)

Built with pinned `amu 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` (`bin/amu-linux-x86_64` on `gad@gad`, `--fuel 134217728`; zero new C, zero new asm, zero new `.sh`/`.mjs`, zero embedded public/test keys, `KOTOBA-1129` fail-closed update gate `#1538` untouched, ADR 0400 `E7107` unchanged):

- **Live UEFI table & protocol discovery (no dummy handoff values)**:
  - `find-acpi20-rsdp`: walks `EFI_SYSTEM_TABLE->ConfigurationTable` (`+104`/`+112`) for `EFI_ACPI_20_TABLE_GUID` (`8868E871-E4F1-11D3-BC22-0080C73C8881`), copies the live RSDP and XSDT into provenance-tracked 4 KiB buffers via `memory/copy-mem`, and validates both with `acpi/rsdp-reason`, `acpi/xsdt-reason`, and `acpi/low-identity-ok` (`liveacpi 1 0 0 6 1`).
  - `discover-gop`: queries `ConsoleOutHandle` (`ST+56`) for `EFI_GRAPHICS_OUTPUT_PROTOCOL_GUID` with fallback to `LocateHandle(ByProtocol=2, ...)`, copies `Mode->Info` into a 4 KiB buffer, and validates with `gop/mode-reason` (`livegop 1 0 0 1280 800 1280 1`).
  - `boot_info.kotoba`: fixed magic comment typo (`4704386617640960591` -> `4704385041937154639`), added `populate-runtime`, `update-mmap`, and `validate-runtime` (offset `104` `runtime_services`). Real `aiueos_boot_info` lives untouched at `spage+2560`; negative-control mutations (`bi-bad-ver`, `bi-bad-mag`) run on a separate scratch copy at `spage+3072`.
- **Bounded `ExitBootServices` retry loop + real `UINT32*` `DescriptorVersion` bug fix**:
  - `exit.kotoba`: exported `status-invalid-param` (`-9223372036854775806`), `status-buffer-too-small` (`-9223372036854775803`), and `retry-needed`.
  - `loader-firmware.kotoba`: `exit-boot-services-retry` retries up to 8 times on `EFI_INVALID_PARAMETER` with zero firmware calls between `GetMemoryMap` and `ExitBootServices`, refreshing `aiueos_boot_info`'s live `mmap`/`msize`/`dsize`/`dver` fields in place before exiting boot services.
  - **Live bug caught & fixed**: OVMF 2024.02 writes only 32 bits of `DescriptorVersion` (`UINT32*`), leaving pool poison `0xafafafaf` in the upper 32 bits (`0xafafafaf00000001`). Both the pre-exit and retry-loop reads now zero-initialize `mslots+24` and mask with `0xffffffff` (`dver=1`).
- **Real `kernel-jump-to` handoff into loaded `KERNEL.ELF` (`boot-fixture-firmware.kotoba`)**:
  - `boot-fixture-firmware.kotoba` returns `0x414955454f534f4b` (`"AIUEOSOK"`) in `RAX` before halting at `cli; hlt` (same `110,872 B`, zero ADR 0400 ports).
  - Positive boot (`handoff 1`) jumps via `(kernel-jump-to kentry (+ spage 2560))`, transferring control into `KERNEL.ELF` with the live 232-byte `struct aiueos_boot_info *` in `RDI`.
  - All 8 negative controls fail closed with `handoff 0`, never jump to `kentry`, and shut down cleanly via `ResetSystem(EfiResetShutdown)` (`QEMU_RC=0`).
- **Artifacts**:
  - `BOOTX64.EFI`: `261,632 B`, `sha256=0f162d879464cf08bfc4b16219a9da1a39d976f7f8827d7790d8916ff5a70638` (PE32+ Subsystem=10, Entry=`0x1000`, zero `call *0x38(%rdi)`, zero qualification/test RSA modulus bytes).
  - `KERNEL.ELF` fixture: `110,872 B`, `sha256=f26c3536deabfd5abfed76a831d42e2d054abedcf685c1d2e5ff508f5a647b9e` (header 176 B SHA-256 `2750ab8e079a2f13978992639971437de20d728e381c6b953b73264c4041acdc`, unchanged).
- **Live `gad@gad` OVMF 2024.02 KVM + QMP receipt**:
  - Positive boot: `liveacpi 1 0 0 6 1`, `livegop 1 0 0 1280 800 1280 1`, `binfo 0 3 2`, `map 0 6144 48`, `parked 1`, `handoff 1`, zero `xstat`.
  - QMP register & RAM readback at kernel halt: `RIP=0x000000000010104b` (`HLT=1`, `CPL=0`, `II=0`), `RSP=0x000000000011b000`, `RAX=0x414955454f534f4b` (`"AIUEOSOK"`), `RDI=0x000000000dfbfa00 == *(uint64_t *)0x108050`, `magic=0x414955454f53424f`, `version=3`, `mmap=0xdf99000`, `msize=6144`, `dsize=48`, `dver=1`, `rsdp=0xf77e014` (`"RSD PTR "`, rev=2, len=36, `csum20=0`, `csumExt=0`), `fb=0x80000000/4096000 1280x800@1280 fmt=1`, `rt=0x0f5ecb98`.
  - Negative controls: `8/8` fail closed (`handoff 0`, `QEMU_RC=0`, zero `xstat`, zero jump to `kentry`); compile-time `loader-probe.kotoba` refused `E7107`, missing/wrong/`--unpinned` source-lock refused `E6015`.
  - Mutant battery: `16/16` killed (`M1`-`M7`, `M12`-`M16` killed live on OVMF KVM + QMP incl. `M13-skip-kernel-jump`, `M14-binfo-no-rt`, `M15-dver-unmasked-poison` (`dver=0xafafafaf00000001`), `M16-binfo-corrupt-live` (`magic=0`); `M8`-`M11` killed fail-closed at compile time `E7106`).
- **Honest remaining blockers** (`os-uefi-pe32-boot` stays `open` for full production parity, `KOTOBA-296` `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareGateScore=0`, `hardwareDrivers<=15`):
  - Full 4 MiB ESP payload streaming (current `kbuf` is 28 pages = `114,688 B`), `INITRD.IMG` loading & handoff into `boot_info.initramfs_{base,size}`, NVMe BlockIO/DevicePath protocol wiring, production key provisioning & H1/H2/H3 write paths (`KOTOBA-1129` stays fail-closed), `uefi/main.c` (`#1538` updated) + `uefi/model_slots.{c,h}` cutover, and physical 7735HS P5 hardware verification.

## KOTOBA-1048 4 MiB Streaming & Verified `INITRD.IMG` Handoff Slice (2027-01-02)

Built with pinned `amu 4ca9a625ac38b53ef312ce60d9d8c11c724257a6` (`bin/amu-linux-x86_64`, `9,358,224 B`, `sha256=52235cd18ee6ad9a32f25d0a0e43e3d3ed288b7bc080b2afe8e42e96a8969f62`, `--fuel 1610612736`; zero new C, zero new asm, zero new `.sh`/`.mjs`, zero embedded public/test keys, `KOTOBA-1129` fail-closed update gate `#1538` untouched, ADR 0400 `E7107` unchanged, zero duplication of open `#1544`'s `block_io.kotoba`):

- **4 MiB (`4,194,304 B`, `1,024` pages) streaming ceiling** matching `uefi/main.c:24` `KERNEL_BUFFER_SIZE`:
  - `fs.kotoba`: raised `max-kernel-bytes` from `1048576` to `4194304`; exported `initramfs-path` (`\EFI\AIUEOS\INITRD.IMG`) and `max-initramfs-bytes` (`4194304`).
  - `loader-firmware.kotoba`: raised `kbuf` from `28` pages (`114,688 B`) to `1,024` pages (`4,194,304 B`), allocated `ibuf` (`1,024` pages = `4,194,304 B`, retained across `ExitBootServices`), and raised `read-chunks-loop` + `verify-stream-payload` windows to `4,194,304 B` (clause `3` on `> 4 MiB`).
- **Verified `INITRD.IMG` read, streaming SHA-256 & `aiueos_boot_info` handoff**:
  - Strictly gated on `payload-ok == 1` (`KERNEL.ELF` verified first) and `0 < ilen <= 4194304` pre-read guard.
  - Emits `initrd <found> <istat> <igot> <ilen> <ishar>` on ConOut before `ExitBootServices`.
  - Populates `aiueos_boot_info.initramfs_base` = `ibuf` and `initramfs_size` = `ilen` strictly when `initrd-ok == 1`, switches `binfo/validate-base` to `require-initrd = 1` (clause `9` refuses missing/failed `INITRD.IMG`), and gates `handoff-pre` on `initrd-ok == 1`.
- **Artifacts (`amu 4ca9a625ac38`)**:
  - `BOOTX64.EFI`: `264,704 B`, `sha256=e956d82daaf4cd40f4e02d67c822033c3c079eed453691d1cd4a78b0ed2d8d29` (PE32+ Subsystem=10, Entry=`0x1000`, zero `call *0x38(%rdi)`, zero qualification/test RSA modulus bytes).
  - `KERNEL.ELF` fixture: `110,872 B`, `sha256=f26c3536deabfd5abfed76a831d42e2d054abedcf685c1d2e5ff508f5a647b9e` (header 176 B `2750ab8e079a2f13978992639971437de20d728e381c6b953b73264c4041acdc`, byte-identical to `2d0978c2`).
  - Deterministic `4 MiB` `INITRD.IMG` test payload (`buf[i] = (i*37 + (i>>8)*13 + (i>>16)*7) & 0xff`, generated in temp dir, not committed): `4,194,304 B`, `sha256=d6b734cd2581e7fccc799deeca2267ab031370be8355002f02527277935eaf28`.
- **Live `gad@gad` OVMF 2024.02 KVM + QMP receipt (`tools/aiueos-uefi-pe32-boot.test.mts`, 2/2 PASS, `31.3 s`)**:
  - Positive boot: `esphdr 0`, `espsha 0`, `initrd 1 0 4194304 4194304 0`, `liveacpi 1 0 0 6 1`, `livegop 1 0 0 1280 800 1280 1`, `binfo 0 3 2`, `map 0 6144 48`, `parked 1`, `handoff 1`, zero `xstat`.
  - QMP register & RAM readback at kernel halt: `RIP=0x000000000010104b`, `RSP=0x000000000011b000`, `RAX=0x414955454f534f4b` (`"AIUEOSOK"`), `RDI=0x000000000d7dba00 == *(uint64_t *)0x108050`, `dver=1`, `initrd=0xd7dc000/4194304` (QMP `pmemsave` `head16`/`mid16`/`tail16` exact byte match), live RSDP `0xf77e014` (`"RSD PTR "`, rev=2, len=36, `csum20=0`, `csumExt=0`), live GOP `1280x800@1280 fmt=1`, live `rt=0xf5ecb98`.
  - Negative controls (`13/13` live OVMF KVM + `4/4` compile-time): `8/8` `KERNEL.ELF` (incl. `4,194,305 B` oversize `boot 1 0 1 0 4194305 0 0 0 0`, `initrd 0 1 0 0 1`, `handoff 0`, `QEMU_RC=0`) + `5/5` `INITRD.IMG` (`missing`, `4,194,305 B` oversize pre-read refusal, `head-0`, `mid-2m`, `tail-4m` tampers -> `binfo 9 3 2`, `handoff 0`, `QEMU_RC=0`); compile-time `E7107` and `3x E6015`.
  - Slice 3 mutant battery (`7/7` killed live on OVMF KVM + QMP): `M17-initrd-skip-sha`, `M18-initrd-no-binfo`, `M19-max-1m-cap`, `M13-skip-kernel-jump`, `M14-binfo-no-rt`, `M15-dver-unmasked-poison` (`dver=0xafafafaf00000001`), `M16-binfo-corrupt-live` (`magic=0`).
- **Honest remaining blockers** (`os-uefi-pe32-boot` stays `open` for full production parity, `KOTOBA-296` `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareGateScore=0`, `hardwareDrivers<=15`):
  - Full `~2.1 MiB` `KERNEL.ELF` segment loading/boot (raising `elf.kotoba` clause 5 `memsz` / `loader-firmware.kotoba` `s0`/`s1` segment limits beyond the `110,872 B` boot fixture), NVMe BlockIO/DevicePath protocol wiring (open `#1544` `block_io.kotoba` needs rebase over `#1542`), production update key provisioning & H1/H2/H3 write paths (`KOTOBA-1129` stays fail-closed), `uefi/main.c` (`#1538` updated) + `uefi/model_slots.{c,h}` cutover, and physical 7735HS P5 hardware verification.

## KOTOBA-1048 Pure-Kotoba `EFI_BLOCK_IO_PROTOCOL` & `DevicePath` Layered on `#1548` (2027-01-02)

Merged cleanly with `origin/main` (`#1548` 4 MiB `kbuf`/`ibuf` + verified `INITRD.IMG` handoff, `#1545`, `#1547`, pinned Amu `4ca9a625ac38b53ef312ce60d9d8c11c724257a6`, `bin/amu-linux-x86_64`, `sha256=52235cd18ee6ad9a32f25d0a0e43e3d3ed288b7bc080b2afe8e42e96a8969f62`, `--fuel 1610612736`; zero new C, zero new asm, zero new `.sh`/`.mjs`, zero embedded public/test keys, ADR 0400 `E7107` unchanged, zero duplicate 4 MiB buffers — redundant `STREAM4M.BIN` dropped in favor of `#1548`'s `INITRD.IMG`):

- **Added 13th pure-Kotoba module `os/aiueos/kotoba/aiueos/uefi/block_io.kotoba`** (mirroring `uefi/main.c:145-198, 1347-1420`, `uefi/model_slots.c`, `hw-probe/main.c:22-25, 344-352`):
  - `block-size-reason` (strict pow2 `512`/`4096`, parameterized `required-block-size`, fails closed on 4Kn under 512e with clause `5`, rejects `<= 0`/`> 65536`/non-pow2).
  - `media-id-reason`, `transfer-reason`, `media-fields-reason`, `media-reason` (`MediaId`, `MediaPresent`, `logical_partition`, `removable_media`, `ReadOnly` write refusal, overflow-free `last_block` & `io_align`).
  - `io-range-reason` (overflow-free LBA range, signed 64-bit byte-count overflow, buffer alignment).
  - `dp-node-length`, `dp-walk`, `dp-reason`, `dp-nvme-reason` (max `4096 B`, max depth, node len `>= 4`, HD `>= 42 B`, NVMe NS `>= 16 B`, `0x7f/0xff` terminator, `0x7f/0x01` End Instance, zero OOB read).
  - `block-io-handle`, `device-path-handle` (`HandleProtocol` wrappers for `964E5B21-6459-11D2-8E39-00A0C969723B` and `09576E91-6D3F-11D2-8E39-00A0C969723B`).
- **Integrated into `os/aiueos/uefi/loader-firmware.kotoba`**:
  - Extracted `run-bio-dp-checks` (keeps `efi-main` below Amu's 256-local `E2120` limit) on disjoint scratch `spage+3328..3583` (separate from `#1548` `aiueos_boot_info` `spage+2560..2791` and negative-control scratch `spage+3072..3303`).
  - Gated `handoff-pre` on `live-bio-ok == 1` alongside `#1548`'s `initrd-ok == 1`, `live-acpi-ok`, `live-gop-ok`, `bi-live-r == 0`, and `bi-rt-r == 0`.
- **Artifacts (`amu 4ca9a625ac38`)**:
  - `BOOTX64.EFI`: `308,224 B`, `sha256=ee086f6c4c6606638ab18875adcc9a406045c05cfa7991c61f50067345001410` (PE32+ Subsystem=10, Entry=`0x1000`, zero `call *0x38(%rdi)`, zero qualification/test RSA modulus bytes — `KOTOBA-1129` clean).
  - `KERNEL.ELF` fixture: `110,872 B`, `sha256=f26c3536deabfd5abfed76a831d42e2d054abedcf685c1d2e5ff508f5a647b9e`.
  - `INITRD.IMG` fixture (4 MiB): `4,194,304 B`, `sha256=d6b734cd2581e7fccc799deeca2267ab031370be8355002f02527277935eaf28`.
- **Live `gad@gad` OVMF 2024.02 KVM + QMP receipt (`tools/aiueos-uefi-pe32-boot.test.mts`, `2/2` PASS in `28.9 s`)**:
  - `AVB2_DUAL_ISA`: `x86_64` `18,486 B` (`9164accb...`) and `aarch64` `14,932 B` (`af92c218...`).
  - Positive QMP handoff: `RIP=0x000000000010104b`, `RSP=0x000000000011b000`, `RAX=0x414955454f534f4b`, `RDI=0x000000000d7dba00`, `dver=1`, `initrd=0xd7dc000/4194304`, `initrd 1 0 4194304 4194304 0`, `liveacpi 1 0 0 6 1`, `livegop 1 0 0 1280 800 1280 1`, `bio 0 1 0 0 0 5 1 3 2 0 4 4 5 6`, `bio2 0 1 2 3 0 6 1 4 5 0`, `dp 0 0 5 2 3 4 6 6 7 4 4`, `binfo 0 3 2`, `map 0 6144 48`, `parked 1`, `handoff 1`, zero `xstat`.
  - Negative controls: `13/13` live OVMF KVM (`8/8` `KERNEL.ELF` incl. `4,194,305 B` oversize + `5/5` `INITRD.IMG`: missing, `4,194,305 B` oversize, head-0, mid-2m, tail-4m -> `handoff 0`, `QEMU_RC=0`) + `4/4` compile-time refusals (`E7107`, `3x E6015`).
  - Mutants: `8/8` combined live OVMF KVM mutants killed (`M-bio-pow2`, `M-bio-4kn-512e`, `M-bio-lba-wrap`, `M-bio-ro-write`, `M-dp-oob-len`, `M-dp-missing-term`, `M-initrd-skip-mid`, `M-handoff-ignores-bio`), plus prior `19/19` pre-rebase (`2d0978c2`) and `7/7` Slice 3 (`#1548`).

## KOTOBA-1045 / KOTOBA-1048 Slice 4: Real-Size `~2.1 MiB` Multi-`PT_LOAD` `.bss`-Bearing `KERNEL.ELF` Load & Boot (2027-01-02)

Merged cleanly with `#1544` (`block_io.kotoba`, 13 pure-Kotoba modules total) and `#1548` (`4 MiB` `kbuf`/`ibuf` + verified `INITRD.IMG` handoff), built with pinned `amu 4ca9a625ac38b53ef312ce60d9d8c11c724257a6` (`bin/amu-linux-x86_64`, `9,358,224 B`, `sha256=52235cd18ee6ad9a32f25d0a0e43e3d3ed288b7bc080b2afe8e42e96a8969f62`, `--fuel 4294967296`; zero C, zero asm, zero new `.sh`/`.mjs`, zero embedded public/test keys, `KOTOBA-1129` fail-closed update gate `#1538` untouched, ADR 0400 `E7107` unchanged, `scripts/native-ci-inputs.json` untouched):

- **Pure-Kotoba multi-segment ELF64 admission (`aiueos.uefi.elf/admit-kernel`, backwards-compatible)**:
  - Legacy `elf/admit` and `elf/segment-reason` remain untouched for ADR-0180 / `loader-probe.kotoba` / `uefi-elf-admit-v1.edn`.
  - Added `ph-offset`, `ph-count`, `ph-vaddr`, `ph-align`, `page-span-bytes`, `is-pow2`, `segs-overlap`, `load-segment-reason`, `admit-kernel`, `count-load-segments`, `count-bss-segments`, and `total-load-pages`.
  - Admits `1..32` program headers / `1..16` `PT_LOAD` segments (skips non-`PT_LOAD` such as `PT_GNU_STACK`/`PT_NOTE` after table bounds check), `.bss` & `NOLOAD` segments (`p_memsz >= p_filesz`), strict `W^X` (`PF_W|PF_X` refused clause `29`), identity `p_vaddr == p_paddr` (clause `31`), power-of-two `p_align` congruence (clause `30`), 4 KiB page-granularity pairwise non-overlap across all `PT_LOAD` pairs (clause `43`), `e_entry` inside an executable `R-X` `PT_LOAD` segment (clause `42`), single-segment & total page-rounded RAM cap `<= 64 MiB` (clauses `25`/`44`), and overflow-safe signed `i64` bounds checks.
- **Generalized pure-Kotoba `PT_LOAD` loader + `.bss` zeroing**:
  - `memory.kotoba`: added `set-mem` (`EFI_BOOT_SERVICES.SetMem` at `+360`).
  - `loader-firmware.kotoba`: replaced hardcoded `s0`/`s1` fixture-only loading with `load-segments-loop` / `load-one-segment` (`AllocatePages(AllocateAddress, EfiLoaderData)` + exact `p_paddr` check + `CopyMem` + `SetMem(..., 0)` for `[paddr+filesz, paddr+memsz)`).
  - Verifies full `4 KiB` header page (`esphdr`) + full `2,203,648 B` streaming SHA-256 (`espsha`) BEFORE any `AllocatePages`, `CopyMem`, or `SetMem`, and verifies `4 MiB` `INITRD.IMG` streaming SHA-256 retained in `aiueos_boot_info.initramfs_{base,size}` (`require-initrd=1`).
- **Real-size `2,203,648 B` (`~2.10 MiB`) 6-PHDR `.bss`-bearing `KERNEL.ELF` segment table** (synthesized deterministically in test from unmodified Amu-compiled `boot-fixture-firmware.kotoba` `.text` `0x1fd B` + `.data` `0x13000 B`, zero C/asm):

| Index | Type | Flags | Offset | VAddr / PAddr | FileSz | MemSz | Align | Pages | Notes |
| --- | --- | --- | ---: | --- | ---: | ---: | --- | ---: | --- |
| `ph[0]` | `PT_LOAD` | `R-X` (`5`) | `0x001000` | `0x101000` | `0x0001fd` | `0x0001fd` | `0x1000` | `1` | Amu `.text` (`e_entry=0x101000`) |
| `ph[1]` | `PT_LOAD` | `RW-` (`6`) | `0x008000` | `0x108000` | `0x013000` | `0x026000` | `0x1000` | `38` | Amu `.data` + `77,824 B` `.bss` tail |
| `ph[2]` | `PT_LOAD` | `R--` (`4`) | `0x01b000` | `0x1a6000` | `0x00f000` | `0x00f000` | `0x1000` | `15` | `.rodata` (`61,440 B`) |
| `ph[3]` | `PT_LOAD` | `RW-` (`6`) | `0x02a000` | `0x200000` | `0x000000` | `0x200000` | `0x1000` | `512` | `NOLOAD` `.high_bss` (`2 MiB`, zeroed) |
| `ph[4]` | `PT_LOAD` | `R-X` (`5`) | `0x02a000` | `0x600000` | `0x1f0000` | `0x1f0000` | `0x1000` | `496` | `.kotoba_text` (`1.94 MiB`) |
| `ph[5]` | `PT_GNU_STACK` | `RW-` (`6`) | `0x0` | `0x0` | `0x0` | `0x0` | `0x10` | `0` | Skipped non-`PT_LOAD` |

- **OVMF 2024.02 `0x400000` `EfiLoaderCode` collision finding (observed live)**:
  - Placing `.high_bss` at `kernel/linker.ld`'s `0x400000..0x600000` collided with our running pure-Kotoba `BOOTX64.EFI` (`mm 1 4194304 78` = `0x400000..0x44e000` `EfiLoaderCode`), and `load-one-segment` correctly refused fail-closed with `EFI_NOT_FOUND` (`14`, `kload 0 3 1 1 14 4194304`, `handoff 0`) instead of overwriting its own code.
  - Placing `.high_bss` at `0x200000..0x400000` (inside OVMF free region `mm 7 1789952 587`) avoids the collision while keeping `.kotoba_text` at `0x600000..0x7f0000` (`mm 7 4513792 946`). Follow-up: emit relocatable/`DYNAMIC_BASE` PE32+ or high `ImageBase` in Amu `x86_64-aiueos-uefi-v1` so an unmodified `kernel/linker.ld` image with `.high_bss` at `0x400000` boots under pure-Kotoba `BOOTX64.EFI`.
- **Merged 13-module live `gad@gad` OVMF 2024.02 KVM + QMP receipt (`tools/aiueos-uefi-pe32-boot.test.mts`, `2/2` PASS, `61.6 s`)**:
  - `BOOTX64.EFI` (`13` modules, `778 L`): `346,624 B`, `sha256=d9d5245ca4f43516c2eb288206a378840ac3991f72d944c28fa2201c9d0fed29` (`kelf 0 5 2 1062`, `espsha 0`, `kload 1 5 2 1`, `boot 1 1 0 2203648 2203648`, `kneg 43 1 27 24 25 26 28 23 29 30 31 42 7 8 40`, `initrd 1 0 4194304 4194304 0`, `bio 0 1 0 0 0 5 1 3 2 0 4 4 5 6`, `bio2 0 1 2 3 0 6 1 4 5 0`, `dp 0 0 5 2 3 4 6 6 7 4 4`, `handoff 1`, `RIP=0x10104b`, `RSP=0x11b000`, `RAX=0x414955454f534f4b`, `RDI=0xd7d9a00`, `dver=1`, `bssZero=true`, `highBssZero=true`).
  - Pre-merge Slice 4 verification (`12`-module baseline, `BOOTX64.EFI` `303,104 B`, `sha256=4b9900aa54e91316d0b6c557e46b7cf6ce53a313f79c2ebf83c1d811aa67cdc3`): `18/18` live negative controls + `15/15` built-in `kneg` + `4/4` compile-time + `10/10` mutants killed (`M20`–`M29`, incl. `M22-elf-skip-bss-zero` caught by QMP `.bss` check).
- **Honest remaining blockers** (`os-uefi-pe32-boot` stays `open`, `KOTOBA-296` `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareGateScore=0`, `hardwareDrivers<=15`):
  - Amu `x86_64-aiueos-uefi-v1` relocatable/`DYNAMIC_BASE` or high `ImageBase` (to avoid `0x400000` `.high_bss` collision with `BOOTX64.EFI` on unmodified `kernel/linker.ld` `KERNEL.ELF`), live `DevicePath` bytes walk (beyond `BlockIo->Media`), production update key provisioning & H1/H2/H3 write paths (`KOTOBA-1129` stays fail-closed), `uefi/main.c` (`#1538` updated) + `uefi/model_slots.{c,h}` cutover, and physical 7735HS P5 hardware verification.

- **Honest remaining blockers** (`os-uefi-pe32-boot` stays `open`, `KOTOBA-296` `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareGateScore=0`, `hardwareDrivers<=15`):
  - Amu `x86_64-aiueos-uefi-v1` relocatable/`DYNAMIC_BASE` or high `ImageBase` (to avoid `0x400000` `.high_bss` collision with `BOOTX64.EFI` on unmodified `kernel/linker.ld` `KERNEL.ELF`), live `DevicePath` bytes walk (beyond `BlockIo->Media`), production update key provisioning & H1/H2/H3 write paths (`KOTOBA-1129` stays fail-closed), `uefi/main.c` (`#1538` updated) + `uefi/model_slots.{c,h}` cutover, and physical 7735HS P5 hardware verification.

## KOTOBA-1045 / KOTOBA-1048 Pure-Kotoba AVB 2.0 Verified-Boot & A/B Slot Engine in `BOOTX64.EFI` (2027-01-02)

Added 14th pure-Kotoba module `os/aiueos/kotoba/aiueos/uefi/avb2_ab.kotoba` (`470 L` -> `499 L`), layered cleanly over `#1549` (`13` modules, `605ded0eab01`), `#1544` (`block_io.kotoba`), and `#1538` (`KOTOBA-1129` fail-closed `update_gate.kotoba`). Built with pinned `amu 4ca9a625ac38b53ef312ce60d9d8c11c724257a6` (`bin/amu-linux-x86_64`, `9,358,224 B`, `sha256=52235cd18ee6ad9a32f25d0a0e43e3d3ed288b7bc080b2afe8e42e96a8969f62`, `--fuel 4294967296`; zero C, zero asm, zero new `.sh`/`.mjs`, zero embedded public/test RSA keys, `KOTOBA-1129` untouched, `ADR 0400` untouched, `scripts/native-ci-inputs.json` and `lib/kotoba.awaiFs/native-inputs.json` untouched):

- **Real on-ESP `AIUEAB01` + AOSP `bootloader_control` (`BCAB`) + AVB 2.0 `vbmeta` verification (`\EFI\AIUEOS\AVB2.IMG`)**:
  - Parses real AOSP `avbtool 1.4.0` container (`fixtures/avb2-ab-disk.img`, `53,248 B`) via chunked `fs/read-into` (`<= 65,536 B` ceiling).
  - Reuses unmodified `aiueos.uefi.model-slots/crc32-range` for `BCAB` IEEE 802.3 CRC-32 validation & recomputation on every slot transition.
  - Shares `vbmeta-layout-reason` & `vbmeta-policy-reason` across 64 KiB and 4 KiB readers: refuses `AVB_ALGORITHM_TYPE_NONE (0)` (clause `5`), tampered `flags != 0` (clause `6`), rollback regression `rb < floor` (clause `7`), bad hash/sig/descriptor bounds (`8..9`).
  - Reuses unmodified `aiueos.lib.sha256-stream` (`sha-init`/`sha-block`, `O(1)` stack tail calls) to verify `SHA-256(vbmeta_hdr || aux)` against `auth_hash` (clause `20`) and `AvbHashDescriptor` + `SHA-256(salt || boot_img)` against `descriptor.digest` (clause `25`).
  - Executes live A/B `boot-select-step` (`slot_a` `rb=2` on `floor=2` -> `512`; rollback `A->B` fallback on `floor=3` -> `66305`; `mark_successful` B -> `398`; both fail on `floor=4` -> `-1450` with valid recomputed `BCAB` CRC-32).
  - Enforces `KOTOBA-1129` via `sig-trust-gate` delegating to `ugate/update-reason`: `no-key=1`, `test-key=2`, `sig-fail=5`, `sig-ok=0`; **zero embedded RSA public or test modulus bytes** in any `uefi/*.kotoba` source or `BOOTX64.EFI`.
  - Gates `loader-firmware.kotoba` `handoff-pre` on `live-avb-ok == 1`.
- **Artifacts (`amu 4ca9a625ac38`)**:
  - `BOOTX64.EFI` (`14` modules, `loader-firmware.kotoba` `782 L`): `422,912 B`, `sha256=6b36303d25c696637bff9918a468ed11c1a30bf151ed20b2f4abf0b9eadf172b` (`KOTOBA-1129` clean).
- **Live `gad@gad` OVMF 2024.02 KVM + QMP receipt**:
  - `tools/aiueos-uefi-avb2-ab.test.mts` (`1/1` PASS, `107.9 s`):
    - Positive: `avb2 1 0 53248 53248 0 0 0 0 17 512 66305 -1450 398 1`, `avb2pol 1 2 5 0 5 6 2`, `handoff 1`, zero `xstat`.
    - Live negative controls (`10/10` PASS, `handoff=0`): `avb2-missing`, `avb2-oversized`, `avb2-bad-container-magic`, `avb2-bad-bcab-crc`, `avb2-vbmeta-a-alg-none`, `avb2-vbmeta-a-flags-disabled`, `avb2-vbmeta-a-auth-hash`, `avb2-boot-a-tamper`, `avb2-boot-b-tamper`, `avb2-vbmeta-b-rb-downgrade`.
    - Live mutant battery (`8/8` KILLED): `M30-avb-skip-bcab-crc`, `M31-avb-allow-alg-none`, `M32-avb-skip-flags-zero`, `M33-avb-skip-rollback-floor`, `M34-avb-skip-auth-sha256`, `M35-avb-skip-boot-sha256`, `M36-avb-allow-test-key`, `M37-handoff-ignores-avb`.
  - `tools/aiueos-uefi-pe32-boot.test.mts` (`14` modules): QMP handoff `RIP=0x10104b`, `RAX=0x414955454f534f4b`, `RDI=0xd7d9a00`, `dver=1`, `initrd=0xd7da000/4194304`, `bssZero=true`, `highBssZero=true`, `18/18` live negative controls + `4/4` compile-time refusals PASS.
- **Honest remaining `os-avb2-ab-kvm` blockers** (`KOTOBA-296` `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers<=15`):
  - Provisioned production RSA/PQ trust anchor for UEFI `BOOTX64.EFI` (`KOTOBA-1129` stays fail-closed; RSA-2048 test-key verification remains strictly isolated in M3 `o1_avb_rsa2048.kotoba` / `tools/aiueos-avb2-ab-kvm.test.mts`), persistent NVMe/GPT `misc` partition writeback across reboots, and physical 7735HS P5 hardware verification.
