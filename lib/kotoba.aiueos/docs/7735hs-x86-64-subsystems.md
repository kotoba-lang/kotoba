# AIUEOS AMD Ryzen 7 7735HS (`x86_64`) Pure-Kotoba Hardware Subsystem Cores

- **Handan TOC Scope**: `codex:KOTOBA-1045`
- **Linear Tracking**: `KOTOBA-1045`, `KOTOBA-1036`, `KOTOBA-1048`, `KOTOBA-1049`, `KOTOBA-296`
- **Confirmed Physical Reference Machine (2026-12-15, KOTOBA-296)**: AMD Ryzen 7 7735HS (`x86_64`, Rembrandt-R, Zen 3+, 8C/16T x2APIC)
- **Otehon (read-only oracle)**: LineageOS 24 (`network-awai/awai-os`; strictly zero runtime fallback to AOSP/LineageOS)
- **Execution Model**: Pure Kotoba compiled and executed natively via Amu selfhost (`zero C`, `zero assembly`, `zero .sh`, `zero .mjs`, zero JVM/Node/otehon fallback)

---

## 1. Modules & Verified `x86_64-aiueos-kernel-v1` ELF64 Objects

All four hardware subsystem cores adhere to the bare-metal Amu `x86_64-aiueos-kernel-v1` constraints (`<= 8` `STB_GLOBAL` exported symbols, `<= 5` scalar `:i64` parameters per function, zero internal calls to exported shims, zero heap allocation), compiling verbatim to both `aarch64-macos` selfhost executables and `ELF64 ET_REL` (`EM_X86_64 = 62`) kernel object files.

| Path | Namespace | Global Exports (8) | `.text` Bytes | Total Object Bytes | ELF64 `ET_REL` SHA-256 |
|---|---|---|---:|---:|---|
| `os/aiueos/x86_64_7735hs/acpi_pcie_ecam.kotoba` | `aiueos.x86-64-7735hs.acpi-pcie-ecam` | `acpi-verify-rsdp`, `acpi-verify-sdt`, `zen3p-verify-x2apic`, `mcfg-verify-segment`, `pcie-ecam-offset`, `pcie-pack-id`, `pcie-classify-7735hs`, `pcie-verify-bar-wx` | `17,134` | `18,360` | `906c6bf73be5fddb62cf153990fb85e64c6ce13d9db40fdbe1c6310cbdbc398b` |
| `os/aiueos/x86_64_7735hs/nvme_gpt14.kotoba` | `aiueos.x86-64-7735hs.nvme-gpt14` | `nvme-verify-sector-512e`, `nvme-ctrl-transition`, `nvme-queue-step`, `gpt-crc32-step`, `gpt-verify-header`, `gpt-verify-lba-bounds`, `gpt-verify-part14`, `gpt-ab-slot-resolve` | `19,874` | `21,111` | `c5aeb1ac24e476253a2f7f319ed0c54c166597f248de3acd26e15e9472b5dd21` |
| `os/aiueos/x86_64_7735hs/net_r8169_e1000e_tcp.kotoba` | `aiueos.x86-64-7735hs.net-r8169-e1000e-tcp` | `nic-verify-driver`, `net-pack-ring-state`, `nic-ring-step`, `dhcpv4-step`, `ipv4-verify-header`, `tcp-state-step`, `net-pack-tls-policy`, `tls13-verify-record` | `22,232` | `23,453` | `1e594a23acab0509cff7e0b6b5d9af43ce1072841a4ec06756cdd31cec8a5eed` |
| `os/aiueos/x86_64_7735hs/gpu_gop_amdgpu_hid.kotoba` | `aiueos.x86-64-7735hs.gpu-gop-amdgpu-hid` | `gop-verify-fb`, `amdgpu-verify-yc-fw12`, `gpu-pack-prot-cache`, `amdgpu-map-bar-wx`, `amdgpu-verify-modeset`, `xhci-verify-trb-ring`, `hid-parse-boot-kbd`, `hid-parse-boot-mouse` | `14,650` | `15,890` | `d0d740b88d462614de8e23bd7ac8bf7faa913a2e0ebf2ae8a584634433456bd7` |
| `os/aiueos/x86_64_7735hs/x86_64_7735hs_test.kotoba` | `aiueos.x86-64-7735hs.x86-64-7735hs-test` | `main` (8-suite selfhost positive + fail-closed negative harness) | — | `38,549` (`.kseed`) | `aarch64-macos` selfhost Mach-O (`exit 0`) |

---

## 2. Subsystem Contracts

