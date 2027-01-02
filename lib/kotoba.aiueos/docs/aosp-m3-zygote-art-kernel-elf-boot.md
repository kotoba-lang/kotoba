# AIUEOS M3 + O1 C-Free Boundary Pure-Kotoba `KERNEL_M3_7735HS.ELF` Live KVM, QEMU & Dual-ISA Boot Proof

- **Linear Epic**: `KOTOBA-1045`
- **Track 2 (`schedIpcSyscallAbi`, `kernelMemoryIsolation`, O1 C-Free Boundary & M3 All-17 Link)**: `KOTOBA-1048`, `KOTOBA-988`, `KOTOBA-987`
- **Physical Readiness Tracking**: `KOTOBA-296`, `KOTOBA-1036`
- **Scope**: `codex:KOTOBA-1045`
- **Execution Model**: Strictly additive freestanding `ELF64 ET_EXEC` (`EM_X86_64`) `KERNEL_M3_7735HS.ELF` linking **all 17 Amu-compiled pure-Kotoba `ELF64 ET_REL` objects (8 M2 hardware + L1–L4 core objects + 6 M3 L5–L9 AOSP objects + 3 O1 C-free kernel boundary objects = 133 exported C-ABI symbols, 0 duplicate globals)** with strict 4 KiB page-aligned `W^X` ELF segments (`PF_R|PF_X`, `PF_R`, `PF_R|PF_W`) and live hardware `CR0.WP=1` + `EFER.NXE=1` page tables, booted LIVE under **`gad` KVM (`-enable-kvm -machine q35,accel=kvm -cpu host`)** and **local macOS QEMU (`-machine q35,accel=tcg`)**, alongside **Dual-ISA (`x86_64-aiueos-kernel-v1` + `aarch64-aiueos-kernel-v1`) O1 `ET_REL` object & relocation verification**.
- **Automation Constraint**: Pure Node 26 TypeScript (`.mts`) verifier and `node --test` suite — **zero `.sh`, zero `.mjs`, zero new `.py`, zero heredocs**.
- **C-Free Boundary Accounting (`O1`, current tree, 2026-12-18)**: The image contains **no C**. The former `187`-line `m3_harness.c` is replaced by `15` Kotoba objects (`harness/*.kotoba`) compiled by the same Amu object route as the 17 kernel objects; all `145` checks, expected values, serial messages, stage verdicts and the exit decision are Kotoba. **It is not assembly-free**: `m3_entry.S` keeps the PVH entry, page tables, long-mode switch, IDT and the COM1 / `isa-debug-exit` port primitives (`277` lines, `217` code lines; was `202` / `159`), for the reasons in §0. `m3_kernel.ld` (`74` lines) and the generated alias script `m3_extern_aliases.ld` (`136` lines) are linker input, not code. Amu-compiled `.text` is **`451,552` bytes (`99.78%`)** vs **`1,012` bytes** in `m3_entry.o`. §1–§6 below are the 2026-12-16 record with the C harness and are kept as history.
- **VM Assumption**: Android OS VM (`awai-vm-android` / Awai OS Cuttlefish) only; Linux guest VM premises are retired (ADR-0011).

---

## 0. KOTOBA-1045: C Harness Replaced by Amu-Compiled Kotoba (2026-12-18)

| | Before (`1a2a5ee5`, kotoba#1430) | After |
|---|---|---|
| C on the O1 kernel path | `m3_harness.c`, `187` lines | **none** (`0` lines; gate below) |
| Harness | `m3_harness.c` (zig `cc` / gad `clang`) | `15` Kotoba objects, `harness/*.kotoba`, Amu `x86_64-aiueos-kernel-v1` object route |
| Assembly | `m3_entry.S` `202` lines (`159` code lines) | `m3_entry.S` `277` lines (`217` code lines, ceiling `220`) |
| Harness `.text` | `12,842` B (gad) / `12,475` B (zig) of C | `117,812` B of Kotoba (one copy of the print helpers per object, fuel accounting) |
| Serial output | 11 markers, `checks=145`, exit `85` | identical bytes, `checks=145`, exit `85` |

**Why assembly remains (measured on amu `1c083ca8e`, `amu-full-root.macho` sha256 `3fb74071a1efec134c2a56e108c68fa9af473e3b130de9f11fed59aaf69c2d1b`).** The object route emits 64-bit System V functions in an `ET_REL`. It has no `.code32`, no note section, no CR0/CR3 writes, no `lgdt`/`lidt`/`ljmp` (ADR 0390 bounds CR4/XCR0 only; ADR 0399 admits EFER writes of SCE/NXE only), so the PVH entry, the page tables and the long-mode switch stay in assembly. Output ports are a literal allowlist (ADR 0400: `0x20 0x21 0xa0 0xa1 0x80` for bytes, `0xcf8 0xcfc` for dwords) and port input is `0xcfc` only (ADR 0399); `kernel-out-u8 1016 …` (COM1) and `kernel-out-u32 244 …` (debug exit) are refused with `E7107`, and `kernel-in-u8` does not exist. So `m3_entry.S` exports four primitives the Kotoba harness calls as externs: `m3_com1_out(offset, value)` (COM1 register `0x3f8 + (offset & 7)`), `m3_com1_put(byte)` (the 1,000,000-poll LSR wait and THR write of the C `sput`), `m3_idt_init()` (32 gates and `lidt`) and `m3_qexit(code)`. The UART setup sequence, CR LF rendering, number printing, every check and the verdict are Kotoba. Admitting COM1 and `0xf4` in the Amu allowlist would be an owner decision under ADR 0400; it would remove `m3_com1_out`/`m3_com1_put`/`m3_qexit` (about 25 lines), not the entry.

**Object-route limits that shape the harness.** At most `16` declared externs per object (`E7102`, measured with 17), and extern names must match `[a-z_][a-z0-9_]*`. The harness therefore reaches the hyphenated exports through `m3_extern_aliases.ld` (`acpi_verify_rsdp = "acpi-verify-rsdp";`, `dex-result-void?` -> `dex_result_void_p`), and each stage is split into parts of at most 16 externs that chain (`m3_part_hw_c` calls `m3_part_hw_b`, which calls `m3_part_hw_a`). `o1-oac-stage-verdict` now receives the `217` code lines of `m3_entry.S` and the `220` ceiling, where it received `187` / `220` for the C file.

**Generator and gates.** `m3-harness-kotoba.mts` holds the 145 checks as data and writes the Kotoba sources; `node verify-m3-zygote-art-kernel-elf.mts --write-harness` regenerates and `--check-harness` fails on drift. `--dry-run` now fails when any `.c .h .cc .cpp .cxx .hpp .S .s .asm .inc` file other than `m3_entry.S` appears in `m3-zygote-art-kernel-link/` (recursively) or in the source directories of the 17 linked modules, when a linked module is not `.kotoba`, when the generated harness is stale, or when `m3_entry.S` exceeds `220` code lines (`node --test` covers each intruder kind).

**Runs (2026-12-18).**

| Host / Toolchain | Accel | ELF bytes | Amu `.text` (modules + harness) / entry `.text` | SHA-256 | Exit | Mutants |
|---|---|---:|---|---|---|---|
| `gad` (`clang` assembles `m3_entry.S` only, GNU `ld`) | KVM (`-enable-kvm -cpu host`) | `481,216` | `333,740 + 117,812 B` (`99.78%`) / `1,012 B` | `37675d93dec2584d64237bd94ff637e4c5514447c650bdf11bb653201eb570cd` | `85` PASS | `11 / 11` trapped |
| Local macOS (`zig cc` assembles `m3_entry.S` only, `ld.lld`) | TCG | `481,392` | `333,740 + 117,812 B` (`99.78%`) / `1,012 B` | `f1da5663daff693c669933a75ae6cdffeabdf8a8708275150486e4c4979f63c4` | `85` PASS | `11 / 11` trapped |

The gad run is QEMU/KVM on the bare-metal `gad` host, the runner this verifier has always used; it is not an Awai OS Cuttlefish guest. Each mutant prints the same `AIUEOS_M3_MISMATCH` lines and stage `FAIL` line as the C harness did (table in §5), and exits `87`.

```text
node lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts --verify-live --backend gad --run-all-mutants
node lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts --verify-live --backend local --run-all-mutants
```

### 0.1 KOTOBA-1045 lever 1: a C-free e1000e driver on the M3 boot path (2026-12-18)

`native/o1_e1000e_driver.kotoba` is an Intel 82574L (QEMU `e1000e`) network driver in Kotoba, compiled on the same Amu object route (fuel `1,073,741,824`) and linked into `KERNEL_M3_7735HS.ELF`. It contains no C and no assembly. It reaches the machine only through:

- PCI configuration through the allowlisted ports `0xcf8`/`0xcfc`, to find `8086:10d3`, enable memory decode and bus mastering, and read BAR0;
- the BAR window `(bar, 131072)` the harness passes in, narrowed with `kernel-subregion` to the register pages it uses;
- its own `.bss` arrays (8 TX and 8 RX legacy descriptors, one TX buffer, 8 RX buffers), handed to the device by address.

The device registers sit above the 2 MiB the entry identity-maps, so `m3_entry.S` now links an empty page directory at PDPT[3] (`[3 GiB, 4 GiB)`) and exports its address as `m3_mmio_pd()`. The decision to map a BAR there is Kotoba. `o1_mmio_map_bar` refuses a window that is not one 4 KiB page (`-1113`), a BAR below 3 GiB, i.e. kernel RAM, or a misaligned one (`-1110`), and a range that crosses its 2 MiB page (`-1111`). It writes one RW, NX, uncached 2 MiB entry and accepts a remap only when the slot already holds that same entry. The three 4 KiB map loops of the entry became one subroutine, so the entry went from `217` to `210` code lines (`276` lines) while gaining the page directory.

The driver stage (`harness/m3_harness_drv_a.kotoba`, generated, stage bit 9, so the verdict now requires mask `1023`) runs probe, the three refusals, map, remap, init (reset, MAC from RAL0/RAH0, RX and TX rings), one ARP request for `10.0.2.2` from `10.0.2.15`, and link-up. It prints `AIUEOS_M3_E1000E_DRIVER_OK mac=… peer=…` (`checks=154`). The NIC runs on QEMU's user network with `restrict=on`, so no frame leaves the host. The ARP reply comes from QEMU's built-in gateway. The negative control boots the same image with `-nic none`; without it q35 adds its own default e1000e. That boot must fail at `drv.probe got=-1101` and exit `87`.

| Host | Accel | ELF bytes | Kernel SHA-256 | Driver line | Exit | no-NIC control | Mutants |
|---|---|---:|---|---|---|---|---|
| `gad` | KVM (`-enable-kvm -cpu host`) | `514,632` | `4644b90eb7cf5690ad30d4b851fbd816a1143acc73cd508d55de2fd1182431d8` | `mac=92699537462354 peer=2207613867346` | `85` PASS | exit `87`, `drv.probe got=-1101` | `11 / 11` trapped |
| Local macOS | TCG | `514,872` | `ea7c280a9a6f271cd9e504b3def8a0150fa21d32b4dd4d387e0e69ba326991e8` | same | `85` PASS | exit `87`, `drv.probe got=-1101` | `11 / 11` trapped |

The two numbers are the MACs with the first octet in the low byte: `52:54:00:4b:4f:54` (given to the NIC) and `52:55:0a:00:02:02` (the user-network gateway). Kotoba `.text`: driver `22,781 B`, driver stage `7,656 B`; harness plus drivers `148,580 B`; entry `980 B` (`99.8%` Kotoba).

What this does not show: virtio (the kernel C path in `kernel/pci.c` still drives virtio); interrupts, since the driver polls; more than one frame in each direction; anything beyond ARP; and physical hardware. Physical hardware stays under `KOTOBA-296` and is not counted (§7).

```text
node lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts --verify-live --backend both --run-all-mutants --amu <amu-full-root.macho>
```

### 0.2 KOTOBA-1045 gap node `os-x86-kernel-codegen`: `:string` and `:f64` kernel code on the boot path (2026-12-19)

`native/o1_kernel_codegen.kotoba` uses what Amu added to the `x86_64-aiueos-kernel-v1` object route for this node:

- ADR 0421: `:string` literals passed through private functions and measured with `string-length`, `:f64` arithmetic, and an explicit `:f64` export (`o1_tsc_ns`);
- ADR 0424: a call to an `extern-*` typed `:f64`, with the arguments in `xmm0`/`xmm1` and the result in `xmm0`.

The kernel codegen stage (`harness/m3_harness_kcg_a.kotoba`, generated, stage bit 10, so the verdict now requires mask `2047`) calls the exports and prints `AIUEOS_M3_KERNEL_CODEGEN_OK` (`checks=163`). It runs 9 checks:

- three identity string lengths, one of them UTF-8 (`7735HS/日本` is 13 bytes);
- two refused selectors (`-1201`);
- two TSC conversions through the integer export `o1_tsc_ns_bits`;
- two TSC conversions that call the `:f64` export `o1_tsc_ns` from Kotoba through `(defn- extern-o1_tsc_ns [ticks :f64 khz :f64] :f64 0.0)`.

That last call has no assembly: `m3_entry.S` is unchanged at `210` code lines. The owner chose this over about six lines of assembly on item 1172 (2026-12-19), after the design scores tied at 122.

The compiler must be Amu `9d1d20f7` (root `ff9fab1b…`) or later. The previous root (`c8da87e3`) refuses the harness object with `E7102` (`x86 refused function extern-o1_tsc_ns … rt=10`).

| Host | Accel | ELF bytes | Kernel SHA-256 | Exit | no-NIC control | Mutants |
|---|---|---:|---|---|---|---|
| `gad` | KVM (`-enable-kvm -cpu host`) | `523,272` | `51c22b97586e961e58a63e10e1a6bdbe2138f4509fc2f2a8c62068f293dbb5b5` | `85` PASS, `checks=163` | exit `87` | `11 / 11` trapped |
| Local macOS | TCG | `523,416` | `0f9b9a357c48eb5e9a1463749437533c77475f66b448db732a94e23db2a93077` | `85` PASS, `checks=163` | exit `87` | `11 / 11` trapped |

Negative controls on `gad` KVM, each with the source restored afterwards:

- The identity literal changed to `AIUEOS-O1X` fails with `kcg.release got=10 want=9`.
- `o1_tsc_ns` with its operands swapped fails only `kcg.f64x.order got=4778496747869868617 want=4615063718147915776`, which is 2e9/7 ns instead of 3.5 ns. Both runs print `AIUEOS_M3_KERNEL_CODEGEN_FAIL` and exit `87`.

What this does not show: `:f32` externs, more than six integer arguments beside an `:f64` one, float externs on the aarch64 and `shared` routes (all still `E7102` in Amu), `:string` operations other than `string-length`, and physical hardware (`KOTOBA-296`, §7).

### 0.3 KOTOBA-1045 gap node `os-cfree-pmm-vmm`: live `.bss`-backed PMM/VMM/PTE/CoW engine (2026-12-29)

`native/o1_pmm_vmm_live.kotoba` (`41,658 B`, `39,889 B` `.text`, `8` exports, `4 x 4096 B = 16 KiB` static `.bss` via Amu ADR 0385/0387) adds a stateful pure-Kotoba memory-management engine on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `210` / `220` code lines):

- `bss-addr-0-4096`: 64 physical frames (`idx 0..63` -> PFNs `256..319`) plus `free_count`, `tlb_gen`, `cow_splits`, `guard_traps`, and `initialized` metadata qwords.
- `bss-addr-1-4096`: 32 VMA slots (`start_vpn`, `npages`, `prot`, `guard_below`, `sealed`, `sticky_written`, `owner_asid`).
- `bss-addr-2-4096`: 512 hardware-format x86_64 4 KiB PTEs (`P`, `RW`, `US`, `AVL_COW`, `AVL_GUARD`, `phys_addr`, `NX = bit 63`).
- `bss-addr-3-4096`: 64 physical frame backing pages (64 B = 8 qwords each) supporting real VA->PTE->PA reads/writes and 64-byte CoW cloning.

`m3_harness_chain_a.kotoba` (`3,107 B`, `2,158 B` `.text`) was refactored to aggregate `checks + 4096 * fails + 16777216 * stage_mask` instead of base-`2^24` shifting per chained stage, eliminating signed 64-bit overflow at 3+ chained stages. Stage `pml` (`harness/m3_harness_pml_a.kotoba`, `12,373 B`, `10,625 B` `.text`, bit 12, required mask `8191`, `24` sequential checks) brings the total to `checks=206` and prints `AIUEOS_M3_PMM_VMM_LIVE_OK exports=8`.

**Runs (2026-12-29, `gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `e7d3786b` `sha256=5595cb7128b18f2463544ba9551eb63519dfd0d8556416691af72ee93a62ee81`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `602,512 B` / `aiueos_m3_bss_end = 0x1a3b00` (`<= 0x200000`, `378 KiB` headroom) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `6efc4f565c351353d02936b25081dc63a29baa3fe6e3f9b2dca695a2c6dcb49e` |
| Amu `.text` / entry `.text` | `333,740 + 235,539 B` (`99.83%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=206` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`; note `o1_pmm_vmm_live.kotoba` itself is x86_64-only today because Amu `e7d3786b` reports `E2101` for `kernel-fence-full` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad` KVM | `14 / 14` (all 12 prior mutants + 2 new `pml` mutants below; `elf-wx-rwx` rejected pre-boot with `W^X VIOLATION: PT_LOAD[0] flags=0x7`) |

New `pml` mutant SHA-256 evidence (`gad` KVM):
- `pml-sticky-w2x`: `16104bd0c8b5f6ebdba808120d06d42e7d389e3977c48ec4cd343997503286f2` — `AIUEOS_M3_MISMATCH pml.sticky_wx got=0 want=-809`, `AIUEOS_M3_PMM_VMM_LIVE_FAIL`, exit `87`.
- `pml-cow-no-split`: `39ca738e4684cbb7804710c2e4cddb00aac99638288b74867a38e5440f6b5dd6` — `AIUEOS_M3_MISMATCH pml.cow_flt got=260 want=263`, `pml.cow_iso got=999999 want=424242`, `pml.um_ok got=6 want=7`, `AIUEOS_M3_PMM_VMM_LIVE_FAIL`, exit `87`.

Note on prior 12 mutants (all re-run and trapped on `602,512 B` image in `w6-m3-k3VlR0`): `zygote-uid-priv` (`35b4e4b3…`), `dex-unknown-op` (`e85b4142…`), `dex-fuel-exhaust` (`1cdba58a…`), `apk-v1-only` (`6cbd15dc…`), `treble-vintf-domain` (`44523324…`), `elf-wx-rwx` (`6e12a3d1…`, pre-boot W^X reject), `gpt-crc32` (`1c7f0216…`), `amdgpu-bar-wx` (`a32189bb…`), `o1-pte-wx` (`f9969fed…`), `o1-irq-spurious` (`ec2ad81b…`), `o1-binder-wildcard` (`6661abc8…`), `pmw-overlap-accept` (`7078d356…`).

Note on Amu pin (`KOTOBA-1088`): `scripts/native-ci-inputs.json` stays pinned at `ce982703` (not bumped in this PR). Newer Amu preview.4+ (`14b125ad`, `bf3a44ef`) injects `(defn- __nm-even [x :i64 w :any] :bool ...)` in `seed/21-check.kotoba:8925`, which `x86_64-aiueos-kernel-v1` rejects with `E7102 detail 35` when compiling `aosp_avb2_ab.kotoba`. Local macOS TCG still hits the pre-existing environmental `vec=14` before `drv`/`pml` (same as `#1451`); `gad` KVM is the counted evidence. Physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`).

### 0.4 KOTOBA-1045 gap node `os-smp-sched-syscall`: live `.bss`-backed SMP scheduler, `#1466` lock-holder guard, dual-ISA syscall, monotonic FD, futex & epoll engine (2026-12-29)

`native/o1_smp_sched_live.kotoba` (`61,271 B`, `59,367 B` `.text`, `8` exports, `3 x 4096 B = 12 KiB` static `.bss` via Amu ADR 0385/0387) adds a stateful pure-Kotoba preemptive SMP scheduler and Linux/GKI syscall engine on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `210` / `220` code lines):

- `bss-addr-0-4096`: 16 task slots (`tid`, `state`, `base_prio`, `eff_prio`, `cpu_id`, `aff_mask`, `pinned`, `grant_mask`, `quantum_rem`, `wait_addr`, monotonic 20-bit `seccomp_mask`), 4 per-CPU blocks (`current_slot`, `timer_masked`, `lock_held`, `ipi_pending_mask`), and atomic SMP state/counters (`rq_spinlock`, `online_mask`, `preempt_count`, `lock_defer_count`, `syscall_count`, `ipi_delivered_count`, `initialized`, `default_quantum`, `next_fd_gen`) exercised via `kernel-atomic-cas64`, `kernel-atomic-store-rel`, `kernel-atomic-fetch-add64`, and `kernel-atomic-load-acq`.
- `bss-addr-1-4096`: 32 FD slots (`1..31`, slot `0` reserved) with strictly monotonic generations preventing ABA stale-FD reuse (`-9` `-EBADF`).
- `bss-addr-2-4096`: 16 futex word cells (`FUTEX_WAIT` `-11` lost-wakeup guard + block, `FUTEX_WAKE`) and 16 epoll interest/ready entries (`ADD` / `-17` duplicate / `DEL` / `SIGNAL` / `WAIT`).
- Enforces the `kotoba#1466` invariant: while the APIC LVT timer is masked and the current task holds a lock, `o1_sxs_tick` keeps the lock holder running and increments `lock_defer_count` instead of stranding it.

Stage `sxs` (`harness/m3_harness_sxs_a.kotoba`, `17,800 B`, `15,653 B` `.text`, bit 13, required mask `16383`, `41` sequential checks) brings the total to `checks=247` and prints `AIUEOS_M3_SMP_SYSCALL_OK exports=8`. In `verify-m3-zygote-art-kernel-elf.mts`, `buildAndBootGad` now bundles all 46 build inputs into one compressed `inputs.tgz` upload (with `COPYFILE_DISABLE=1`) instead of 46 serial SFTP round-trips, avoiding 60 s `scp` timeouts over the Tailscale relay (`gad`).

`sonzai-aiueos-driver` mutant drift from `#1451` and `#1485` is also resolved: `lib/kotoba.aiueos/os/aiueos/sonzai-oac/aiueos_kernel_contract.kotoba` now declares all `16` negative mutants (`pmw-overlap-accept`, `pml-sticky-w2x`, `pml-cow-no-split`, `sxs-preempt-lock-holder`, `sxs-fd-aba-reuse` added), all 4 generated outputs were refreshed (`ontologyCid`: `bafyreibuclenytn3goofrqhdalvdbijttkytpc5hhxry3ceyllawjwibku`, `moduleCount=17`, `totalExports=133`, `mutantCount=16`, `drifted=[]`), and `tools/sonzai-aiueos-driver.test.mts` asserts `mutantCount === 16`.

