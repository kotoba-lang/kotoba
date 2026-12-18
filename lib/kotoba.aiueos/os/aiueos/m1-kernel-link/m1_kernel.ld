/* KOTOBA-1048 / KOTOBA-1045 (M1 Real KERNEL.ELF Linkage & Live QEMU Proof)
 *
 * Strict 4 KiB page-aligned W^X linker script for freestanding x86_64 ELF64
 * KERNEL.ELF linking the Amu-compiled pure-Kotoba ELF64 ET_REL objects:
 *   - aosp_avb2_ab.o         (L1 AVB 2.0 + A/B slot state machine)
 *   - aosp_kernel_mm_sched.o (L2 PMM/CoW + VMM W^X + SMP scheduler)
 *   - aosp_gki_syscall.o     (L3 dual-ISA GKI syscall capability router)
 *   - aosp_binder_security.o (L4 Binder/Ashmem/SELinux-grant/KeyMint gate)
 *
 * Program headers enforce strict W^X separation:
 *   PT_LOAD[0] text   : PF_R | PF_X (5)  -- never writable
 *   PT_LOAD[1] rodata : PF_R        (4)  -- never writable, never executable
 *   PT_LOAD[2] data   : PF_R | PF_W (6)  -- never executable (holds Amu context + stack)
 *   PT_NOTE    note   : PF_R        (4)  -- PVH XEN_ELFNOTE_PHYS32_ENTRY
 */

ENTRY(aiueos_m1_entry32)

PHDRS {
  text   PT_LOAD FLAGS(5); /* PF_R | PF_X */
  rodata PT_LOAD FLAGS(4); /* PF_R        */
  data   PT_LOAD FLAGS(6); /* PF_R | PF_W */
  note   PT_NOTE FLAGS(4); /* PF_R        */
}

SECTIONS {
  . = 0x100000;

  . = ALIGN(4096);
  aiueos_m1_text_start = .;
  .text : ALIGN(4096) {
    KEEP(*(.text.entry))
    *(.text .text.*)
  } :text
  . = ALIGN(4096);
  aiueos_m1_text_end = .;

  . = ALIGN(4096);
  aiueos_m1_rodata_start = .;
  .note.Xen : ALIGN(4) {
    KEEP(*(.note.Xen))
  } :rodata :note
  .rodata : ALIGN(4096) {
    *(.rodata .rodata.*)
  } :rodata
  . = ALIGN(4096);
  aiueos_m1_rodata_end = .;

  . = ALIGN(4096);
  aiueos_m1_data_start = .;
  .data : ALIGN(4096) {
    *(.data .data.*)
  } :data
  .bss : ALIGN(4096) {
    *(.bss.m1)
    *(.bss .bss.*)
    *(COMMON)
  } :data
  . = ALIGN(4096);
  aiueos_m1_bss_end = .;

  ASSERT(aiueos_m1_text_start < aiueos_m1_text_end, "empty .text segment")
  ASSERT(aiueos_m1_text_end <= aiueos_m1_rodata_start, ".text overlaps .rodata")
  ASSERT(aiueos_m1_rodata_end <= aiueos_m1_data_start, ".rodata overlaps .data")
  ASSERT(aiueos_m1_bss_end <= 0x200000, "M1 KERNEL.ELF exceeds 2 MiB 4 KiB W^X early page table")

  /DISCARD/ : {
    *(.comment)
    *(.eh_frame)
    *(.eh_frame_hdr)
    *(.note.GNU-stack)
    *(.note.gnu.*)
  }
}
