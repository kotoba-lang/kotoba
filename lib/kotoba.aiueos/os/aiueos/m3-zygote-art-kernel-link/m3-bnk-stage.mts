/**
 * KOTOBA-1045 (os-bionic-linker, stage bit 19): sequential M3 harness checks
 * driving all 8 exports of native/o1_bionic_linker_live.kotoba.
 */
const c = (tag: string, got: string, want: number | string) => ({ tag, got, want: String(want) });
const eh = (t: number, m: number, api: number, ndk: number): string =>
  (BigInt(t) | (BigInt(m) << 16n) | (BigInt(api) << 32n) | (BigInt(ndk) << 40n)).toString();
const sg = (tp: number, rp: number, dp: number, sp: number, relro: number, bn: number): number =>
  tp | (rp << 4) | (dp << 8) | (sp << 12) | (relro << 16) | (bn << 17);

const EH_OK = eh(3, 62, 29, 1);
const SG_RELRO_BN = sg(5, 4, 6, 6, 1, 1);
const SG_NORELRO = sg(5, 4, 6, 6, 0, 0);
const SG_RELRO_NOBN = sg(5, 4, 6, 6, 1, 0);

export const BNK_STAGE = {
  id: "bnk",
  bit: 19,
  okLine: "AIUEOS_M3_BIONIC_LINKER_OK exports=8\n",
  failLine: "AIUEOS_M3_BIONIC_LINKER_FAIL\n",
  temps: [] as ReadonlyArray<readonly [string, string]>,
  checks: [
    // Init fail-closed validation (x86_64=62, API floor 29).
    c("bnk.init_isa", "(o1_bnk_init 99 29)", -22),
    c("bnk.init_api", "(o1_bnk_init 62 19)", -22),
    c("bnk.init", "(o1_bnk_init 62 29)", 3),
    // Linker namespaces: root-only creation, duplicate refusal, custom isolated ns 4.
    c("bnk.ns_perm", "(o1_bnk_ns_create 4 1 16 1 10042)", -1),
    c("bnk.ns_dup", "(o1_bnk_ns_create 3 1 16 1 0)", -1601),
    c("bnk.ns_ok", "(o1_bnk_ns_create 4 1 16 1 0)", 4),
    // ELF64 ET_DYN load refusals: ET_EXEC, wrong ISA, old API, unaligned, W^X, DT_TEXTREL, PT_GNU_STACK.
    c("bnk.so_exec", `(o1_bnk_so_load 1 ${eh(2, 62, 29, 1)} ${SG_RELRO_BN} 0 16777216)`, -1610),
    c("bnk.so_isa", `(o1_bnk_so_load 1 ${eh(3, 183, 29, 1)} ${SG_RELRO_BN} 0 16777216)`, -1610),
    c("bnk.so_api", `(o1_bnk_so_load 1 ${eh(3, 62, 21, 1)} ${SG_RELRO_BN} 0 16777216)`, -1614),
    c("bnk.so_align", `(o1_bnk_so_load 1 ${EH_OK} ${SG_RELRO_BN} 0 1048577)`, -1616),
    c("bnk.so_wx", `(o1_bnk_so_load 1 ${EH_OK} ${sg(7, 4, 6, 6, 1, 1)} 0 16777216)`, -1611),
    c("bnk.so_txtrel", `(o1_bnk_so_load 1 ${EH_OK} ${SG_RELRO_BN} 1 16777216)`, -1612),
    c("bnk.so_stk", `(o1_bnk_so_load 1 ${EH_OK} ${sg(5, 4, 6, 7, 1, 1)} 0 16777216)`, -1613),
    // Valid SO loads across system (ns 1) and app-isolated (ns 3).
    c("bnk.so_libc", `(o1_bnk_so_load 1 ${EH_OK} ${SG_RELRO_BN} 0 16777216)`, 65),
    c("bnk.so_priv", `(o1_bnk_so_load 1 ${EH_OK} ${SG_NORELRO} 0 33554432)`, 130),
    c("bnk.so_app", `(o1_bnk_so_load 3 ${EH_OK} ${SG_RELRO_BN} 0 50331648)`, 195),
    c("bnk.so_nobn", `(o1_bnk_so_load 3 ${EH_OK} ${SG_RELRO_NOBN} 0 67108864)`, 260),
    // Symbol registration and cross-namespace / NDK-public / API-level resolution.
    c("bnk.sym_pub", "(o1_bnk_sym_op 1 65 1001 285 16781312)", 1),
    c("bnk.sym_priv", "(o1_bnk_sym_op 1 65 1002 29 16785408)", 2),
    c("bnk.sym_fapi", "(o1_bnk_sym_op 1 65 1003 291 16789504)", 3),
    c("bnk.sym_app", "(o1_bnk_sym_op 1 195 2001 30 50335744)", 4),
    c("bnk.res_pub", "(o1_bnk_sym_op 2 0 1001 34 3)", 16781312),
    c("bnk.res_priv", "(o1_bnk_sym_op 2 0 1002 34 3)", -1620),
    c("bnk.res_fapi", "(o1_bnk_sym_op 2 0 1003 34 3)", -1622),
    c("bnk.res_app", "(o1_bnk_sym_op 2 0 2001 34 3)", 50335744),
    c("bnk.res_unk", "(o1_bnk_sym_op 2 0 9999 34 3)", -1623),
    c("bnk.res_sys", "(o1_bnk_sym_op 2 0 1002 34 1)", 16785408),
    c("bnk.res_ns4", "(o1_bnk_sym_op 2 0 1001 34 4)", -1620),
    // Live GOT relocations, RELRO sealing, and post-seal immutability.
    c("bnk.rel_bad", "(o1_bnk_reloc_apply 65 0 99 16781312 0)", -1615),
    c("bnk.rel_g0", "(o1_bnk_reloc_apply 65 0 2 16781312 0)", 16781312),
    c("bnk.rel_g1", "(o1_bnk_reloc_apply 65 1 3 50335744 0)", 50335744),
    c("bnk.sl_norel", "(o1_bnk_relro_seal 130 0)", -1624),
    c("bnk.sl_nobn", "(o1_bnk_relro_seal 260 1)", -1625),
    c("bnk.sl_ok", "(o1_bnk_relro_seal 65 1)", 2),
    c("bnk.sl_dup", "(o1_bnk_relro_seal 65 1)", -1626),
    c("bnk.got_ro", "(o1_bnk_reloc_apply 65 0 2 999999 0)", -1621),
    c("bnk.got_chk", "(o1_bnk_query 7 0)", 16781312),
    // dlclose unload and monotonic-gen stale handle ABA refusal.
    c("bnk.ul_ok", "(o1_bnk_sym_op 3 260 0 0 0)", 0),
    c("bnk.ul_rel", "(o1_bnk_reloc_apply 260 2 2 123456 0)", -9),
    c("bnk.ul_sl", "(o1_bnk_relro_seal 260 0)", -9),
    c("bnk.ul_dup", "(o1_bnk_sym_op 3 260 0 0 0)", -9),
    c("bnk.re_so", `(o1_bnk_so_load 3 ${EH_OK} ${SG_RELRO_BN} 0 83886080)`, 324),
    // Bionic TLS pthread_key lifecycle and stack-canary null-low-byte check.
    c("bnk.tls_new", "(o1_bnk_tls_op 1 0 4242)", 65),
    c("bnk.tls_set", "(o1_bnk_tls_op 2 65 98765)", 98765),
    c("bnk.tls_get", "(o1_bnk_tls_op 3 65 0)", 98765),
    c("bnk.tls_del", "(o1_bnk_tls_op 4 65 0)", 0),
    c("bnk.tls_old", "(o1_bnk_tls_op 3 65 0)", -1631),
    c("bnk.can_z", "(o1_bnk_tls_op 5 1 0)", -1632),
    c("bnk.can_init", "(o1_bnk_tls_op 5 1 1)", "2862933554352112384"),
    c("bnk.can_ok", "(o1_bnk_tls_op 6 1 2862933554352112384)", 1),
    c("bnk.can_bad", "(o1_bnk_tls_op 6 1 2862933554352112385)", -1633),
    // Atomic counters and zero lock leak readback.
    c("bnk.q_load", "(o1_bnk_query 0 0)", 4),
    c("bnk.q_rel", "(o1_bnk_query 1 0)", 2),
    c("bnk.q_sl", "(o1_bnk_query 2 0)", 1),
    c("bnk.q_den", "(o1_bnk_query 3 0)", 18),
    c("bnk.q_tls", "(o1_bnk_query 4 0)", 0),
    c("bnk.q_lck", "(o1_bnk_query 6 0)", 0),
    c("bnk.q_r1", "(o1_bnk_query 8 1)", 2),
    c("bnk.q_ns", "(o1_bnk_query 9 0)", 4),
  ],
};
