/* KOTOBA-1048 / KOTOBA-1045 (M1 Real KERNEL.ELF Linkage & Live QEMU Proof)
 *
 * Minimal freestanding x86_64 PVH/Multiboot entry trampoline:
 *   1. Exposes PVH XEN_ELFNOTE_PHYS32_ENTRY (so qemu-system-x86_64 -kernel KERNEL.ELF
 *      boots this exact ELF64 image directly without a 32-bit wrapper).
 *   2. Builds 4 KiB page tables for [0x100000, 0x200000) enforcing hardware W^X
 *      (CR0.WP=1, EFER.NXE=1):
 *        - [text_start, text_end)     -> Present, RO, Exec  (W=0, NX=0)
 *        - [rodata_start, rodata_end) -> Present, RO, NX    (W=0, NX=1)
 *        - [data_start, bss_end)      -> Present, RW, NX    (W=1, NX=1)
 *        - [0x0, 0x100000)            -> Unmapped (null-page guard)
 *   3. Switches to 64-bit long mode, enables SSE, and invokes aiueos_m1_harness_main
 *      which strictly calls the real linked Amu Kotoba .o exports.
 */

.section .note.Xen,"a",@note
.balign 4
  .long 4                       /* namesz: "Xen\0" */
  .long 4                       /* descsz: uint32_t entry */
  .long 18                      /* XEN_ELFNOTE_PHYS32_ENTRY */
  .asciz "Xen"
  .long aiueos_m1_entry32

.section .text.entry,"ax",@progbits
.balign 16
.code32
.global aiueos_m1_entry32
.type aiueos_m1_entry32,@function
aiueos_m1_entry32:
  cli
  cld
  movl $aiueos_m1_stack_top, %esp

  /* Zero PML4, PDPT, PD, PT0 (4 * 4096 = 16384 bytes) */
  movl $aiueos_m1_pml4, %edi
  xorl %eax, %eax
  movl $4096, %ecx
  rep stosl

  /* Link PML4[0] -> PDPT, PDPT[0] -> PD, PD[0] -> PT0 (Present | Write; exact W/NX set in PTE) */
  movl $aiueos_m1_pdpt, %eax
  orl  $0x003, %eax
  movl %eax, aiueos_m1_pml4

  movl $aiueos_m1_pd, %eax
  orl  $0x003, %eax
  movl %eax, aiueos_m1_pdpt

  movl $aiueos_m1_pt0, %eax
  orl  $0x003, %eax
  movl %eax, aiueos_m1_pd

  /* Map [text_start, text_end) as Present, RO, Executable (lo=addr|0x1, hi=0) */
  movl $aiueos_m1_text_start, %esi
  movl $aiueos_m1_text_end, %edx
1:
  cmpl %edx, %esi
  jae  2f
  movl %esi, %ebx
  shrl $12, %ebx
  movl %esi, %eax
  orl  $0x001, %eax
  movl %eax, aiueos_m1_pt0(,%ebx,8)
  movl $0,   aiueos_m1_pt0+4(,%ebx,8)
  addl $4096, %esi
  jmp  1b
2:

  /* Map [rodata_start, rodata_end) as Present, RO, NX (lo=addr|0x1, hi=0x80000000) */
  movl $aiueos_m1_rodata_start, %esi
  movl $aiueos_m1_rodata_end, %edx
3:
  cmpl %edx, %esi
  jae  4f
  movl %esi, %ebx
  shrl $12, %ebx
  movl %esi, %eax
  orl  $0x001, %eax
  movl %eax, aiueos_m1_pt0(,%ebx,8)
  movl $0x80000000, aiueos_m1_pt0+4(,%ebx,8)
  addl $4096, %esi
  jmp  3b
4:

  /* Map [data_start, bss_end) as Present, RW, NX (lo=addr|0x3, hi=0x80000000) */
  movl $aiueos_m1_data_start, %esi
  movl $aiueos_m1_bss_end, %edx
5:
  cmpl %edx, %esi
  jae  6f
  movl %esi, %ebx
  shrl $12, %ebx
  movl %esi, %eax
  orl  $0x003, %eax
  movl %eax, aiueos_m1_pt0(,%ebx,8)
  movl $0x80000000, aiueos_m1_pt0+4(,%ebx,8)
  addl $4096, %esi
  jmp  5b
6:

  /* Load CR3, enable CR4.PAE, enable EFER.LME | EFER.NXE, enable CR0.PG | CR0.WP | CR0.PE */
  movl $aiueos_m1_pml4, %eax
  movl %eax, %cr3

  movl %cr4, %eax
  orl  $0x20, %eax              /* CR4.PAE */
  movl %eax, %cr4

  movl $0xC0000080, %ecx        /* IA32_EFER */
  rdmsr
  orl  $0x900, %eax             /* EFER.LME (bit 8) | EFER.NXE (bit 11) */
  wrmsr

  movl %cr0, %eax
  orl  $0x80010001, %eax        /* CR0.PG | CR0.WP | CR0.PE */
  movl %eax, %cr0

  lgdt aiueos_m1_gdt_ptr
  ljmp $0x08, $aiueos_m1_long64

.code64
aiueos_m1_long64:
  movw $0x10, %ax
  movw %ax, %ds
  movw %ax, %es
  movw %ax, %ss
  xorw %ax, %ax
  movw %ax, %fs
  movw %ax, %gs

  movq $aiueos_m1_stack_top, %rsp
  andq $-16, %rsp
  xorq %rbp, %rbp

  /* Enable SSE (clear CR0.EM, set CR0.MP, set CR4.OSFXSR | CR4.OSXMMEXCPT) */
  movq %cr0, %rax
  andq $0xFFFFFFFFFFFFFFFB, %rax
  orq  $0x2, %rax
  movq %rax, %cr0
  movq %cr4, %rax
  orq  $0x600, %rax
  movq %rax, %cr4

  call aiueos_m1_harness_main
7:
  cli
  hlt
  jmp 7b

.global aiueos_m1_load_idt
.type aiueos_m1_load_idt,@function
aiueos_m1_load_idt:
  lidt (%rdi)
  ret

/* Minimal 32-vector CPU exception stubs so #PF/#GP/#UD report via COM1 instead of triple-faulting */
.balign 16
.global aiueos_m1_exc_stubs
aiueos_m1_exc_stubs:
.set vec, 0
.rept 32
  .balign 16
  .if (vec == 8) || (vec == 10) || (vec == 11) || (vec == 12) || (vec == 13) || \
      (vec == 14) || (vec == 17) || (vec == 21) || (vec == 29) || (vec == 30)
  .else
    pushq $0
  .endif
  pushq $vec
  jmp aiueos_m1_exc_common
  .set vec, vec + 1
.endr

aiueos_m1_exc_common:
  movq 0(%rsp), %rdi
  movq 8(%rsp), %rsi
  movq 16(%rsp), %rdx
  movq %cr2, %rcx
  andq $-16, %rsp
  call aiueos_m1_report_exception
8:
  cli
  hlt
  jmp 8b

.section .data,"aw",@progbits
.balign 8
aiueos_m1_gdt:
  .quad 0x0000000000000000
  .quad 0x00af9a000000ffff      /* 0x08: 64-bit code */
  .quad 0x00cf92000000ffff      /* 0x10: data */
aiueos_m1_gdt_end:
aiueos_m1_gdt_ptr:
  .word aiueos_m1_gdt_end - aiueos_m1_gdt - 1
  .quad aiueos_m1_gdt

.section .bss.m1,"aw",@nobits
.balign 4096
aiueos_m1_pml4: .skip 4096
aiueos_m1_pdpt: .skip 4096
aiueos_m1_pd:   .skip 4096
aiueos_m1_pt0:  .skip 4096
.balign 16
aiueos_m1_stack_bottom: .skip 32768
aiueos_m1_stack_top:
