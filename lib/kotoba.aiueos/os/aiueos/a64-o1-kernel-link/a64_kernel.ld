/* KERNEL_A64_O1.ELF layout (KOTOBA-1045, os-aarch64-smp-kernel).
 * Text is alone in the 2 MiB block at 0x40200000, the only executable block of
 * the Kotoba-built map (A64_TEXT_PA in the verifier). Everything after it is in
 * writable, never-executable blocks. QEMU virt puts the DTB at 0x40000000. */
ENTRY(_start)
SECTIONS
{
  . = 0x40200000;
  .text : { *(.text .text.*) }
  ASSERT(. <= 0x40400000, "kernel text must fit its 2 MiB block")
  . = 0x40400000;
  .rodata : { *(.rodata .rodata.*) }
  .data : { *(.data .data.*) }
  .bss (NOLOAD) : ALIGN(4096) {
    __bss_start = .;
    *(.bss .bss.* COMMON)
    . = ALIGN(4096);
    __kdata = .;
    . += 12288;
    __stacks = .;
    . += 0x10000;
    __bss_end = .;
  }
  /DISCARD/ : { *(.comment) *(.note .note.*) *(.eh_frame .eh_frame_hdr) }
}