### 2.1 ACPI, Zen 3+ x2APIC & PCIe ECAM (`acpi_pcie_ecam.kotoba`)
- **ACPI Tables**: validates RSDP v2 (`"RSD PTR "`, rev `>= 2`, length `36`, v1/v2 checksums, 8-byte-aligned 48-bit XSDT address), XSDT (`"XSDT"`, 8B-aligned entries), MADT (`"APIC"`, rev `>= 3`), and MCFG (`"MCFG"`, 16B-aligned entries).
- **Zen 3+ 8C/16T x2APIC**: enforces exact `8` physical cores / `2` threads per core (`16` logical CPUs, APIC IDs `0..15`), `IA32_APIC_BASE` MSR `0x1B` with both `EN` (bit 11) and `EXTD` (bit 10) set (`0xC00`), and MADT LAPIC enabled flag.
- **PCIe ECAM & 7735HS Inventory**: validates 1 MiB-aligned MCFG ECAM base and 4B-aligned BDF config offsets; classifies Rembrandt-R Root Complex (`0x1022:0x14B5/14B8/14B9/14BA`), NVMe (`01:08:02`), Realtek `r8169` (`0x10EC`), Intel `e1000e`/`igc` (`0x8086`), AMD Radeon 680M Yellow Carp (`0x1002:0x1681/0x164D`), and xHCI (`0C:03:30`); refuses empty (`0xFFFF`), unknown, I/O-space BAR, ungranted, or executable MMIO mappings (`-273`).

### 2.2 NVMe Strict 512e Gate & 14-Partition A/B GPT (`nvme_gpt14.kotoba`)
- **Strict 512e Logical Sector Gate**: accepts only `512`-byte logical sectors and exact 256 GB NVMe capacity `256,060,514,304` bytes (`500,118,192` sectors). **4Kn (`4096`-byte) logical sectors are refused fail-closed with `-310`**.
- **NVMe Controller & Ring State Machine**: validates CAP/CC/CSTS (`MPS=0` 4 KiB, `IOSQES=6` 64B, `IOCQES=4` 16B, fails closed on `CSTS.CFS=1` with `-313`) and power-of-2 4 KiB-aligned SQ/CQ rings with wrap phase-bit toggle, full (`-317`), and empty (`-318`) checks.
- **IEEE 802.3 CRC32 & Exact 14-Partition A/B GPT Layout**: pure-Kotoba IEEE 802.3 CRC32 (`0xEDB88320`, verified against standard `"123456789"` -> `0xCBF43926`) + `"EFI PART"` 92B header + LBA bounds (`my_lba=1`, `alt_lba=500118191`, usable `34..500118158`) + 14 contiguous 1 MiB-aligned non-overlapping partitions:
  1. `EFI` (`2048..1050623`, 512 MiB)
  2. `super` (`1050624..26216447`, 12288 MiB)
  3. `misc` (`26216448..26224639`, 4 MiB)
  4. `persist` (`26224640..26290175`, 32 MiB)
  5. `awai_ab_metadata` (`26290176..26292223`, 1 MiB)
  6. `firmware` (`26292224..26554367`, 128 MiB)
  7. `vendor_boot_a` (`26554368..26619903`, 32 MiB)
  8. `vendor_boot_b` (`26619904..26685439`, 32 MiB)
  9. `boot_a` (`26685440..26779647`, 46 MiB)
  10. `boot_b` (`26779648..26873855`, 46 MiB)
  11. `vbmeta_a` (`26873856..26875903`, 1 MiB)
  12. `vbmeta_b` (`26875904..26877951`, 1 MiB)
  13. `userdata` (`26877952..60432383`, 16384 MiB / 16 GiB)
  14. `awai_boot_state` (`60432384..60465151`, 16 MiB)
- **A/B Slot Resolver**: maps active slot A (`7, 9, 11`) or B (`8, 10, 12`) with automatic fallback and fail-closed `-327` when both slots are exhausted.

### 2.3 Realtek `r8169` / Intel `e1000e`/`igc` & Network Stack (`net_r8169_e1000e_tcp.kotoba`)
- **NIC & Green-Cross (`ADR-2608130100`)**: enforces explicit `CAP_NET_EGRESS | CAP_GREEN_CROSS_NET_REVIEWED` (`0x14000`), matches Realtek `r8169` (`0x10EC`) and Intel `e1000e`/`igc` (`0x8086`), enforces link-speed capability and 256B-aligned DMA rings with `60..1514` B Ethernet frames.
- **DHCPv4 / IPv4 / TCP / TLS 1.3**: deterministic DHCPv4 lease state machine (rejecting XID mismatch, loopback/zero/multicast IPs), IPv4 header + evil-bit/MTU/checksum verification, TCP state transitions (refusing `SYN+FIN`/`SYN+RST`/`FIN+RST`, `> 1460` B MSS, out-of-window segments), and TLS 1.3 record verifier refusing TLS `<= 1.2` downgrade (`-441`) and enforcing hybrid post-quantum `X25519MLKEM768` (`0x11EC`) when `require_pq = 1`.

