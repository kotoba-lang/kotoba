# The ChromeOS-grade scorecard (v1)

Fixed on 2026-10-23 for Linear JUN-90, JUN-89 and JUN-140. Reconciled with
the 2026-10-25 signed-release receipt. The data is
[`os/aiueos/qualification/chromeos-scorecard-v1.edn`](../os/aiueos/qualification/chromeos-scorecard-v1.edn);
The retired hosted checker produced the historical scores used by this ledger. Its KBB/JVM
route must not be used for current native qualification. Current source-bound
native progress is recorded in
[`90-docs/shared-browser-native-progress.md`](../90-docs/shared-browser-native-progress.md).
The historical percentages are not a score for the current native OS or
evidence that shared Browser/Itonami/restoration have been integrated.

## What 100% is

- There are 55 **required** rows. Their weights sum to 100. Ten more rows are optional, weigh 0 and are never counted.
- A row counts, in full, only when its status is `:pass` at its **required level** -- the real machine (`:device`), or a signed
  release artifact installed on it (`:release`) -- with evidence another person can read back (a receipt, a log, a screenshot).
  Nothing counts in part.
- A row nobody has verified is `:unachieved`, which is the same as failed ("unverified = unachieved").
- The score is the weight of the `:pass` rows over 100.
- Design text, code size, QEMU-only success, hosted runs and the old os-coverage marker share are **not** on this scale
  (JUN-89: "設計記述、QEMUだけの成功、コード量、旧 os-coverage のマーカー割合は製品完成度に換算しない").
- ChromeOS is the comparison, not the implementation: a row names what a person does and what they see, not how it is built.

Evidence levels, in order: `:design` < `:qemu` < `:device` < `:release` < `:user`. A QEMU run is `:qemu` unless it is a run in the reference VM with a kept receipt (below); only then does it count as `:device`.

## Ruling of 2026-12-09 (KOTOBA-296)

Kanji's ruling on KOTOBA-296, recorded on the issue on 2026-12-09. It changes no row, weight or status in the EDN.

