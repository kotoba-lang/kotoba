#!/usr/bin/env python3
"""Deterministic QEMU verification for fail-closed UEFI rollback handling.

Verifies three boot-time invariants against a normal bootloader build:
- Case R1: when the primary ESP kernel fails SHA-256 admission and a decoy
  FAT16 volume (GPT recovery partition) sits ahead of a valid recovery drive,
  the loader rejects the decoy, restores KERNEL.ELF and INITRD.IMG only from
  the verified RAM buffers admitted from the recovery volume with read-back
  compare, and leaves system-side BOOTX64.EFI untouched.
- Case R2: when the admitted recovery drive carries valid KERNEL.ELF and
  INITRD.IMG but a 1-bit-flipped BOOTX64.EFI (MZ header preserved), rollback
  still restores KERNEL.ELF and INITRD.IMG while leaving system-side
  BOOTX64.EFI byte-unchanged (never reading or copying BOOTX64.EFI from the
  recovery volume).
- Case R3: rebooting the disk restored in Case R1 without any extra drive
  boots directly from the primary ESP with no recovery or rollback markers.
"""

import argparse
import hashlib
import importlib.util
import json
import os
import shutil
import struct
import subprocess
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
AIUEOS = HERE.parent
BUILD_UEFI = HERE / "build-uefi.sh"
MAKE_IMAGE = HERE / "make-release-image.py"
MAKE_AIUEFS = HERE / "make-aiuefs-image.py"
SECTOR = 512

BUILD_ENV_STRIP = (
    "AIUEOS_ALLOW_TEST_UPDATE_KEY",
    "AIUEOS_PHYSICAL_QUALIFICATION",
    "AIUEOS_PERSISTENT_BOOT",
    "AIUEOS_EMBEDDED_RELEASE",
    "AIUEOS_INPUT_SMOKE_SYNTHETIC",
    "AIUEOS_CATALOG_POLICY_SELFTEST",
    "AIUEOS_SMOKE_FINAL_PROBE",
    "AIUEOS_OUT",
    "AIUEOS_PRODUCTION_UPDATE_KEY_HEADER",
)


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_fat32_esp_file(disk_path: Path, parts: tuple[str, ...], esp_first: int, esp_last: int) -> bytes:
    disk = disk_path.read_bytes()
    esp = disk[esp_first * SECTOR:(esp_last + 1) * SECTOR]
    if esp[82:90] != b"FAT32   " or esp[510:512] != b"\x55\xaa":
        raise ValueError("invalid FAT32 ESP header")
    bps = struct.unpack_from("<H", esp, 11)[0]
    spc = esp[13]
    reserved = struct.unpack_from("<H", esp, 14)[0]
    fats = esp[16]
    fat_sectors = struct.unpack_from("<I", esp, 36)[0]
    root_cluster = struct.unpack_from("<I", esp, 44)[0]
    data_start = reserved + fats * fat_sectors
    cluster_size = bps * spc
    fat = esp[reserved * bps:(reserved + fat_sectors) * bps]

    def read_chain(start_cluster: int) -> bytes:
        out = bytearray()
        cluster, seen = start_cluster, set()
        while 2 <= cluster < 0x0FFFFFF8:
            if cluster in seen:
                raise ValueError("FAT32 cluster loop")
            seen.add(cluster)
            off = (data_start + (cluster - 2) * spc) * bps
            out.extend(esp[off:off + cluster_size])
            cluster = struct.unpack_from("<I", fat, cluster * 4)[0] & 0x0FFFFFFF
        return bytes(out)

    def fat83(name: str) -> bytes:
        stem, dot, suffix = name.partition(".")
        return (stem.upper().ljust(8) + (suffix.upper() if dot else "").ljust(3)).encode("ascii")

    cur = root_cluster
    for idx, component in enumerate(parts):
        wanted, entries, found = fat83(component), read_chain(cur), None
        for off in range(0, len(entries), 32):
            ent = entries[off:off + 32]
            if ent[0] == 0x00:
                break
            if ent[0] == 0xE5 or ent[11] == 0x0F:
                continue
            if ent[:11] == wanted:
                cl = (struct.unpack_from("<H", ent, 20)[0] << 16) | struct.unpack_from("<H", ent, 26)[0]
                found = (cl, struct.unpack_from("<I", ent, 28)[0])
                break
        if found is None:
            raise ValueError(f"missing ESP file component {component!r}")
        cur, sz = found
        if idx == len(parts) - 1:
            return read_chain(cur)[:sz]
    raise ValueError("empty path")


