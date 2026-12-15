#!/usr/bin/env python3
"""KOTOBA-1048 / KOTOBA-1045: M1 Real KERNEL.ELF Linkage & Live QEMU Boot Verifier.

Compiles the four pure-Kotoba AOSP M1/M2 kernel cores (aosp_avb2_ab,
aosp_kernel_mm_sched, aosp_gki_syscall, aosp_binder_security) via the pinned
Amu selfhost compiler (--target x86_64-aiueos-kernel-v1 --artifact object
--fuel 4194304), links them with the minimal freestanding x86_64 entry/COM1
harness into a real 64-bit ELF64 KERNEL.ELF with strict 4 KiB W^X segment
separation, audits ELF64 program & section headers fail-closed, live-boots
KERNEL.ELF under qemu-system-x86_64 (on bare-metal gad via SSH and/or locally),
and executes fail-closed negative mutation controls.

Also compiles the three AArch64 pure-Kotoba kernel cores
(--target aarch64-aiueos-kernel-v1 --artifact object --fuel 4194304) and tests
AArch64 partial/static linkage when a cross-linker (zig ld.lld) is present.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

PF_X = 0x1
PF_W = 0x2
PF_R = 0x4
PT_LOAD = 1
PT_NOTE = 4
SHF_WRITE = 0x1
SHF_ALLOC = 0x2
SHF_EXECINSTR = 0x4

EXPECTED_SERIAL_MARKERS: Tuple[str, ...] = (
    "AIUEOS_M1_KERNEL_ELF_BOOT",
    "AIUEOS_M1_AVB2_OK",
    "AIUEOS_M1_MM_SCHED_OK",
    "AIUEOS_M1_GKI_SYSCALL_OK",
    "AIUEOS_M1_BINDER_GRANT_OK",
    "AIUEOS_M1_KERNEL_ELF_PASS",
)

X86_MODULES: Tuple[Tuple[str, str], ...] = (
    ("aosp_avb2_ab", "lib/kotoba.aiueos/os/aiueos/native/aosp_avb2_ab.kotoba"),
    ("aosp_kernel_mm_sched", "lib/kotoba.aiueos/os/aiueos/native/aosp_kernel_mm_sched.kotoba"),
    ("aosp_gki_syscall", "lib/kotoba.aiueos/os/aiueos/native/aosp_gki_syscall.kotoba"),
    ("aosp_binder_security", "lib/kotoba.aiueos/os/aiueos/native/aosp_binder_security.kotoba"),
)

A64_MODULES: Tuple[Tuple[str, str], ...] = (
    ("a64_boot_mmu_wx", "lib/kotoba.aiueos/os/aiueos/aarch64/a64_boot_mmu_wx.kotoba"),
    ("a64_el0_sched_gic", "lib/kotoba.aiueos/os/aiueos/aarch64/a64_el0_sched_gic.kotoba"),
    ("a64_smp_barrier_probe", "lib/kotoba.aiueos/os/aiueos/aarch64/a64_smp_barrier_probe.kotoba"),
)

MUTATIONS: Dict[str, Tuple[str, str, str, str]] = {
    "avb-rollback": (
        "aosp_avb2_ab",
        "(< rollback-index stored-floor) -106",
        "(< rollback-index stored-floor) 0",
        "AIUEOS_M1_AVB2_FAIL",
    ),
    "vmm-rwx": (
        "aosp_kernel_mm_sched",
        "(if (= (bit-and prot 6) 6)\n                  -214",
        "(if (= (bit-and prot 6) 6)\n                  0",
        "AIUEOS_M1_MM_SCHED_FAIL",
    ),
    "keymint-export": (
        "aosp_binder_security",
        "(or (= op 5) (not (= (bit-and req-flags 1) 0))) -230",
        "(or (= op 5) (not (= (bit-and req-flags 1) 0))) slot-handle",
        "AIUEOS_M1_BINDER_GRANT_FAIL",
    ),
}


@dataclass
class CompiledObject:
    name: str
    target: str
    source_sha256: str
    obj_bytes: int
    obj_sha256: str
    compiler_stdout: str


@dataclass
class ElfSegmentInfo:
    index: int
    p_type: int
    p_flags: int
    flags_str: str
    p_offset: int
    p_vaddr: int
    p_paddr: int
    p_filesz: int
    p_memsz: int
    p_align: int


@dataclass
class ElfSectionInfo:
    name: str
    sh_type: int
    sh_flags: int
    flags_str: str
    sh_addr: int
    sh_offset: int
    sh_size: int
    sh_addralign: int


@dataclass
class BootRunResult:
    backend: str
    mutation: str
    kernel_bytes: int
    kernel_sha256: str
    wx_audit_ok: bool
    wx_audit_error: str
    qemu_exit_code: int
    serial_log: str
    readelf_l: str
    readelf_s: str
    passed: bool
    failure_reason: str


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def discover_repo_root() -> Path:
    here = Path(__file__).resolve()
    return here.parents[5]


def discover_amu_compiler(explicit: Optional[str]) -> Path:
    if explicit:
        p = Path(explicit).expanduser().resolve()
        if not p.is_file():
            raise FileNotFoundError(f"Explicit --amu compiler not found: {p}")
        return p
    env_path = os.environ.get("AMU_FULL_ROOT_MACHO")
    if env_path:
        p = Path(env_path).expanduser().resolve()
        if p.is_file():
            return p
    candidates = [
        Path("/Volumes/Extreme SSD/261201-development/worktrees/amu-aiueos-a64-kernel-t1/seed/bootstrap/aarch64-macos/amu-full-root.macho"),
        discover_repo_root() / "_native/amu/seed/bootstrap/aarch64-macos/amu-full-root.macho",
        Path("/Users/junkawasaki/github/kotoba-lang/amu/seed/bootstrap/aarch64-macos/amu-full-root.macho"),
    ]
    for c in candidates:
        if c.is_file():
            return c
    raise FileNotFoundError("Could not locate amu-full-root.macho; pass --amu PATH")


def compile_kotoba_object(
    amu_bin: Path,
    scope_dir: Path,
    name: str,
    src_text: str,
    target: str,
    fuel: int,
) -> Tuple[Path, CompiledObject]:
    src_dir = scope_dir / "src"
    obj_dir = scope_dir / "obj"
    src_dir.mkdir(parents=True, exist_ok=True)
    obj_dir.mkdir(parents=True, exist_ok=True)

    staged = src_dir / f"{name}.kotoba"
    staged.write_text(src_text, encoding="utf-8")
    out_rel = f"obj/{name}.o"
    out_path = scope_dir / out_rel
    if out_path.exists():
        out_path.unlink()

    dir_fd = os.open(str(scope_dir), os.O_RDONLY)
    dup_fd: Optional[int] = None
    try:
        if dir_fd != 3:
            os.dup2(dir_fd, 3)
            dup_fd = 3
        else:
            dup_fd = dir_fd
        proc = subprocess.run(
            [
                str(amu_bin),
                "compile",
                f"src/{name}.kotoba",
                "--target",
                target,
                "--artifact",
                "object",
                "--output",
                out_rel,
                "--fuel",
                str(fuel),
            ],
            pass_fds=(3,),
            capture_output=True,
            text=True,
            check=False,
        )
    finally:
        if dup_fd is not None and dup_fd != dir_fd:
            os.close(dup_fd)
        os.close(dir_fd)

    if proc.returncode != 0 or not out_path.is_file():
        raise RuntimeError(
            f"Amu compile failed for {name} ({target}): rc={proc.returncode} "
            f"stdout={proc.stdout.strip()!r} stderr={proc.stderr.strip()!r}"
        )

    return out_path, CompiledObject(
        name=name,
        target=target,
        source_sha256=hashlib.sha256(src_text.encode("utf-8")).hexdigest(),
        obj_bytes=out_path.stat().st_size,
        obj_sha256=sha256_file(out_path),
        compiler_stdout=proc.stdout.strip(),
    )


def format_pflags(flags: int) -> str:
    return (
        ("R" if (flags & PF_R) else " ")
        + ("W" if (flags & PF_W) else " ")
        + ("E" if (flags & PF_X) else " ")
    )


def format_shflags(flags: int) -> str:
    out = ""
    if flags & SHF_WRITE:
        out += "W"
    if flags & SHF_ALLOC:
        out += "A"
    if flags & SHF_EXECINSTR:
        out += "X"
    return out or "-"


def audit_elf64_wx(elf_path: Path) -> Tuple[bool, str, List[ElfSegmentInfo], List[ElfSectionInfo]]:
    data = elf_path.read_bytes()
    if len(data) < 64 or data[:4] != b"\x7fELF":
        return False, "not an ELF file", [], []
    if data[4] != 2 or data[5] != 1:
        return False, f"expected ELF64 LE, got class={data[4]} data={data[5]}", [], []

    e_type, e_machine = struct.unpack_from("<HH", data, 16)
    if e_type != 2 or e_machine != 62:
        return False, f"expected ET_EXEC(2)/EM_X86_64(62), got type={e_type} mach={e_machine}", [], []

    e_phoff, e_shoff = struct.unpack_from("<QQ", data, 32)
    e_phentsize, e_phnum, e_shentsize, e_shnum, e_shstrndx = struct.unpack_from("<HHHHH", data, 54)

    segments: List[ElfSegmentInfo] = []
    has_rx = False
    has_ro = False
    has_rw = False
    has_note = False

    for i in range(e_phnum):
        off = e_phoff + i * e_phentsize
        p_type, p_flags, p_offset, p_vaddr, p_paddr, p_filesz, p_memsz, p_align = struct.unpack_from(
            "<IIQQQQQQ", data, off
        )
        seg = ElfSegmentInfo(
            index=i,
            p_type=p_type,
            p_flags=p_flags,
            flags_str=format_pflags(p_flags),
            p_offset=p_offset,
            p_vaddr=p_vaddr,
            p_paddr=p_paddr,
            p_filesz=p_filesz,
            p_memsz=p_memsz,
            p_align=p_align,
        )
        segments.append(seg)
        if p_type == PT_LOAD:
            if (p_flags & PF_W) and (p_flags & PF_X):
                return False, f"W^X VIOLATION: PT_LOAD[{i}] has both PF_W and PF_X (flags={p_flags:#x})", segments, []
            if (p_vaddr & 0xFFF) != 0 or (p_paddr & 0xFFF) != 0:
                return False, f"PT_LOAD[{i}] not 4 KiB page-aligned (vaddr={p_vaddr:#x})", segments, []
            if p_flags == (PF_R | PF_X):
                has_rx = True
            elif p_flags == PF_R:
                has_ro = True
            elif p_flags == (PF_R | PF_W):
                has_rw = True
        elif p_type == PT_NOTE:
            has_note = True

    sections: List[ElfSectionInfo] = []
    if e_shoff and e_shnum:
        shstr_off_hdr = e_shoff + e_shstrndx * e_shentsize
        shstr_offset, shstr_size = struct.unpack_from("<QQ", data, shstr_off_hdr + 24)
        shstr = data[shstr_offset : shstr_offset + shstr_size]
        for i in range(e_shnum):
            off = e_shoff + i * e_shentsize
            sh_name_idx, sh_type, sh_flags, sh_addr, sh_offset, sh_size = struct.unpack_from(
                "<IIQQQQ", data, off
            )
            sh_addralign = struct.unpack_from("<Q", data, off + 48)[0]
            end_idx = shstr.find(b"\x00", sh_name_idx)
            sname = shstr[sh_name_idx:end_idx].decode("ascii", errors="replace") if end_idx >= 0 else ""
            sections.append(
                ElfSectionInfo(
                    name=sname,
                    sh_type=sh_type,
                    sh_flags=sh_flags,
                    flags_str=format_shflags(sh_flags),
                    sh_addr=sh_addr,
                    sh_offset=sh_offset,
                    sh_size=sh_size,
                    sh_addralign=sh_addralign,
                )
            )
            if (sh_flags & SHF_ALLOC) and (sh_flags & SHF_WRITE) and (sh_flags & SHF_EXECINSTR):
                return False, f"W^X VIOLATION: section {sname!r} has both SHF_WRITE and SHF_EXECINSTR", segments, sections

    if not (has_rx and has_ro and has_rw and has_note):
        return (
            False,
            f"missing required segments: rx={has_rx} ro={has_ro} rw={has_rw} note={has_note}",
            segments,
            sections,
        )

    return True, "", segments, sections


def inject_elf_wx_mutation(elf_path: Path) -> None:
    """Mutate PT_LOAD[0] p_flags to PF_R|PF_W|PF_X (7) to prove fail-closed W^X audit."""
    raw = bytearray(elf_path.read_bytes())
    e_phoff = struct.unpack_from("<Q", raw, 32)[0]
    e_phentsize, e_phnum = struct.unpack_from("<HH", raw, 54)
    for i in range(e_phnum):
        off = e_phoff + i * e_phentsize
        p_type = struct.unpack_from("<I", raw, off)[0]
        if p_type == PT_LOAD:
            struct.pack_into("<I", raw, off + 4, PF_R | PF_W | PF_X)
            elf_path.write_bytes(bytes(raw))
            return
    raise RuntimeError("No PT_LOAD found for elf-wx-rwx mutation")


def build_and_boot_local(
    link_dir: Path,
    obj_paths: Sequence[Path],
    build_dir: Path,
    mutation: str,
    timeout_sec: int,
) -> BootRunResult:
    build_dir.mkdir(parents=True, exist_ok=True)
    entry_o = build_dir / "m1_entry.o"
    harness_o = build_dir / "m1_harness.o"
    kernel_elf = build_dir / "KERNEL.ELF"
    serial_file = build_dir / "serial.log"

    subprocess.run(
        [
            "zig", "cc", "-target", "x86_64-freestanding-none",
            "-c", "-o", str(entry_o), str(link_dir / "m1_entry.S"),
        ],
        check=True,
    )
    subprocess.run(
        [
            "zig", "cc", "-target", "x86_64-freestanding-none",
            "-std=c11", "-O2", "-ffreestanding", "-fno-stack-protector",
            "-mno-red-zone", "-Wall", "-Wextra", "-Werror",
            "-c", "-o", str(harness_o), str(link_dir / "m1_harness.c"),
        ],
        check=True,
    )
    subprocess.run(
        [
            "zig", "ld.lld", "-z", "max-page-size=0x1000", "-z", "noexecstack",
            "-T", str(link_dir / "m1_kernel.ld"),
            "-o", str(kernel_elf),
            str(entry_o), str(harness_o),
            *[str(p) for p in obj_paths],
        ],
        check=True,
    )

    if mutation == "elf-wx-rwx":
        inject_elf_wx_mutation(kernel_elf)

    wx_ok, wx_err, segments, sections = audit_elf64_wx(kernel_elf)
    readelf_l = "\n".join(
        f"  [{s.index}] type={s.p_type} flags={s.flags_str} off={s.p_offset:#x} "
        f"vaddr={s.p_vaddr:#x} filesz={s.p_filesz:#x} memsz={s.p_memsz:#x} align={s.p_align:#x}"
        for s in segments
    )
    readelf_s = "\n".join(
        f"  {s.name:14s} flags={s.flags_str:3s} addr={s.sh_addr:#010x} "
        f"off={s.sh_offset:#08x} size={s.sh_size:#08x} align={s.sh_addralign}"
        for s in sections
        if s.name
    )

    k_bytes = kernel_elf.stat().st_size
    k_sha = sha256_file(kernel_elf)

    if not wx_ok:
        return BootRunResult(
            backend="local",
            mutation=mutation,
            kernel_bytes=k_bytes,
            kernel_sha256=k_sha,
            wx_audit_ok=False,
            wx_audit_error=wx_err,
            qemu_exit_code=-1,
            serial_log="",
            readelf_l=readelf_l,
            readelf_s=readelf_s,
            passed=False,
            failure_reason=f"ELF W^X audit rejected image before boot: {wx_err}",
        )

    if serial_file.exists():
        serial_file.unlink()

    qemu_bin = shutil.which("qemu-system-x86_64") or "/opt/homebrew/bin/qemu-system-x86_64"
    proc = subprocess.run(
        [
            qemu_bin,
            "-machine", "q35,accel=tcg",
            "-cpu", "max",
            "-m", "128M",
            "-kernel", str(kernel_elf),
            "-device", "isa-debug-exit,iobase=0xf4,iosize=0x04",
            "-display", "none",
            "-serial", f"file:{serial_file}",
            "-monitor", "none",
            "-no-reboot",
        ],
        capture_output=True,
        text=True,
        timeout=timeout_sec,
        check=False,
    )
    serial_text = serial_file.read_text(encoding="utf-8", errors="replace") if serial_file.exists() else ""
    passed, reason = evaluate_boot(proc.returncode, serial_text)
    return BootRunResult(
        backend="local",
        mutation=mutation,
        kernel_bytes=k_bytes,
        kernel_sha256=k_sha,
        wx_audit_ok=True,
        wx_audit_error="",
        qemu_exit_code=proc.returncode,
        serial_log=serial_text,
        readelf_l=readelf_l,
        readelf_s=readelf_s,
        passed=passed,
        failure_reason=reason,
    )


def build_and_boot_gad(
    link_dir: Path,
    obj_paths: Sequence[Path],
    build_dir: Path,
    mutation: str,
    timeout_sec: int,
    ssh_host: str,
) -> BootRunResult:
    build_dir.mkdir(parents=True, exist_ok=True)
    remote_dir = f"/tmp/w4-m1-{os.getpid()}-{mutation}"
    try:
        subprocess.run(["ssh", ssh_host, "mkdir", "-p", remote_dir], check=True)
        files_to_copy = [
            link_dir / "m1_kernel.ld",
            link_dir / "m1_entry.S",
            link_dir / "m1_harness.c",
            *obj_paths,
        ]
        subprocess.run(
            ["scp", "-q", *[str(p) for p in files_to_copy], f"{ssh_host}:{remote_dir}/"],
            check=True,
        )

        subprocess.run(
            [
                "ssh", ssh_host,
                "clang", "-target", "x86_64-unknown-none-elf",
                "-c", f"{remote_dir}/m1_entry.S", "-o", f"{remote_dir}/m1_entry.o",
            ],
            check=True,
        )
        subprocess.run(
            [
                "ssh", ssh_host,
                "clang", "-target", "x86_64-unknown-none-elf",
                "-std=c11", "-O2", "-ffreestanding", "-fno-stack-protector",
                "-mno-red-zone", "-mcmodel=kernel", "-fno-pic", "-fno-pie",
                "-Wall", "-Wextra", "-Werror",
                "-c", f"{remote_dir}/m1_harness.c", "-o", f"{remote_dir}/m1_harness.o",
            ],
            check=True,
        )
        remote_objs = [f"{remote_dir}/{p.name}" for p in obj_paths]
        subprocess.run(
            [
                "ssh", ssh_host,
                "x86_64-linux-gnu-ld",
                "-z", "max-page-size=0x1000",
                "-z", "noexecstack",
                "-T", f"{remote_dir}/m1_kernel.ld",
                "-o", f"{remote_dir}/KERNEL.ELF",
                f"{remote_dir}/m1_entry.o",
                f"{remote_dir}/m1_harness.o",
                *remote_objs,
            ],
            check=True,
        )

        local_kernel = build_dir / "KERNEL.gad.ELF"
        subprocess.run(["scp", "-q", f"{ssh_host}:{remote_dir}/KERNEL.ELF", str(local_kernel)], check=True)

        if mutation == "elf-wx-rwx":
            inject_elf_wx_mutation(local_kernel)
            subprocess.run(["scp", "-q", str(local_kernel), f"{ssh_host}:{remote_dir}/KERNEL.ELF"], check=True)

        readelf_l = subprocess.check_output(
            ["ssh", ssh_host, "readelf", "-Wl", f"{remote_dir}/KERNEL.ELF"],
            text=True,
        )
        readelf_s = subprocess.check_output(
            ["ssh", ssh_host, "readelf", "-WS", f"{remote_dir}/KERNEL.ELF"],
            text=True,
        )

        wx_ok, wx_err, _, _ = audit_elf64_wx(local_kernel)
        k_bytes = local_kernel.stat().st_size
        k_sha = sha256_file(local_kernel)

        if not wx_ok:
            return BootRunResult(
                backend="gad",
                mutation=mutation,
                kernel_bytes=k_bytes,
                kernel_sha256=k_sha,
                wx_audit_ok=False,
                wx_audit_error=wx_err,
                qemu_exit_code=-1,
                serial_log="",
                readelf_l=readelf_l,
                readelf_s=readelf_s,
                passed=False,
                failure_reason=f"ELF W^X audit rejected image before boot: {wx_err}",
            )

        proc = subprocess.run(
            [
                "ssh", ssh_host,
                "timeout", str(timeout_sec),
                "qemu-system-x86_64",
                "-machine", "q35,accel=tcg",
                "-cpu", "max",
                "-m", "128M",
                "-kernel", f"{remote_dir}/KERNEL.ELF",
                "-device", "isa-debug-exit,iobase=0xf4,iosize=0x04",
                "-display", "none",
                "-serial", f"file:{remote_dir}/serial.log",
                "-monitor", "none",
                "-no-reboot",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        local_serial = build_dir / "serial.gad.log"
        subprocess.run(["scp", "-q", f"{ssh_host}:{remote_dir}/serial.log", str(local_serial)], check=False)
        serial_text = local_serial.read_text(encoding="utf-8", errors="replace") if local_serial.exists() else ""
        passed, reason = evaluate_boot(proc.returncode, serial_text)
        return BootRunResult(
            backend="gad",
            mutation=mutation,
            kernel_bytes=k_bytes,
            kernel_sha256=k_sha,
            wx_audit_ok=True,
            wx_audit_error="",
            qemu_exit_code=proc.returncode,
            serial_log=serial_text,
            readelf_l=readelf_l,
            readelf_s=readelf_s,
            passed=passed,
            failure_reason=reason,
        )
    finally:
        subprocess.run(["ssh", ssh_host, "rm", "-rf", remote_dir], check=False)


def evaluate_boot(exit_code: int, serial_text: str) -> Tuple[bool, str]:
    if exit_code != 85:
        return False, f"unexpected QEMU exit code {exit_code} (expected 85 from isa-debug-exit 0x2a)"
    missing = [m for m in EXPECTED_SERIAL_MARKERS if m not in serial_text]
    if missing:
        return False, f"missing serial markers: {', '.join(missing)}"
    if "FAIL" in serial_text or "MISMATCH" in serial_text or "EXCEPTION" in serial_text:
        return False, "failure/exception marker present in serial log"
    return True, ""


def verify_aarch64_objects_and_link(
    amu_bin: Path,
    repo_root: Path,
    scope_dir: Path,
    fuel: int,
) -> Dict[str, object]:
    compiled: List[CompiledObject] = []
    obj_paths: List[Path] = []
    for name, rel_path in A64_MODULES:
        src_text = (repo_root / rel_path).read_text(encoding="utf-8")
        out_path, info = compile_kotoba_object(
            amu_bin, scope_dir, name, src_text, "aarch64-aiueos-kernel-v1", fuel
        )
        obj_paths.append(out_path)
        compiled.append(info)

    result: Dict[str, object] = {
        "objects": [asdict(c) for c in compiled],
        "partial_link": None,
        "static_link": None,
    }
    zig_bin = shutil.which("zig")
    if zig_bin:
        rel_out = scope_dir / "obj" / "a64_combined_rel.o"
        subprocess.run(
            [zig_bin, "ld.lld", "-r", "-m", "aarch64elf", "-o", str(rel_out), *[str(p) for p in obj_paths]],
            check=True,
        )
        nm_out = subprocess.check_output(["nm", "-g", str(rel_out)], text=True)
        global_syms = [line for line in nm_out.splitlines() if line.strip()]
        result["partial_link"] = {
            "linker": "zig ld.lld -r -m aarch64elf",
            "bytes": rel_out.stat().st_size,
            "sha256": sha256_file(rel_out),
            "global_symbol_count": len(global_syms),
        }

        a64_ld = scope_dir / "a64_static.ld"
        a64_ld.write_text(
            "ENTRY(a64-validate-el2-handoff)\n"
            "PHDRS { text PT_LOAD FLAGS(5); data PT_LOAD FLAGS(6); }\n"
            "SECTIONS {\n"
            "  . = 0x40080000;\n"
            "  .text : ALIGN(4096) { *(.text .text.*) } :text\n"
            "  . = ALIGN(4096);\n"
            "  .data : ALIGN(4096) { *(.data .data.*) } :data\n"
            "  /DISCARD/ : { *(.comment) *(.eh_frame) *(.note*) }\n"
            "}\n",
            encoding="utf-8",
        )
        static_out = scope_dir / "obj" / "a64_combined_static.elf"
        subprocess.run(
            [
                zig_bin, "ld.lld", "-m", "aarch64elf", "-z", "max-page-size=0x1000",
                "-T", str(a64_ld), "-o", str(static_out), *[str(p) for p in obj_paths],
            ],
            check=True,
        )
        result["static_link"] = {
            "linker": "zig ld.lld -m aarch64elf -z max-page-size=0x1000",
            "bytes": static_out.stat().st_size,
            "sha256": sha256_file(static_out),
        }
    return result


def run_single_configuration(
    amu_bin: Path,
    repo_root: Path,
    link_dir: Path,
    work_dir: Path,
    backend: str,
    mutation: str,
    fuel: int,
    timeout_sec: int,
    ssh_host: str,
) -> Tuple[List[CompiledObject], List[BootRunResult]]:
    scope_dir = work_dir / f"run-{mutation}"
    if scope_dir.exists():
        shutil.rmtree(scope_dir)
    scope_dir.mkdir(parents=True, exist_ok=True)

    obj_paths: List[Path] = []
    compiled: List[CompiledObject] = []
    for name, rel_path in X86_MODULES:
        src_text = (repo_root / rel_path).read_text(encoding="utf-8")
        if mutation in MUTATIONS:
            target_mod, old_snip, new_snip, _ = MUTATIONS[mutation]
            if name == target_mod:
                if old_snip not in src_text:
                    raise RuntimeError(f"Mutation snippet not found in {name}: {old_snip!r}")
                src_text = src_text.replace(old_snip, new_snip, 1)
        out_path, info = compile_kotoba_object(
            amu_bin, scope_dir, name, src_text, "x86_64-aiueos-kernel-v1", fuel
        )
        obj_paths.append(out_path)
        compiled.append(info)

    results: List[BootRunResult] = []
    backends = ["gad", "local"] if backend == "both" else [backend]
    for b in backends:
        b_dir = scope_dir / f"build-{b}"
        if b == "gad":
            results.append(build_and_boot_gad(link_dir, obj_paths, b_dir, mutation, timeout_sec, ssh_host))
        else:
            results.append(build_and_boot_local(link_dir, obj_paths, b_dir, mutation, timeout_sec))
    return compiled, results


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="M1 Real KERNEL.ELF Linkage & Live QEMU Verifier")
    parser.add_argument("--amu", default=None, help="Path to pinned amu-full-root.macho")
    parser.add_argument("--backend", choices=("gad", "local", "both"), default="gad")
    parser.add_argument("--ssh-host", default="gad")
    parser.add_argument(
        "--mutate",
        choices=("none", "avb-rollback", "vmm-rwx", "keymint-export", "elf-wx-rwx"),
        default="none",
    )
    parser.add_argument("--expect-fail", action="store_true", help="Exit 0 iff the run deterministically fails")
    parser.add_argument("--run-all-mutants", action="store_true", help="Run positive + all 4 negative controls + aarch64 check")
    parser.add_argument("--fuel", type=int, default=4194304)
    parser.add_argument("--timeout", type=int, default=60)
    parser.add_argument("--work-dir", default=None, help="Scratch working directory")
    parser.add_argument("--keep-tmp", action="store_true", help="Keep scratch directory after completion")
    parser.add_argument("--json-out", default=None, help="Optional path to write full JSON evidence report")
    args = parser.parse_args(argv)

    repo_root = discover_repo_root()
    link_dir = Path(__file__).resolve().parent
    amu_bin = discover_amu_compiler(args.amu)

    created_tmp = False
    if args.work_dir:
        work_dir = Path(args.work_dir).expanduser().resolve()
        work_dir.mkdir(parents=True, exist_ok=True)
    else:
        default_parent = Path("/Volumes/Extreme SSD/261201-development/tmp")
        if default_parent.is_dir():
            work_dir = Path(tempfile.mkdtemp(prefix="w4-m1-", dir=str(default_parent)))
        else:
            work_dir = Path(tempfile.mkdtemp(prefix="w4-m1-"))
        created_tmp = True

    try:
        report: Dict[str, object] = {
            "amu_compiler": {
                "path": str(amu_bin),
                "bytes": amu_bin.stat().st_size,
                "sha256": sha256_file(amu_bin),
            },
            "fuel": args.fuel,
            "backend": args.backend,
        }

        if args.run_all_mutants:
            pos_objs, pos_runs = run_single_configuration(
                amu_bin, repo_root, link_dir, work_dir, args.backend, "none", args.fuel, args.timeout, args.ssh_host
            )
            report["x86_64_objects"] = [asdict(o) for o in pos_objs]
            report["positive_runs"] = [asdict(r) for r in pos_runs]

            all_ok = all(r.passed for r in pos_runs)
            mutant_reports: Dict[str, object] = {}
            for mut_name in ("avb-rollback", "vmm-rwx", "keymint-export", "elf-wx-rwx"):
                _, mut_runs = run_single_configuration(
                    amu_bin, repo_root, link_dir, work_dir,
                    "gad" if args.backend in ("gad", "both") else "local",
                    mut_name, args.fuel, args.timeout, args.ssh_host,
                )
                rejected_all = all(not r.passed for r in mut_runs)
                if mut_name in MUTATIONS:
                    want_marker = MUTATIONS[mut_name][3]
                    rejected_all = rejected_all and all(
                        (want_marker in r.serial_log and "AIUEOS_M1_KERNEL_ELF_PASS" not in r.serial_log)
                        for r in mut_runs
                    )
                else:
                    rejected_all = rejected_all and all(not r.wx_audit_ok for r in mut_runs)
                mutant_reports[mut_name] = {
                    "rejected_fail_closed": rejected_all,
                    "runs": [asdict(r) for r in mut_runs],
                }
                if not rejected_all:
                    all_ok = False
            report["negative_controls"] = mutant_reports

            a64_scope = work_dir / "a64-check"
            a64_scope.mkdir(parents=True, exist_ok=True)
            report["aarch64_verification"] = verify_aarch64_objects_and_link(
                amu_bin, repo_root, a64_scope, args.fuel
            )
            report["overall_verdict"] = "PASS" if all_ok else "FAIL"

            if args.json_out:
                Path(args.json_out).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

            print(json.dumps(report, indent=2))
            return 0 if all_ok else 1

        objs, runs = run_single_configuration(
            amu_bin, repo_root, link_dir, work_dir, args.backend, args.mutate, args.fuel, args.timeout, args.ssh_host
        )
        report["x86_64_objects"] = [asdict(o) for o in objs]
        report["runs"] = [asdict(r) for r in runs]
        passed_all = all(r.passed for r in runs)
        if args.expect_fail:
            verdict = not passed_all
            report["overall_verdict"] = "EXPECTED_FAIL_CONFIRMED" if verdict else "UNEXPECTED_PASS"
            if args.json_out:
                Path(args.json_out).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
            print(json.dumps(report, indent=2))
            return 0 if verdict else 1

        report["overall_verdict"] = "PASS" if passed_all else "FAIL"
        if args.json_out:
            Path(args.json_out).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2))
        return 0 if passed_all else 1
    finally:
        if created_tmp and not args.keep_tmp:
            shutil.rmtree(work_dir, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