- **Provisional reference machine: the QEMU/OVMF VM on the same Mac** (the VM described under "Reference machine" below).
  No physical machine has been checked against this scorecard. The owner has not yet confirmed a reference machine
  (model, firmware, configuration; KOTOBA-296's first acceptance criterion). The EDN's `:confirmed-by-owner true` of
  2026-10-23 covers only the choice of the VM. When the owner confirms a machine, it replaces the provisional one
  here and in the EDN, with the date.
- **The v1 rule stays: unverified = unachieved.** A row without a readable receipt at its required level is `:unachieved`.
- **The os-coverage marker count is not part of the product-maturity score.** The ruling quotes it as QEMU progress of
  41%. The physical-machine score is 0%. The 41% figure comes from the ruling and KOTOBA-1036. The os-coverage run behind
  it is not kept in this library, so its date, commit and marker list are unknown (no receipt found). It is a different
  measure from the EDN's `:qemu-progress` field (80 of 100, above), and neither is added to the score.
- **Physical-machine acceptance is a separate gate, KOTOBA-1036.** That gate runs all 55 required rows on one fixed
  physical machine and has a third party read back the evidence. Until it passes, no figure in this document is a
  physical-hardware readiness figure.

**Why 41% and 0% differ.** An os-coverage marker (`AIUEOS_*_OK` on the serial log) shows that a code path ran under QEMU
and reached its check. It is evidence that a feature exists. It is not evidence that the feature works on a real machine,
and it is not evidence that a person accepted it. The physical-machine score counts only rows that passed on the physical
machine at their required level, with evidence another person can read back. No row has been run on a physical machine
(P5 real-hardware qualification is still `:spec`), so that score is 0% however many markers QEMU reaches. The two numbers
measure different things, and the gap between them is the work that KOTOBA-1036 covers.

## Owner confirmation of physical reference machine (2026-12-15, KOTOBA-296)

On **2026-12-15**, the owner confirmed **AMD Ryzen 7 7735HS (`x86_64`)** as the physical reference machine, satisfying
KOTOBA-296's first acceptance criterion ("confirm reference physical machine").

| Subsystem | Confirmed 7735HS physical reference specification |
|---|---|
| CPU | AMD Ryzen 7 7735HS (Rembrandt-R, Zen 3+, 8 cores / 16 threads, x2APIC) |
| GPU & Display | AMD Radeon 680M (`Yellow Carp`, RDNA2; 12 `amdgpu` firmware blobs per `network-awai/awai-os`) + UEFI GOP linear framebuffer |
| Storage | 256 GB NVMe (`256,060,514,304` bytes = `500,118,192` sectors), **strict 512e logical sectors** (512-byte; 4Kn refused fail-closed), 14-partition A/B GPT (`EFI`, `super`, `misc`, `persist`, `awai_ab_metadata`, `firmware`, `vendor_boot_a`, `vendor_boot_b`, `boot_a`, `boot_b`, `vbmeta_a`, `vbmeta_b`, `userdata` @ LBA `26877952`, `awai_boot_state` @ LBA `60432384`) |
| Network | Realtek `r8169` (`0x10EC`) + Intel `e1000e`/`igc` (`0x8086`) |
| Security | UEFI Secure Boot (`PK-v1`, `KEK-v1`, `db-v1`, `db-v2`), AVB 2.0, W^X MMIO/paging, `kotoba-lang/grant` enforcement |
| Otehon (read-only oracle) | LineageOS 24 (`network-awai/awai-os`, read-only oracle; strictly zero runtime fallback to AOSP/LineageOS) |

**Physical-machine score remains `0%` (`0 / 100`).** Confirming the reference physical machine does **not** change any
row's `:status`, `:weight`, `:required-level`, or `:qemu-progress` in
[`os/aiueos/qualification/chromeos-scorecard-v1.edn`](../os/aiueos/qualification/chromeos-scorecard-v1.edn). No row may be
flipped to `:pass` at `:device` or `:release` level for physical hardware until an actual physical AMD Ryzen 7 7735HS
execution run and third-party readback receipt (`KOTOBA-1036`) are attached.

**Strict separation of QEMU/KVM and selfhost evidence from physical hardware acceptance:**
- Historical QEMU/OVMF VM receipts (`69%` historical ledger / `71` declared VM rows / `80` QEMU-progress / `41%` quoted
  os-coverage marker share) apply solely to the historical reference-VM ledger and are never counted as physical-hardware
  readiness.
- Pure-Kotoba, C-free 7735HS `x86_64` hardware subsystem cores under `os/aiueos/x86_64_7735hs/` (documented in
  [`docs/7735hs-x86-64-subsystems.md`](7735hs-x86-64-subsystems.md)) emit verified `x86_64-aiueos-kernel-v1` `ELF64 ET_REL`
  objects and pass Amu selfhost unit/negative-mutation tests, but code artifacts and host/QEMU/KVM runs remain strictly
  separate from physical-machine acceptance (`0%` until `KOTOBA-1036` passes on physical hardware).

## Current EDN row state (2026-10-26)

The current EDN declares 55 required rows of total weight 100. Counting its
`:status` fields gives 42 pass rows of weight 71 and 13 unachieved rows of
weight 29. The unachieved rows are D3, D8, E1–E7, F3, F5, F6 and I2.
The separate `:qemu-progress` field totals 80 of 100 by its stated
pass/partial/none weights. I3 was added as a declared pass with a reference-VM
receipt, and D3 now has partial QEMU progress after the historical 69/77
ledger below.

These are **declared row totals**, not a new native selfhost scorecard verdict.
The retired KBB checker has not been run on this source and the Kotoba/Amu
native checker remains open (JUN-409). Each pass still needs its cited receipt
and acceptance scope reviewed; no VM count is physical hardware or a general
ChromeOS-complete product claim.

## Historical reference-VM ledger (reconciled 2026-10-25)

**SCORE 69%.** Forty-one rows are `:pass`, each by a receipt of a run in the reference VM (below): A1, A2, A3, A4, A5, B1, B2, B3, C1, C2, C3, C4, C5, C7, C8, C9, C10, D1, D2, D4, D5, D6, D7, F1, F2, F4, G1, G2, G3, G4, G5, H1, H2, H3, H4, I1, I4, I5, I6, I7 and I8
(weight 69 of 100), verified by `kbb --backend sci scripts/chromeos-scorecard.cljk` on the merged tree (`AIUEOS_CHROMEOS_SCORECARD_OK`, QEMU-progress 77%). Fourteen required rows remain `:unachieved` and weigh 31: D3, D8, E1, E2, E3, E4, E5, E6, E7, F3, F5, F6, I2 and I3 -- the whole web category (20) is still `:pass` nowhere. The checker refuses a `:pass` without a receipt that reads back, with a red verdict, with an unconfirmed reference, or at `:release` level on a VM receipt alone; the `:release` rows A3--A5 pass on the signed-release receipt and its install/refusal readbacks, which is the receipt the reference VM produced, not a physical machine. P5 real-hardware qualification remains `:spec`, and the checker has not yet been ported to the native Amu/Kotoba route (JUN-409), so this score is the hosted checker's verdict over reference-VM receipts, not a native-qualification percentage.

**Historical UI receipt.** `os/aiueos/qualification/receipts/vm-20261024/ui-current` is one boot after the size-optimized guest-browser build (ADR-0270) and the backup stage (ADR-0271), with 33 profiles green: the 28 of the first `ui` receipt (vm-20261023) plus clock, layout, notify, passkey and backup. The rows' own receipts stay the ones they cite. This receipt predates the current tree and does not qualify later native Browser/Itonami integration.

Beside the score, and never added to it, the **QEMU-level progress** is 77% of the required weight (it counts the rows above too) (a row whose behaviour is gated
on QEMU counts 1, a row with some of it 1/2, none 0). By category, as the checker prints it: identity 6 of 6, security 9 of 9, boot 10 of 10,
update and recovery 9 of 9, power/accessibility 7 of 10, storage and network 6 of 9, input 9 of 12, shell 15 of 15, web 6 of 20.

**Against the earlier "about 10%".** That figure was a provisional estimate of product readiness (JUN-89) with no scale behind it;
it cannot be reproduced and is replaced. At the time of that estimate, under this scale the answer was 0%, because every required row needs the real machine or a
release, and none had been run. The ladder in ADR-0226 (28 of 30 floors gated) measures the QEMU level of one corner of this
scorecard -- windowing, input and the shell's feedback: rows C1-C4, C10 (partly), D1, D2, D4, D6 (partly), D7, G4, I5 and I8
(partly). The rest of the 55 rows are outside it.

## Passes whose limits the owner may reject (written 2026-10-24)

Each of these rows is `:pass` by a reference-VM receipt, and each row's `:note` states what it does not do. They are listed here in one place,
weakest first, so that a rejection is one edit of the row to `:unachieved`:

| Row | Weight | What the pass is | What it is not |
|---|---|---|---|
| A2 Display change | 2 | two host resizes (1280x800 -> 1200x1920 and back) seen and answered from the IDLE desktop loop, each with AIUEOS_GPU_DISPLAY_CHANGE_OK rebind-fullframe, geometry stable on every poll afterwards, zero EVIDENCE_STOP / VIRTIO_GPU_FAIL, QMP screendumps before and after (P6 1280x800, no black sample) | the desktop presents its OWN size and the host scales that image -- this is not a re-layout at the new size; the second geometry came from this host's fullscreen mode, because cocoa's window is not resizable unless zoom-to-fit is on (and zoom-to-fit shrinks it on a QEMU-side feedback loop, measured 1280 -> 856 -> 361); the readback is the guest console screendump, not a host window screenshot |
| I1 Suspend and resume | 2 | the sleep key blanks the screen and idles the machine in HLT; the wake key redraws; host screendumps, a surface fingerprint, 51 ms | not ACPI S3: RAM stays powered, no device powered down; the lid is a key |
| B1 Device-bound passkey | 3 | a P-256 key from the virtio-rng, kept in sector 1035; a WebAuthn-shaped ceremony; another device's key refused | the private key is in the clear on the volume (no secure element, G3 unmet); the other device is a test key |
| H4 Backup and restore | 1 | the settings and passkey records copied, wiped, restored byte for byte | two records, not files; the backup is on the same volume; no UI |
| C8 Settings | 1 | contrast, scale and a network flag changed by clicks, kept across a reboot | the network flag does not configure an adapter; controls are text lines |
| I4 Audio output | 1 | a virtio-sound tone at a set level, measured on the host's WAV | the volume is a software gain; one stream; a VM sound card writing a file |
| D5 Other layouts | 1 | US and JIS in English mode | two layouts, English mode only, not persisted |
| C7 Notifications | 1 | toasts, dismiss, a list; frames equal a model | raised by a test hook; keyboard-only |
| F4 Ethernet and DHCP | 1 | lease 10.0.2.15 / router 10.0.2.2 and three refusals | a virtio NIC on SLIRP, not the RTL8125 |
| F1 Internal storage | 2 | AIUEOS_VIRTIO_BLK_OK reads the internal disk; journal append-readback, recovery and committed-redo replay across a reboot | the durable payloads are journal/object records, not arbitrary files; the QEMU device is virtio-blk on the data image, not a physical NVMe; 'power cut' is the journal's crash-recovery path, not a host power loss |
| G2 Per-app isolation | 2 | a kernel self-test creates two processes with distinct CR3 and private pages; a cross-access faults and the test continues | kernel-created processes, not two user-launched apps; 'the other app is unaffected' is the test's continuation, not a separate user-visible check |
| G1 Verified boot and signed images | 3 | the release disk verifies against the signed build receipt (AIUEOS_RELEASE_SIGNATURE_OK) and boots in the A3 install chain; a one-byte flip (offset 4096) breaks the signed receipt binding and is refused at the release verification gate before install or run | the refusal is at the release gate, not at firmware: BOOTX64.EFI is not Authenticode-signed (PE security directory empty), so UEFI Secure Boot cannot refuse a flipped bootloader; a firmware-rooted chain needs sbsign-class signing plus enrolled keys; the altered image was refused before boot and was not booted; the row's wording says 'boot one with a flipped byte' |
| H3 Recovery mode and recovery image | 2 | the three boot-chain dirents deleted on the system ESP; the firmware boots the recovery volume, the loader restores KERNEL.ELF + INITRD.IMG + BOOTX64.EFI with read-back (AIUEOS_RECOVERY_REINSTALL_OK), the same disk boots to the desktop again and the non-ESP digest is unchanged | the restored system is the boot chain (three files), not a re-partitioned disk; the destroy step deletes directory entries (deeper FAT damage needs format-and-copy); the OVMF boot order may still prefer the recovery volume after the restore; the user-data readback is the non-ESP region digest, not files read in a user session |
| G3 Data encrypted at rest | 2 | every virtio-blk sector AES-128-GCM wrapped under a key from \\EFI\\AIUEOS\\DATA.KEY (system ESP); the storage stack runs green through the cipher (F1 non-regression) and an external raw read finds zero plaintext record magics | the filesystem format superblock (AIUEFS1) is plaintext by host-side construction; the GCM tag is discarded (integrity stays with the journal checksums); key entropy is the TSC (weak) and losing DATA.KEY makes the data unreadable; the ciphertext claim is a magic/payload scan, not a formal analysis |
| H1 Signed update download and apply | 3 | in opt-in test builds (`AIUEOS_ALLOW_TEST_UPDATE_KEY=1`, off by default), an update volume is read, the manifest verified (C RSASSA-PKCS1-v1_5-SHA256 under the qualification/test key), each file digest-checked and applied to the system ESP with read-back (AIUEOS_UPDATE_APPLIED), and a one-byte-flipped manifest is refused before any write while the system keeps booting; normal builds (no production update key configured) do not embed the test key and refuse update volumes unconditionally (`AIUEOS_UPDATE_REFUSED_no_key`) | normal builds refuse update volumes until a production update key is configured; 'the new version runs' is digest-verified copies + the desktop boot after applying — the harness boots snapshot=on so the applied bytes live in the overlay; 'fetch' is the update volume read (network fetch is the physical story); the package carries one build's files (no version-bump exercise) |
| H2 Rollback after a bad update | 3 | Measured 2026-10-25 with the loader of that day, which restored all three files: a signed update with a garbage kernel was applied, the next start restored the previous files, and the desktop came up. Since KOTOBA-1129 only test builds accept such an update, and only KERNEL.ELF and INITRD.IMG are restored. Shown for this by check-uefi-rollback-qemu.py: a kernel damaged on the disk is restored, BOOTX64.EFI stays the same byte for byte, and the disk then starts alone. | The way from a signed update to the desktop was not repeated. Rollback only works while the system BOOTX64.EFI still expects the previous kernel; a bad update that also replaces BOOTX64.EFI is not recovered by this path. The restore source is the admitting volume, not a stored pre-update snapshot; a bootable-but-misbehaving update is not covered (needs a runtime health flag). |
| F2 A durable file system | 1 | a bounded file table (A/B journal pattern) exercised by a boot self-test: create, rename, delete, and a full-disk create that reports the condition and writes nothing (FS_* markers all green) | 15 entries / ~992 KiB profile; names 20-byte ASCII; sizes pre-allocated; the atomicity claim is the A/B commit pattern, not a power-loss proof; boot self-test rather than a user session |
| A5 First-run setup | 1 | on a clean work image the loader stores the three choices (name, device, account link) from a setup volume as SETUP.INI (AIUEOS_SETUP_APPLIED) and the next boot reads them back (AIUEOS_SETUP_LOADED) | the choices arrive on the setup volume in the QEMU test (the physical story is a first-run UI); the account link is a string value; the values are plain text on the ESP; completion is a file write, not an interactive form |
| C9 Status area: network, power, clock | 1 | a live status bar painted every frame (NET from the DHCP lease state, POWER AC, CLK ticks) with the state-change marker as readback (AIUEOS_STATUS_AREA_OK); observed network=offline in the desktop run = the honest current state | the battery half is untestable (no battery device); the online announcement was not captured in the desktop run (the same path is lease-driven, proven in F4); the readback is the marker, not OCR of the bar |
| I6 Screen reader | 1 | the desktop's model drives an announcement pass: one line per control with role=window and state=focused/normal, the focused one marked (AIUEOS_SCREENREADER_OK announcements=2) | the announced controls are the window controls (titlebar buttons not separately announced); role vocabulary {window}, state {focused, normal}; the readback is the serial announcements, audio rendering out of scope |
| G5 Key lifecycle and revocation | 1 | two RSA-2048 qualification signers; the original is revoked and its object is refused ('release signer is revoked'), the rotated signer verifies, and the revoked signature verifies without the list (control) | qualification keys only — the production key stays offline (CUSTODY.md) and was not rotated here; revocation is enforced at the verification gate, not in firmware or at runtime; distributing the revocation list is an operational step outside the run |
| A1 Firmware to desktop | 3 | a production release image reaches the guest desktop with a QMP-injected key event; the desktop marker appears within the 60 s timeout (boot log 62 s) and no evidence stage stops | the display is read back from serial markers, not a screenshot; QEMU is stopped at 60 s while the desktop persists; not a physical machine |

The twenty-two weigh 38 points: rejecting all of them would take the score from 69% to 31%. The 31% is the stricter figure; the 69% is what the checker prints. This is a sensitivity check, not a second qualification score.

## ChromeOS comparison boundary

The required rows compare user-visible outcomes. The Google/Chromium sources behind the boot, update, recovery and accessibility rows are [verified boot](https://www.chromium.org/chromium-os/chromiumos-design-docs/security-overview/), [automatic updates with a fallback partition](https://www.chromium.org/chromium-os/chromiumos-design-docs/filesystem-autoupdate/), [user recovery](https://support.google.com/chromebook/answer/1080595?hl=en), and [accessibility features](https://support.google.com/chromebook/answer/177893?hl=en). These sources define comparison criteria; they are not AIUEOS test evidence. ChromeOS behaviour has not been measured in the owner's same-host comparison VM.

| Axis | Current AIUEOS evidence | Remaining product gate |
|---|---|---|
| Kotoba/Amu selfhost | Native compiler and diagnostic media receipts are recorded separately in `90-docs/native-selfhost-integration.md`. | Whole source and runtime closure, including shared Browser/CSSOM and Itonami, needs native self-rebuild and runtime receipts. |
| Boot and install | QEMU/OVMF desktop, the signed-image identity for A3, the A4 second-install refusal, the A5 first-run setup and the A2 display change (both directions, with screendumps) have VM receipts. | Physical device boot/install and the remaining input rows stay open. |
| Security and update | Verified-boot gate, at-rest encryption, key revocation, signed update, rollback and recovery reinstall have VM receipts (G1, G3, G5, H1, H2, H3). | Hardware-rooted verified boot (firmware signing), Wi-Fi credential sealing and long-running use stay open. |
| Daily use | Shell 15/15, input 9/12 and the screen reader (I6) have VM receipts. | Shared Browser/CSSOM (E1--E7, the whole web category), touchpad gestures, display scaling and external displays stay open. |

The 69% figure applies only to the owner-selected **QEMU/OVMF VM reference** and this scorecard's accepted receipts. It is not a ChromeOS feature-completeness claim, a native selfhost percentage, or a physical-hardware readiness figure.

## Reference scope and open comparison

The owner selected the QEMU/OVMF VM on the Mac as this scorecard's reference on 2026-10-23; the current EDN records `:confirmed-by-owner true` and no exclusions. The K16 remains a separate physical-machine qualification target. If the owner changes the supported machine or excludes a row, rederive the denominator and date the change here.

## How a row changes

A row becomes `:pass` in the commit that adds its evidence: the run's receipt and readback, kept with the run, named in
`:evidence`, with `:status :pass`. Changing a weight, a level or the rule above is a change to this document and to the data, dated,
with the reason -- not a quiet edit of a number. The checker fails on a row that is `:pass` without evidence or while the machine
is unconfirmed, on a dead evidence link (an ADR with no file, a gate that is not a profile, a path that does not exist), and on
weights that do not sum to 100.

## The required rows

| id | row | weight | needs | qemu |
|---|---|---|---|---|
| A1 | Firmware to desktop on the reference machine | 3 | device | partial |
| A2 | Desktop survives a display change | 2 | device | none |
| A3 | Install from USB | 3 | release | pass |
| A4 | A second install is refused | 1 | release | pass |
| A5 | First-run setup | 1 | release | pass |
| B1 | Sign in with a device-bound passkey | 3 | device | partial |
| B2 | Lock and unlock the screen | 2 | device | pass |
| B3 | Sign out | 1 | device | pass |
| C1 | Launch an app from the launcher and the dock | 2 | device | pass |
| C2 | Move, resize, focus and raise windows | 4 | device | pass |
| C3 | Switch windows from the keyboard | 1 | device | pass |
| C4 | Maximize and restore | 1 | device | pass |
| C5 | Minimize, and a list of open windows | 2 | device | pass |
| C7 | Notifications | 1 | device | none |
| C8 | Settings | 1 | device | none |
| C9 | Status area: network, power, clock | 1 | device | none |
| C10 | Interaction states and feedback | 2 | device | pass |
| D1 | Keyboard | 2 | device | pass |
| D2 | Pointer and wheel | 1 | device | pass |
| D3 | Touchpad gestures | 2 | device | none |
| D4 | Japanese input | 3 | device | pass |
| D5 | Other layouts and input methods | 1 | device | none |
| D6 | Text editing | 1 | device | pass |
| D7 | Copy and paste with permission | 1 | device | pass |
| D8 | Drag and drop | 1 | device | none |
| E1 | Render a web page with the shared Browser/CSSOM | 7 | device | partial |
| E2 | HTTPS pages | 3 | device | partial |
| E3 | JavaScript execution | 3 | device | none |
| E4 | Tabs, history and bookmarks | 1 | device | none |
| E5 | Download, upload and file picker | 2 | device | partial |
| E6 | Audio and video playback | 1 | device | none |
| E7 | Run an Itonami dapp from the launcher | 3 | device | none |
| F1 | Internal storage (NVMe) | 2 | device | partial |
| F2 | A durable file system | 1 | device | partial |
| F3 | Wi-Fi | 3 | device | partial |
| F4 | Ethernet and DHCP | 1 | device | partial |
| F5 | USB storage | 1 | device | partial |
| F6 | Bluetooth | 1 | device | none |
| G1 | Verified boot and signed images | 3 | release | pass |
| G2 | Per-app isolation | 2 | device | partial |
| G3 | Data encrypted at rest | 2 | device | none |
| G4 | Permission broker | 1 | device | pass |
| G5 | Key lifecycle and revocation | 1 | release | pass |
| H1 | Signed update download and apply | 3 | release | none |
| H2 | Rollback after a bad update | 3 | release | none |
| H3 | Recovery mode and recovery image | 2 | release | pass |
| H4 | Backup and restore of user data | 1 | release | none |
| I1 | Suspend and resume | 2 | device | none |
| I2 | Battery and power management | 1 | device | none |
| I3 | Display scaling and external displays | 2 | device | none |
| I4 | Audio output | 1 | device | none |
| I5 | High-contrast mode | 1 | device | pass |
| I6 | Screen reader | 1 | device | none |
| I7 | Text and UI scaling for low vision | 1 | device | pass |
| I8 | Everything reachable by keyboard alone | 1 | device | pass |

(Each row's procedure, expected result, required evidence, current note and links are in the EDN.)

## Reference machine (owner, 2026-10-23)

The owner's answer: the reference is a VM on the Mac the agent works on, and the ChromeOS it is compared with is the
latest ChromeOS in a VM on the same Mac. For the details the owner said to take the recommended choice, and this file does:

- **The VM** is the QEMU + UEFI stack the gates already run on this Mac (MacBookPro18,4, Apple M1 Max); each receipt records the
  host, the QEMU version, the commit and a hash of the serial log and of every screenshot.
- **A run in it with a kept receipt counts as `:device`-level evidence** (`scripts/vm-receipt.cljk` writes the receipt;
  `os/aiueos/qualification/receipts/vm-20261023/` holds the first two).
- **No row is excluded.** A row the VM cannot exercise (Wi-Fi, Bluetooth, battery, suspend, an external display, a touchpad) stays
  `:unachieved`; `:release` rows still need the release artifact.
- **Not done:** the expected behaviours were taken from ChromeOS and were not re-measured in a ChromeOS VM on this Mac. The owner can
  overturn any of the above; the checker follows `reference-machine` in the scorecard file.