**Runs (2026-12-29, `gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `e7d3786b` `sha256=5595cb7128b18f2463544ba9551eb63519dfd0d8556416691af72ee93a62ee81`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `676,864 B` / `aiueos_m3_bss_end = 0x1b8b00` (`<= 0x200000`, `285.25 KiB` headroom) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `8f88ed50848c63c3988549627b4cf50a39e102c0271b3975848773d4e943f868` |
| Amu `.text` / entry `.text` | `333,740 + 310,890 B` (`99.85%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=247` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`, regenerated `generated_contract.kotoba` compiles on both ISAs; `o1_smp_sched_live.kotoba` itself is x86_64-only on Amu `e7d3786b`, which reports `E7102 unsupported object profile or code limit; detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad` KVM | `16 / 16` (`9m27s` sweep; `elf-wx-rwx` rejected pre-boot with `W^X VIOLATION`) |

All `16 / 16` mutant SHA-256 digests (`gad` KVM):
- `zygote-uid-priv`: `d1a2aec4dbbcb40a6c6b20f32ae7b8554bc7667c877ad74175f93377553cf0c9` (`exit=87`, `zyg.uid_deny got=0 want=-1205`)
- `dex-unknown-op`: `53567df989e8953bfa3a062be415824dd7115abc7ab8b1456731548eb4cb0059` (`exit=87`, `dex.bad_op got=0 want=-2109`)
- `dex-fuel-exhaust`: `81f94a0f8ef756d8009ef79996d43ada7dc0a3e87cbb28a56f48d56ac190af39` (`exit=87`, `dex.fuel_out got=0 want=-2104`)
- `apk-v1-only`: `95704c588d549d7e26cbb8e1b08a23402025665e5e8e3131f7f4a01c9c821b7a` (`exit=87`, `apk.v1_deny got=2 want=-3010`)
- `treble-vintf-domain`: `3466b6751cb0eadb98b9dcb246017a0c9124c43bc601d6ebbd5f70209ace9106` (`exit=87`, `vn.dom_deny got=1024 want=-502`)
- `elf-wx-rwx`: `dd952018a5d1c91ae11b2683aedf4c84a235b1662828bc6e7ed9bf5885d929db` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `ab63bfacb4e4385c43da01a3ab88a8be0b98d80b30004c3ad1b9271f25ed63a9` (`exit=87`, `gpt.crc_deny got=14 want=-324`)
- `amdgpu-bar-wx`: `b084d2831f96bf440d9bedd9309027defb1d50e549d5b949c11e5fc606ddad1c` (`exit=87`, `amd.bar_wx got=0 want=-520`)
- `o1-pte-wx`: `394654e1b77ef58a6ee9232a91a88d4465928e7fc4af76f28264a1d0527cd6c3` (`exit=87`, `o1.pwx_deny got=0 want=-603`)
- `o1-irq-spurious`: `e02eae7cd7a77ea62d1e869a7535c076ea986ca9ba18700d75ffc0778f09b42e` (`exit=87`, `o1.irq_spur got=0 want=-701`)
- `o1-binder-wildcard`: `619733c7648ff0c3eb1c7a3dc3606780407b2c6fbe091c6e6ed9ecd64658b8a1` (`exit=87`, `o1.bnd_wc got=1 want=-220`)
- `pmw-overlap-accept`: `8d7a792292212030eea8f8e16e314149209aea93592cd84e88c26e7a2613d911` (`exit=87`, `pmw.map_overlap got=68719476753 want=-705`)
- `pml-sticky-w2x`: `ae6295f5465e57ba5a939009abaeef4833b612b0d296118d750484d1e4dae00e` (`exit=87`, `pml.sticky_wx got=0 want=-809`)
- `pml-cow-no-split`: `1602a696ef6e5c23e8f3d3d416bfc6572806befb31e012f04f81062ddc8d6f3e` (`exit=87`, `pml.cow_flt got=260 want=263`, `pml.cow_iso got=999999 want=424242`, `pml.um_ok got=6 want=7`)
- `sxs-preempt-lock-holder`: `02f0f15e52229b1b2c1000d685bdde7d7a7b02569f5094680c0dbb4f01253843` (`exit=87`, `sxs.lock_hold got=20 want=10`, `sxs.q_def got=0 want=1`, `AIUEOS_M3_SMP_SYSCALL_FAIL`)
- `sxs-fd-aba-reuse`: `7d6a56408af28d6a90276e52b95241d02f627f42fee0862f31156511f291f8e5` (`exit=87`, `sxs.fd_aba got=777 want=-9`, `AIUEOS_M3_SMP_SYSCALL_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `ce982703` (`KOTOBA-1088` unchanged). Local macOS TCG hits the pre-existing environmental `AIUEOS_M3_EXCEPTION vec=14` after `o1` before `drv`/`pml`/`sxs` (same as `#1451` and `#1485`); `gad` KVM is the counted evidence. Physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`).

### 0.5 KOTOBA-1045 gap node `os-binder-ashmem`: live `.bss`-backed Binder IPC queue, handle translation, Grant-gated dispatch & Ashmem/DMA-Buf engine (2026-12-29)

`native/o1_binder_ashmem_live.kotoba` (`65,978 B`, `64,130 B` `.text`, `8` exports, `3 x 4096 B = 12 KiB` static `.bss` via Amu ADR 0385/0387) adds a stateful pure-Kotoba in-kernel Binder IPC and Ashmem/DMA-Buf engine on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `210` / `220` code lines):

- `bss-addr-0-4096`: 16 Binder processes (with UID<->domain anti-spoofing, grant mask, revocation, alive bit, and tx/death stats), 16 service nodes (`PUBLIC`, `SYSTEM_ONLY`, `TEE_KEYMINT`), 32 per-process handle translations (with monotonic handles, refcounts, and death links), and atomic SMP state/counters (`bnd_spinlock`, `initialized`, `next_tx_id`, `next_handle_seq`, `tx_enqueued_count`, `tx_completed_count`, `grant_denials`, `next_ashmem_gen`).
- `bss-addr-1-4096`: 32 live Binder transaction queue slots supporting `SEND_TX` (with Grant/revocation gating, domain isolation, and ACL-transferred `attach_rid`), `RECV_TX`, `REPLY_TX`, and `WAIT_REPLY`.
- `bss-addr-2-4096`: 16 Ashmem/DMA-Buf region descriptors (4 KiB alignment, W^X `-212`, pin/unpin/refcount, monotonic seals `SHRINK`/`GROW`/`WRITE`/`SEAL`, resize, purge refusal on pinned `-216`, purged refusal `-215`, ACL `-213`) plus `16 x 64 B` backing shared-memory buffers.

Stage `bnd` (`harness/m3_harness_bnd_a.kotoba`, `17,375 B`, `15,236 B` `.text`, bit 14, required mask `32767`, `40` sequential checks) brings the total to `checks=287` and prints `AIUEOS_M3_BINDER_ASHMEM_OK exports=8`. `sonzai-aiueos-driver` is synced to all `18` mutants (`bnd-grant-bypass`, `bnd-ashmem-purge-pinned` added; `ontologyCid`: `bafyreihm4wdtadnjb35qsiwsmeybvk6qcc4f5pj2pvtivrj2eatvjllfly`, `moduleCount=17`, `totalExports=133`, `mutantCount=18`, `drifted=[]`).

**Runs (2026-12-29, `gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `e7d3786b` `sha256=5595cb7128b18f2463544ba9551eb63519dfd0d8556416691af72ee93a62ee81`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `759,432 B` / `aiueos_m3_bss_end = 0x1cfb00` (`<= 0x200000`, `193.25 KiB` headroom) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `3d48fb13e0a67c4fd9b4d82863cb06cd20dcd3c256c48c7e2fe57a46f51b99da` |
| Amu `.text` / entry `.text` | `333,740 + 390,587 B` (`99.86%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=287` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`, regenerated `generated_contract.kotoba` compiles on both ISAs; `o1_binder_ashmem_live.kotoba` itself is x86_64-only on Amu `e7d3786b`, which reports `E7102 unsupported object profile or code limit; detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad` KVM | `18 / 18` (`10m49s` sweep; `elf-wx-rwx` rejected pre-boot with `W^X VIOLATION`) |

All `18 / 18` mutant SHA-256 digests (`gad` KVM):
- `zygote-uid-priv`: `dafc63f30e6ee7bbebfa8d6a14b2f74bef7123127396dcbed015388632a75cb7` (`exit=87`, `zyg.uid_deny got=0 want=-1205`)
- `dex-unknown-op`: `509cf12674d8e385bbd0c1a125817ea72fde85f1b6198b3628d1eeea6551ab33` (`exit=87`, `dex.bad_op got=0 want=-2109`)
- `dex-fuel-exhaust`: `e91650662d07b5c5a007fbfb9755f9fdae1d7550d38db1fe41c5726d190ccbf` (`exit=87`, `dex.fuel_out got=0 want=-2104`)
- `apk-v1-only`: `17931d30c5b73a1033fbd9c7b929e982f2157f62e5a25e033f098522bc82639a` (`exit=87`, `apk.v1_deny got=2 want=-3010`)
- `treble-vintf-domain`: `9828f9c3db00fb20b474d5ec8c925684dac4d14dfa4a50f32c36c27dd46b7c32` (`exit=87`, `vn.dom_deny got=1024 want=-502`)
- `elf-wx-rwx`: `d85423d09e88fa4542b06db7506db603e25eb4134de84aae7d776475a3a42111` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `7c701e794020df831121fab62e8c668b825a0003fec5874409770f2aa364178f` (`exit=87`, `gpt.crc_deny got=14 want=-324`)
- `amdgpu-bar-wx`: `8b980c1998a28d7ad7602398caa0abed28d1b708f3e660853844d02eae4383c8` (`exit=87`, `amd.bar_wx got=0 want=-520`)
- `o1-pte-wx`: `f4653e054df09cbcccfefc518f14e7eca0f1dc9ed8b9247aaa8f0f58bbd00bdc` (`exit=87`, `o1.pwx_deny got=0 want=-603`)
- `o1-irq-spurious`: `78cdd93fc277dd832fd36176f00959a0a5bea538d0fbf7ed389e3c4c87e0f683` (`exit=87`, `o1.irq_spur got=0 want=-701`)
- `o1-binder-wildcard`: `d1b2b25b33f6a961253f3d7a0f9c14437c83399329bb3057da047125e8e5edda` (`exit=87`, `o1.bnd_wc got=1 want=-220`)
- `pmw-overlap-accept`: `f1680545184c87f9caf0205897b2f32f3660cea593b0b04505ca2b3908ee9603` (`exit=87`, `pmw.map_overlap got=68719476753 want=-705`)
- `pml-sticky-w2x`: `f553d7491536cedc25b19de612c3a9ffa6c41b06e0f181e2ffb6007586c09b64` (`exit=87`, `pml.sticky_wx got=0 want=-809`)
- `pml-cow-no-split`: `05cd41c884ca71d986d7cfad6460c7135a0e0789f484cf5bcb990decde60acb2` (`exit=87`, `pml.cow_flt got=260 want=263`, `pml.cow_iso got=999999 want=424242`, `pml.um_ok got=6 want=7`)
- `sxs-preempt-lock-holder`: `2b36ba7b2362719934583ba334310b2487ec2187bacd0b0ad5e3668dbceff6cd` (`exit=87`, `sxs.lock_hold got=20 want=10`, `sxs.q_def got=0 want=1`)
- `sxs-fd-aba-reuse`: `ed79ae66334625ca11262303fdc237084dc4f4f6fd44ea5ad4e18b214a3944be` (`exit=87`, `sxs.fd_aba got=777 want=-9`)
- `bnd-grant-bypass`: `2f3bc900a25dad8096c5ae3d263dcdcd4c5ebfd805c1c2d299c29f850f4d9f20` (`exit=87`, `bnd.grant_dn got=1 want=-222`, `bnd.q_den got=0 want=1`, `AIUEOS_M3_BINDER_ASHMEM_FAIL`)
- `bnd-ashmem-purge-pinned`: `528775512cf8a3656aac0ed03179a97ea0a6f60baf8526cd4f320f76104d4754` (`exit=87`, `bnd.ash_prgp got=3 want=-216`, `bnd.ash_seal got=-215 want=13`, `AIUEOS_M3_BINDER_ASHMEM_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `ce982703` (`KOTOBA-1088` unchanged). Local macOS TCG retains the pre-existing environmental `AIUEOS_M3_EXCEPTION vec=14` after `o1` before `drv`/`pml`/`sxs`/`bnd`; `gad` KVM is the counted evidence. Physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`).

### 0.6 KOTOBA-1045 gap node `os-selinux-keymint`: live `.bss`-backed SELinux grant bridge & software Keystore2/KeyMint engine (2026-12-29)

`native/o1_selinux_keymint_live.kotoba` (`45,827 B`, `44,023 B` `.text`, `8` exports, `2 x 4096 B = 8 KiB` static `.bss` via Amu ADR 0385/0387) adds a stateful pure-Kotoba SELinux <-> `kotoba.grant` 5-way policy engine and software Keystore2/KeyMint state machine on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `210` / `220` code lines):

- `bss-addr-0-4096`: 32 allow rules, 16 `neverallow` rules, 16 domain transition rules with grant attenuation ceilings, 16 subject grant contexts, and atomic SMP state/counters (`skm_spinlock`, `enforcing`, `initialized`, `se_denials`, `km_ops`, `km_denials`, `now_tick`, `next_key_gen`, `profile`). Enforcing-only (`-224` on permissive), prod wildcard refusal (`-220`), `export_raw` refusal (`-221`), `neverallow` refusal (`-225`), revoked grant refusal (`-222`), and widening refusal (`-226`).
- `bss-addr-1-4096`: 32 software Keystore2/KeyMint key slots (domain-bound custody `-232`, PQ-floor algorithms `2=ED25519`/`3=ML_DSA_65`/`4=HYBRID_X25519_MLKEM768` `-233`, purpose/quota `-234`/`-236`, expiry `-235`, revocation/destroy zeroing `km_secret_opaque` `-238`, deterministic tamper-detection seal checked before state/expiry `-237`, and unconditional ADR-0093 raw key export refusal `-230`). Hardware TEE on 7735HS stays owner/P5 gated.

Stage `skm` (`harness/m3_harness_skm_a.kotoba`, `18,185 B`, `15,994 B` `.text`, bit 15, required mask `65535`, `42` sequential checks) brings the total to `checks=329` and prints `AIUEOS_M3_SELINUX_KEYMINT_OK exports=8`. `sonzai-aiueos-driver` is synced to all `20` mutants (`skm-neverallow-bypass`, `skm-keymint-export-raw` added; `ontologyCid`: `bafyreif7je5ai6ag7oxm7movizeouzsxizp7nm3ksz5f6jd44exqjvne7u`, `moduleCount=17`, `totalExports=133`, `mutantCount=20`, `drifted=[]`).

**Runs (2026-12-29, `gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `e7d3786b` `sha256=5595cb7128b18f2463544ba9551eb63519dfd0d8556416691af72ee93a62ee81`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `817,432 B` / `aiueos_m3_bss_end = 0x1dfb00` (`<= 0x200000`, `129.25 KiB` headroom) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `c4221f33e76bb8c2b003a564f3636687d3afc73bcbf930385ec89c44e82dba55` |
| Amu `.text` / entry `.text` | `333,740 + 450,935 B` (`99.88%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=329` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`, regenerated `generated_contract.kotoba` compiles on both ISAs; `o1_selinux_keymint_live.kotoba` itself is x86_64-only on Amu `e7d3786b`, which reports `E7102 unsupported object profile or code limit; detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad` KVM | `20 / 20` (`33m35s` sweep; `elf-wx-rwx` rejected pre-boot with `W^X VIOLATION`) |

All `20 / 20` mutant SHA-256 digests (`gad` KVM):
- `zygote-uid-priv`: `5422ba1593395e11c644797f30c4047ddaa9982ae77ef656fb1a7c9798652a89` (`exit=87`)
- `dex-unknown-op`: `5eff2b2ca1f7b1a8e74f52bf3b0177c7b21bf6e70f1f66a9ece78985002ad638` (`exit=87`)
- `dex-fuel-exhaust`: `5c41ee3c9919c3929a143af8ade583baa92d26868e5642b6312ba4d27bcbeff1` (`exit=87`)
- `apk-v1-only`: `21561306ef8de3c79346586f5c2211247ab194c1752c2147626674f31756fb3c` (`exit=87`)
- `treble-vintf-domain`: `79718c8892b9d60b8ca4c12609f291268be685be9eff8b5d440decfa8bf4bb5c` (`exit=87`)
- `elf-wx-rwx`: `4bb1a213f4f138300ce94eddf5d485339acb2d95c92f5ffe3a7f8e0486ef2d75` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `19755c427fa780d705d67d8dfca2cd98e750e5ff313ef1cbb9238b08c9e0b060` (`exit=87`)
- `amdgpu-bar-wx`: `3c6d02c6b0d387b08f091ba1e496cda86ff6ee9c42c75993910b51d3c2e1d3e4` (`exit=87`)
- `o1-pte-wx`: `8ccfdb5ae9a6ee8159c6cdda463d0494a0329dd4903dd645da3c94e6ba904d49` (`exit=87`)
- `o1-irq-spurious`: `0a829cd5e937d8b23877af506efc1cb7353dca54bb6c1ce2d4a5973ae1256bb8` (`exit=87`)
- `o1-binder-wildcard`: `14e184d8848ec829a0fc89833eada2a4e3df73d24715b71ad2ca08fe12faa0a2` (`exit=87`)
- `pmw-overlap-accept`: `426cb0506576ac120b3c140c8d70d12d7ffa7827bfb8a9cf29034bb86c1fc03c` (`exit=87`)
- `pml-sticky-w2x`: `fb2f762a74b90f57b16ad4d4d9907399492d7cb53ca31001a94ab9f7c1469e84` (`exit=87`)
- `pml-cow-no-split`: `a43e45e7e55ef3a3f3c7737f4f369cda0f44b6ad87d934d7ab60a556726a2fe6` (`exit=87`)
- `sxs-preempt-lock-holder`: `745f316bc09496491907ffc90dd2f4a48cfbe8eb9e0c1d5fb99bd0722bb449ad` (`exit=87`)
- `sxs-fd-aba-reuse`: `abd70223ad84dfc1f7a48629a1d45a861959f5d5fd4d180f77f4a107d756a462` (`exit=87`)
- `bnd-grant-bypass`: `723f3e4dacdc441ecdece3717b9177322f471a9ff2462ae52f3509b3fb1837e1` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `8a0275887b63572e8fb434164dcc377fb4e4970c2e1a4bedcff29959461f511f` (`exit=87`)
- `skm-neverallow-bypass`: `d6291c4afad3eb8dd759f40c78be9c0c9fb56b8c44b52589821401cb2e4baccc` (`exit=87`, `skm.se_never got=1 want=-225`, `AIUEOS_M3_SELINUX_KEYMINT_FAIL`)
- `skm-keymint-export-raw`: `0079f6b6c0744f9a46e9e667075af732ba5a1c3ccf82e238b67e80e9f9a4954c` (`exit=87`, `skm.km_exp got=-234 want=-230`, `skm.km_eflg got=67302 want=-230`, `skm.km_use2 got=-236 want=67345`, `AIUEOS_M3_SELINUX_KEYMINT_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `ce982703` (`KOTOBA-1088` unchanged). Local macOS TCG retains the pre-existing environmental `AIUEOS_M3_EXCEPTION vec=14` after `o1` before `drv`/`pml`/`sxs`/`bnd`/`skm`; `gad` KVM is the counted evidence. Physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`).

### 0.7 KOTOBA-1045 gap node `os-vfs-proc-sys-dev`: live `.bss`-backed VFS mount/inode/FD + `/proc` `/sys` `/dev` engine (2026-12-29)

`native/o1_vfs_proc_sys_dev_live.kotoba` (`46,291 B`, `44,482 B` `.text`, `8` exports, `2 x 4096 B = 8 KiB` static `.bss` via Amu ADR 0385/0387) adds a stateful pure-Kotoba VFS layer on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `210` / `220` code lines):

- `bss-addr-0-4096`: 8 mount slots (`1..7`, seeded `/` RO, `/proc` RO/nosuid/noexec, `/sys` RO/nosuid/noexec, `/dev` RW/nosuid/noexec, `/tmp` RW/nosuid/noexec), 32 inode descriptors (`1..31`, seeded `1..20` covering `/proc/{self/status,meminfo,mounts,uptime}`, `/sys/{class/net_state,devices/cpu_online}`, `/dev/{null,zero,urandom,kmem}`, `/tmp/{app_file,escape_link}`, `/ro_file` with `R|W|IMMUTABLE_RO`), inode extra words (`owner_uid`, symlink escape flag), and atomic SMP state/counters (`vfs_spinlock`, `initialized`, `open_fd_count`, `denial_count`, `op_count`, `max_fds`, `next_fd_gen`, `uptime_ticks`, `urandom_seq`).
- `bss-addr-1-4096`: 16 monotonic-generation FD slots (`1..16`, `handle = slot + gen * 64`) and 16 regular-file backing blocks (`64 B` = 8 qwords each). Enforces `-EPERM` (`-1`), `-ENOENT` (`-2`), `-EBADF` (`-9`), `-EACCES` (`-13`), `-EBUSY` (`-16`), `-EEXIST` (`-17`), `-EXDEV` (`-18` on jail-root `..`, `NO_DOTDOT`, and escape symlinks), `-EISDIR` (`-21`), `-EINVAL` (`-22`), `-EMFILE` (`-24`), `-EROFS` (`-30` on RO mounts and immutable inodes), and `-ELOOP` (`-40` on `O_NOFOLLOW`).

Stage `vfs` (`harness/m3_harness_vfs_a.kotoba`, `19,075 B`, `16,759 B` `.text`, bit 16, required mask `131071`, `48` sequential checks) brings the total to `checks=377` and prints `AIUEOS_M3_VFS_PROC_SYS_DEV_OK exports=8`. In `verify-m3-zygote-art-kernel-elf.mts`, `buildAndBootGad` now also batches build outputs (`m3_entry.o`, `KERNEL_M3_7735HS.ELF`, `readelf_l.txt`, `readelf_s.txt`) into one compressed `outputs.tgz` download with `ConnectTimeout=30` and 3-attempt transient SSH/SCP retry so 22-mutant sweeps survive Tailscale relay latency. `sonzai-aiueos-driver` is synced to all `22` mutants (`vfs-ro-write-bypass`, `vfs-path-escape-bypass` added; `ontologyCid`: `bafyreiaahab3fvqqymybge6v674lt4lggifedtwu6up3ilyg7oskrw6bj4`, `moduleCount=17`, `totalExports=133`, `mutantCount=22`, `drifted=[]`).

**Runs (2026-12-29, `gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `e7d3786b` `sha256=5595cb7128b18f2463544ba9551eb63519dfd0d8556416691af72ee93a62ee81`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `879,504 B` / `aiueos_m3_bss_end = 0x1f1000` (`0x1d1000 + 0x01fb00`, 4 KiB-aligned, `60.00 KiB` headroom below `0x200000`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `64ab759c3312d6e755a15b68b8951bc04c53e38f17f1f14aeb3a5bfbf4a14e93` |
| Amu `.text` / entry `.text` | `333,740 + 512,507 B` (`99.88%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=377` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`, regenerated `generated_contract.kotoba` compiles on both ISAs; `o1_vfs_proc_sys_dev_live.kotoba` itself is x86_64-only on Amu `e7d3786b`, which reports `E7102 unsupported object profile or code limit; detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad` KVM | `22 / 22` (`42m45s` sweep; `elf-wx-rwx` rejected pre-boot with `W^X VIOLATION`) |

All `22 / 22` mutant SHA-256 digests (`gad` KVM):
- `zygote-uid-priv`: `6e774d41a0ccd5e151a682e3d6bc015ddddee702c2a3c45390e1e22b5ef26dae` (`exit=87`)
- `dex-unknown-op`: `8b538f9b3f7401e59c1f93e2c4d1ac572049c0f595f76813bcc57ef1e4fe0d73` (`exit=87`)
- `dex-fuel-exhaust`: `4916f2e103c1f614579949ec1075650861522c6539146e92e93067730a77c7f2` (`exit=87`)
- `apk-v1-only`: `e18ddbb4610723221b6486dfed0d0a98d1f822af5d5f917735b7c2479e228e63` (`exit=87`)
- `treble-vintf-domain`: `e1df87150e48f2270b1c4439e18dd9dd5f6e1d90c206534ff89ea7ae304455c9` (`exit=87`)
- `elf-wx-rwx`: `3b039b8672d07c9e1e339d4e9045d4a90c9a3337ee4a7f71116b0ebc0320ca93` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `8cbdf4df2f52d01f4ef006b1d36ddf6edd0a054dffae1b609a864bad705bd097` (`exit=87`)
- `amdgpu-bar-wx`: `83678c6c38f9eabdc161e8754faee13ef0288cefdf108285036952be0f154368` (`exit=87`)
- `o1-pte-wx`: `6c0fa3eeb60147afc5e258bd4c145b6f1888ad767bc41d2c9e8264536efc9e94` (`exit=87`)
- `o1-irq-spurious`: `abc6f855e985d009870898a9358ce9883ad56d83f68ea667e4589aed405110a8` (`exit=87`)
- `o1-binder-wildcard`: `c9731041f1a76808d932659f42b8666c443f8cda4bc80b5ece150746aba6b600` (`exit=87`)
- `pmw-overlap-accept`: `aee26877b37a659590400447734738539197d0d845a44d8bd1c34f175cad6401` (`exit=87`)
- `pml-sticky-w2x`: `07f6c2ce435feddd5ea19e67645d51c5d541fc8cdc1d4b090ad7195b55722d46` (`exit=87`)
- `pml-cow-no-split`: `52a3abf5dc3c21e200c5847b71629b4adeb3193e1dda9ff9fcd4cb67c3bc34cf` (`exit=87`)
- `sxs-preempt-lock-holder`: `fe7a383db37c8cdad7a325a1a64f6efed03e8060d29381505790dbe7ea10dd29` (`exit=87`)
- `sxs-fd-aba-reuse`: `66313e4073cf1f6944fcb934976d75632ee64299455ca507fb3bd15a2b9371ca` (`exit=87`)
- `bnd-grant-bypass`: `d1dafbf912b72f8377338673bf6cfdb67757d4eb36fa0d4c64a08873c587c135` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `b6e0e8630618367a07586025db93a997f1392a1df83d24435b8394c874c3a8e3` (`exit=87`)
- `skm-neverallow-bypass`: `916df9fd9382b6b6b3c296570eae5998540b7eaf048200fecde5d22cfd04fa87` (`exit=87`)
- `skm-keymint-export-raw`: `1b74ab6ee6937dfaf0f8200f1c5c37184201a58c91e6217c79b226de35ef9bb1` (`exit=87`)
- `vfs-ro-write-bypass`: `25514ab7eee23d38d958a3447c3569172166d5769dd85b9f8490d0c67e110ccb` (`exit=87`, `vfs.ro_wr got=65 want=-30`, `vfs.sys_wr got=-13 want=-30`, `AIUEOS_M3_VFS_PROC_SYS_DEV_FAIL`)
- `vfs-path-escape-bypass`: `2e50c8d2dd6cf3d31eb9547cba4f78ae1acf154662889e59b97dcf760bd57dec` (`exit=87`, `vfs.esc_root got=1 want=-18`, `vfs.esc_flag got=7 want=-18`, `AIUEOS_M3_VFS_PROC_SYS_DEV_FAIL`)

Boundary note: Amu pin bumped to `7f96480cd14804c1313c2f0710367f8f8f242323` (`amu#2057`, `KOTOBA-1088` 4/4 Done — unblocking `network_bootstrap.kotoba`, `session/live.kotoba`, and `qwen35-{detokenize,vocab-index-build,tokenize}.kotoba` with 4 TOCTOU `let`-bindings; supersedes `7f0cc5bf` / `amu#2056`; see [uefi-pe32-pure-kotoba-boot.md](./uefi-pe32-pure-kotoba-boot.md)). Local macOS TCG retains the pre-existing environmental `AIUEOS_M3_EXCEPTION vec=14` after `o1` before `drv`/`pml`/`sxs`/`bnd`/`skm`/`vfs`; `gad` KVM is the counted evidence. Physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`).

### 0.8 KOTOBA-1045 gap node `os-avb2-ab-kvm`: live `.bss`-backed AVB 2.0 verified boot & A/B slot rollback engine (2026-12-30)

`native/o1_avb2_ab_live.kotoba` (`61,254 B` `.o`, `59,777 B` `.text`, `6` exports: `o1_avb_map_disk`, `o1_avb_parse_disk`, `o1_avb_verify_slot`, `o1_avb_boot_select`, `o1_avb_mark_slot`, `o1_avb_query`; `1 x 4096 B = 4 KiB` static `.bss`) adds a live pure-Kotoba AVB 2.0 verified-boot and A/B slot rollback engine on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `210` / `220` code lines, `m3_kernel.ld` unchanged):

- Maps `PD_MMIO[4]` (virtual `0xC0800000`) to physical `0x01000000` via existing `m3_mmio_pd()` with strict **RO + NX + 2 MiB PS** (`phys | 0x81 | (1<<63)`), refusing kernel RAM `< 4 MiB`, misalignment, bad `pd-len`, bad size, or slot clash (`-1410..-1413`).
- Parses `AIUEAB01` header/partitions + `misc` AOSP `bootloader_control` with real IEEE CRC-32 (`-1420..-1423`), verifies `vbmeta` header/flags/rollback floor/SHA-256 (`-1434..-1437`), delegates RSA-2048 PKCS#1 v1.5 verification to `native/o1_avb_rsa2048.kotoba` (`31,054 B` `.o`, `30,278 B` `.text`, `0 B` `.bss`, `1` export `o1_avb_rsa2048_sha256_verify`; `-1438`), parses `AvbHashDescriptor` and verifies `SHA-256(salt || boot)` (`-1440`), and executes A/B slot selection with automatic rollback/RSA-failure fallback (`-1450`) plus `mark_successful` / `mark_unbootable` / `set_active` with CRC-32 recompute (`-1451`).
- Key provenance boundary: `o1_avb_rsa2048.kotoba` embeds AOSP's public `testkey_rsa2048` purely for deterministic KVM verification; it is **not** a production trust anchor.
- Fixture `fixtures/avb2-ab-disk.img` (`53,248 B`, `sha256=91184445e283371373cbd9233dc56f0ab3e182e88307dd91f4931c5d5e3a83c8`, verified by `m3-avb-fixture.mts --check`): AOSP `avbtool 1.4.0` signed `AIUEAB01` disk (`misc`, `vbmeta_a` rb=2 + `boot_a` 16 KiB, `vbmeta_b` rb=3 + `boot_b` 16 KiB, `vbmeta_x` untrusted `testkey_rsa2048_2`).
- `harness/m3_harness_io.kotoba` (`4,438 B` `.o`, `3,400 B` `.text`, `4` exports: `m3_put`, `m3_emit_word`, `m3_emit_dec`, `m3_chk`) hoists duplicated COM1/check helpers out of stage harnesses (`~49.6 KiB` `.text` reclaimed so the full kernel fits below `0x200000`).

Stage `avb` (`harness/m3_harness_avb_a.kotoba`, `10,766 B` `.o`, `8,480 B` `.text`, stage bit `17`, required mask `262143`, `21` sequential checks `avb.pdlen..avb.q_crc`) brings the total to `checks=398` and prints `AIUEOS_M3_AVB2_AB_OK`. `sonzai-aiueos-driver` is synced to all `24` mutants (`avb-sig-verify-bypass`, `avb-rollback-floor-bypass` added; `ontologyCid`: `bafyreiahf2qtqaccmu4pnmypvze4y3zg6mqdbjev7dydm6bdm77xcp4wra`, `moduleCount=17`, `totalExports=133`, `mutantCount=24`, `drifted=[]`).

**Runs (2026-12-30, `gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `7f96480cd14804c1313c2f0710367f8f8f242323` `sha256=f1356065da72e372581d2596aab72a005ab154d7341d9054a2b231a572b71764`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `929,712 B` / `aiueos_m3_bss_end = 0x1ff000` (`0x1de000 + 0x20b00`, 4 KiB-aligned, `4.00 KiB` headroom below `0x200000`); `KERNEL.ELF` untouched (`2,093,360 B < 2 MiB`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `685e29136fc225cf0e2309d361e5c60b49092102ff912de19ef909cd44d0078b` |
| Amu `.text` / entry `.text` | `333,740 + 559,238 B` (`99.89%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=398` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Tampered/missing AVB2 disk controls (`tools/aiueos-avb2-ab-kvm.test.mts`) | `6 / 6` TRAPPED (`exit=87`): `corrupt-vbmeta-a-sig` (`-1438`), `corrupt-boot-a-byte` (`-1440`), `corrupt-vbmeta-a-flags-disabled` (`-1434`), `corrupt-vbmeta-a-auth-hash` (`-1437`), `corrupt-misc-crc32` (`-1423`), `missing-disk` (`-1420`) |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`; `o1_avb2_ab_live.kotoba` itself is x86_64-only under Amu `7f96480c`, reporting `E7102 detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad` KVM | `24 / 24` (`elf-wx-rwx` rejected pre-boot with `wxOk=false`; remaining `23` `exit=87`) |

All `24 / 24` mutant SHA-256 digests (`gad` KVM):
- `zygote-uid-priv`: `41f724ccfa3948529021f98b6e938152b9def414aeaaa08dda6e2798f74aae5d` (`exit=87`)
- `dex-unknown-op`: `5b7c04c555bfc82c59d95fa0775847a9183d0f3414b8cbed423b5aa9a8a61155` (`exit=87`)
- `dex-fuel-exhaust`: `f6fec7d41739125f8719b2d671c3b2942d5e678ebe775e8f61d47fe0ec8999d0` (`exit=87`)
- `apk-v1-only`: `0983d5f06a7e9c7775c504026c37cd132fc692842fd3c90f596867a6f6a8ff82` (`exit=87`)
- `treble-vintf-domain`: `3343f3b8d84b781deb500fd137b8ac315d3c566b5a20f93bc4d4e03f0a14efea` (`exit=87`)
- `elf-wx-rwx`: `c45ccb8a3680d278e7ec2450c1c32d70b5cd47ad650b5a9a9f5d4073e2a1946b` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `d6ef680069fe84b911759a2a7c2ba19a07c1a52a1630c68631eea9bc27498a24` (`exit=87`)
- `amdgpu-bar-wx`: `93b35d2f1ed774988c50836ec31fbe531a47ec428f3abeb69dcc0a20ce9f860e` (`exit=87`)
- `o1-pte-wx`: `62ecdfa4d020f9fc528fa8a7f68b942cd250f0b1c7413e4d7614a917cab11789` (`exit=87`)
- `o1-irq-spurious`: `468468542b8b111e0fc0d445232cfec20a877c2137336defeae99d9755979c97` (`exit=87`)
- `o1-binder-wildcard`: `6b0f28b8cfb2ffcc058a0bd6173b6509e99855bfc0a85b09826e137799a731be` (`exit=87`)
- `pmw-overlap-accept`: `846beaa2e19fd6e9cf1043a45cd93c2fbaf3c33d5c70835ad980b819f5bc270a` (`exit=87`)
- `pml-sticky-w2x`: `e04c10689e58196524db32684d7ed89532d3957a8a4a05f3337fecbc2093cf2c` (`exit=87`)
- `pml-cow-no-split`: `97603167deba51856396b98e9152591445cb7d0fb9955d59ad5ac27eafa3d8db` (`exit=87`)
- `sxs-preempt-lock-holder`: `d21eb21fa54fb48667185765b4a39351e851adc19b499d259c6c2715ff8b1acb` (`exit=87`)
- `sxs-fd-aba-reuse`: `d289ed35d1b8838bb899386d755dcf465e45e9aeb3d65a96c402b07f72b8eab6` (`exit=87`)
- `bnd-grant-bypass`: `c3d4b8b5e92f4611241fd9cc6cf44bcced1c8405bfd21d975850c79c3440ab92` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `c90e1d5a4a5f87f3639ab1c87763d40f26ea93460ca500e80f0631675204f324` (`exit=87`)
- `skm-neverallow-bypass`: `d5dc636cc684bf599a346e4fa2d27bbca2831b07417b1bc5cc80db05075f2bc5` (`exit=87`)
- `skm-keymint-export-raw`: `7c10f4481641450482f30336923a4b2348f7f1a049116b1ecac491dbbf6fd9cb` (`exit=87`)
- `vfs-ro-write-bypass`: `1c1dcca32f55477cf3fcc819ed5e5eb7fba70c8c06203edb3e5b1d9fbb96729d` (`exit=87`)
- `vfs-path-escape-bypass`: `92c8262e42874bdbdfe263251fe19c08ef13a140170bcb6dbb76687ef73837f0` (`exit=87`)
- `avb-sig-verify-bypass`: `ba06f40daedc6c8a5d0ea414702170bc0fb4518154fe1ac1dc0eabaddf75d73a` (`exit=87`, `avb.untrusted got=3 want=-1438`, `avb.fb_sig got=768 want=66305`, `avb.q_fb got=0 want=1`, `AIUEOS_M3_AVB2_AB_FAIL`)
- `avb-rollback-floor-bypass`: `d6b58a8634a9b3431a6ef46ae8300c5de64893eb9109109571ae8cd21b9e82ff` (`exit=87`, `avb.rb_refuse got=2 want=-1435`, `avb.fb_rb got=512 want=66305`, `avb.both_fail got=769 want=-1450`, `AIUEOS_M3_AVB2_AB_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `7f96480cd14804c1313c2f0710367f8f8f242323`; ADR 0400 untouched; local macOS TCG retains pre-existing `AIUEOS_M3_EXCEPTION vec=14` after `o1` (`gad` KVM is the counted evidence); physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.9 KOTOBA-1045: M3 (`pt0+pt1`) and UEFI (`KERNEL_BUFFER_SIZE`) 2 MiB -> 4 MiB ceiling raise (2027-01-01)

After `#1497` (`os-avb2-ab-kvm`), M3 left only `4.00 KiB` below `0x200000` (`aiueos_m3_bss_end = 0x1ff000`) and full `KERNEL.ELF` (`2,093,360 B`) left only `3,792 B` below `2 MiB`. This change lifts both fail-closed ceilings cleanly from `2 MiB` to `4 MiB` (`0x400000`) with zero C bloat, zero ADR 0400 changes, and `scripts/native-ci-inputs.json` pinned at `7f96480cd14804c1313c2f0710367f8f8f242323`:

- `m3_entry.S`: adds `aiueos_m3_pt1: .skip 4096` immediately after `aiueos_m3_pt0`, links `PD[1] -> aiueos_m3_pt1` (`aiueos_m3_pd+8`), and zeroes all `6` contiguous page-table pages (`6144` dwords). `aiueos_m3_map4k` stays unchanged and spans `[0x100000, 0x400000)` with identical 4 KiB `W^X`/`NX` permissions (`[0x0, 0x100000)` unmapped null-page guard; `text` RO+X, `rodata` RO+NX, `data/bss` RW+NX, `[bss_end, 0x400000)` unmapped). Assembly code lines: `210 -> 214` (`<= 220`).
- `m3_kernel.ld`: raises `ASSERT(aiueos_m3_bss_end <= 0x400000, ...)`.
- `verify-m3-zygote-art-kernel-elf.mts`: exports `M3_MIN_LOAD_ADDR = 0x100000` and `M3_MAX_BSS_END = 0x400000`; `auditElf64WxBuffer` rejects `PT_LOAD` segments below `0x100000` or ending above `0x400000`; `runDryCheck` requires `aiueos_m3_bss_end <= 0x400000`, `aiueos_m3_pt1`, and `aiueos_m3_pd+8`.
- `sonzai-oac/aiueos_kernel_contract.kotoba` & `tools/sonzai-aiueos-driver.mts`: raises `:max-bss-end` to `4194304`, enforces `maxBssEnd === 0x400000` cross-checked against `m3_kernel.ld` and `m3_entry.S` (`ontologyCid`: `bafyreigr5urarjj64u3labniwpmoddwg3tqfmfwnbxnor5mdh7dtde7bua`).
- `uefi/main.c`: raises `KERNEL_BUFFER_SIZE` to `(4ULL * 1024ULL * 1024ULL)` and aligns `update_apply`'s staging pool (`KERNEL_BUFFER_SIZE + 16384`) and read cap (`KERNEL_BUFFER_SIZE`), keeping the `+1 byte` `AIUEOS_LOADER_FAIL file-too-large` guard intact. `kernel/linker.ld` and `kernel/paging.c` remain untouched.

**Runs (2027-01-01, `gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `7f96480cd14804c1313c2f0710367f8f8f242323` `sha256=f1356065da72e372581d2596aab72a005ab154d7341d9054a2b231a572b71764`).**

| Metric | Value |
|---|---|
| M3 ELF size / `.bss` end | `929,744 B` / `aiueos_m3_bss_end = 0x200000` (`0x1de000 + 0x21b00`, 4 KiB-aligned, `2,048.00 KiB` headroom below `0x400000`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `884e68c531b22ac112959e60ebf080ab60e1e5b0fabbbd78bba190af200a11a5` |
| Amu `.text` / entry `.text` | `333,740 + 559,238 B` (`99.89%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=398` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| AVB2 tampered/missing disk controls (`tools/aiueos-avb2-ab-kvm.test.mts`) | `6 / 6` TRAPPED (`exit=87`) |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`) |
| Mutants trapped on `gad` KVM | `24 / 24` (`elf-wx-rwx` rejected pre-boot with `wxOk=false`; remaining `23` `exit=87`) |
| Full UEFI `KERNEL.ELF` / `BOOTX64.EFI` / `INITRD.IMG` | `2,093,360 B` (`d464b204c00ea29d818424363cf713422df6dcf7c09b5f806e10f379e5ef9c62`, `2,100,944 B` headroom below `4 MiB`) / `31,232 B` (`6063e2eed51cc8d1a4d261b5164408f03cdffa1d3a17786cf6a022807096510b`) / `466,968 B` (`df2d916e583ab7172ca8791b3102365e44cbad977066bb4bd2019c73b0af350b`) |
| Full UEFI `gad` OVMF KVM | Positive reached `kernel-entry-call code=211`, `AIUEOS_PAGING_OK`, `AIUEOS_SMP_OK`, `AIUEOS_APIC_TIMER_OK` (stopped at `AIUEOS_PCI_FAIL` in virtio-free probe); corrupt kernel `rc=255` (`kernel-sha256`); `2,097,153 B` (`2 MiB+1`) `rc=255` (`kernel-sha256`); `4,194,304 B` (`4 MiB`) `rc=255` (`kernel-sha256`); `4,194,305 B` (`4 MiB+1`) `rc=255` (`file-too-large`) |
| Pure-Kotoba PE32+ OVMF KVM (`tools/aiueos-uefi-pe32-boot.test.mts`) | `2 / 2` PASS (`BOOTX64.EFI` `133,120 B`, `KERNEL.ELF` fixture `110,872 B`) |

All `24 / 24` mutant SHA-256 digests (`gad` KVM):
- `zygote-uid-priv`: `dbea4e77365e31b467a8a385e445671bb166057c2344c2ac50ff5149b4bf8230` (`exit=87`)
- `dex-unknown-op`: `f04996b9226a3cf46e1607b94df0d635e8115a3d8d3ccab326eaf4c5a95c1d9f` (`exit=87`)
- `dex-fuel-exhaust`: `ec934e1a96e78d2be971ea2eb4d254d9115317f00eb75758ed8cdbc4520d3726` (`exit=87`)
- `apk-v1-only`: `8f0aa71ba5550bc63e780d52bba230caee76b9aebf1993755820b8beebe770d3` (`exit=87`)
- `treble-vintf-domain`: `35b8cb1e3e78c58bac2a0bca573edfa2eb70aba43bad62d730ec93b67a037b96` (`exit=87`)
- `elf-wx-rwx`: `2ec08d9666d8e8592cec39cc4495a5fb82e26613f76a2f760651ecfb2f619810` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `5f673a17a7cfda4bf19965992a9446f3cfd325446a1489378e48953151604711` (`exit=87`)
- `amdgpu-bar-wx`: `2babe2a28d14841075ea0bd68563913c1b57c2fbc1a71a7bbc16a2420fe5cd96` (`exit=87`)
- `o1-pte-wx`: `39bb58b33fef0063edc5af0f0919d4c60aa5f84104c541f97091402866681a96` (`exit=87`)
- `o1-irq-spurious`: `d6bfcd314fece2de5a395c34b9e97d55d6bd211ce2601a84b8f5b08e9aaf30d3` (`exit=87`)
- `o1-binder-wildcard`: `aefe11329ac7a6828d4c87410d5e21cce2825e8636caa670ddda5e5efd145c1e` (`exit=87`)
- `pmw-overlap-accept`: `8f488bd4df0d11ed30fbf7ac75dd6afeb94f68fd530bda6b2a80d0611e4b0327` (`exit=87`)
- `pml-sticky-w2x`: `0dbb7958f9e6342ba436746c1746abc2488a4d9af80cfeb34a0732c6d8482289` (`exit=87`)
- `pml-cow-no-split`: `a17b4e9c16c41eac2a51302f05dab9b4a54f9db63d5bdaffbc732a3554d44bcc` (`exit=87`)
- `sxs-preempt-lock-holder`: `9b9c4700b1e84f3f783d71c0e3325bb2dbd72327623afcc96604fbffeb485de0` (`exit=87`)
- `sxs-fd-aba-reuse`: `ed13ddba479edb06fc0bdf7bda5adfb53fd194e3d622c1fdb6b09564f0314b65` (`exit=87`)
- `bnd-grant-bypass`: `e63f0d2060a7118c222335dde715e89b7848cc8f90f25141f79bcf7670649e96` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `1bd92d4d634ab8891698ba679000499894371392b40effbff2744863564bedb8` (`exit=87`)
- `skm-neverallow-bypass`: `41f17550d05c36905d434adf59ea824132eaf553ca70da3ad519fb7c98e65aca` (`exit=87`)
- `skm-keymint-export-raw`: `6562ded31c13685730c3c30b3c1f3b64dd65481bb0fbc46bfb1bcc4085fbb212` (`exit=87`)
- `vfs-ro-write-bypass`: `77f7ce68633edee3a545f4f28ddae961ce2f91b27a537b08c74dbabdd6d78f66` (`exit=87`)
- `vfs-path-escape-bypass`: `5bfc7dc64d7522ee52cbe08caadd3e485391a62b2b0ae2c9c56a67b3bb5d9731` (`exit=87`)
- `avb-sig-verify-bypass`: `f55933090b2af476e719a849477a86b253627ee3e35b6a214e0203fa52a738c9` (`exit=87`)
- `avb-rollback-floor-bypass`: `e342404bcbcd4ff549a65d287c2b95e227276ea9f31f92c4f12331095ea1788f` (`exit=87`)

Physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.10 KOTOBA-1045 gap node `os-init-netstack`: live `.bss`-backed PID 1 init & Green-Cross netstack engine (2027-01-01)

`native/o1_init_netstack_live.kotoba` (`40,837 B` `.o`, `39,149 B` `.text`, `8` exports: `o1_ins_init`, `o1_ins_svc_register`, `o1_ins_svc_ctl`, `o1_ins_prop_set`, `o1_ins_net_policy`, `o1_ins_sock_open`, `o1_ins_sock_op`, `o1_ins_query`; `2 x 4096 B = 8 KiB` static `.bss` via Amu ADR 0385/0387) adds a live pure-Kotoba PID 1 service supervisor, write-once `ro.*` property store, Green-Cross default-egress-off policy, SSRF/metadata block (`169.254.0.0/16` & `0.0.0.0`), privileged-port guard, and monotonic-generation TCP/UDP loopback socket engine on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `214 / 220` code lines, `m3_kernel.ld` unchanged at `0x400000`).

Stage `ins` (`m3-ins-stage.mts` -> `harness/m3_harness_ins_a.kotoba`, stage bit `18`, required mask `524287`, `57` sequential checks) brings the total to `checks=455` and prints `AIUEOS_M3_INIT_NETSTACK_OK exports=8`. This is also the first M3 boot executing live above `0x200000` across `pt0 + pt1` (`aiueos_m3_bss_end = 0x210000`, `1,984.00 KiB` headroom below `0x400000`). `sonzai-aiueos-driver` is synced to all `26` mutants (`ins-ro-prop-overwrite`, `ins-egress-default-bypass` added; `ontologyCid`: `bafyreibaxkahve5wuy2ybbv3qkok2443uazwasctm7imy43udlkuqvxahe`, `moduleCount=17`, `totalExports=133`, `mutantCount=26`, `drifted=[]`).

**Runs (2027-01-01, `gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `7f96480cd14804c1313c2f0710367f8f8f242323` `sha256=f1356065da72e372581d2596aab72a005ab154d7341d9054a2b231a572b71764`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `987,744 B` / `aiueos_m3_bss_end = 0x210000` (`0x1ec000 + 0x23b00`, 4 KiB-aligned, `1,984.00 KiB` headroom below `0x400000`, live across `pt1`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `b321484071c38fdd18303b28f1d3a848b1a1edc83b5526b13d16fcbb68f69771` |
| Amu `.text` / entry `.text` | `333,740 + 615,391 B` (`99.90%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=455` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`; `o1_init_netstack_live.kotoba` itself is x86_64-only under Amu `7f96480c`, reporting `E7102 detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad` KVM | `26 / 26` (`elf-wx-rwx` rejected pre-boot with `wxOk=false`; remaining `25` `exit=87`) |

All `26 / 26` mutant SHA-256 digests (`gad` KVM):
- `zygote-uid-priv`: `d790c275663847219b72751b2b985e92ca506c114d345ec76d32b4ec5015c8ae` (`exit=87`)
- `dex-unknown-op`: `baa3653cf1f1c6e0f76caba86881fc9d9708a31ac78888fc702079e34d6f6e7c` (`exit=87`)
- `dex-fuel-exhaust`: `689d8eb06855376437aa758c22740388b4d15497cf5615945b8c605291de35b8` (`exit=87`)
- `apk-v1-only`: `c1103410834b912c527c02a9c7a809b9e60b053f0c83c358319de60372f99263` (`exit=87`)
- `treble-vintf-domain`: `df8cf96512d4030a69a68718332543fb3aadb274e90fd5a3b43ae127604a02cc` (`exit=87`)
- `elf-wx-rwx`: `e539907b83ffc43399ff15ba2d555f4a7cf57cb72823a2b75bf34d903b1449b2` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `1fa210d30149960dd6072b6a6cc53926202813e9a4620ba26dad18fa1f6fddb3` (`exit=87`)
- `amdgpu-bar-wx`: `467c13287a16fbb864660e233907aca36160e1c1b9d5659133ebe69b153eef7f` (`exit=87`)
- `o1-pte-wx`: `48cfdf5e68d0ba03e97cfc590179bce813d392876d0db38cc12c7c1ffe9927e7` (`exit=87`)
- `o1-irq-spurious`: `fe84d35d28cb81515475baa77343faaba40d9f773972a280503a421cd14acca9` (`exit=87`)
- `o1-binder-wildcard`: `d5c0827ea15eccb1489aa9478334ef0316f0f8712aace537b56dc3c7c35eeece` (`exit=87`)
- `pmw-overlap-accept`: `e4fc77c9aabd535c0cab3e1daa7225d454924d408a4928d9e24b4fda5b6df613` (`exit=87`)
- `pml-sticky-w2x`: `7b3ca4afee47a40ca35f3c3664086a16c75595bb31cf71fe8cecebf74fbd3bde` (`exit=87`)
- `pml-cow-no-split`: `7ff28fc574cb40c534aa9b72e50baff87f5e2b7d999e80ab23bba1872a21783a` (`exit=87`)
- `sxs-preempt-lock-holder`: `8f0f342a39a3f08936969a03020cce4abd308b8f79cf67e33c2276e84a457e02` (`exit=87`)
- `sxs-fd-aba-reuse`: `a52ba1a6590bbde92cefa08b863568a02ba542f5dba351e5f9eb428f1e05cb11` (`exit=87`)
- `bnd-grant-bypass`: `2ab0425bacac0acfc96c5ecd2896edfb7ffe1e75c3a96aab352a259c9c35a428` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `a9959e09222db9fc3e3f4356fbf1342616f964999d5ed64a1942a4ab88431a6b` (`exit=87`)
- `skm-neverallow-bypass`: `95c59d26d85f1621b25741d73acd733d0ea4fa9ea18d143bdcb19e9e94b7f211` (`exit=87`)
- `skm-keymint-export-raw`: `33b221d1c8ba595e5689f6166594f1f69437ccad7b0ffcee077a8b676f50ac18` (`exit=87`)
- `vfs-ro-write-bypass`: `7f5ad2feb81258b0bf5bd65c91b96bc50a09fd9e64865c66c2386b2b9eff51e9` (`exit=87`)
- `vfs-path-escape-bypass`: `5cf1433bea3d4c7ee5d251e5fe47a6a6cbfb6b90c103a65184613522a5405d73` (`exit=87`)
- `avb-sig-verify-bypass`: `944dfe85f03e6461e9fa358e69bf7cf38775d555b3696c511428f5879a422c34` (`exit=87`)
- `avb-rollback-floor-bypass`: `e229dce64213126f5aaa3ddebbb7af60384d0a190f314c176987b36f80b0a5ef` (`exit=87`)
- `ins-ro-prop-overwrite`: `ed72b274546cbd36c984d920eabe316fb61d2afb909834a2c5940252b47a6da0` (`exit=87`, `ins.p_ro got=9 want=-1515`, `ins.p_ro2 got=88 want=-1515`, `ins.q_pden got=1 want=3`, `AIUEOS_M3_INIT_NETSTACK_FAIL`)
- `ins-egress-default-bypass`: `c051f5354ed2cdb3a4383dad6d6ba3ea538486172acda29bc6076a048c156910` (`exit=87`, `ins.eg_off got=2 want=-1520`, `ins.eg_nouid got=2 want=-1520`, `ins.eg_rt got=2 want=-1520`, `ins.q_eden got=2 want=5`, `AIUEOS_M3_INIT_NETSTACK_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `7f96480cd14804c1313c2f0710367f8f8f242323`; ADR 0400 untouched; physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.11 KOTOBA-1045 gap node `os-bionic-linker`: live `.bss`-backed Bionic dynamic linker, NDK namespace isolation, GOT/RELRO & TLS/stack-canary engine (2027-01-01)

`native/o1_bionic_linker_live.kotoba` (`48,965 B` `.o`, `47,281 B` `.text`, `8` exports: `o1_bnk_init`, `o1_bnk_ns_create`, `o1_bnk_so_load`, `o1_bnk_sym_op`, `o1_bnk_reloc_apply`, `o1_bnk_relro_seal`, `o1_bnk_tls_op`, `o1_bnk_query`; `2 x 4096 B = 8 KiB` static `.bss` via Amu ADR 0385/0387) adds a live pure-Kotoba Bionic dynamic linker on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `214 / 220` code lines, `m3_kernel.ld` unchanged at `0x400000`): linker namespace isolation (system/VNDK/app-isolated + NDK-public symbol & API-level gating), ELF64 `ET_DYN` `W^X` / `DT_TEXTREL` / `PT_GNU_STACK` NX admission, live GOT/PLT relocation + `RELRO`/`BIND_NOW` post-seal immutability, `dlclose` monotonic-generation handle safety, and Bionic TLS (`pthread_key`) + null-low-byte stack-canary checks.

Stage `bnk` (`m3-bnk-stage.mts` -> `harness/m3_harness_bnk_a.kotoba`, `17,047 B` `.text`, stage bit `19`, required mask `1048575`, `59` sequential checks) brings the total to `checks=514` and prints `AIUEOS_M3_BIONIC_LINKER_OK exports=8`. Execution spans `pt0 + pt1` (`aiueos_m3_bss_end = 0x221000`, `1,916.00 KiB` headroom below `0x400000`). `sonzai-aiueos-driver` is synced to all `28` mutants (`bnk-textrel-bypass`, `bnk-relro-write-bypass` added; `ontologyCid`: `bafyreibkoosyksx6o6oe4s6rf5ppai5cdhsth2t3wa22ujzw5cikiwr7oi`, `moduleCount=17`, `totalExports=133`, `mutantCount=28`, `drifted=[]`).

**Runs (2027-01-01, `gad@gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `7f96480cd14804c1313c2f0710367f8f8f242323` `sha256=f1356065da72e372581d2596aab72a005ab154d7341d9054a2b231a572b71764`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `1,049,840 B` / `aiueos_m3_bss_end = 0x221000` (`0x1f9000 + 0x27b00`, 4 KiB-aligned, `1,916.00 KiB` headroom below `0x400000`, live across `pt1`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `ed441bb1ce91bb7c93f03796d7b125f3cd99ed72504999e00ffd4583e2c94171` |
| Amu `.text` / entry `.text` | `333,740 + 680,050 B` (`99.90%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=514` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`; `o1_bionic_linker_live.kotoba` itself is x86_64-only under Amu `7f96480c`, reporting `E7102 detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad@gad` KVM | `28 / 28` (`elf-wx-rwx` rejected pre-boot with `wxOk=false`; remaining `27` `exit=87`) |

All `28 / 28` mutant SHA-256 digests (`gad@gad` KVM):
- `zygote-uid-priv`: `fd81ee42b0bc0f6fd67f458ab7937bac28f006b4af8c5e45b939cc07f7d6978e` (`exit=87`)
- `dex-unknown-op`: `e59917d85d63c6e9fe43bb6daba7bdc91a7f9fc89cd518f4ab810950fbd03df3` (`exit=87`)
- `dex-fuel-exhaust`: `0d4051d1230aea2f3a501c4aa7a455348438e54fd6a585ef05341d5b9cb8e627` (`exit=87`)
- `apk-v1-only`: `e4f0035535e669ad3e0154a097c6c332cfdd69c132ac86b599818246d1f769a6` (`exit=87`)
- `treble-vintf-domain`: `0fbf749dcb39a532d77db7b57c50218dac3b02bb3434aacfd025be2aecdbb935` (`exit=87`)
- `elf-wx-rwx`: `0616fc555599102c5005b41d8ad0b89e428de1ef821fdf75c46bfb753a8da9f1` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `02fe5f2236de0828e45749a081bd1c986c5631e89761953a4cc5ec6509e5ca6b` (`exit=87`)
- `amdgpu-bar-wx`: `864c279e2b1c7bac195ca858fb9cb258ea1d25863cba5929795a9e31bd38911e` (`exit=87`)
- `o1-pte-wx`: `4aa1ab49fc9ef0599ccf23c9e65b57ff9c8c8a5ac9422144c8dd68f6d27ce848` (`exit=87`)
- `o1-irq-spurious`: `6b14a43c8b008141742d22a71c854e4e3a0a233ea6e0c3cb4a5efce352890388` (`exit=87`)
- `o1-binder-wildcard`: `0e4986056c8dabc705038e6bbe6f7389630df5327c4b8b3bc0715cdf5d3ea866` (`exit=87`)
- `pmw-overlap-accept`: `8f555455b760b6d200cbfb49c1d42339d5706d6867b17e397175ecaa4df330c5` (`exit=87`)
- `pml-sticky-w2x`: `12711a0da1f8876615b7ebc78e26c0b38ab46d1065c6bb0535e95aee28785933` (`exit=87`)
- `pml-cow-no-split`: `67e627fd9c004e2f506f48cacb1464f810cdefaed144f6e632d1d1e7284df81f` (`exit=87`)
- `sxs-preempt-lock-holder`: `f0ac6dacbc43ea5815d354b5840418bcc1f8b6c34b6947344c4e144fd70a380a` (`exit=87`)
- `sxs-fd-aba-reuse`: `4985d8e07b1b9c7ce46262efc0bdc04c0a5593b397f9a6203174a853af0cbcba` (`exit=87`)
- `bnd-grant-bypass`: `82eb0b11ae012d414695a119591c8c20649ab3d8f70a55c5308bdf552ec1dab4` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `876d83581638996f4c1b6030148fcc42391a25abf2b86987ffe6e039f7cbdbcb` (`exit=87`)
- `skm-neverallow-bypass`: `a161990f6cbf58d3b2fcd69d7c173e3bc9c7b2757016aa2a912412a1e253dd22` (`exit=87`)
- `skm-keymint-export-raw`: `76d175021d8ab30cffd014d6c71feede5b8f665ad07b0cf9c96c01e815a37e20` (`exit=87`)
- `vfs-ro-write-bypass`: `e9190d235a26be950bed7b55596efefaf8d2f06a83d9e97539fdbde6dc7cdde2` (`exit=87`)
- `vfs-path-escape-bypass`: `c8b64364d5a77a5c3561e797674317001630cdc8b43a130cb1d12bf7cdd5c8ef` (`exit=87`)
- `avb-sig-verify-bypass`: `2a98849f4c9af135a534f73c82b97b60907010ee64fd3f8fff3b8705bf7600e3` (`exit=87`)
- `avb-rollback-floor-bypass`: `de39b672f3cb248c4a2ed1b5246aa1e90745e678b7cf883bef67c9f7243eb892` (`exit=87`)
- `ins-ro-prop-overwrite`: `30b03e6e05eb80a1e6c923a277000f26b6c5bc67cc86e760f94c18ef81d36403` (`exit=87`)
- `ins-egress-default-bypass`: `a97f4b61a8224ae752f5cbf1c9310b94b218855a8beda18ca142d5aff5133c33` (`exit=87`)
- `bnk-textrel-bypass`: `b3a54f467a431465880a7de41f79ac9795eb3754e8219df4376f8e23e9f6df0d` (`exit=87`, `bnk.so_txtrel got=65 want=-1612`, `bnk.q_den got=16 want=18`, `AIUEOS_M3_BIONIC_LINKER_FAIL`)
- `bnk-relro-write-bypass`: `cd67882d668f5d435a96783ea7bf3ec29f0624eee7b9810636e85317aec3718c` (`exit=87`, `bnk.got_ro got=999999 want=-1621`, `bnk.got_chk got=999999 want=16781312`, `AIUEOS_M3_BIONIC_LINKER_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `7f96480cd14804c1313c2f0710367f8f8f242323`; ADR 0400 untouched; physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.12 KOTOBA-1045 gap node `os-zygote-art-apk`: live `.bss`-backed Zygote, bounded ART DEX VM & APK v2/v3 installer engine (2027-01-01)

`native/o1_zygote_art_apk_live.kotoba` (`45,865 B` `.o`, `44,164 B` `.text`, `8` exports: `o1_zaa_init`, `o1_zaa_zygote_preload`, `o1_zaa_apk_install`, `o1_zaa_apk_op`, `o1_zaa_dex_load`, `o1_zaa_zygote_fork`, `o1_zaa_art_exec`, `o1_zaa_proc_or_query`; `2 x 4096 B = 8 KiB` static `.bss` via Amu ADR 0385/0387) adds a live pure-Kotoba Zygote launcher, bounded 4-register ART DEX VM verifier/executor, and APK v2/v3 package installer on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `214 / 220` code lines, `m3_kernel.ld` unchanged at `0x400000`): W^X-gated preload, root-only CoW fork with UID `10000..19999` privilege drop and monotonic capability ceiling, APK v2/v3 signing (v1 refused), anti-downgrade monotonicity, v3 signer rotation proof, uninstall/revoke guards, cross-package DEX isolation, fuel-bounded opcode/register checks, and monotonic-generation handle ABA safety.

Stage `zaa` (`m3-zaa-stage.mts` -> `harness/m3_harness_zaa_a.kotoba`, `18,198 B` `.text`, stage bit `20`, required mask `2097151`, `62` sequential checks) brings the total to `checks=576` and prints `AIUEOS_M3_ZYGOTE_ART_APK_OK exports=8`. Execution spans `pt0 + pt1` (`aiueos_m3_bss_end = 0x233000`, `1,844.00 KiB` headroom below `0x400000`). `sonzai-aiueos-driver` is synced to all `30` mutants (`zaa-zygote-uid-priv-bypass`, `zaa-apk-downgrade-bypass` added; `ontologyCid`: `bafyreibthyjfdqiqxsplogg5bavu7iuh66a23ncmp6bt6w43syk2hwrvea`, `moduleCount=17`, `totalExports=133`, `mutantCount=30`, `drifted=[]`).

**Runs (2027-01-01, `gad@gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `7f96480cd14804c1313c2f0710367f8f8f242323` `sha256=f1356065da72e372581d2596aab72a005ab154d7341d9054a2b231a572b71764`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `1,116,040 B` / `aiueos_m3_bss_end = 0x233000` (`0x209000 + 0x29b00`, 4 KiB-aligned, `1,844.00 KiB` headroom below `0x400000`, live across `pt1`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `337d9a7783c78eace9db26dd6d0e212b5d0d565469593204dfeeb72be35d6d33` |
| Amu `.text` / entry `.text` | `333,740 + 742,743 B` (`99.91%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=576` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`; `o1_zygote_art_apk_live.kotoba` itself is x86_64-only under Amu `7f96480c`, reporting `E7102 detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad@gad` KVM | `30 / 30` (`elf-wx-rwx` rejected pre-boot with `wxOk=false`; remaining `29` `exit=87`) |

All `30 / 30` mutant SHA-256 digests (`gad@gad` KVM):
- `zygote-uid-priv`: `885c4c79bc7319ecc97ca1477ea118eb871aa6b974f410aee69dcc047b18f7d4` (`exit=87`)
- `dex-unknown-op`: `9c6297651d1e17aa26e9e8b0ff1a299556cfebe1582867701371fdfe262143dd` (`exit=87`)
- `dex-fuel-exhaust`: `5ecc2640bc84885904d264ab26b491c87a8c64707d55b242c0637e7fdbfe8906` (`exit=87`)
- `apk-v1-only`: `c22a925f2f358be842e0fab7caa11bef1d3f87215aa19288ee7df49625a4dc52` (`exit=87`)
- `treble-vintf-domain`: `745ce7a7981bccd5984bc70aa3f89949844b5f8568cb70a12bdfeece21fa4e02` (`exit=87`)
- `elf-wx-rwx`: `b4e75cca34f37d8c94941ecc2578da947bca75a65ca6c4ccc7f8fcd13a9c4c3f` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `ba49c183c2883310a82aff9175093c4afcb65d0f721c3ad634c178bed655f922` (`exit=87`)
- `amdgpu-bar-wx`: `0a2e1f303552e63f5b2043a0c09065a616bdeb4af7205d9fbc25a8c63a72e928` (`exit=87`)
- `o1-pte-wx`: `aa0bba211fe42457b7a91747a7088c3e54e6d951e8db6cd36f26631ae0a6ccf3` (`exit=87`)
- `o1-irq-spurious`: `cbcd7e82d8afa6c1858d1a64a958f0cbf23ad376ccdf55852268c105bcccd634` (`exit=87`)
- `o1-binder-wildcard`: `f7db309745f6b5a14dc32881f7325b3f0d25b6b668f95ed0075af8ce9d8b510a` (`exit=87`)
- `pmw-overlap-accept`: `513227e3d70a05e34b95e8ca2d1431ebf3e2fc02a80beed2a5b3bf99f026ec83` (`exit=87`)
- `pml-sticky-w2x`: `bca109ac47485b3cc71066290c122d23a088188efb89379aa3c816258ee65ccd` (`exit=87`)
- `pml-cow-no-split`: `431ae57b0b0ec4c7104943250d35065752f2f3355c0c3dbb1939fbf39eabe333` (`exit=87`)
- `sxs-preempt-lock-holder`: `1fde5c4711fdfb7b4717fc328dcf8cb64ef4aef82dc438008bc50391632d054d` (`exit=87`)
- `sxs-fd-aba-reuse`: `cad2b818c38788cb263772d9f48adb8245b89167830db756c8ecad3d877dc625` (`exit=87`)
- `bnd-grant-bypass`: `b1688f2de0e1bb99f958fb2987c9c2d11ef800f40ef283de5169a1ec23fc1942` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `5fa066b7512f38320d7f0194c31a2b474d5a22995cc7a8e04d23675b5e9380fb` (`exit=87`)
- `skm-neverallow-bypass`: `65641ddc92bcf7654a10355f362b30e0b39b70923943cbedd66d427e02a0a8ae` (`exit=87`)
- `skm-keymint-export-raw`: `323e3b6614539cdd5170eb688f3d79cbf62513b6c1d4067e5306762ede658b6f` (`exit=87`)
- `vfs-ro-write-bypass`: `fbf1309a8ff44b54431bd2c5c14da5b805ba4dc5e572cd2425b6c50b9c79161d` (`exit=87`)
- `vfs-path-escape-bypass`: `af9fa4354dcda5040b85fedec00d79a046bed129ad1d16efcc82ed33eae2610f` (`exit=87`)
- `avb-sig-verify-bypass`: `73aa34927b7ece7d2b6341626e004eae566c935988adf810c40b36367637aa2f` (`exit=87`)
- `avb-rollback-floor-bypass`: `c8fd59cfe319173cbd23bda58b1488b72545d3730345080bd5ce8bf4d210f5c4` (`exit=87`)
- `ins-ro-prop-overwrite`: `91efb7b987d832173be61532835fd1ecc5097f5d8b98c04e3011a97ad3dfd13f` (`exit=87`)
- `ins-egress-default-bypass`: `914207d0b198f8cee676543528e7786d2795b4197cea3d3026109ea578b46bae` (`exit=87`)
- `bnk-textrel-bypass`: `d5d0f79f19a34a56889b6dccc4d2ef9762eeefe7782e3bff65cd78f3856b8d61` (`exit=87`)
- `bnk-relro-write-bypass`: `3caaf79e5d15411f5d684061e992e1171bc8069da9f9885ebef0dc0b1b385f91` (`exit=87`)
- `zaa-zygote-uid-priv-bypass`: `6b20f90931ddf4c1a0cffa044ea54e804dfe37a48677296dece48d3ee3865d25` (`exit=87`, `zaa.fk_u9999 got=65 want=-1731`, `zaa.fk_u0 got=130 want=-1731`, `AIUEOS_M3_ZYGOTE_ART_APK_FAIL`)
- `zaa-apk-downgrade-bypass`: `6efc857bf5c66e08a96e5ca21188b277972e1f312e431a18ab066b988fdf7b6c` (`exit=87`, `zaa.upg_dwn got=65 want=-1712`, `zaa.upg_eq got=65 want=-1712`, `AIUEOS_M3_ZYGOTE_ART_APK_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `7f96480cd14804c1313c2f0710367f8f8f242323`; ADR 0400 untouched; physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.13 KOTOBA-1045 gap node `os-treble-hal`: live `.bss`-backed Treble AIDL/VINTF, DMA-BUF W^X, Green-Cross & kill-switch engine (2027-01-01)

`native/o1_treble_hal_live.kotoba` (`458` lines, `44,283 B` `.o`, `42,602 B` `.text`, `8` exports: `o1_thl_init`, `o1_thl_svc_register`, `o1_thl_svc_ctl`, `o1_thl_gfx_alloc`, `o1_thl_conn_tx`, `o1_thl_sp_tx`, `o1_thl_policy`, `o1_thl_query`; `2 x 4096 B = 8 KiB` static `.bss` via Amu ADR 0385/0387) adds a live pure-Kotoba Treble AIDL/HIDL ServiceManager, VINTF matrix negotiator, death-recipient notification + crash circuit breaker, Gralloc DMA-BUF `W^X` allocator, Connectivity Green-Cross egress-off / ADR-0093 credential-leak broker, and Audio/Sensors/Power-Thermal hardware kill-switch + per-UID PrivacyGuard router on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `214 / 220` code lines, `m3_kernel.ld` unchanged at `0x400000`).

Stage `thl` (`m3-thl-stage.mts` -> `harness/m3_harness_thl_a.kotoba`, `19,229 B` `.text`, stage bit `21`, required mask `4194303`, `65` sequential checks) brings the total to `checks=641` and prints `AIUEOS_M3_TREBLE_HAL_LIVE_OK exports=8`. Execution spans `pt0 + pt1` (`aiueos_m3_bss_end = 0x244000`, `1,776.00 KiB` headroom below `0x400000`). `sonzai-aiueos-driver` is synced to all `32` mutants (`thl-dmabuf-wx-bypass`, `thl-conn-egress-bypass` added; `ontologyCid`: `bafyreidmw2zillf4ulxwokcheaebsvensq7nnskioa5bdoqadtwzv7wu2y`, `moduleCount=17`, `totalExports=133`, `mutantCount=32`, `drifted=[]`).

**Runs (2027-01-01, `gad@gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `7f96480cd14804c1313c2f0710367f8f8f242323` `sha256=f1356065da72e372581d2596aab72a005ab154d7341d9054a2b231a572b71764`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `1,178,128 B` / `aiueos_m3_bss_end = 0x244000` (`0x218000 + 0x2bb00`, 4 KiB-aligned, `1,776.00 KiB` headroom below `0x400000`, live across `pt1`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `1ec8d6472c28b1d0ae6d7aa4cafa31b88025aa1af32a9982f081eb86dec1706d` |
| Amu `.text` / entry `.text` | `333,740 + 804,905 B` (`99.91%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=641` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`; `o1_treble_hal_live.kotoba` itself is x86_64-only under Amu `7f96480c`, reporting `E7102 detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad@gad` KVM | `32 / 32` (`elf-wx-rwx` rejected pre-boot with `wxOk=false`; remaining `31` `exit=87`) |

All `32 / 32` mutant SHA-256 digests (`gad@gad` KVM):
- `zygote-uid-priv`: `ebad8210acb3eff04732d8db2f1c78021721df4d6b2e6c632694b5cc37b05add` (`exit=87`)
- `dex-unknown-op`: `68a53c4d306661bad57f33a3d90310b8077ab76c4eae2ea5bf614048c139ce80` (`exit=87`)
- `dex-fuel-exhaust`: `f8d300332b0952756fbbdeda45786ded25b002d503ad8f822860d7b14b3384fb` (`exit=87`)
- `apk-v1-only`: `13511b5fbb0812357c84e0e9c5662b475ddbf2c57845dbbec428f7cdfb7a37f0` (`exit=87`)
- `treble-vintf-domain`: `4526bd393ef62b0eb3c2483aec7ab0e5274b1fbac2d6d03096c3431762ad330b` (`exit=87`)
- `elf-wx-rwx`: `0ca2a1d087f5b89de95649c915009781a8cce45b6f4f675e2bb25ccb9140d5bb` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `d76d096688af7e1b4418539ed6159245749b03ba4fbbe6e9ab6c5693d6800915` (`exit=87`)
- `amdgpu-bar-wx`: `e2c3400ae110dd5f98174f2f52dea173576f13c96866a903b23c0c9d8dd2373b` (`exit=87`)
- `o1-pte-wx`: `f6f3925a848b0094199930f2ce551e232897856d52630d9265428acda2bfed90` (`exit=87`)
- `o1-irq-spurious`: `a95d8c5ce2692cc24806a55a58821ad58ac320209d4074b369c67caa4be211de` (`exit=87`)
- `o1-binder-wildcard`: `1fc469b748546f9eb353c28fd701184d30f133124be4f8fa079aa56331246de5` (`exit=87`)
- `pmw-overlap-accept`: `bf9e82bc59a8d7b3d51587320502264f183b5b18e2ca0f9231efa6fab4da2b20` (`exit=87`)
- `pml-sticky-w2x`: `fa0ac74d78d58052f1018cde396ab74cab33122839ab1c954f51da4e7de457ab` (`exit=87`)
- `pml-cow-no-split`: `9d3a3aeb70c54a8a38d3d6237ac64f16e9bd46ee229522923663c799ef28607f` (`exit=87`)
- `sxs-preempt-lock-holder`: `7fd59c9b1d34cd936cdb189158665e879bcac463df4c7d82d6e5603642a990b8` (`exit=87`)
- `sxs-fd-aba-reuse`: `58b65e6c21481b278b842334655c499b181d9aebf0a19528a6e129ac689d6a45` (`exit=87`)
- `bnd-grant-bypass`: `b6cd4bcebff481c2e2edb9b9c3fda5ea185ce64d0def650709f6de51ec995a82` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `b15b85252ff41fa45859ed8319b13dc44b2034eeba7930e50d06d4779a258f0d` (`exit=87`)
- `skm-neverallow-bypass`: `a2fba5eb83dedfd2a558c1d15fe1fe78b1451910bba072f8687fbf5a59ec3be6` (`exit=87`)
- `skm-keymint-export-raw`: `80cc210d7bde41a2e67ee1b3cc085da1d08900589ba1584db005ca2eb8ff2f10` (`exit=87`)
- `vfs-ro-write-bypass`: `6a77fb33d07010d2c0ac515dd6d1e7220ab56926f69e2cef4fddd66b82cf5dec` (`exit=87`)
- `vfs-path-escape-bypass`: `749db958a6fd170f7475f78db0e5c6727edbc8058b68f9aa41e61c0e0f539098` (`exit=87`)
- `avb-sig-verify-bypass`: `9b04008345b4b84a47abb9c4dc972cf5a1e2884bffa5759fa86e7faebd62e252` (`exit=87`)
- `avb-rollback-floor-bypass`: `4a9aa96652897caf3766d3edf92b9838686844fa452ba676a215c2e57c2dd17d` (`exit=87`)
- `ins-ro-prop-overwrite`: `beeefdf9805c2a1cb6cee82ae2f7b9fb9e43b8b7ab2198ed635f03cd4807d1b8` (`exit=87`)
- `ins-egress-default-bypass`: `00a92a69f4add3003b8852f181cd04c04bbcffa4fd046e5ec62001460f9a76ae` (`exit=87`)
- `bnk-textrel-bypass`: `b00c3199abe64a59fbbd2a43750323b2a439c9dedcded3b495847e9a59c4fec9` (`exit=87`)
- `bnk-relro-write-bypass`: `9af0f11507567104b2ea57e5d682bdc906ad4a2d62bbdd805470ef2b9e44f936` (`exit=87`)
- `zaa-zygote-uid-priv-bypass`: `1a563a0b9f8c50d46f39466a5c546790d08b6a4f62918f56e92ce053d0bfa508` (`exit=87`)
- `zaa-apk-downgrade-bypass`: `7a38d6dcbc36cde9e2324ebec369b50b732eef4a877902613bf2476fbcafaf14` (`exit=87`)
- `thl-dmabuf-wx-bypass`: `62923a6ae17d13b627ca36ffd6ad24f6476678b92a52557d811c0f460a0f13e9` (`exit=87`, `thl.gfx_wx got=65 want=-1813`, `thl.q_den got=22 want=23`, `AIUEOS_M3_TREBLE_HAL_LIVE_FAIL`)
- `thl-conn-egress-bypass`: `b139a569e645cf030ce126e0721b00d850117f4a8c699889cd323fc227b5cecb` (`exit=87`, `thl.con_eoff got=144 want=-1820`, `thl.con_egcp got=16 want=-1820`, `AIUEOS_M3_TREBLE_HAL_LIVE_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `7f96480cd14804c1313c2f0710367f8f8f242323`; ADR 0400 untouched; physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.14 KOTOBA-1045 gap node `os-system-server`: live `.bss`-backed AMS, PMS & WMS SystemServer engine (2027-01-01)

`native/o1_system_server_live.kotoba` (`455` lines, `43,053 B` `.o`, `41,370 B` `.text`, `8` exports: `o1_sys_init`, `o1_sys_pms_reg`, `o1_sys_pms_perm`, `o1_sys_ams_start`, `o1_sys_ams_step`, `o1_sys_wms_add`, `o1_sys_wms_focus`, `o1_sys_query`; `2 x 4096 B = 8 KiB` static `.bss` via Amu ADR 0385/0387) adds a live pure-Kotoba SystemServer on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `214 / 220` code lines, `m3_kernel.ld` unchanged at `0x400000`): stateful PMS package registry (default-deny runtime dangerous permissions and package revocation), AMS Activity lifecycle FSM (foreground auto-pause preemption, private component / broadcast spoof / BAL / hijack Intent checks, monotonic-gen destroy), and WMS surface manager (display bounds, non-system z-layer elevation ceiling, visibility/translucency checks, and live cross-UID rectangle-overlap anti-tapjacking scan).

Stage `ssl` (`m3-sys-stage.mts` -> `harness/m3_harness_ssl_a.kotoba`, `18,134 B` `.text`, stage bit `22`, required mask `8388607`, `62` sequential checks; named `ssl` to avoid colliding with stateless stage 6 `m3_harness_sys_a.kotoba`) brings the total to `checks=703` and prints `AIUEOS_M3_SYSTEM_SERVER_LIVE_OK exports=8`. Execution spans `pt0 + pt1` (`aiueos_m3_bss_end = 0x254000`, `1,712.00 KiB` headroom below `0x400000`). `sonzai-aiueos-driver` is synced to all `34` mutants (`sys-pms-dangerous-bypass`, `sys-wms-tapjack-bypass` added; `ontologyCid`: `bafyreigtyf7tpg4jd4y4wvdx2zpvwr3ikjk4ngyo2adyl7af5dr6itleru`, `moduleCount=17`, `totalExports=133`, `mutantCount=34`, `drifted=[]`).

**Runs (2027-01-01, `gad@gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `7f96480cd14804c1313c2f0710367f8f8f242323` `sha256=f1356065da72e372581d2596aab72a005ab154d7341d9054a2b231a572b71764`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `1,236,120 B` / `aiueos_m3_bss_end = 0x254000` (`0x226000 + 0x2db00`, 4 KiB-aligned, `1,712.00 KiB` headroom below `0x400000`, live across `pt1`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `7c96dede9973ec8deac43f81e6ccb637125504cf7294660084168eb9047c6269` |
| Amu `.text` / entry `.text` | `333,740 + 864,740 B` (`99.92%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=703` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`; `o1_system_server_live.kotoba` itself is x86_64-only under Amu `7f96480c`, reporting `E7102 detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad@gad` KVM | `34 / 34` (`elf-wx-rwx` rejected pre-boot with `wxOk=false`; remaining `33` `exit=87`) |

All `34 / 34` mutant SHA-256 digests (`gad@gad` KVM):
- `zygote-uid-priv`: `7f8ca8462e44cc1194685829c92b67dfbd392a81ed3e7ece02c6e87ca026f293` (`exit=87`)
- `dex-unknown-op`: `ae89392e3d861be7c7bbbc9cac45c45c5122c7d25dda806111206590a09da007` (`exit=87`)
- `dex-fuel-exhaust`: `fe8c6d50837ffb17c7e68b135025cea01e9495659f18652c43f94c3360b5deff` (`exit=87`)
- `apk-v1-only`: `f570cb8ddbffccb3f2b37f578d7173bd58f65a9d1c768eb204b3c2c7ab8581ea` (`exit=87`)
- `treble-vintf-domain`: `fed8c3a3e4384a66b74ab61db5499501804843aa3f4bcb3d7aff8914822739a7` (`exit=87`)
- `elf-wx-rwx`: `80fd19fc3aab1d187ace14e7e74de8997b6fd0cd9eae622f355035ba1c980b49` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `053a4a6d0358f3f07a968f02b63b134a84db49529d194710c064fef58c4bd566` (`exit=87`)
- `amdgpu-bar-wx`: `387a6cb6573ab86ab7f584d59d2ef838e5bda82ae62aa3edb8d4e52c75a245f2` (`exit=87`)
- `o1-pte-wx`: `c277e4f7e15ce0b81ec7f0c9c518124d973f60a787942c0a8711aa184f2a69b3` (`exit=87`)
- `o1-irq-spurious`: `e50d25a766282d6ef3ad31def1fe12b430f6147c658284493fdfa9b29a2692cb` (`exit=87`)
- `o1-binder-wildcard`: `c596bcf3d458ea8c3336614b755cfe45f89a5ec940a4032e965d5a0684183799` (`exit=87`)
- `pmw-overlap-accept`: `1e7de63491c908ffeaf368bee781f83ebbb48fd6c522d3274fc85681d01571bc` (`exit=87`)
- `pml-sticky-w2x`: `03293b7ba1f0b431536614b75061018cde396ab74cab33122839ab1c954f51da4e7de457ab` (`exit=87`)
- `pml-cow-no-split`: `d960e08c1c4adf79ef0e8920e973f733190877798ea4e661dc429fd87b954bff` (`exit=87`)
- `sxs-preempt-lock-holder`: `325bebad6d6ca25e1ae92695d892e7ab92cbdb001e0adc81bbd75451efbe774c` (`exit=87`)
- `sxs-fd-aba-reuse`: `049bad118ba382b10d3649c141489181d41caec5421bda0485dc48227401a439` (`exit=87`)
- `bnd-grant-bypass`: `6f42226ab017a3cdb9cdaa322b31f605f080a4929038da1e47b31fc2518119b5` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `2cf79761b8fcd9691600287061997ca7d14609d9c8c29e99841ec168f8fb1d89` (`exit=87`)
- `skm-neverallow-bypass`: `442481b100e562441a40c56e759268129da38bb2fadc6f7c674b616c095d5b1c` (`exit=87`)
- `skm-keymint-export-raw`: `3b26c69ecb09bc70750610815495a554735d15615c1983960726df4593eb5f56` (`exit=87`)
- `vfs-ro-write-bypass`: `efa3287ef98f8ea1009dcbb2bdb314c9cd2b985c05aedc6ee5b22a00e17e419d` (`exit=87`)
- `vfs-path-escape-bypass`: `c927f9a7245bb7e8064e7ac071bd77f705ca2b8a828ec09a7391b6b70095b304` (`exit=87`)
- `avb-sig-verify-bypass`: `4bbe0ab35f5452d2179533e96af27ac9b4beff81d0288ef1a93433e6040d2b66` (`exit=87`)
- `avb-rollback-floor-bypass`: `df044ab9aed4e8a5020136d86b71a59de4d314032e2ba9650cb8cf40c26503f7` (`exit=87`)
- `ins-ro-prop-overwrite`: `67f7d5aae25de992d0851e264f059d9a573a4e775ad1f4dabb910214f0aa19da` (`exit=87`)
- `ins-egress-default-bypass`: `fb89ef65508d3bd6104e4e874a7767a0ee963358c30ef059d2c05d306e090d2d` (`exit=87`)
- `bnk-textrel-bypass`: `bf90b10df107a8e48e32d0777d182e9e123c0164e50a22f1d18043f0c0ae88d0` (`exit=87`)
- `bnk-relro-write-bypass`: `c8563d2cc1a5aa8ee8d9a1cd44933ca1f532660a6ab058a34175b30349df7e45` (`exit=87`)
- `zaa-zygote-uid-priv-bypass`: `2940257001cc5f564712e7f165e26167a6f0565f054b77678e0a40b215216af7` (`exit=87`)
- `zaa-apk-downgrade-bypass`: `4a799c0ed90a1d736bb167496172d820f86de9593e975568025370e502f7a21f` (`exit=87`)
- `thl-dmabuf-wx-bypass`: `03e3ec10235a8b22c2538b5d24659f8b8ac3e6e5696e198992f0e2f4af101900` (`exit=87`)
- `thl-conn-egress-bypass`: `f9346330a559ab9ba021e424e23780fd0d01a6b4061738ec5a14997b0ca9e638` (`exit=87`)
- `sys-pms-dangerous-bypass`: `9078904e04d31d6be64f937f3b83a703da7e578c22193a14ea1382986c3fc274` (`exit=87`, `sys.pm_no1 got=1 want=-1913`, `sys.pm_no2 got=1 want=-1913`, `sys.pm_no3 got=1 want=-1913`, `sys.q_den got=13 want=16`, `AIUEOS_M3_SYSTEM_SERVER_LIVE_FAIL`)
- `sys-wms-tapjack-bypass`: `4b468440badd9f4c9d4767f66acad7578c9eb50f94bd5343c14f3b0869c650b8` (`exit=87`, `sys.fc_tj got=195 want=-1935`, `sys.q_den got=15 want=16`, `AIUEOS_M3_SYSTEM_SERVER_LIVE_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `7f96480cd14804c1313c2f0710367f8f8f242323`; ADR 0400 untouched; physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

---

## 1. Delivered Files & Boundary Accounting (2026-12-16, with the C harness)

| Path | Role | LOC / Scope |
|---|---|---|
| `lib/kotoba.aiueos/os/aiueos/native/o1_pmm_vmm_pt_wx.kotoba` | Pure-Kotoba O1 dynamic PMM / VMM / 4 KiB `W^X` PTE & CoW fault policy (8 exports) | Pure Kotoba |
| `lib/kotoba.aiueos/os/aiueos/native/o1_smp_irq_sched.kotoba` | Pure-Kotoba O1 preemptive SMP IRQ, timer tick, IPI & runqueue scheduling transitions (8 exports) | Pure Kotoba |
| `lib/kotoba.aiueos/os/aiueos/native/o1_gki_binder_grant_dispatch.kotoba` | Pure-Kotoba O1 GKI syscall, Binder/Ashmem/KeyMint `kotoba.grant` default-deny & `KOTOBA-296` gate (8 exports) | Pure Kotoba |
| `lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_kernel.ld` | Strict 4 KiB page-aligned `W^X` ELF64 linker script (`PT_LOAD` `R E`, `R`, `RW` + `PT_NOTE` PVH `XEN_ELFNOTE_PHYS32_ENTRY`, asserts `aiueos_m3_bss_end <= 0x200000`) | `74` LOC |
| `lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_entry.S` | Minimal 32-to-64-bit PVH trampoline constructing 4 KiB page tables with hardware `CR0.WP=1` + `EFER.NXE=1` (`RX` `.text`, `R+NX` `.rodata`, `RW+NX` `.data`/`.bss`, unmapped `< 0x100000` null guard) and 32-vector IDT exception stubs | `202` LOC ASM |
| `lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_harness.c` | Minimal freestanding COM1 (`0x3F8`) + `isa-debug-exit` (`0xF4`) harness invoking all `133` pure-Kotoba exports across `145` checks; delegates pass/fail exit code (`0x2a`/`0x2b`) to `o1-oac-stage-verdict` | `187` LOC C (`<= 220`) |
| `lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts` | Pure Node 26 `.mts` Dual-ISA compiler, ELF64 symbol/relocation/`W^X` auditor, linker (`gad` + local `zig`), live KVM/QEMU runner, `--verify-dual-isa-o1`, `--dry-run`, and 11-mutant fail-closed negative controller | Pure `.mts` |
| `lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.test.mts` | `node --test` contract, symbol-collision, `SHT_RELA` + `W^X` auditor, boot-evaluator, Dual-ISA O1 `ET_REL`, and 11-mutant verification suite | Pure `.mts` |
| `lib/kotoba.aiueos/os/aiueos/sonzai-oac/aiueos_kernel_contract.kotoba` | Canonical OaC specification (17 modules, 133 exports, 11 mutants, Dual-ISA O1 contract; generated artifacts synced via `tools/sonzai-aiueos-driver.mts`) | `kotoba/oac/v1` |
| `lib/kotoba.aiueos/docs/aosp-m3-zygote-art-kernel-elf-boot.md` | This verification record and explicit `KOTOBA-296` Claim Ceiling | Docs |

All merged read-only assets (`m1-kernel-link/`, `m2-7735hs-kernel-link/`, `x86_64_7735hs/*.kotoba`, pre-existing `native/*.kotoba`, `aarch64/`, `bin/kotoba`) remain unmodified.

---

## 2. Pinned Dual-ISA Amu Toolchain & All 17 Linked `ELF64 ET_REL` Objects (`133` Exports, `0` Collisions)

- **Dual-ISA Amu Selfhost Compiler (`wave7-amu-98/seed/bootstrap/aarch64-macos/amu-full-root.macho`)**:
  - Size: `4,237,184` bytes
  - SHA-256: `5a861017cdfb715f49d18d3704b1cd48bd8f40fa9d693e9103f6982b0dab7320`
  - Compile flags: `--target {x86_64-aiueos-kernel-v1,aarch64-aiueos-kernel-v1} --artifact object --fuel 4194304`
- **Duplicate-Symbol Audit**: Amu emits only `:export` symbols as `STB_GLOBAL`; private helpers remain local, yielding **`0` duplicate globals** and **`133 / 133`** expected ABI exports across all 17 objects.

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
| 15 | `o1_pmm_vmm_pt_wx.o` (O1 MM) | `246ee94a17539bf1570c3d10fe10d153f755a1e4f8449a1d41df51043ab913b3` | `18,143` | `19,386` | `985aec6b91a9421ad5f3f8b22e725f2ac23ce59fb63d1fbe892f5c3996e4813e` | 8 |
| 16 | `o1_smp_irq_sched.o` (O1 SMP/IRQ) | `a7a07cfb1f1b2beed093310bf03815b5b6e5d2a004c96f0736d8562a6979af09` | `18,220` | `19,477` | `8b37423d9652dfabff67aeb62814ad227cac046c99c3461d8ab84278c259d6c6` | 8 |
| 17 | `o1_gki_binder_grant_dispatch.o` (O1 Grant) | `cab59fc414a4f04c269cb18d049f60db3923114b094e48101d72c5ec6ee317d5` | `18,841` | `20,105` | `8361fd1885e65400009335518c7f3427806b1ad8b2521cf0c72f4454ccb5c4bb` | 8 |
| **Total** | **17 Pure-Kotoba Objects** | — | **`333,740`** | **`354,437`** | — | **133** |

### 2.1 Dual-ISA O1 C-Free Boundary `ELF64 ET_REL` Objects (`x86_64` + `aarch64`)

Verification command: `node lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts --verify-dual-isa-o1`

| Module | `x86_64` (`eMachine=62`) Bytes / `.text` / Relocs | `x86_64` SHA-256 | `aarch64` (`eMachine=183`) Bytes / `.text` / Relocs | `aarch64` SHA-256 | Exports |
|---|---|---|---|---|---:|
| `o1_pmm_vmm_pt_wx` | `19,386` / `18,143` / `8` (type `2`) | `985aec6b91a9421ad5f3f8b22e725f2ac23ce59fb63d1fbe892f5c3996e4813e` | `15,579` / `14,140` / `16` (`275,277`) | `724fcbb13faa529b310ac069fafbb9899c95fb48053b8590686189e734c477a2` | 8 |
| `o1_smp_irq_sched` | `19,477` / `18,220` / `8` (type `2`) | `8b37423d9652dfabff67aeb62814ad227cac046c99c3461d8ab84278c259d6c6` | `15,585` / `14,136` / `16` (`275,277`) | `33d61069183c52fa74732085c71e778290afec55469d44fa4f090be541207661` | 8 |
| `o1_gki_binder_grant_dispatch` | `20,105` / `18,841` / `8` (type `2`) | `8361fd1885e65400009335518c7f3427806b1ad8b2521cf0c72f4454ccb5c4bb` | `16,232` / `14,776` / `16` (`275,277`) | `1e9c1840eee2dbd7e6e3c078ef8b20b4d7dd614f671308ebe801f964f1e33b55` | 8 |
| `generated_contract` (OaC) | `11,499` / `10,193` / `8` (type `2`) | `5ec85c5d18475af33f330e82a606ce5d37e1ead43e7db1130b1e685c73f76383` | `9,570` / `8,068` / `16` (`275,277`) | `8094cfd09a61553544be83d928f89cbb101533212ac17d843a28d27916ca9f0f` | 8 |

- Dual-ISA O1 mutant divergence (`aarch64-aiueos-kernel-v1`): `3 / 3` (`o1-pte-wx` -> `87c02d4b...`, `o1-irq-spurious` -> `b83b3c79...`, `o1-binder-wildcard` -> `5adecb85...`), wrong-machine rejected (`true`), W^X section mutant rejected (`true`).

---

## 3. Measured `KERNEL_M3_7735HS.ELF` Digests, `.text` Composition & `W^X` Audit (2026-12-16, with the C harness; current runs in §0)

Verification command:
```text
node lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts --verify-live --backend both --run-all-mutants
```

| Host / Toolchain | Accel | `KERNEL_M3_7735HS.ELF` Bytes | Pure Kotoba `.text` / Harness `.text` / Entry `.text` | SHA-256 | W^X Audit | Exit | Verdict |
|---|---|---:|---|---|---|---|---|
| `gad` (`clang` + `GNU ld`) | **Hardware KVM (`-enable-kvm`)** | `370,912` | `333,740 B` (`96.05%`) / `12,842 B` / `868 B` | `b32c62c1133f74913eabcd8fcc8e966ec189fda3cd75292c18487fb4c913250d` | PASS (`R E` / `R` / `RW`) | `85` (`0x2a`) | **PASS** |
| Local macOS (`zig` `cc` + `ld.lld`) | TCG (`-machine q35,accel=tcg`) | `415,776` | `333,740 B` (`96.16%`) / `12,475 B` / `868 B` | `c739fe6c1697bf5de7bfd2ad2cfb1f52303e4497f10dc74b48b664779949a2d4` | PASS (`R E` / `R` / `RW`) | `85` (`0x2a`) | **PASS** |

### 3.1 Verbatim `readelf -Wl` (`gad` `KERNEL_M3_7735HS.ELF`)

```text
Elf file type is EXEC (Executable file)
Entry point 0x100000
There are 4 program headers, starting at offset 64

Program Headers:
  Type           Offset   VirtAddr           PhysAddr           FileSiz  MemSiz   Flg Align
  LOAD           0x001000 0x0000000000100000 0x0000000000100000 0x054dc9 0x054dc9 R E 0x1000
  LOAD           0x056000 0x0000000000155000 0x0000000000155000 0x001858 0x001858 R   0x1000
  LOAD           0x058000 0x0000000000157000 0x0000000000157000 0x000578 0x00d208 RW  0x1000
  NOTE           0x056000 0x0000000000155000 0x0000000000155000 0x000014 0x000014 R   0x4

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
  [ 1] .text             PROGBITS        0000000000100000 001000 054dc9 00  AX  0   0 4096
  [ 2] .note.Xen         NOTE            0000000000155000 056000 000014 00   A  0   0  4
  [ 3] .rodata           PROGBITS        0000000000156000 057000 000858 00   A  0   0 4096
  [ 4] .data             PROGBITS        0000000000157000 058000 000578 00  WA  0   0 4096
  [ 5] .bss              NOBITS          0000000000158000 058578 00c208 00  WA  0   0 4096
  [ 6] .symtab           SYMTAB          0000000000000000 058578 001380 18      7  64  8
  [ 7] .strtab           STRTAB          0000000000000000 0598f8 000d64 00      0   0  1
  [ 8] .shstrtab         STRTAB          0000000000000000 05a65c 00003e 00      0   0  1
```

---

## 4. Verbatim Live KVM & QEMU COM1 Serial Transcript

Captured identically from BOTH `gad` KVM (`-enable-kvm -machine q35,accel=kvm -cpu host`) and local macOS QEMU (`-machine q35,accel=tcg`):

```text
AIUEOS_M3_7735HS_BOOT hw_wx=4k_wp_nxe objects=17 exports=133
AIUEOS_M3_M2_HW_OK exports=32
AIUEOS_M3_M2_AOSP_OK exports=32
AIUEOS_M3_BIONIC_ZYGOTE_OK exports=7
AIUEOS_M3_DEX_ART_VM_OK exports=8
AIUEOS_M3_APK_INSTALLER_OK exports=6
AIUEOS_M3_TREBLE_HAL_OK exports=8
AIUEOS_M3_SYSTEM_SERVER_OK exports=8
AIUEOS_M3_SF_LINEAGE_MEIJI_OK exports=8
AIUEOS_M3_O1_BOUNDARY_OK exports=24
AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=145
```

---

## 5. Fail-Closed Negative Mutation Boots (`11 / 11` Trapped on `gad` KVM & Local macOS)

| # | Mutant | Mutation Injected (Isolated Scratch Copy) | Mutant `KERNEL_M3_7735HS.ELF` SHA-256 (`gad`) | W^X Audit | Exit | Observed Fail-Closed Evidence |
|---:|---|---|---|---|---:|---|
| 1 | `zygote-uid-priv` | Weakened Zygote child UID `< 10000` refusal (`-1205` -> `0`) in `aosp_bionic_elf_zygote.kotoba` | `6246d010be82f544ff537d61e48e65c72500fee4a77e53151403f0813f62ba84` | PASS | `87` | `AIUEOS_M3_MISMATCH zyg.uid_deny got=0 want=-1205`, `AIUEOS_M3_ZYGOTE_PRIV_FAIL`, `AIUEOS_M3_BIONIC_ZYGOTE_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=145` |
| 2 | `dex-unknown-op` | Weakened Dalvik VM unknown opcode refusal (`-2109` -> `0`) in `aosp_dex_art_vm.kotoba` | `5c2762aa1855ff783509eb5d9fc9d4c76b1d8611a501e763e16ee1a2b74db989` | PASS | `87` | `AIUEOS_M3_MISMATCH dex.bad_op got=0 want=-2109`, `AIUEOS_M3_DEX_ART_VM_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=145` |
| 3 | `dex-fuel-exhaust` | Weakened Dalvik VM fuel exhaustion refusal (`-2104` -> `0`) in `aosp_dex_art_vm.kotoba` | `906235cd3ec57b523326938bf0d0e8650f371e4e8d1ec6f665a1290e78a511d2` | PASS | `87` | `AIUEOS_M3_MISMATCH dex.fuel_out got=0 want=-2104`, `AIUEOS_M3_DEX_ART_VM_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=145` |
| 4 | `apk-v1-only` | Weakened APK v1-only JAR signing refusal (`-3010` -> `2`) in `aosp_apk_pkg_installer.kotoba` | `b09106db49395235a089b666265bfb635c319d5df7c72d5e627662d1b9d29aa2` | PASS | `87` | `AIUEOS_M3_MISMATCH apk.v1_deny got=2 want=-3010`, `AIUEOS_M3_APK_INSTALLER_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=145` |
| 5 | `treble-vintf-domain` | Weakened Treble VINTF domain mismatch refusal (`-502` -> `1024`) in `aosp_treble_hal_vintf.kotoba` | `d82f792df1f3a2d4e38e18872a8d1c291e736a4e449a549bb106fad1d1b87e13` | PASS | `87` | `AIUEOS_M3_MISMATCH vn.dom_deny got=1024 want=-502`, `AIUEOS_M3_TREBLE_HAL_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=145` |
| 6 | `elf-wx-rwx` | Mutated `PT_LOAD[0]` `p_flags` from `R E` (`0x5`) to `RWE` (`0x7`) | `e5eee927efd5741842561cb8972bae91972fbf9a469af9d2930dc0f1a9b0e5db` | **FAIL** | `-1` | Blocked pre-boot: `W^X VIOLATION: PT_LOAD[0] has both PF_W and PF_X (flags=0x7)` |
| 7 | `gpt-crc32` | Weakened GPT CRC32 mismatch `-324` -> `14` in `nvme_gpt14.kotoba` | `4996ad119c719b47958572dc150696674cba75b5c0f3a514ef2f004ad21050f2` | PASS | `87` | `AIUEOS_M3_MISMATCH gpt.crc_deny got=14 want=-324`, `AIUEOS_M3_M2_HW_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=145` |
| 8 | `amdgpu-bar-wx` | Weakened AMDGPU BAR `PROT_EXEC` W^X refusal (`-520` -> `0`) in `gpu_gop_amdgpu_hid.kotoba` | `0607d91fb0fe1d7e0c2e622fc7c9d20f60a35129a82b4b3e910ab1f4718c55c5` | PASS | `87` | `AIUEOS_M3_MISMATCH amd.bar_wx got=0 want=-520`, `AIUEOS_M3_M2_HW_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=145` |
| 9 | `o1-pte-wx` | Weakened O1 PTE `PROT_WRITE \| PROT_EXEC` W^X refusal (`-603` -> `0`) in `o1_pmm_vmm_pt_wx.kotoba` | `9e933dba2b314fefd5cfc09a4646e54c65f304045b62d1d1635c979609df5b6a` | PASS | `87` | `AIUEOS_M3_MISMATCH o1.pwx_deny got=0 want=-603`, `AIUEOS_M3_MISMATCH o1.mms_x64 got=-603 want=0`, `AIUEOS_M3_O1_BOUNDARY_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=145` |
| 10 | `o1-irq-spurious` | Weakened O1 spurious IRQ refusal (`-701` -> `0`) in `o1_smp_irq_sched.kotoba` | `d66b382ef242c657e861547921459ca47528b8ff8ba15a9e4151463b9b2761da` | PASS | `87` | `AIUEOS_M3_MISMATCH o1.irq_spur got=0 want=-701`, `AIUEOS_M3_O1_BOUNDARY_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=145` |
| 11 | `o1-binder-wildcard` | Weakened O1 Binder wildcard grant default-deny refusal (`-220` -> `1`) in `o1_gki_binder_grant_dispatch.kotoba` | `aab33e39bd707493f8160c461ab7909b8c775c07e85e2cb5d0a1050e492974c1` | PASS | `87` | `AIUEOS_M3_MISMATCH o1.bnd_wc got=1 want=-220`, `AIUEOS_M3_O1_BOUNDARY_FAIL`, `AIUEOS_M3_7735HS_FAIL checks=145` |

---

## 6. Source-Pin & OaC Drift Audits

- `python3 scripts/check-library-local-changes-pins.py --root lib/kotoba.aiueos --manifest lib/kotoba.aiueos/local-changes.json` -> `PASS_SOURCE_PIN_AUDIT`.
- `node tools/sonzai-aiueos-driver.mts --check --json` -> `ok=true`, Ontology CID `bafyreid6hkit6o7zx3ql65zbrwqgyq2u56kn4qe32j5trwyajfaw323lai`, `drifted=[]`.

---

## 7. `KOTOBA-296` Claim Ceiling (Explicit Physical Hardware Boundary)

- **`physicalScorePct = 0`**
- **`strictHardwareVerified = false`**
- **`requiresOwnerPhysicalGate = true`**
- **`devicePassCounted = false`**

**What this milestone proves**:
1. All 17 Amu-compiled pure-Kotoba `ELF64 ET_REL` objects (8 M2/L1–L4 objects + 6 M3 L5–L9 AOSP objects + 3 O1 C-free kernel boundary objects = 133 exported C-ABI symbols) link cleanly with zero duplicate globals into a single 64-bit `W^X` (`4 KiB` `PT_LOAD`, `CR0.WP=1`, `EFER.NXE=1`) `KERNEL_M3_7735HS.ELF`.
2. The 3 O1 pure-Kotoba modules + generated OaC contract compile cleanly via pinned Amu selfhost to BOTH `x86_64-aiueos-kernel-v1` and `aarch64-aiueos-kernel-v1` `ELF64 ET_REL` objects (`SHT_RELA` + `W^X` clean) with `3/3` mutant hash divergence on AArch64.
3. `KERNEL_M3_7735HS.ELF` boots LIVE on bare-metal KVM node `gad` (`qemu-system-x86_64 -enable-kvm -machine q35,accel=kvm -cpu host`) and local macOS QEMU (`accel=tcg`), executing all 133 exported pure-Kotoba symbols across 145 checks with `11 / 11` fail-closed negative mutation traps. Since KOTOBA-1045 the harness is Kotoba too and the image has no C (`99.78%` Amu-compiled `.text`); `m3_entry.S` remains (§0).

**What this milestone does NOT claim**:
- An assembly-free kernel: `m3_entry.S` (`217` code lines) stays, for the reasons in §0.
- Any physical hardware boot, flashing, or live MMIO/DMA execution on physical AMD Ryzen 7 7735HS hardware (`7735hs-609d34` and `glkvm.local` were NOT touched; `physicalScorePct = 0`, `strictHardwareVerified = false`, `requiresOwnerPhysicalGate = true`).
- Real cryptographic APK/AVB RSA/ML-DSA verification, physical NVMe/NIC/AMDGPU register I/O, or Android CTS/VTS certification.

### 0.15 KOTOBA-1045 gap node `os-webview`: live `.bss`-backed WebView policy, sandbox, Green-Cross egress, SSRF & IPC engine (2027-01-01)

`native/o1_webview_live.kotoba` (`446` lines, `42,787 B` `.o`, `41,109 B` `.text`, `8` exports: `o1_wvw_init`, `o1_wvw_create`, `o1_wvw_policy`, `o1_wvw_navigate`, `o1_wvw_storage`, `o1_wvw_ipc_open`, `o1_wvw_ipc_send`, `o1_wvw_query`; `2 x 4096 B = 8 KiB` static `.bss` via Amu ADR 0385/0387) adds a live pure-Kotoba WebView policy and IPC layer on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `214 / 220` code lines, `m3_kernel.ld` unchanged at `0x400000`): isolated renderer UID/process enforcement, minimum provider version floor (`157` rejecting stock `149`), fail-closed `file://` / mixed-content / `http://` / `javascript:` refusal, Green-Cross default-egress-off and origin allowlist gate, IPv4 SSRF refusal (unspecified, RFC1918, loopback, CGNAT, link-local/metadata, multicast/reserved), site-isolation origin pinning, per-`(uid, origin)` partitioned cookie-jar epoch storage, ADR-0093 secret capability/storage/payload guards, and bounded host-bridge IPC channels with post-kill use-after-destroy refusal.

**Honest boundary**: this module is the freestanding pure-Kotoba M3 WebView *policy, sandbox, origin-isolation, egress, and IPC* layer only — it is **not** a Chromium/Blink/V8 rendering engine, does not claim HTML/CSS/JS execution or TLS sockets, and is explicitly distinct from Awai OS RC147 WebView 157 (`157.0.8103.78`) and stock AOSP WebView 149.

Stage `wvw` (`m3-wvw-stage.mts` -> `harness/m3_harness_wvw_a.kotoba`, `20,788 B` `.text`, stage bit `23`, required mask `16777215`, `70` sequential checks) brings the total to `checks=773` and prints `AIUEOS_M3_WEBVIEW_LIVE_OK exports=8`. Execution spans `pt0 + pt1` (`aiueos_m3_bss_end = 0x266000`, `1,640.00 KiB` headroom below `0x400000`). `sonzai-aiueos-driver` is synced to all `36` mutants (`wvw-egress-default-bypass`, `wvw-ssrf-private-bypass` added; `ontologyCid`: `bafyreihe2nuccyerq6ivn6ptz2y2rx6b3xhlixkgqbnmngimy27uymidsm`, `moduleCount=17`, `totalExports=133`, `mutantCount=36`, `drifted=[]`).

**Runs (2027-01-01, `gad@gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `7f96480cd14804c1313c2f0710367f8f8f242323` `sha256=f1356065da72e372581d2596aab72a005ab154d7341d9054a2b231a572b71764`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `1,302,296 B` / `aiueos_m3_bss_end = 0x266000` (`0x236000 + 0x2fb00`, 4 KiB-aligned, `1,640.00 KiB` headroom below `0x400000`, live across `pt1`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `070b7f60f6c76bdb90d3c8e9074b581ff59213d0baa568a95759e64148b63b22` |
| Amu `.text` / entry `.text` | `333,740 + 926,968 B` (`99.92%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=773` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`; `o1_webview_live.kotoba` itself is x86_64-only under Amu `7f96480c`, reporting `E7102 detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad@gad` KVM | `36 / 36` (`elf-wx-rwx` rejected pre-boot with `wxOk=false`; remaining `35` `exit=87`) |

All `36 / 36` mutant SHA-256 digests (`gad@gad` KVM):
- `zygote-uid-priv`: `36245c848b8c6b0f6fe9f498917730c11e48b12780cef9e73d7f9cdbfaf750b8` (`exit=87`)
- `dex-unknown-op`: `97d661f76a55d7db85facb5168ac224c02e696671a2c3a9211e9bf4f2791effa` (`exit=87`)
- `dex-fuel-exhaust`: `ce50bd55f5773d6d5c1225c705090cd0af3704498985d39311debe901146645e` (`exit=87`)
- `apk-v1-only`: `87db9a40c8f09baee5946070e686cc31c33af07aeb006527a37ad817eefa43c4` (`exit=87`)
- `treble-vintf-domain`: `6ee7a5cf006ba18e921ffc6af16589aaa3179fd074814b7b1c0c12ab908d9ae2` (`exit=87`)
- `elf-wx-rwx`: `6259e1a9b0b3821f3dfa967d97e8bfe08eb1152785a9fee4495d717262794f29` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `1054b7e3419e45a568177d3c36fa2f05f993b2b555748c291f16a9050fdcfa3c` (`exit=87`)
- `amdgpu-bar-wx`: `a0540def497f9142b74acfefff0d89cef9efa6789deaff9125c914d597fb1190` (`exit=87`)
- `o1-pte-wx`: `a0779690a1af5546cb648e59b14426bb574547d8925d48bfff7abaae05cf6931` (`exit=87`)
- `o1-irq-spurious`: `d2b4656502d75cc53a7d02acd2ea2aed4f159763025e218cfdd85c5d162e8b18` (`exit=87`)
- `o1-binder-wildcard`: `6ff966a502174fde259be267959271b1ce7482609ff2b43023a3eb5aee49585d` (`exit=87`)
- `pmw-overlap-accept`: `8316e6ab0dc09236b4e4afa3a6ede10f94447bf3cf417e6f48372b61c856ca24` (`exit=87`)
- `pml-sticky-w2x`: `f282672a83c3e25c7303600c23aba619b16c0b9b187e1fce5bdba6d720401e70` (`exit=87`)
- `pml-cow-no-split`: `a66272b96e6463c9a72bd10d929fd2758deec0a6cef9aa2a3a2b6113319d27fb` (`exit=87`)
- `sxs-preempt-lock-holder`: `0c9dfa653d492ce572a8e697f504c3ac6bb413ab0068d1204de942846a9495d0` (`exit=87`)
- `sxs-fd-aba-reuse`: `27b20f2ab0bedb727e04ca3761615bf71e981e09f742726ae3a2885b292a0257` (`exit=87`)
- `bnd-grant-bypass`: `2a5498fbc6d016bee8bd4420497bf57814ebe99a52e88a9a0da64eda349112f1` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `b811bd1fd2457ff02183eb71209bc4266cc1ac8026237afa0e1775d0a86d7e07` (`exit=87`)
- `skm-neverallow-bypass`: `6aca945ce77c6064cdd33758a81c4943121182ed466fa1ba2296fd22f7f0ccf5` (`exit=87`)
- `skm-keymint-export-raw`: `cb5bdaef72b5978a27b49d713e374d99c7131ef6e037fa81658b6693ca54aaf3` (`exit=87`)
- `vfs-ro-write-bypass`: `e8506a91b5618c8b1566ef3a2c8b2a70802ef26ef2c7a9725f81557076151abf` (`exit=87`)
- `vfs-path-escape-bypass`: `0416563601505ab3f01e0698c51ce1ec16115cdc47f95497b99ef02989f44ea0` (`exit=87`)
- `avb-sig-verify-bypass`: `797fc3db72b6cf7e4f6e480755414dfd5b1d60273c4a5f7a9a9e8ff418f2acdb` (`exit=87`)
- `avb-rollback-floor-bypass`: `8640d3707eb63ebb3998621509f59a6723d9d6b04f7ea03fb4435dc3407c3003` (`exit=87`)
- `ins-ro-prop-overwrite`: `948b6d42a59c86ac57fba680117715f527289b94da0493086313736d3c66f8fa` (`exit=87`)
- `ins-egress-default-bypass`: `4e5744d34767a652a4d2e67a188ad6627889d14ec38b6cd14fa8541e2efe4cfb` (`exit=87`)
- `bnk-textrel-bypass`: `1c8939fa01d51a7ac3222966840a5e3ab2d458ce6caca2e66cfb877d278c45db` (`exit=87`)
- `bnk-relro-write-bypass`: `d26dc96c54799b3245ccacd90b9b909682a96f47d569b0e735f4956fadfb51db` (`exit=87`)
- `zaa-zygote-uid-priv-bypass`: `d6fc76dd3a2d00d7dbe3514b7f8c5a664743bed841fb2023d38cce9aa24e9088` (`exit=87`)
- `zaa-apk-downgrade-bypass`: `ec59909a065aea01c7e7cacd29dff877685649276de87939584f5f967c8ef717` (`exit=87`)
- `thl-dmabuf-wx-bypass`: `53c48217c69ae3945e2ff367bbaf3e8cc6172e095d0e0b3790dfdf17b54138fb` (`exit=87`)
- `thl-conn-egress-bypass`: `b2d17fd373dad4d4cbd7cbcbf4e70a450bdb4622bb34f805ece60913a981da99` (`exit=87`)
- `sys-pms-dangerous-bypass`: `381b8f91777210bd4a45556322758331329f29c3d3290192980ef84bce55700e` (`exit=87`)
- `sys-wms-tapjack-bypass`: `0c1fcfa2b793fcc57e8cb613189f7206029886ab28f1a8bedc5fd23b31f6ac24` (`exit=87`)
- `wvw-egress-default-bypass`: `e2e4ee91217c3b9808d9f7ccdfd50ce59c886d0939153299f530d1e7eaed5acd` (`exit=87`, `AIUEOS_M3_MISMATCH wvw.nv_eoff got=7001 want=-2022`, `AIUEOS_M3_MISMATCH wvw.nv_unll got=-2023 want=-2022`, `AIUEOS_M3_MISMATCH wvw.nv_off2 got=7001 want=-2022`, `AIUEOS_M3_WEBVIEW_LIVE_FAIL`)
- `wvw-ssrf-private-bypass`: `9cfdc6a20a173d88708cdd94cac1bcd7f031fb61d525e64867049927f5509ca6` (`exit=87`, `AIUEOS_M3_MISMATCH wvw.ss_127 got=65 want=-2021`, `AIUEOS_M3_MISMATCH wvw.ss_meta got=130 want=-2021`, `AIUEOS_M3_MISMATCH wvw.nv_ssrf got=-2022 want=-2021`, `AIUEOS_M3_WEBVIEW_LIVE_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `7f96480cd14804c1313c2f0710367f8f8f242323`; ADR 0400 untouched; physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.16 KOTOBA-1045 gap node `os-awai-apps`: live `.bss`-backed Awai/Meiji app admission, Gate K11 catalog & `kotoba.grant` router (2027-01-01)

`native/o1_awai_apps_live.kotoba` (`480` lines, `45,516 B` `.o`, `43,847 B` `.text`, `8` exports: `o1_awa_init`, `o1_awa_catalog`, `o1_awa_register`, `o1_awa_grant`, `o1_awa_launch`, `o1_awa_route`, `o1_awa_ctl`, `o1_awa_query`; `2 x 4096 B = 8 KiB` static `.bss` via Amu ADR 0385/0387) adds a live pure-Kotoba Awai/Meiji app policy engine on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `214 / 220` code lines, `m3_kernel.ld` unchanged at `0x400000`): Store catalog registration with Gate K11 artifact presence & Green-Cross review enforcement, PQ-hybrid signature floor (`ML-DSA-65 + Ed25519 = 2`, rejecting unsigned `0` and classical-only `1`), anti-rollback floor, ADR-0093 secret capability/prompt/raw guards, Awai Home / Manimani Bots launcher pinning, isolated `kotoba.grant` sessions, Meiji/OSDK `ConfirmationPolicy` routing with `AWAI-4100` research-model refusal, and package kill-switch revocation with ABA generation bumps.

**Honest boundary (Gate K11)**: this module is the freestanding pure-Kotoba M3 Awai/Meiji app admission, signature, grant-isolation, and Store/Home/Itonami launch *policy* layer only — it is **not** installed RC147 Android `.apk` artifacts (caught as missing by Gate K11), and makes no Android APK build/install or Cuttlefish launch claims.

Stage `awa` (`m3-awa-stage.mts` -> `harness/m3_harness_awa_a.kotoba`, `20,402 B` `.text`, stage bit `24`, required mask `33554431`, `69` sequential checks) brings the total to `checks=842` and prints `AIUEOS_M3_AWAI_APPS_LIVE_OK exports=8`. Execution spans `pt0 + pt1` (`aiueos_m3_bss_end = 0x277000`, `1,572.00 KiB` headroom below `0x400000`). `sonzai-aiueos-driver` is synced to all `38` mutants (`awa-pq-sig-bypass`, `awa-grant-isolation-bypass` added; `ontologyCid`: `bafyreib4snblgogsvhnh24c2lovph7nzpha7z7q6wrpdc43rpe3e4phc3m`, `moduleCount=17`, `totalExports=133`, `mutantCount=38`, `drifted=[]`).

**Runs (2027-01-01, `gad@gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `7f96480cd14804c1313c2f0710367f8f8f242323` `sha256=f1356065da72e372581d2596aab72a005ab154d7341d9054a2b231a572b71764`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `1,364,368 B` / `aiueos_m3_bss_end = 0x277000` (`0x245000 + 0x31b00`, 4 KiB-aligned, `1,572.00 KiB` headroom below `0x400000`, live across `pt1`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `465d692eef489734368d07d3d11e5a95f5ac46976112295440cf7942426e8b4c` |
| Amu `.text` / entry `.text` | `333,740 + 991,548 B` (`99.93%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=842` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`; `o1_awai_apps_live.kotoba` itself is x86_64-only under Amu `7f96480c`, reporting `E7102 detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad@gad` KVM | `38 / 38` (`elf-wx-rwx` rejected pre-boot with `wxOk=false`; remaining `37` `exit=87`) |

All `38 / 38` mutant SHA-256 digests (`gad@gad` KVM):
- `zygote-uid-priv`: `c97bcb35ae0496bb83b50b6d287b3aaa76fc509024e7131371dc1c1e6c99988b` (`exit=87`)
- `dex-unknown-op`: `2804c2cfb40cc49a05a22873f94802b07d6d932783a605db1bece24fb682e683` (`exit=87`)
- `dex-fuel-exhaust`: `daa2412db4044f061a6aecd81c07cfe7183045ab7b5c06082925f070ff207006` (`exit=87`)
- `apk-v1-only`: `f85fd7d501e9ec2db4f5d03a6d097a08f172b3a35015f79fcf2ef4d5b0fe4e37` (`exit=87`)
- `treble-vintf-domain`: `88908853238b76b006b67744dc1c001814727bca749995ef7b1e76797d176031` (`exit=87`)
- `elf-wx-rwx`: `0eb3b26a6ae7cb0a5b89ff44e671f9c889352e596b124c9f9d4a2fe42b320ab3` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `07a163f112c2dd0bd54bfc23f666bf6ff319c390b64b66bedae511ad0a057f04` (`exit=87`)
- `amdgpu-bar-wx`: `e403b69759888e6412e2cd327297c1f5d6cebf3fdda46490b3f5df55e9139721` (`exit=87`)
- `o1-pte-wx`: `a5398f59e08a592bc21812bea9814070193c287eda58c39841dd524b478ae6aa` (`exit=87`)
- `o1-irq-spurious`: `1a82de2ba703935e06c9cc217668a5bb93b772e915c1ad9fbe7b8c8d8674afa6` (`exit=87`)
- `o1-binder-wildcard`: `ea39d4085ab6dc58f523e8cca649a7ea215a4aa68122d6dcac2ba67c12f653dc` (`exit=87`)
- `pmw-overlap-accept`: `16441cb1dc02e4a8d53f5bee46ab514639ae0c9a74916c860db48a16c091e212` (`exit=87`)
- `pml-sticky-w2x`: `014ee65e9e208af11412f43d6d4cd0d4c0118ee98fc14c72ec971370b511b64d` (`exit=87`)
- `pml-cow-no-split`: `1d13444ebc9e597a4e21041b34603c3bef874255bdabe1826cf23d03afd8984f` (`exit=87`)
- `sxs-preempt-lock-holder`: `30798028c8205081b4f40471f07a186b21795b61884d9368f503af39cfb20933` (`exit=87`)
- `sxs-fd-aba-reuse`: `301745e00c3c9cbcc4a01b63335722c661e208feb4be8559e34f2c9f55c15845` (`exit=87`)
- `bnd-grant-bypass`: `a49577a90db5b2feb6bdcd53ec1b265018de1083310a15acf6ff655f2385a3d5` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `4afd6a3bd198d1fdb4fb1f53f9dc4a75c2c764aeb226496aa9d762bc5957b6ea` (`exit=87`)
- `skm-neverallow-bypass`: `6da2f8a764c8b0606079c8aba7bea777faafac8bfe705b8c45e12448116b3f8e` (`exit=87`)
- `skm-keymint-export-raw`: `d24c624246785c9da6123720980db748ee7ca456d98200cc71f50d6039faf904` (`exit=87`)
- `vfs-ro-write-bypass`: `95d3b7fb3283ac1a551a434d586c02f91abf7526775afda6f61167817286557d` (`exit=87`)
- `vfs-path-escape-bypass`: `af46f0e976bcfb5b9214e952e521ac9fd11d7962d6c11f96bb34be6c5658e454` (`exit=87`)
- `avb-sig-verify-bypass`: `7968c2f69b226d864c32f48336f238524b8b88bc6acaa7362ff84ef7c8d8cf75` (`exit=87`)
- `avb-rollback-floor-bypass`: `99dc2f76ab47bb8da4d779efa509a6d5660fce0c3871d60229b984afb0777bc9` (`exit=87`)
- `ins-ro-prop-overwrite`: `aadf5f8b71efe1024b1155037a26901576d0fd22108d56fd3e100a967bddc76a` (`exit=87`)
- `ins-egress-default-bypass`: `d5c42cf48762205d6e42aa322202e47fce1a2395dafca092ec2f88822aa8cb4d` (`exit=87`)
- `bnk-textrel-bypass`: `2815b7eabfb9ab0a08dbfc6b4c6bc4e6c345b9a709b1a050e2e0a340b84123d8` (`exit=87`)
- `bnk-relro-write-bypass`: `f4740cdf2de5e6bf70dd11904730b69eab0de898130eff6a10e82fcc35b6d4a7` (`exit=87`)
- `zaa-zygote-uid-priv-bypass`: `c92711440436a9cdbf79139b0669f42857771f8c54b1a4556d706b4a843351d5` (`exit=87`)
- `zaa-apk-downgrade-bypass`: `3262d94eb27fb3020becf930bdd98b1c6378925dd072d02296f37475a99fa165` (`exit=87`)
- `thl-dmabuf-wx-bypass`: `2b4b8c47d5e31acf78531266d1fb7673481a1efd222200060a465ea9a1ec1f1a` (`exit=87`)
- `thl-conn-egress-bypass`: `11d33daecdc4afa50a3df6a13dfb127d951245e17da2b82289ba17fb328933f8` (`exit=87`)
- `sys-pms-dangerous-bypass`: `fd44b88d62ef7151d201ad073648e6a919e2db14dbf972e0bba95afe1a54febb` (`exit=87`)
- `sys-wms-tapjack-bypass`: `c410327ef385f02044a0b43af574539d2e2ec16a737bafeaea9639fdb69b22eb` (`exit=87`)
- `wvw-egress-default-bypass`: `bb3ebedb3a00a0b48d310ec23fae01c4c0f9059b36cc546d4d82ad235990a122` (`exit=87`)
- `wvw-ssrf-private-bypass`: `987a2b6a829cbd0e9662f59b02cda51a150b96c707f7d036516f4d74940f6939` (`exit=87`)
- `awa-pq-sig-bypass`: `25d155b14a68b16238515de42200aa272ebe22bc68b8b26372123c8fe7ca9438` (`exit=87`, `AIUEOS_M3_MISMATCH awa.rg_usig got=65 want=-2111`, `AIUEOS_M3_MISMATCH awa.rg_cls got=130 want=-2111`, `AIUEOS_M3_AWAI_APPS_LIVE_FAIL`)
- `awa-grant-isolation-bypass`: `cd6679abd4ce1fb90aa72e3a705ff06f393118c80cfd39645837d3caf597ebb5` (`exit=87`, `AIUEOS_M3_MISMATCH awa.rt_hno got=1 want=-2133`, `AIUEOS_M3_MISMATCH awa.rt_negr got=3 want=-2133`, `AIUEOS_M3_MISMATCH awa.rt_ncrd got=3 want=-2133`, `AIUEOS_M3_AWAI_APPS_LIVE_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `7f96480cd14804c1313c2f0710367f8f8f242323`; ADR 0400 untouched; physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.17 KOTOBA-1045 gap node `os-ext-native-libs`: live `.bss`-backed external native library admission, 7-bit hardening, Hermes deny & seccomp/JNI sandbox (2027-01-01)

`native/o1_ext_native_libs_live.kotoba` (`422` lines, `39,500 B` `.o`, `37,835 B` `.text`, `8` exports: `o1_enl_init`, `o1_enl_ndk_sym`, `o1_enl_admit`, `o1_enl_bind`, `o1_enl_call`, `o1_enl_fuel`, `o1_enl_revoke`, `o1_enl_query`; `2 x 4096 B = 8 KiB` static `.bss` via Amu ADR 0385/0387) adds the final unblocked rank 29 FRT gap node on the M3 boot path with zero C and zero assembly (`m3_entry.S` unchanged at `214 / 220` code lines, `m3_kernel.ld` unchanged at `0x400000`): NDK public symbol allowlist (refusing private/grey-list symbols), `KOTOBA-262` hard-deny of Hermes/unapproved runtimes, SHA/ABI/API-floor validation, 7-bit ELF & supply-chain hardening gate (`WX_CLEAN|NX_STACK|FULL_RELRO|NO_TEXTREL|CFI_OR_BTI|PQ_SIG|LICENSE_OK`), ADR-0093 secret capability/pointer guards, strict seccomp + egress-off sandbox binding, bounded fuel accounting, and kill-switch revocation / unload with ABA generation bumps.

**Honest boundary**: this module is the freestanding pure-Kotoba M3 external-native-library admission and sandbox containment *policy & runtime* layer only — it does **not** load or execute real third-party C/C++/Rust `.so` binaries (Skia, SQLite, BoringSSL, Vulkan ICDs, codecs, or hardware DSP/GPU blobs).

Stage `enl` (`m3-enl-stage.mts` -> `harness/m3_harness_enl_a.kotoba`, `18,945 B` `.text`, stage bit `25`, required mask `67108863`, `65` sequential checks; `m3_harness_chain_a.kotoba` now holds `16 / 16` externs, so any future stage bit `26+` will add a second chain shim) brings the total to `checks=907` and prints `AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_OK exports=8`. Execution spans `pt0 + pt1` (`aiueos_m3_bss_end = 0x287000`, `1,508.00 KiB` headroom below `0x400000`). `sonzai-aiueos-driver` is synced to all `40` mutants (`enl-hardening-bypass`, `enl-seccomp-escape-bypass` added; `ontologyCid`: `bafyreiffqselfoqvq6svz2n42pdy4mjwxos7btlrfb3bah4bactt345e6q`, `moduleCount=17`, `totalExports=133`, `mutantCount=40`, `drifted=[]`).

**Runs (2027-01-01, `gad@gad` KVM `-enable-kvm -machine q35,accel=kvm -cpu host`, Amu `7f96480cd14804c1313c2f0710367f8f8f242323` `sha256=f1356065da72e372581d2596aab72a005ab154d7341d9054a2b231a572b71764`).**

| Metric | Value |
|---|---|
| ELF size / `.bss` end | `1,422,344 B` / `aiueos_m3_bss_end = 0x287000` (`0x253000 + 0x33b00`, 4 KiB-aligned, `1,508.00 KiB` headroom below `0x400000`, live across `pt1`) |
| Positive `KERNEL_M3_7735HS.ELF` SHA-256 | `30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8` |
| Amu `.text` / entry `.text` | `333,740 + 1,048,659 B` (`99.93%`) / `980 B` |
| Positive exit / checks | `85` PASS / `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=907` |
| W^X segments | `LOAD[0]` `R E`, `LOAD[1]` `R`, `LOAD[2]` `RW`, `NOTE` `R` |
| No-NIC negative control | TRAPPED, exit `87`, `drv.probe got=-1101` |
| Dual-ISA O1 check | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`; `o1_ext_native_libs_live.kotoba` itself is x86_64-only under Amu `7f96480c`, reporting `E7102 detail 1` on `aarch64-aiueos-kernel-v1`) |
| Mutants trapped on `gad@gad` KVM | `40 / 40` (`elf-wx-rwx` rejected pre-boot with `wxOk=false`; remaining `39` `exit=87`) |

All `40 / 40` mutant SHA-256 digests (`gad@gad` KVM):
- `zygote-uid-priv`: `ce3e6bd0f0ccbde60efdeaf6c3efafb9811a457b17d93f179c865ce45fe46b09` (`exit=87`)
- `dex-unknown-op`: `c55c6ae2add836c43d7b4481d14fa15ad2d578f0686b80633f4dc2e6fc8d138b` (`exit=87`)
- `dex-fuel-exhaust`: `f1ebf4ec36f727a339d817fb7c54e47b4ffafe639ab8957748f983d3bceb50ba` (`exit=87`)
- `apk-v1-only`: `e603266a6279e51ae18ba39a1d9072a8bc03fe073a1c28704bad40480501bf83` (`exit=87`)
- `treble-vintf-domain`: `a699d370d40e2b92b54a23242aa2f2c38be889dae707504bcb99f138be4dba0a` (`exit=87`)
- `elf-wx-rwx`: `2dff8e392686b99ce035c97f9fbb3a231caabe6555aa3ad5103c711871bb2ce6` (pre-boot W^X reject, `wxOk=false`)
- `gpt-crc32`: `0aa8eea5d34593e8636181dc37d94a07b4bb4bdfb5487b330c70eebc1b4c2a49` (`exit=87`)
- `amdgpu-bar-wx`: `41816f267098f458ea489791a9d45337df92c87895feaa035d4a9c2fe14329ab` (`exit=87`)
- `o1-pte-wx`: `e042a7b0c817132eca2531345e6797b4f91890d4be4491e40eda7d6b1424bd44` (`exit=87`)
- `o1-irq-spurious`: `61d9465c4e03a8ec5f7a073be3fa9b61f4e89908bb7975380023a302a316dc07` (`exit=87`)
- `o1-binder-wildcard`: `c74915a13ce9077ba9f66deba2c2d6b6bc3b97af53f5c176858376b6dc0fcbee` (`exit=87`)
- `pmw-overlap-accept`: `ecbd7f441e46b804a31b3effc8b34da65d10ebfbbbab9653c072b56ad4137119` (`exit=87`)
- `pml-sticky-w2x`: `12b1ee1f5881fe3f2f1bf15d070fd609a7d72c23c45a4491ffca1f50c97e504f` (`exit=87`)
- `pml-cow-no-split`: `4ae482c10f1d14120a5b34aede2f3f80a8454ecf337c63a5671aac8f03a5a725` (`exit=87`)
- `sxs-preempt-lock-holder`: `486150bde6e13ffcbf47e9ca96523c107ecd6eaaeed4335288f73d20332df79d` (`exit=87`)
- `sxs-fd-aba-reuse`: `5941205c2a3a3abf457e58a73bce5aa4139c92a05475af075b2cc7e416f18479` (`exit=87`)
- `bnd-grant-bypass`: `a3dc0d38d73e17585a492e76779689ab5da6ed870a8f0ec882f84f45b883b9a4` (`exit=87`)
- `bnd-ashmem-purge-pinned`: `31ea21dfcfca1a935cf78481b61cbca64917027225b4d555cc8b6b0f712f3c53` (`exit=87`)
- `skm-neverallow-bypass`: `e74fa1203ce846886e7519b475c2be93519175ffcec3191c090e545d1ad66072` (`exit=87`)
- `skm-keymint-export-raw`: `6a3cdf0fb4a725fdba0f93df49cbe03c2e1a9a10a4f642553b0bca8747d3ea93` (`exit=87`)
- `vfs-ro-write-bypass`: `53d935ae13ec6f3ea015951112483474d779da0b7d751ae62b265ea348e0c470` (`exit=87`)
- `vfs-path-escape-bypass`: `5b9f090ffe0e7ff0e350d108a229f8668d82307b77ae32b569e763b9bb62c06d` (`exit=87`)
- `avb-sig-verify-bypass`: `5c0773e001224008225ca2b5d8f2a0d5d623bbe257b94af143d8e26b12354f88` (`exit=87`)
- `avb-rollback-floor-bypass`: `2bc6945e26a9b997a9cabc874e771e3aebab8cdc1d41a362a5637ee0e16f8167` (`exit=87`)
- `ins-ro-prop-overwrite`: `f446768ef4d21f5a3039acc695c5ba0d10e5f0be186fadf2ef67b09854829b4a` (`exit=87`)
- `ins-egress-default-bypass`: `a838b5dd2c70e4693bf113163c3c1afb4130eaaf1411f6770a6c4aed6f8d686f` (`exit=87`)
- `bnk-textrel-bypass`: `56eb258e72aad89f6bd761a7e816220c57b8e9f7da372ad5fad02436a479c023` (`exit=87`)
- `bnk-relro-write-bypass`: `093f81cd7ada3a3dc4f5c42da0d24b754e8d22b5ece14e3f9022fb5acebf6836` (`exit=87`)
- `zaa-zygote-uid-priv-bypass`: `869791b27c112f0be3a13123ec418dc9928e74f09fcc38e44226e0a52cfca2de` (`exit=87`)
- `zaa-apk-downgrade-bypass`: `c84a1f9b90d62e95b99d020ebe09dc14bd8c8d6283587d89cf71d85e373ad129` (`exit=87`)
- `thl-dmabuf-wx-bypass`: `6f4856ccd569680f075b28e53a90fd3388c3fbd32bf07bb4563a54278d936eff` (`exit=87`)
- `thl-conn-egress-bypass`: `39bfdd3d02291757e0185f69e3e03f8a28fcb367d18fcba587be7bce173a03e2` (`exit=87`)
- `sys-pms-dangerous-bypass`: `9b64ad05de39d6a8f940514ef8341e82892a4a93abbaa3d1e324bcc05a971399` (`exit=87`)
- `sys-wms-tapjack-bypass`: `302ed080b90f107c942f0fe565ae64974ca73ca7b0d6692633bea7c281a82736` (`exit=87`)
- `wvw-egress-default-bypass`: `b2702d479c08ee72c126cdcb78c6d9c0f0cc36fb639fc3ad70f6a1998ea9b0ee` (`exit=87`)
- `wvw-ssrf-private-bypass`: `27c9604712c4e6972054a724532f902b2282d8cde454a6797f1b6c46a05a286d` (`exit=87`)
- `awa-pq-sig-bypass`: `9a16819e6f3c9a0c5ae00c2f8a02add821068ff9717c6df0c7a6c9d74272b260` (`exit=87`)
- `awa-grant-isolation-bypass`: `ea5d84b49924a40add24de2203cb2dcb765cd17a6b7037949f908850ecf12aab` (`exit=87`)
- `enl-hardening-bypass`: `a5cdaaa864abfff787d18b9cb71655ba21e1f18c2f18afb5aa7db1f498d87672` (`exit=87`, `AIUEOS_M3_MISMATCH enl.ad_wx got=65 want=-2215`, `AIUEOS_M3_MISMATCH enl.ad_nx got=130 want=-2215`, `AIUEOS_M3_MISMATCH enl.ad_rlr got=195 want=-2215`, `AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_FAIL`)
- `enl-seccomp-escape-bypass`: `e6443c4b157f1b073374363d0472bfff5d7613be50e7d07497f44141d020cd0a` (`exit=87`, `AIUEOS_M3_MISMATCH enl.cl_exec got=200 want=-2230`, `AIUEOS_M3_MISMATCH enl.cl_sock got=100 want=-2230`, `AIUEOS_M3_MISMATCH enl.cl_dev got=0 want=-2230`, `AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_FAIL`)

Boundary note: `scripts/native-ci-inputs.json` stays pinned at `7f96480cd14804c1313c2f0710367f8f8f242323`; ADR 0400 untouched; physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.18 Wave 17: Amu pin bump `7f96480c` → `82ca08cc` and `qwen35-matvec.o` reproduction promotion (2027-01-01)

Bumps `kotoba`'s pinned Amu from `7f96480cd14804c1313c2f0710367f8f8f242323` to `82ca08ccff611789fca24fcb090d844c1f3ff35d` (`kotoba-lang/amu#2068`, `amu-s4` Lever 9 + `#2066` auto-release + repin cleanup; `17 / 41` files changed in `scripts/native-ci-inputs.json`, `AMU_PINNED_OK files=41`), keeping `uefi/main.c`, `CUSTODY.md`, `ADR-0017`, `ADR 0400`, `_native/amu-sqlite`, `_native/contract`, and `lib/kotoba.awaiFs/native-inputs.json`'s `x86FileCompiler` untouched.

- **`qwen35-matvec.o` promotion**: reproduced byte-identically under pinned Amu `82ca08cc` at `--fuel 16777216` (`216,584 B`, `sha256=96ba0beb09cbc338a0bc1ae93323f0847090290710cfe4200c6c1c9a7029f927`). Moved from `notReproduced` to `reproduced` in `native-reproduction.json` (`155/8` → `156/7`), clearing `PROVENANCE_PINNED_FUEL_FOLLOWUP` (`1 -> 0`) in `scripts/ci/check-aiueos-contract-vectors.mts` while retaining SHA-256 + `provenance.edn` pins and adding a fail-closed removal negative control.
- **Unchanged honest findings under `82ca08cc`**:
  - `cid-v1-admit.kotoba`: still `E2004 the file must start with (ns NAME (:export [...]))`
  - `aiueos/value_runtime_cas_verify.kotoba`: still `E2004 the file must start with (ns NAME (:export [...]))`
  - `aiueos/value_handle_arena.kotoba`: still `E2101 unknown or unsupported form 'kernel-try-lock-u32'`
  - `aiueos/sha256.kotoba`: still `E2108 too many parameters`
  - `o1_ext_native_libs_live.kotoba` on `aarch64-aiueos-kernel-v1`: still `seed-aarch64-aiueos-object: E7102 unsupported object profile or code limit; detail 1`
  - `qwen35-{vocab-index-build,tokenize,detokenize}.o` remain deterministic byte-drift (`27990 B` `fbdf119f...`, `73151 B` `629cb238...`, `19081 B` `51feaf84...` at `--fuel 250000000`); committed `.o` bytes kept to preserve `KERNEL.ELF` headroom.

**Verification (2027-01-01, Amu `82ca08ccff611789fca24fcb090d844c1f3ff35d`, `amu-full-root.macho` `sha256=2a13f0bc2adcfbd2a8b98f5a74ee5e639a83b988df1efa2bb036befc2a8591fe`).**

| Gate | Result |
|---|---|
| `scripts/fetch-native-amu.sh` | `AMU_PINNED_OK revision=82ca08ccff611789fca24fcb090d844c1f3ff35d files=41` |
| `check-kernel-objects-reproduce.py` (+ `--self-test`) | `reproduced=156 notReproduced=7`, `AIUEOS_KERNEL_OBJECTS_REPRODUCE_OK`, `AIUEOS_KERNEL_OBJECTS_NEGATIVE_OK` |
| `gad@gad` KVM M3 (`40` mutants, `17m27s`) | `exit=85`, `checks=907`, `AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_OK exports=8`, `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=907`, `1,422,344 B` (`sha256=30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8`, byte-identical to `7f96480c`), `aiueos_m3_bss_end=0x287000` (`1,508.00 KiB` headroom below `0x400000`), `99.93%` Kotoba `.text`, no-NIC `exit=87`, `40/40` mutants trapped (`elf-wx-rwx` `wxOk=false`) |
| `gad@gad` x86_64 contract vectors | `13/13` tests PASS, `valid=true`, `executedCount=44`, `standaloneObjectsExecuted=105`, `totalReproducedObjectsVerified=150`, `ring0PrivilegedCount=6`, `totalObjectsVerified=150`, `otherReproducedObjectsNotYetWired=0`, `provenancePinnedFuelFollowup=[]`, `1407` vectors / `1821` steps / `932` memory assertions |
| Local gates | `static-ratchets` `7/7`, `sonzai` `ok=true` (`40` mutants, `6/6` tests), `k1088` `2/2`, M3 non-live unit `8/8` (incl. Dual-ISA O1 `3/3`), `awaiFs` macOS arm64 gate PASS, `PASS_SOURCE_PIN_AUDIT`, `check-libraries.mjs` PASS |

Boundary note: physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.19 Wave 18 (`KOTOBA-1047`): Amu pin bump `82ca08cc` → `2d0978c2e6fb`, Dual-ISA M3 matrix (`13/14` live `.bss`), and `aiueos#148`/`#406` re-check (2027-01-01)

Bumps `kotoba`'s pinned Amu from `82ca08ccff611789fca24fcb090d844c1f3ff35d` to `2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` (`kotoba-lang/amu#2070` `f434f144` `.bss`/`.high_bss` arrays on `aarch64-aiueos-kernel-v1` + `kotoba-lang/amu#2072` `2d0978c2e6fb` dual-ISA `kernel-try-lock-u32`/`unlock-u32` and locked multi-module `--artifact object`; `10 / 41` files changed in `scripts/native-ci-inputs.json`, `AMU_PINNED_OK files=41`). Zero edits to `uefi/main.c`, `CUSTODY.md`, `ADR-0017`, `ADR 0400`, `_native/amu-sqlite`, `_native/contract`, `lib/kotoba.awaiFs/native-inputs.json`'s `x86FileCompiler`, `qwen35-matvec.o`, or `qwen35-matvec.o.provenance.edn`.

#### Dual-ISA M3 Matrix (`x86_64-aiueos-kernel-v1` AND `aarch64-aiueos-kernel-v1`, Amu `2d0978c2e6fb`)
- **`M3_MODULES`**: **`17 / 17`** dual-ISA PASS (`4` 7735HS HW + `10` AOSP L1–L9 + `3` O1 boundary).
- **`DRIVER_SOURCES`**: **`15 / 18`** dual-ISA PASS, including **`13 / 14` live `.bss` engines** (`o1_smp_sched_live`, `o1_binder_ashmem_live`, `o1_selinux_keymint_live`, `o1_vfs_proc_sys_dev_live`, `o1_avb2_ab_live`, `o1_init_netstack_live`, `o1_bionic_linker_live`, `o1_zygote_art_apk_live`, `o1_treble_hal_live`, `o1_system_server_live`, `o1_webview_live`, `o1_awai_apps_live`, `o1_ext_native_libs_live`, plus `o1_avb_rsa2048` and `o1_pmm_vmm_cfree`).
- **Total linked M3 sources**: **`32 / 35`** dual-ISA PASS.
- Remaining `3` x86_64-only `DRIVER_SOURCES`: `o1_pmm_vmm_live.kotoba` (`E2101 kernel-fence-full` on `aarch64`), `o1_e1000e_driver.kotoba` (`E2101 kernel-out-u32`), `o1_kernel_codegen.kotoba` (`E7101 detail 16`). (`o1_a64_smp_kernel.kotoba` is `aarch64`-only with `E2101 kernel-dsb-sy` on `x86_64`.)
- **ML-DSA-65 locked multi-module `--artifact object`**: **`3 / 3`** dual-ISA PASS (`mldsa_ntt` `15,177 B` x64 / `10,289 B` a64; `mldsa_sample` `47,682 B` x64 / `34,602 B` a64; `mldsa_verify` `88,161 B` x64 / `62,427 B` a64).

#### Honest `aiueos#148` & `aiueos#406` Re-Check Under `2d0978c2e6fb`
- `2 / 10` `value-*` compile dual-ISA: `value-handle-plan.kotoba` (`4,222 B` x64 / `3,371 B` a64), `value_runtime_syscall_plan.kotoba` (`2,978 B` x64 / `2,410 B` a64).
- `value_handle_arena.kotoba`: `kernel-try-lock-u32` now admitted (`E2101` cleared); blocks at `E7106 detail 7` (`region extent source unknown` in `read-u32`/`find-handle-slot`, both ISAs).
- `cid-v1-admit.kotoba`, `value_runtime_cas_verify.kotoba`, `value_runtime_provider_transport.kotoba`, `value_runtime_dispatch.kotoba`, `value_runtime_entry.kotoba`: locked multi-module loading clears `E2004`; all 5 block at `aiueos/sha256.kotoba:192 E2101 kernel-load-u8-64k` (`digest_equal.kotoba` also hits `E7106 detail 20`; single-file `sha256.kotoba` hits `E2108 >8 params`).
- `value_runtime_capability_table.kotoba`, `value_runtime_provider_policy.kotoba`, `value_runtime_domain.kotoba`: block at `E2101` (`kernel-value-runtime-capability-table` / `kernel-register-value-domain`, both ISAs).
- `qwen35-{vocab-index-build,tokenize,detokenize}.o` remain deterministic byte-drift (`27990 B fbdf119f...`, `73151 B 629cb238...`, `19081 B 51feaf84...` at `--fuel 250000000`); committed `.o` bytes preserved for `KERNEL.ELF` headroom.

**Verification (2027-01-01, Amu `2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac`, `amu-full-root.macho` `sha256=f04282fa1d4804942e2b6348998b5e5db16153e80971a271c7e10797ade18d1a`).**

| Gate | Result |
|---|---|
| `scripts/fetch-native-amu.sh` | `AMU_PINNED_OK revision=2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac files=41` |
| `check-kernel-objects-reproduce.py` (+ `--self-test`) | `reproduced=156 notReproduced=7`, `AIUEOS_KERNEL_OBJECTS_REPRODUCE_OK`, `AIUEOS_KERNEL_OBJECTS_NEGATIVE_OK` |
| `gad@gad` KVM M3 (`40` mutants, `18m52s`) | `exit=85`, `checks=907`, `AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_OK exports=8`, `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=907`, `1,422,344 B` (`sha256=30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8`, byte-identical to `82ca08cc`), `aiueos_m3_bss_end=0x287000` (`1,508.00 KiB` headroom below `0x400000`), `99.93%` Kotoba `.text`, no-NIC `exit=87`, `40/40` mutants trapped (`elf-wx-rwx` `wxOk=false`) |
| `gad@gad` x86_64 contract vectors (`1m37s`) | `13/13` tests PASS, `valid=true`, `executedCount=44`, `standaloneObjectsExecuted=105`, `totalReproducedObjectsVerified=150`, `ring0PrivilegedCount=6`, `totalObjectsVerified=150`, `otherReproducedObjectsNotYetWired=0`, `provenancePinnedFuelFollowup=[]`, `1407` vectors / `1821` steps / `932` memory assertions |
| Local gates | `static-ratchets` `7/7`, `sonzai` `ok=true` (`40` mutants, `6/6` tests), `k1088` `2/2`, M3 non-live unit `8/8`, `awaiFs` macOS arm64 gate PASS, `PASS_SOURCE_PIN_AUDIT`, `check-libraries.mjs` PASS |

Boundary note: physical hardware remains untouched (`KOTOBA-296`: `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareDrivers <= 15`, `requiresOwnerPhysicalGate=true`).

### 0.20 `item:1843 (c)` PR 1: ADR 0373 explicit paired extents & `kernel-subregion` narrowing (`2027-01-02`)

Fixes Kotoba-side ADR 0373 literal region/extent violations across 4 standalone-object-eligible modules under pinned Amu `2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` without weakening any compiler, security, or ADR guard (`scripts/native-ci-inputs.json`, `uefi/main.c`, `CUSTODY.md`, `ADR-0017`, `ADR 0400`, and committed `*.o` binaries untouched):

| Module | Before (`2d0978c2e6fb`) | After (`x86_64` / `aarch64` ET_REL) | Live Ring-3 Verification (`gad@gad`) |
|---|---|---|---|
| `aiueos/value_handle_arena.kotoba` | `E7106 detail 7` | PASS (`16,572 B` / `10,922 B`) | `LIVE_VHA_OK 12/12` (11 `value-handle-arena-v1.edn` steps + short-len refusal) |
| `aiueos/digest_equal.kotoba` | `E7106 detail 20` | PASS (`3,045 B` / `2,084 B`) | `LIVE_DE_OK 4/4` (equal-32, bit-flip, len 31/33) |
| `aiueos/sha512.kotoba` | `E7106 detail 31` | PASS (`32,102 B` / `23,826 B`) | `LIVE_SHA512_OK 3/3` (FIPS 180-4 `""`/`"abc"`, output-len 63 refused) |
| `aiueos/sha512_stream.kotoba` | `E7106 detail 1407` | PASS (`45,041 B` / `33,648 B`) | `LIVE_SHA512_STREAM_OK 4/4` (FIPS 180-4 `""`/`"abc"`, short-len 4607, wipe) |

- **ABI & caller sync**: `value_handle_arena` keeps its exact 5-param ABI (`kernel-subregion arena arena-length 0 4096` after lock acquisition). `digest_equal` gains paired `[expected expected-length actual actual-length]` (sole caller `value_runtime_cas_verify.kotoba` updated; committed `digest-equal.o` continues building from untouched single-file `os/aiueos/kotoba/digest-equal.kotoba`). `sha512` drops unused `main` (staying at the 8-export cap), narrows workspace/output via `kernel-subregion`, and updates `sha512_stream.kotoba` plus all 4 `aiueos-sha512` callers (`ed25519.kotoba`, `keyseal.kotoba`, `sha512-entry.kotoba`, `ed25519_region_gate.kotoba`).
- **Mutation anchors preserved (`count=1`)**: `es-rotate`, `es-overflow`, `es-padding`, `es-high-length`, `es-phase`, `ee-scalar` in `scripts/check-kekkai-region-os.py`.
- **Honest `ed25519_verify` boundary**: `aiueos/ed25519_verify.kotoba` already narrows `buf` (1024) and `ws` (4096) at both exports; its `E7106 detail 9` originates in imported `aiueos/gf25519.kotoba` `ld` via legacy un-lengthed `aiueos/ed25519.kotoba` exports (`118` call sites across `desktop.kotoba`, `update.kotoba`, `dapps.kotoba`, `remote_cmd.kotoba`, etc.). Kept untouched here.
- **Verification on `gad@gad` (Amu `2d0978c2e6fb`, `bin/amu-linux-x86_64`)**: `PASS_SOURCE_PIN_AUDIT` (`1900` paths), `dapp_documents` `6/6`, `static-ratchets` `7/7` (`10/10` tests), `check-kernel-objects-reproduce.py` (`reproduced=156 notReproduced=7`, `--self-test` OK), `check-aiueos-contract-vectors` (`13/13` tests, `150` live + `6` Ring-0 = `156/156`).

Boundary note (ADR 0373 PR 1): `KOTOBA-296` remains untouched (`physicalScorePct=0`, `strictHardwareVerified=false`, `requiresOwnerPhysicalGate=true`).

### 0.21 `item:1843 (c)` PR 2: ADR 0384 `sha256_llm` split, paired extents, and standalone object bounds (`2027-01-02`)

Follows PR 1 (`kotoba-lang/kotoba#1530`, merged at `fc2153c0f68348979d83d1581d20fe79fdadcdf0`) under pinned Amu `2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` without weakening any compiler, security, or ADR guard (`scripts/native-ci-inputs.json`, `uefi/main.c`, `CUSTODY.md`, `ADR-0017`, `ADR 0400`, `llm_v1_header_probe.kotoba`, and committed `*.o` binaries untouched):

- **ADR 0384 `sha256_llm` split (JUN-811 `sha256_64k` precedent)**: Moved image-tier 12-param `aiueos-sha256-llm-request` (with its private helpers) verbatim into `lib/kotoba.aiueos/os/aiueos/kotoba/aiueos/sha256_llm.kotoba`, repointing `llm_v1_request_shape.kotoba` to `[aiueos.sha256-llm :as sha]` and `llm_v1_digest_probe.kotoba` to `sha-llm/aiueos-sha256-llm-request`, preserving `sourceModuleCount` (`18`/`20`) invariants.
- **ADR 0373 paired extents & 8-param cap**:
  - `aiueos/sha256.kotoba`: removed `aiueos-sha256-llm-request` / `llm-*`, marked internal helpers `defn-`, and upgraded `aiueos-sha256` to 6 paired params `[input input-length output output-length workspace workspace-length]`.
  - `cid-v1-admit.kotoba` and `aiueos/cid_v1_admit.kotoba` (byte-identical): narrowed `cid` via `kernel-subregion`, added `scratch-length` (6th param, `< 416` -> reason `7`), marked internal helpers `defn-`.
  - `aiueos/value_runtime_cas_verify.kotoba`: upgraded to 8 paired params (`<= 8` ADR 0384 cap) `[block block-length expected expected-length output output-length workspace workspace-length]`, updating `value_runtime_provider_transport.kotoba` and all 37 `os/aiueos/native/*-entry.kotoba` / probe 1-line wrappers while preserving their 5-param image-level ABI.
  - Exhaustive caller audit verified zero stale arities across all `aiueos-sha256`, `aiueos-cid-v1-admit`, `cas/aiueos-value-runtime-cas-verify`, and `aiueos-sha256-llm-request` calls (`update-journal-test-entry.kotoba` remains an independent `-1` stub).

#### Before / After Dual-ISA Matrix (`x86_64-aiueos-kernel-v1` / `aarch64-aiueos-kernel-v1`, Amu `2d0978c2e6fb`)

| Group | Module | Before (`2d0978c2e6fb` main) | After (PR 1 `#1530` + PR 2) |
|---|---|---|---|
| `aiueos#148` (`4/10` Dual-ISA PASS) | `value-handle-plan.kotoba` | PASS (`3,669 B` / `2,875 B`) | PASS (`3,669 B` / `2,875 B`) |
| `aiueos#148` | `aiueos/value_runtime_syscall_plan.kotoba` | PASS (`2,396 B` / `1,866 B`) | PASS (`2,396 B` / `1,866 B`) |
| `aiueos#148` | `aiueos/value_handle_arena.kotoba` (PR 1 `#1530`) | `E7106 detail 7` | PASS (`16,572 B` / `10,922 B`) |
| `aiueos#148` | `aiueos/value_runtime_cas_verify.kotoba` (PR 2) | `E2101 sha256:192` | PASS (`34,247 B` / `26,472 B`) |
| `aiueos#148` (`6/10` image-tier) | `value_runtime_{capability_table,provider_policy}.kotoba` | `E2101 kernel-value-runtime-capability-table` | Image-tier only (`E2101 kernel-value-runtime-capability-table`) |
| `aiueos#148` | `value_runtime_domain.kotoba` | `E2101 kernel-register-value-domain` | Image-tier only (`E2101 kernel-register-value-domain`) |
| `aiueos#148` | `value_runtime_{provider_transport,dispatch,entry}.kotoba` | `E2101 sha256:192` | Cleared `sha256:192`; now image-tier only (`E2101 kernel-value-provider-queue`) |
| `aiueos#406` / crypto | `aiueos/sha256.kotoba` (PR 2) | `E2108 >8 params` / `E2101 kernel-load-u8-64k` | PASS (`29,083 B` / `23,150 B`) |
| `aiueos#406` / admit | `cid-v1-admit.kotoba` & `aiueos/cid_v1_admit.kotoba` (PR 2) | `E2101 sha256:192` | PASS (`34,366 B` / `26,908 B`) |
| `aiueos#406` / crypto | `aiueos/digest_equal.kotoba` (PR 1 `#1530`) | `E7106 detail 20` | PASS (`3,045 B` / `2,084 B`) |
| `aiueos#406` / crypto | `aiueos/sha512.kotoba` (PR 1 `#1530`) | `E7106 detail 31` | PASS (`32,102 B` / `23,826 B`) |
| `aiueos#406` / crypto | `aiueos/sha512_stream.kotoba` (PR 1 `#1530`) | `E7106 detail 1407` | PASS (`45,041 B` / `33,648 B`) |
| `aiueos#406` / crypto | `aiueos/ed25519_verify.kotoba` | `E7106 detail 9` | Honest boundary (`E7106 detail 9` in imported `gf25519:ld` via legacy `ed25519.kotoba`) |
| ML-DSA-65 | `mldsa_{ntt,sample,verify}` | `3/3` Dual-ISA PASS | `3/3` Dual-ISA PASS |

#### Verification on `gad@gad` (Amu `2d0978c2e6fb`, `bin/amu-linux-x86_64`)

| Gate | Result |
|---|---|
| `AMU_PINNED_OK` | `revision=2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` |
| `PASS_SOURCE_PIN_AUDIT` | `added=1496, files=438, uniquePaths=1934` |
| `dapp_documents` / `static-ratchets` | `6/6` PASS / `7/7` (`10/10` tests) PASS |
| `check-kernel-objects-reproduce.py` (+ `--self-test`) | `reproduced=156 notReproduced=7`, `AIUEOS_KERNEL_OBJECTS_REPRODUCE_OK`, `AIUEOS_KERNEL_OBJECTS_NEGATIVE_OK` |
| Live Ring-3 x86_64 execution | `LIVE_SHA256_OK 4/4`, `LIVE_CID_V1_ADMIT_OK 13/13 (reasons 0..8)`, `LIVE_CAS_VERIFY_OK 8/8` |
| `x86_64-aiueos-kernel-v3 --artifact image` smoke | `pr2_all_image PASS bytes=3223832 mods=12`, `s512_smoke_subregion PASS bytes=3223832 mods=3` |
| `check-aiueos-contract-vectors.test.mts` / `sonzai` | `13/13` PASS (`150` live + `6` Ring-0 = `156/156`) / `4/4` PASS |
| M3 unit tests & dry-run (`gad@gad` Node 22) | `7/7` pass (`2` skipped macOS/local-zig), `modules=17, exports=133, harnessCLines=0/0, mutants=40` |
| Dual-ISA O1 (`gad@gad`) | PASS (`x86_64=3`, `aarch64=3`, `mutantsDiverged=3/3`) |
| M3 Live KVM (`gad@gad`, `2m43s`) | `exit=85`, `checks=907`, `AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_OK exports=8`, `AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=907`, `1,422,344 B` (`sha256=30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8`, byte-identical), `aiueos_m3_bss_end=0x287000` (`1,508.00 KiB` headroom below `0x400000`), `99.93%` Kotoba `.text` (`333,740 + 1,048,659 B` vs `980 B` entry), no-NIC `exit=87`, `40/40` mutants trapped (`elf-wx-rwx` `wxOk=false`) |

Boundary note (`item:1843 (c)` PR 2): `KOTOBA-296` remains untouched (`physicalScorePct=0`, `strictHardwareVerified=false`, `requiresOwnerPhysicalGate=true`).

### 0.22 `item:1923`: `aiueos/ed25519_verify.kotoba` ADR 0373 paired extents via legacy `aiueos.ed25519` (`2027-01-02`)

Resolves `aiueos/ed25519_verify.kotoba` `E7106 detail 9` (`gf25519:ld` via imported legacy un-lengthed `aiueos.ed25519`) under pinned Amu `2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` without weakening any compiler, security, or ADR guard (`scripts/native-ci-inputs.json`, `uefi/main.c`, `CUSTODY.md`, `ADR-0017`, `aiueos/ed25519_verify.kotoba`, `aiueos/gf25519.kotoba`, `aiueos/ed25519_region.kotoba`, M3 files, and committed `*.o` binaries untouched):

- **Root cause**: Compiling `aiueos/ed25519_verify.kotoba` with `--artifact object` + `--source-lock` pulls in `aiueos.ed25519`, `aiueos.gf25519`, and `aiueos.sha512`. Amu's whole-program ADR 0373 region checker checks uncalled roots in imported modules, hitting `aiueos.ed25519`'s 3 legacy top-level exports (`aiueos-ed25519-pubkey`, `aiueos-ed25519-sign`, `aiueos-ed25519-verify`) which lacked paired lengths and propagated unknown extent down into `aiueos.gf25519:ld`.
- **Minimal fix**: Added fail-closed paired region lengths and `kernel-subregion` narrowing ONLY to those 3 functions in `aiueos/ed25519.kotoba` (`8`, `7`, and `5` params, all `<= 8` ADR 0384 cap; `ed25519-sign-work` / `ed25519-verify-work` extracted as `defn-`), and updated all `23` call sites across their `9` native callers (`remote_cmd`, `ed25519_region_gate`, `ed-entry`, `dapps`, `update`, `desktop`, `imgsig-entry`, `usb_update_probe`, `legacy_crypto_kat`). Zero stale arities (`CALL_AUDIT total=23 bad=0`). All `9` `ed-*`/`es-*`/`ee-scalar` mutation anchors in `scripts/check-kekkai-region-os.py` remain unique (`count=1`).

#### Dual-ISA Verification (`x86_64-aiueos-kernel-v1` / `aarch64-aiueos-kernel-v1`, Amu `2d0978c2e6fb`, `--source-lock`, `--fuel 16777216`)

| Module | `x86_64` ET_REL | `aarch64` ET_REL | Notes |
|---|---|---|---|
| `aiueos/ed25519_verify.kotoba` | **PASS** (`127,866 B`, `676bd91178ac3428`, `mods=4`) | **PASS** (`96,423 B`, `268172ed4ac0e9a5`, `mods=4`) | Cleared `E7106 detail 9`; `LIVE_ED25519_VERIFY_OK 15/15` (RFC 8032 §7.1 vectors + negative controls at `--fuel 1073741824`) |
| `aiueos/sha512.kotoba` | PASS (`32,498 B`) | PASS (`24,058 B`) | Regression clean (`--source-lock`) |
| `aiueos/sha512_stream.kotoba` | PASS (`45,041 B`) | PASS (`33,648 B`) | Byte-identical (`mods=2`) |
| `aiueos/sha256.kotoba` | PASS (`29,659 B`) | PASS (`23,686 B`) | Regression clean (`--source-lock`) |
| `aiueos/cid_v1_admit.kotoba` / `cid-v1-admit.kotoba` | PASS (`34,366 B`) | PASS (`26,908 B`) | Byte-identical (`mods=2`) |
| `aiueos/value_handle_arena.kotoba` | PASS (`17,154 B`) | PASS (`11,466 B`) | Regression clean (`--source-lock`) |
| `aiueos/value_runtime_cas_verify.kotoba` | PASS (`34,247 B`) | PASS (`26,472 B`) | Byte-identical (`mods=3`) |
| `aiueos/digest_equal.kotoba` | PASS (`3,627 B`) | PASS (`2,628 B`) | Regression clean (`--source-lock`) |
| `aiueos/ed25519.kotoba` (standalone) | Honest boundary (`E7106 detail 9`) | Honest boundary (`E7106 detail 9`) | 20 exports incl. 16 un-lengthed legacy internal helpers |
| `aiueos/gf25519.kotoba` (standalone) | Honest boundary (`E7106 detail 9`) | Honest boundary (`E7106 detail 9`) | Un-lengthed `ld`/`st` hot-loop helpers |

#### Other Gates & Honest Findings (`gad@gad` + local SHA-256 audit)
- `x86_64-aiueos-kernel-v3 --artifact image` smoke (`ed_all_lib`): `PASS bytes=3223832 mods=7` (exercises `aiueos.ed25519`, `aiueos.ed25519-verify`, `aiueos.ed25519-region`, `aiueos.gf25519`).
- Pre-existing unrelated issue observed in `os/aiueos/native/ed-entry.kotoba` lines 58 and 81 (`endDepth=-2`, one extra `)` each on `origin/main`); left untouched to keep diff minimal and strictly scoped.
- `PASS_SOURCE_PIN_AUDIT`: `added=1496, files=438, uniquePaths=1934`.
- `check-kernel-objects-reproduce.py` (+ `--self-test`): `reproduced=156 notReproduced=7`, `AIUEOS_KERNEL_OBJECTS_REPRODUCE_OK`, `AIUEOS_KERNEL_OBJECTS_NEGATIVE_OK`.
- `check-aiueos-contract-vectors.test.mts`: `13/13` PASS (`150` live + `6` Ring-0 = `156/156`).
- `static-ratchets.test.mts`: `10/10` (`7/7` ratchets) PASS; `verify-m3-zygote-art-kernel-elf.mts --dry-run`: `PASS (modules=17, exports=133, harnessCLines=0/0, mutants=40)`.

Boundary note (`item:1923`): `KOTOBA-296` remains untouched (`physicalScorePct=0`, `strictHardwareVerified=false`, `requiresOwnerPhysicalGate=true`).