### 2.4 UEFI GOP, AMDGPU Yellow Carp 12-Blob & xHCI HID (`gpu_gop_amdgpu_hid.kotoba`)
- **UEFI GOP**: validates linear 32bpp RGBX/BGRX framebuffers up to 256 MiB with strict non-executable W^X enforcement (`-520`).
- **AMDGPU Yellow Carp (Radeon 680M / RDNA2)**: requires all 12 `amdgpu/yellow_carp_*.bin` firmware blobs (`ce`, `dmcub`, `me`, `mec`, `mec2`, `pfp`, `rlc`, `sdma`, `ta`, `toc`, `vcn`, `asd` -> `present_mask = 0xFFF`, `verified_mask = 0xFFF`) with non-zero digest; refuses missing (`-510`), unsigned (`-511`), or zero-digest (`-512`) blobs.
- **PCIe BAR/MMIO W^X Mapper & DCN 3.1.2 Modeset**: validates BAR0 (VRAM WC), BAR2 (Doorbell UC/WC), and BAR5 (MMIO UC) under `kotoba.grant` `CAP_GPU_MMIO` (`0x02`), strictly refusing any executable (`PROT_EXEC`) MMIO/VRAM mapping (`-520`) or WB cacheable MMIO (`-521`).
- **xHCI & USB HID**: validates 64B-aligned TRB rings, cycle-bit polarity, transfer completion codes, USB HID Boot Keyboard 8B reports (reserved byte `0`, ErrorRollOver `0x01` refusal), and Boot Mouse 4B reports (reserved button bits and `0x80` overflow refusal).

---

## 3. Amu Selfhost Verification & Negative Mutation Controls

**Pinned macOS Apple Silicon Amu Selfhost Toolchain** (`kotoba-lang/amu` `seed/bootstrap/aarch64-macos/`):
- `amu-full-root.macho` SHA-256: `5192c7e6e186d2750e37a13a40a9179c1d433f086de4bb12a2d504d4245dd988`
- `kotoba-packager-root.macho` SHA-256: `45d1271c70ce2e4fb33113af25278c23af20f007a618e82782222f4b72e215f8`

### 3.1 Baseline Selfhost Execution
- `amu-full-root.macho check` -> `ok`
- `amu-full-root.macho compile --target aarch64-macos` -> `{:ok true, :target :aarch64-macos, :output "suite.kseed", :bytes 38549}`
- `amu-full-root.macho extract-native --symbol main` -> `{:ok true, :output "suite.raw", :offset 36828, :length 38520, :arity 0}`
- Packaged & executed native Mach-O binary (`suite.macho`) -> **`exit 0` (all 8 suites passed)**

### 3.2 Negative Mutation Controls (Isolated Scratch Copies)
1. Weakening strict 512e / 4Kn refusal (`nvme-verify-sector-512e`: accepting `4096` instead of `-310`) -> **`exit 3`** (Suite 3 caught regression)
2. Weakening GPT CRC32 mismatch check (`gpt-verify-header`: ignoring `stored-crc != computed-crc`) -> **`exit 4`** (Suite 4 caught regression)
3. Weakening AMDGPU Yellow Carp 12-blob presence gate (`amdgpu-verify-yc-fw12`: ignoring `present-mask != 4095`) -> **`exit 7`** (Suite 7 caught regression)
4. Weakening GOP framebuffer W^X executable refusal (`gop-verify-fb`: allowing `PROT_EXEC`) -> **`exit 7`** (Suite 7 caught regression)
5. Weakening AMDGPU BAR/MMIO W^X executable refusal (`amdgpu-map-bar-wx`: allowing `PROT_EXEC`) -> **`exit 8`** (Suite 8 caught regression)

---

## 4. KOTOBA-1036 / KOTOBA-296 Readiness Boundary (Explicit Claim Ceiling)

- **Physical-machine scorecard score remains `0%` (`0 / 100`)**.
- **What this proves**: pure-Kotoba, C-free implementations of the 7735HS ACPI/PCIe/x2APIC, NVMe 512e/14-partition A/B GPT/CRC32, Realtek `r8169`/Intel `e1000e`/`igc`/DHCPv4/IPv4/TCP/TLS 1.3, and UEFI GOP/AMDGPU Yellow Carp 12-blob/W^X MMIO/xHCI HID cores; deterministic Amu selfhost test execution (`exit 0`) with 5 negative mutation controls; verbatim `ELF64 ET_REL` (`EM_X86_64`) object emission for all 4 cores; and owner confirmation of AMD Ryzen 7 7735HS (`x86_64`) recorded in `docs/chromeos-scorecard.md` and `os/aiueos/qualification/chromeos-scorecard-v1.edn`.
- **What this does NOT claim**: linking these `.o` objects into a bootable physical `KERNEL.ELF`, live PCIe/NVMe/NIC/AMDGPU/xHCI MMIO register execution on physical 7735HS hardware (`7735hs-609d34` was NOT touched), or any non-zero `KOTOBA-1036` physical-hardware scorecard row pass.
