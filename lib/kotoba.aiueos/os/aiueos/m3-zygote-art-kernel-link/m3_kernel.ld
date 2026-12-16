/* KOTOBA-1048 / KOTOBA-1045 (M3 All-14 Pure-Kotoba Zygote/ART/APK KERNEL_M3_7735HS.ELF)
 *
 * Strict 4 KiB page-aligned W^X linker script for freestanding x86_64 ELF64
 * KERNEL_M3_7735HS.ELF linking ALL 14 Amu-compiled pure-Kotoba ELF64 ET_REL objects:
 *   1-4  (7735HS HW): acpi_pcie_ecam.o, nvme_gpt14.o, net_r8169_e1000e_tcp.o, gpu_gop_amdgpu_hid.o
 *   5-8  (L1-L4 AOSP): aosp_avb2_ab.o, aosp_kernel_mm_sched.o, aosp_gki_syscall.o, aosp_binder_security.o
 *   9-14 (L5-L9 AOSP): aosp_bionic_elf_zygote.o, aosp_dex_art_vm.o, aosp_apk_pkg_installer.o,
 *                      aosp_treble_hal_vintf.o, aosp_system_server_core.o, aosp_surfaceflinger_lineage.o
 *
 * Program headers enforce strict W^X separation:
 *   PT_LOAD[0] text   : PF_R | PF_X (5)  -- never writable
 *   PT_LOAD[1] rodata : PF_R        (4)  -- never writable, never executable
 *   PT_LOAD[2] data   : PF_R | PF_W (6)  -- never executable (holds Amu contexts + stack)
 *   PT_NOTE    note   : PF_R        (4)  -- PVH XEN_ELFNOTE_PHYS32_ENTRY
 */

ENTRY(aiueos_m3_entry32)

PHDRS {
  text   PT_LOAD FLAGS(5); /* PF_R | PF_X */
  rodata PT_LOAD FLAGS(4); /* PF_R        */
  data   PT_LOAD FLAGS(6); /* PF_R | PF_W */
  note   PT_NOTE FLAGS(4); /* PF_R        */
}

SECTIONS {
  . = 0x100000;

  . = ALIGN(4096);
  aiueos_m3_text_start = .;
  .text : ALIGN(4096) {
    KEEP(*(.text.entry))
    *(.text .text.*)
  } :text
  . = ALIGN(4096);
  aiueos_m3_text_end = .;

  . = ALIGN(4096);
  aiueos_m3_rodata_start = .;
  .note.Xen : ALIGN(4) {
    KEEP(*(.note.Xen))
  } :rodata :note
  .rodata : ALIGN(4096) {
    *(.rodata .rodata.*)
  } :rodata
  . = ALIGN(4096);
  aiueos_m3_rodata_end = .;

  . = ALIGN(4096);
  aiueos_m3_data_start = .;
  .data : ALIGN(4096) {
    *(.data .data.*)
  } :data
  .bss : ALIGN(4096) {
    *(.bss.m3)
    *(.bss .bss.*)
    *(COMMON)
  } :data
  . = ALIGN(4096);
  aiueos_m3_bss_end = .;

  ASSERT(aiueos_m3_text_start < aiueos_m3_text_end, "empty .text segment")
  ASSERT(aiueos_m3_text_end <= aiueos_m3_rodata_start, ".text overlaps .rodata")
  ASSERT(aiueos_m3_rodata_end <= aiueos_m3_data_start, ".rodata overlaps .data")
  ASSERT(aiueos_m3_bss_end <= 0x200000, "M3 KERNEL_M3_7735HS.ELF exceeds 2 MiB 4 KiB W^X page table")

  /DISCARD/ : {
    *(.comment)
    *(.eh_frame)
    *(.eh_frame_hdr)
    *(.note.GNU-stack)
    *(.note.gnu.*)
  }
}