def esp_hashes(disk_path: Path, make_img) -> dict[str, str]:
    ef, el = make_img.ESP_FIRST, make_img.ESP_LAST
    return {
        "efi": sha256_bytes(read_fat32_esp_file(disk_path, ("EFI", "BOOT", "BOOTX64.EFI"), ef, el)),
        "kernel": sha256_bytes(read_fat32_esp_file(disk_path, ("EFI", "AIUEOS", "KERNEL.ELF"), ef, el)),
        "initrd": sha256_bytes(read_fat32_esp_file(disk_path, ("EFI", "AIUEOS", "INITRD.IMG"), ef, el)),
    }


def find_ovmf(override: str | None) -> str:
    if override and Path(override).is_file():
        return override
    for cand in (
        "/usr/share/OVMF/OVMF_CODE_4M.fd",
        "/usr/share/OVMF/OVMF_CODE.fd",
        "/usr/share/edk2/x64/OVMF_CODE.fd",
        "/opt/homebrew/share/qemu/edk2-x86_64-code.fd",
    ):
        if Path(cand).is_file():
            return cand
    raise SystemExit("OVMF firmware not found")


def build_normal_profile(out_dir: Path, amu_source: str | None) -> dict[str, Path]:
    env = {k: v for k, v in os.environ.items() if k not in BUILD_ENV_STRIP}
    env["AIUEOS_OUT"] = str(out_dir)
    env["AIUEOS_INPUT_SMOKE_SYNTHETIC"] = "1"
    env["AIUEOS_SMOKE_FINAL_PROBE"] = "1"
    if amu_source:
        env["AIUEOS_AMU_SOURCE"] = amu_source
    proc = subprocess.run(["sh", str(BUILD_UEFI)], env=env, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"build-uefi.sh failed (rc={proc.returncode}):\n{proc.stderr}\n{proc.stdout}")
    return {
        "efi": out_dir / "esp/EFI/BOOT/BOOTX64.EFI",
        "kernel": out_dir / "esp/EFI/AIUEOS/KERNEL.ELF",
        "initrd": out_dir / "esp/EFI/AIUEOS/INITRD.IMG",
    }


def run_qemu_case(
    name: str,
    work_dir: Path,
    disk_path: Path,
    blk_src: Path,
    extra_drive: Path | None,
    ovmf: str,
    accel: str,
    timeout: int,
) -> tuple[dict, str, str]:
    blk_run = work_dir / f"{name}-blk.img"
    shutil.copyfile(blk_src, blk_run)
    debug_log = work_dir / f"{name}-debug.log"
    serial_log = work_dir / f"{name}-serial.log"
    for p in (debug_log, serial_log):
        if p.exists():
            p.unlink()
    cpu = "host" if accel == "kvm" else "max"
    cmd = [
        "qemu-system-x86_64",
        "-machine", f"q35,accel={accel}", "-cpu", cpu, "-m", "128M", "-smp", "2",
        "-drive", f"if=pflash,format=raw,readonly=on,file={ovmf}",
        "-drive", f"format=raw,snapshot=off,file={disk_path}",
    ]
    if extra_drive is not None:
        cmd += ["-drive", f"format=raw,snapshot=on,file={extra_drive}"]
    cmd += [
        "-device", "isa-debugcon,iobase=0xe9,chardev=debug",
        "-chardev", f"file,id=debug,path={debug_log}",
        "-device", "isa-debug-exit,iobase=0xf4,iosize=0x04",
        "-device", "virtio-rng-pci",
        "-drive", f"if=none,id=aiueosblk,format=raw,file={blk_run}",
        "-device", "virtio-blk-pci,drive=aiueosblk,disable-legacy=on",
        "-device", "virtio-keyboard-pci,disable-legacy=on",
        "-device", "virtio-vga,id=aiueosvga,disable-legacy=on,max_outputs=2",
        "-display", "none", "-serial", f"file:{serial_log}", "-monitor", "none", "-no-reboot",
    ]
    started = time.monotonic()
    timed_out = False
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    while proc.poll() is None:
        if time.monotonic() - started >= timeout:
            timed_out = True
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=5)
            break
        time.sleep(0.25)
    _, stderr = proc.communicate()
    dbg = debug_log.read_text(encoding="utf-8", errors="replace") if debug_log.is_file() else ""
    ser = serial_log.read_text(encoding="utf-8", errors="replace") if serial_log.is_file() else ""
    meta = {
        "name": name,
        "accel": accel,
        "cpu": cpu,
        "ovmf": ovmf,
        "returncode": proc.returncode,
        "timedOut": timed_out,
        "elapsedSeconds": round(time.monotonic() - started, 2),
        "qemuStderr": stderr.decode("utf-8", errors="replace").strip(),
    }
    return meta, dbg, ser


