/* KOTOBA-1048 / KOTOBA-1045 (M3 All-17 Pure-Kotoba KERNEL_M3_7735HS.ELF)
 *
 * The only non-Kotoba code in the image. The harness that drives the 17
 * kernel objects is Kotoba (harness/*.kotoba, Amu object route); this file
 * keeps what that route cannot emit:
 *   1. The PVH XEN_ELFNOTE_PHYS32_ENTRY note and the 32-bit entry, so
 *      qemu-system-x86_64 -kernel boots the ELF under KVM and TCG. The route
 *      emits 64-bit System V functions only: no .code32, no note section.
 *   2. 4 KiB page tables for [0x100000, 0x400000) with hardware W^X
 *      (CR0.WP=1, EFER.NXE=1), lgdt and the far jump to long mode:
 *        - [text_start, text_end)     -> Present, RO, Exec  (W=0, NX=0)
 *        - [rodata_start, rodata_end) -> Present, RO, NX    (W=0, NX=1)
 *        - [data_start, bss_end)      -> Present, RW, NX    (W=1, NX=1)
 *        - [0x0, 0x100000)            -> Unmapped (null-page guard)
 *      PDPT[3] points at an empty device PD that Kotoba fills for an admitted
 *      device BAR (o1-mmio-map-bar); this file never maps device memory itself.
 *      The route has no CR0/CR3 writes, lgdt or ljmp (amu ADR 0390 bounds
 *      CR4/XCR0 only; ADR 0399 admits EFER writes of SCE/NXE only).
 *   3. The 32 exception stubs, the IDT built from them, and lidt.
 *   4. COM1 (0x3f8..0x3ff) byte I/O and the QEMU isa-debug-exit write (0xf4):
 *      amu ADR 0400 gives output ports a literal allowlist that does not list
 *      them, and ADR 0399 admits port input from 0xcfc only.
 * Every policy, expected value, message and exit decision is in Kotoba.
 */

.section .note.Xen,"a",@note
.balign 4
  .long 4                       /* namesz: "Xen\0" */
  .long 4                       /* descsz: uint32_t entry */
  .long 18                      /* XEN_ELFNOTE_PHYS32_ENTRY */
  .asciz "Xen"
  .long aiueos_m3_entry32

.section .text.entry,"ax",@progbits
.balign 16
.code32
.global aiueos_m3_entry32
.type aiueos_m3_entry32,@function
aiueos_m3_entry32:
  cli
  cld
  movl $aiueos_m3_stack_top, %esp

  /* Zero PML4, PDPT, PD, PT0, PT1 and the device PD (6 * 4096 = 24576 bytes) */
  movl $aiueos_m3_pml4, %edi
  xorl %eax, %eax
  movl $6144, %ecx
  rep stosl

  /* Link PML4[0] -> PDPT, PDPT[0] -> PD, PD[0] -> PT0, PD[1] -> PT1 */
  movl $aiueos_m3_pdpt, %eax
  orl  $0x003, %eax
  movl %eax, aiueos_m3_pml4

  movl $aiueos_m3_pd, %eax
  orl  $0x003, %eax
  movl %eax, aiueos_m3_pdpt

  movl $aiueos_m3_pt0, %eax
  orl  $0x003, %eax
  movl %eax, aiueos_m3_pd

  movl $aiueos_m3_pt1, %eax
  orl  $0x003, %eax
  movl %eax, aiueos_m3_pd+8

  /* PDPT[3] -> device PD for [3 GiB, 4 GiB): empty here; Kotoba (o1-mmio-map-bar)
   * writes the RW+NX+PCD 2 MiB entry of a device BAR it has admitted. */
  movl $aiueos_m3_pd_mmio, %eax
  orl  $0x003, %eax
  movl %eax, aiueos_m3_pdpt+24

  /* [text) Present RO X; [rodata) Present RO NX; [data, bss_end) Present RW NX */
  movl $aiueos_m3_text_start, %esi
  movl $aiueos_m3_text_end, %edx
  movl $0x001, %ecx
  xorl %edi, %edi
  call aiueos_m3_map4k
  movl $aiueos_m3_rodata_start, %esi
  movl $aiueos_m3_rodata_end, %edx
  movl $0x80000000, %edi
  call aiueos_m3_map4k
  movl $aiueos_m3_data_start, %esi
  movl $aiueos_m3_bss_end, %edx
  movl $0x003, %ecx
  call aiueos_m3_map4k

  /* Load CR3, enable CR4.PAE, EFER.LME|NXE, CR0.PG|WP|PE */
  movl $aiueos_m3_pml4, %eax
  movl %eax, %cr3

  movl %cr4, %eax
  orl  $0x20, %eax
  movl %eax, %cr4

  movl $0xC0000080, %ecx
  rdmsr
  orl  $0x900, %eax
  wrmsr

  movl %cr0, %eax
  orl  $0x80010001, %eax
  movl %eax, %cr0

  lgdt aiueos_m3_gdt_ptr
  ljmp $0x08, $aiueos_m3_long64

/* 4 KiB PTEs for [esi, edx): low word = address | ecx, high word = edi (bit 31 = NX). */
aiueos_m3_map4k:
1:
  cmpl %edx, %esi
  jae  2f
  movl %esi, %ebx
  shrl $12, %ebx
  movl %esi, %eax
  orl  %ecx, %eax
  movl %eax, aiueos_m3_pt0(,%ebx,8)
  movl %edi, aiueos_m3_pt0+4(,%ebx,8)
  addl $4096, %esi
  jmp  1b
2:
  ret

.code64
aiueos_m3_long64:
  movw $0x10, %ax
  movw %ax, %ds
  movw %ax, %es
  movw %ax, %ss
  xorw %ax, %ax
  movw %ax, %fs
  movw %ax, %gs

  movq $aiueos_m3_stack_top, %rsp
  andq $-16, %rsp
  xorq %rbp, %rbp

  /* Enable SSE */
  movq %cr0, %rax
  andq $0xFFFFFFFFFFFFFFFB, %rax
  orq  $0x2, %rax
  movq %rax, %cr0
  movq %cr4, %rax
  orq  $0x600, %rax
  movq %rax, %cr4

  call aiueos_m3_harness_main
7:
  cli
  hlt
  jmp 7b

/* m3_idt_init(): 32 interrupt gates (selector 0x08, type 0x8e) at the stubs, then lidt. */
.global m3_idt_init
.type m3_idt_init,@function
m3_idt_init:
  movq $aiueos_m3_exc_stubs, %rax
  movq $aiueos_m3_idt, %rdi
  movl $32, %ecx
9:
  movq %rax, %rdx
  movw %dx, 0(%rdi)
  movl $0x8e000008, 2(%rdi)
  shrq $16, %rdx
  movw %dx, 6(%rdi)
  shrq $16, %rdx
  movl %edx, 8(%rdi)
  movl $0, 12(%rdi)
  addq $16, %rax
  addq $16, %rdi
  decl %ecx
  jnz  9b
  lidt aiueos_m3_idt_ptr
  xorl %eax, %eax
  ret

/* m3_mmio_pd(): address of the device page directory (PDPT[3]), handed to Kotoba as a window. */
.global m3_mmio_pd
m3_mmio_pd:
  movq $aiueos_m3_pd_mmio, %rax
  ret

/* m3_com1_out(offset, value): one byte to COM1 register 0x3f8 + (offset & 7). */
.global m3_com1_out
.type m3_com1_out,@function
m3_com1_out:
  andl $7, %edi
  leal 0x3f8(%rdi), %edx
  movl %esi, %eax
  outb %al, %dx
  xorl %eax, %eax
  ret

/* m3_com1_put(byte): wait up to 1000000 polls for LSR.THRE, then write THR.
 * Returns 1 when written, 0 when the poll budget ran out (the byte is dropped). */
.global m3_com1_put
.type m3_com1_put,@function
m3_com1_put:
  movl $1000000, %ecx
  movw $0x3fd, %dx
10:
  inb  %dx, %al
  testb $0x20, %al
  jnz  11f
  decl %ecx
  jnz  10b
  xorl %eax, %eax
  ret
11:
  movw $0x3f8, %dx
  movl %edi, %eax
  outb %al, %dx
  movl $1, %eax
  ret

/* m3_qexit(code): QEMU isa-debug-exit (iobase 0xf4), then halt forever. */
.global m3_qexit
.type m3_qexit,@function
m3_qexit:
  movl %edi, %eax
  outl %eax, $0xf4
  cli
12:
  hlt
  jmp  12b

.balign 16
.global aiueos_m3_exc_stubs
aiueos_m3_exc_stubs:
.set vec, 0
.rept 32
  .balign 16
  .if (vec == 8) || (vec == 10) || (vec == 11) || (vec == 12) || (vec == 13) || \
      (vec == 14) || (vec == 17) || (vec == 21) || (vec == 29) || (vec == 30)
  .else
    pushq $0
  .endif
  pushq $vec
  jmp aiueos_m3_exc_common
  .set vec, vec + 1
.endr

aiueos_m3_exc_common:
  movq 0(%rsp), %rdi
  movq 8(%rsp), %rsi
  movq 16(%rsp), %rdx
  movq %cr2, %rcx
  andq $-16, %rsp
  call aiueos_m3_report_exception
8:
  cli
  hlt
  jmp 8b

.section .data,"aw",@progbits
.balign 8
aiueos_m3_gdt:
  .quad 0x0000000000000000
  .quad 0x00af9a000000ffff      /* 0x08: 64-bit code */
  .quad 0x00cf92000000ffff      /* 0x10: data */
aiueos_m3_gdt_end:
aiueos_m3_gdt_ptr:
  .word aiueos_m3_gdt_end - aiueos_m3_gdt - 1
  .quad aiueos_m3_gdt
aiueos_m3_idt_ptr:
  .word 32 * 16 - 1
  .quad aiueos_m3_idt

.section .bss.m3,"aw",@nobits
.balign 4096
aiueos_m3_pml4: .skip 4096
aiueos_m3_pdpt: .skip 4096
aiueos_m3_pd:   .skip 4096
aiueos_m3_pt0:  .skip 4096
aiueos_m3_pt1:  .skip 4096
aiueos_m3_pd_mmio: .skip 4096
aiueos_m3_idt:  .skip 32 * 16
.balign 16
aiueos_m3_stack_bottom: .skip 32768
aiueos_m3_stack_top:
