/* AIUEOS AArch64 O1 kernel entry (KOTOBA-1045, gap node os-aarch64-smp-kernel).
 *
 * QEMU virt loads KERNEL_A64_O1.ELF at EL1 with the MMU off and starts core 0
 * at _start. Everything the kernel decides is Kotoba (a64_harness_main,
 * native/o1_a64_smp_kernel, the O1 modules). This file only does what the
 * aarch64 object route cannot express:
 *   - stacks: core 0 at __stacks + 16 KiB, core n at __stacks + (n + 1) * 16 KiB;
 *   - zeroing .bss (which holds the stacks and the 12 KiB table / SMP window);
 *   - the entry of cores 1..3 started by PSCI CPU_ON (context id = core index);
 *   - a vector table whose every entry prints AIUEOS_A64_FAULT and powers off,
 *     so a fault (a window trap, a W^X data abort) ends the run instead of hanging it;
 *   - three primitives: m3_com1_put (PL011 data register), a64_psci_cpu_on
 *     (HVC, PSCI 0.2 CPU_ON) and a64_exit (HVC, PSCI SYSTEM_OFF). The kernel
 *     prints its own exit line (AIUEOS_A64_EXIT code=85 or 87) before it; PSCI
 *     works under TCG and HVF alike, semihosting does not run under HVF.
 */
        .text
        .global _start
_start:
        adr     x9, a64_vectors
        msr     vbar_el1, x9
        isb
        mrs     x9, mpidr_el1
        and     x9, x9, #0xff
        cbnz    x9, 9f
        ldr     x10, =__bss_start
        ldr     x11, =__bss_end
1:      cmp     x10, x11
        b.hs    2f
        str     xzr, [x10], #8
        b       1b
2:      ldr     x10, =__stacks
        add     sp, x10, #0x4000
        ldr     x0, =0x09000000         /* PL011 window base */
        mov     x1, #0x200              /* PL011 window length (registers end at 0x48) */
        ldr     x2, =__kdata            /* tables + SMP block */
        mov     x3, #12288
        adr     x4, a64_secondary
        bl      a64_kmain
        b       a64_exit
9:      wfe
        b       9b

        .global a64_secondary
a64_secondary:                          /* x0 = core index 1..3 */
        adr     x9, a64_vectors
        msr     vbar_el1, x9
        isb
        mov     x19, x0
        ldr     x10, =__stacks
        add     x11, x19, #1
        lsl     x11, x11, #14
        add     sp, x10, x11
        ldr     x0, =__kdata
        mov     x1, #12288
        mov     x2, x19
        bl      a64_ksecondary
3:      wfe
        b       3b

        .global m3_com1_put
m3_com1_put:                            /* (ch) -> 0 */
        ldr     x9, =0x09000000
        str     w0, [x9]
        mov     x0, #0
        ret

        .global a64_psci_cpu_on
a64_psci_cpu_on:                        /* (target mpidr, entry, context) -> PSCI status */
        mov     x3, x2
        mov     x2, x1
        mov     x1, x0
        ldr     x0, =0xc4000003
        hvc     #0
        ret

        .global a64_exit
a64_exit:                               /* (code): PSCI SYSTEM_OFF; the code is already on the UART */
        ldr     x0, =0x84000008
        hvc     #0
4:      wfe
        b       4b

a64_fault:                              /* any exception: AIUEOS_A64_FAULT, then power off */
        adr     x1, a64_fault_msg
        ldr     x9, =0x09000000
5:      ldrb    w0, [x1], #1
        cbz     w0, a64_exit
        str     w0, [x9]
        b       5b
a64_fault_msg:
        .asciz  "AIUEOS_A64_FAULT\n"

        .balign 2048
a64_vectors:
        .rept   16
        b       a64_fault
        .balign 128
        .endr
        .ltorg