def pick_lines(text: str, prefixes: tuple[str, ...]) -> list[str]:
    return [line for raw in text.splitlines() if any(p in (line := raw.replace("\r", "").strip()) for p in prefixes)]


def count_kernel_fails_before_recovery(dbg: str) -> int:
    marker = "AIUEOS_LOADER_RECOVERY_OK kernel-from-alternate-volume sha256-v1"
    idx = dbg.find(marker)
    assert idx != -1, f"missing {marker} in debug log:\n{dbg}"
    return dbg[:idx].count("AIUEOS_LOADER_FAIL kernel-sha256")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--accel", choices=("kvm", "tcg", "auto"), default="tcg")
    parser.add_argument("--ovmf", default=None)
    parser.add_argument("--timeout", type=int, default=360)
    parser.add_argument("--amu-source", default=os.environ.get("AIUEOS_AMU_SOURCE"))
    parser.add_argument("--keep-workdir", action="store_true")
    args = parser.parse_args()

    accel = ("kvm" if os.access("/dev/kvm", os.R_OK | os.W_OK) else "tcg") if args.accel == "auto" else args.accel
    ovmf = find_ovmf(args.ovmf)
    make_img = load_module("make_release_image", MAKE_IMAGE)

    tmp = Path(tempfile.mkdtemp(prefix="kotoba-1129-rollback-"))
    try:
        art = build_normal_profile(tmp / "normal", args.amu_source)
        valid_hashes = {k: sha256_bytes(v.read_bytes()) for k, v in art.items()}

        base_img = tmp / "base.img"
        make_img.build_image(base_img, art["efi"], art["kernel"], art["initrd"], version=1)
        base_corrupt = tmp / "base-corrupt.img"
        make_img.corrupt_image(base_img, base_corrupt, "primary-kernel")

        # Overwrite GPT recovery partition with a decoy FAT16 volume so OVMF
        # enumerates the decoy ahead of any external recovery drive.
        decoy_dir = tmp / "decoy"
        decoy_dir.mkdir()
        (decoy_dir / "BOOTX64.EFI").write_bytes(b"DECOY-NOT-PE" * 32)
        (decoy_dir / "KERNEL.ELF").write_bytes(b"DECOY-KERNEL" * 64)
        (decoy_dir / "INITRD.IMG").write_bytes(b"DECOY-INITRD" * 64)
        decoy_fat16 = make_img.make_fat16(
            decoy_dir / "BOOTX64.EFI", decoy_dir / "KERNEL.ELF", decoy_dir / "INITRD.IMG"
        )
        disk_bytes = bytearray(base_corrupt.read_bytes())
        rec_start = make_img.RECOVERY_FIRST * SECTOR
        rec_end = (make_img.RECOVERY_LAST + 1) * SECTOR
        assert len(decoy_fat16) == rec_end - rec_start, (
            f"decoy FAT16 size mismatch: {len(decoy_fat16)} != {rec_end - rec_start}"
        )
        disk_bytes[rec_start:rec_end] = decoy_fat16
        base_corrupt.write_bytes(disk_bytes)

        recovery_valid = tmp / "recovery-valid.img"
        recovery_valid.write_bytes(make_img.make_fat16(art["efi"], art["kernel"], art["initrd"]))

        bad_efi = tmp / "bad-bootx64.efi"
        efi_bytes = bytearray(art["efi"].read_bytes())
        assert len(efi_bytes) >= 64 and efi_bytes[:2] == b"MZ"
        efi_bytes[len(efi_bytes) // 2] ^= 0x01
        bad_efi.write_bytes(efi_bytes)
        recovery_bad_boot = tmp / "recovery-bad-boot.img"
        recovery_bad_boot.write_bytes(make_img.make_fat16(bad_efi, art["kernel"], art["initrd"]))

        blk_src = tmp / "virtio-blk-smoke.img"
        subprocess.run([
            "python3", str(MAKE_AIUEFS),
            "--entry", f"app/hello,{AIUEOS / 'kotoba/user-smoke.elf'},{AIUEOS / 'kotoba/user-smoke.sig'}",
            "--entry", f"app/worker,{AIUEOS / 'kotoba/user-smoke.elf'},{AIUEOS / 'kotoba/user-smoke.sig'}",
            "--catalog-signature", str(AIUEOS / "kotoba/app-catalog.sig"),
            "--output", str(blk_src),
        ], check=True, capture_output=True, text=True)

        r1_disk = tmp / "r1-disk.img"
        r2_disk = tmp / "r2-disk.img"
        shutil.copyfile(base_corrupt, r1_disk)
        shutil.copyfile(base_corrupt, r2_disk)
        r2_before = esp_hashes(r2_disk, make_img)
        r2_before_efi = read_fat32_esp_file(r2_disk, ("EFI", "BOOT", "BOOTX64.EFI"), make_img.ESP_FIRST, make_img.ESP_LAST)
        bad_efi_sha256 = sha256_bytes(bytes(efi_bytes))
        assert bad_efi_sha256 != valid_hashes["efi"]
        assert r2_before["kernel"] != valid_hashes["kernel"]
        assert r2_before["efi"] == valid_hashes["efi"]
        assert r2_before["initrd"] == valid_hashes["initrd"]

        prefixes = (
            "AIUEOS_LOADER_FAIL",
            "AIUEOS_LOADER_INTEGRITY_OK",
            "AIUEOS_LOADER_RECOVERY_OK",
            "AIUEOS_UPDATE_ROLLBACK",
            "AIUEOS_UPDATE_ROLLED_BACK",
            "AIUEOS_EXCEPTION_OK",
        )

        # Case R1: decoy ahead of valid recovery drive -> ignores decoy, restores verified chain
        meta_r1, dbg_r1, ser_r1 = run_qemu_case(
            "case-r1-valid-rollback", tmp, r1_disk, blk_src, recovery_valid, ovmf, accel, args.timeout
        )
        assert not meta_r1["timedOut"] and meta_r1["returncode"] == 97, f"R1 unexpected exit: {meta_r1}\n{dbg_r1}"
        r1_fails = count_kernel_fails_before_recovery(dbg_r1)
        assert r1_fails >= 2, f"R1 expected >=2 kernel-sha256 fails before recovery (primary+decoy), got {r1_fails}:\n{dbg_r1}"
        assert "AIUEOS_UPDATE_ROLLED_BACK previous-version-restored" in dbg_r1, f"R1 missing debugcon rollback:\n{dbg_r1}"
        assert "AIUEOS_UPDATE_ROLLED_BACK previous-version-restored" in ser_r1, f"R1 missing serial rollback:\n{ser_r1[-2000:]}"
        assert "AIUEOS_UPDATE_ROLLBACK_REFUSED" not in dbg_r1 and "AIUEOS_UPDATE_ROLLBACK_REFUSED" not in ser_r1
        assert "AIUEOS_UPDATE_ROLLBACK_FAIL" not in dbg_r1 and "AIUEOS_UPDATE_ROLLBACK_FAIL" not in ser_r1
        r1_after = esp_hashes(r1_disk, make_img)
        assert r1_after == valid_hashes, f"R1 ESP mismatch: expected={valid_hashes} got={r1_after}"

        # Case R2: admitted recovery with 1-bit flipped BOOTX64.EFI -> restores KERNEL.ELF
        # and INITRD.IMG while leaving system-side BOOTX64.EFI byte-unchanged
        meta_r2, dbg_r2, ser_r2 = run_qemu_case(
            "case-r2-bad-boot-preserves-system-efi", tmp, r2_disk, blk_src, recovery_bad_boot, ovmf, accel, args.timeout
        )
        assert not meta_r2["timedOut"] and meta_r2["returncode"] == 97, f"R2 unexpected exit: {meta_r2}\n{dbg_r2}"
        r2_fails = count_kernel_fails_before_recovery(dbg_r2)
        assert r2_fails >= 2, f"R2 expected >=2 kernel-sha256 fails before recovery (primary+decoy), got {r2_fails}:\n{dbg_r2}"
        assert "AIUEOS_UPDATE_ROLLED_BACK previous-version-restored" in dbg_r2, f"R2 missing debugcon rollback:\n{dbg_r2}"
        assert "AIUEOS_UPDATE_ROLLED_BACK previous-version-restored" in ser_r2, f"R2 missing serial rollback:\n{ser_r2[-2000:]}"
        assert "AIUEOS_UPDATE_ROLLBACK_REFUSED" not in dbg_r2 and "AIUEOS_UPDATE_ROLLBACK_REFUSED" not in ser_r2
        assert "AIUEOS_UPDATE_ROLLBACK_FAIL" not in dbg_r2 and "AIUEOS_UPDATE_ROLLBACK_FAIL" not in ser_r2
        r2_after_efi = read_fat32_esp_file(r2_disk, ("EFI", "BOOT", "BOOTX64.EFI"), make_img.ESP_FIRST, make_img.ESP_LAST)
        r2_after = esp_hashes(r2_disk, make_img)
        assert r2_after["kernel"] == valid_hashes["kernel"], f"R2 did not restore KERNEL.ELF: {r2_after}"
        assert r2_after["initrd"] == valid_hashes["initrd"], f"R2 did not restore INITRD.IMG: {r2_after}"
        assert r2_after_efi == r2_before_efi, "R2 modified system-side BOOTX64.EFI bytes!"
        assert r2_after["efi"] == r2_before["efi"] == valid_hashes["efi"] and r2_after["efi"] != bad_efi_sha256

        # Case R3: reboot restored R1 disk with no extra drive -> direct primary boot
        meta_r3, dbg_r3, ser_r3 = run_qemu_case(
            "case-r3-post-rollback-direct-boot", tmp, r1_disk, blk_src, None, ovmf, accel, args.timeout
        )
        assert not meta_r3["timedOut"] and meta_r3["returncode"] == 97, f"R3 unexpected exit: {meta_r3}\n{dbg_r3}"
        for forbidden in ("AIUEOS_LOADER_FAIL", "AIUEOS_LOADER_RECOVERY_OK", "AIUEOS_UPDATE_ROLLED_BACK"):
            assert forbidden not in dbg_r3, f"R3 unexpected debugcon marker {forbidden}:\n{dbg_r3}"
            assert forbidden not in ser_r3, f"R3 unexpected serial marker {forbidden}:\n{ser_r3[-2000:]}"
        assert "AIUEOS_LOADER_INTEGRITY_OK sha256-v1" in dbg_r3, f"R3 missing AIUEOS_LOADER_INTEGRITY_OK:\n{dbg_r3}"
        assert "AIUEOS_EXCEPTION_OK vector=6" in dbg_r3, f"R3 missing AIUEOS_EXCEPTION_OK:\n{dbg_r3}"
        assert "AIUEOS_EXCEPTION_OK vector=6 invalid-opcode" in ser_r3, f"R3 missing serial AIUEOS_EXCEPTION_OK:\n{ser_r3[-2000:]}"

        print(json.dumps({
            "validSha256": valid_hashes,
            "caseR1_validRollback": {
                **meta_r1, "kernelFailsBeforeRecovery": r1_fails, "espSha256": r1_after,
                "debugLines": pick_lines(dbg_r1, prefixes), "serialLines": pick_lines(ser_r1, prefixes),
            },
            "caseR2_kernelInitrdRestoredEfiUntouched": {
                **meta_r2, "kernelFailsBeforeRecovery": r2_fails, "efiByteUnchanged": True,
                "kernelInitrdRestored": True, "recoveryFlippedEfiSha256": bad_efi_sha256,
                "espSha256": r2_after,
                "debugLines": pick_lines(dbg_r2, prefixes), "serialLines": pick_lines(ser_r2, prefixes),
            },
            "caseR3_directBootAfterRollback": {
                **meta_r3,
                "debugLines": pick_lines(dbg_r3, prefixes), "serialLines": pick_lines(ser_r3, prefixes),
            },
            "status": "AIUEOS_UEFI_ROLLBACK_QEMU_OK",
        }, indent=2))
        print("AIUEOS_UEFI_ROLLBACK_QEMU_OK")
        return 0
    finally:
        if not args.keep_workdir:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
