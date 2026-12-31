/**
 * KOTOBA-1045 (os-zygote-art-apk, stage bit 20): sequential M3 harness checks
 * driving all 8 exports of native/o1_zygote_art_apk_live.kotoba.
 */
const c = (tag: string, got: string, want: number | string) => ({ tag, got, want: String(want) });
const vs = (ver: number, scheme: number, rot: number, priv: number): string =>
  (BigInt(ver) | (BigInt(scheme) << 32n) | (BigInt(rot) << 40n) | (BigInt(priv) << 41n)).toString();
const cw = (i0: number, i1: number, i2: number, i3: number): string =>
  (BigInt(i0) | (BigInt(i1) << 16n) | (BigInt(i2) << 32n) | (BigInt(i3) << 48n)).toString();

// DEX 1: (r0 + r1) * 3 - 2 via ADD/CONST/MUL/SUB/RETURN
const DEX1_W0 = cw(0x1090, 0x3212, 0x2092, 0x2312);
const DEX1_W1 = cw(0x3091, 0x000f, 0, 0);

export const ZAA_STAGE = {
  id: "zaa",
  bit: 20,
  okLine: "AIUEOS_M3_ZYGOTE_ART_APK_OK exports=8\n",
  failLine: "AIUEOS_M3_ZYGOTE_ART_APK_FAIL\n",
  temps: [] as ReadonlyArray<readonly [string, string]>,
  checks: [
    // Init validation (API 35, max fuel 32).
    c("zaa.init_api", "(o1_zaa_init 20 32)", -22),
    c("zaa.init_fuel", "(o1_zaa_init 35 2)", -22),
    c("zaa.init", "(o1_zaa_init 35 32)", 1),
    // Zygote preload gating: early fork, non-root, missing W^X, valid, double preload.
    c("zaa.pre_early", "(o1_zaa_zygote_fork 65 10042 1 7 0)", -1730),
    c("zaa.pre_uid", "(o1_zaa_zygote_preload 1000 100 1)", -1),
    c("zaa.pre_wx", "(o1_zaa_zygote_preload 0 100 0)", -1734),
    c("zaa.pre_ok", "(o1_zaa_zygote_preload 0 100 1)", 3),
    c("zaa.pre_dup", "(o1_zaa_zygote_preload 0 100 1)", -1730),
    // APK install admission: v1-only, zero signer, unpriv cap escalation, valid installs.
    c("zaa.apk_v1", `(o1_zaa_apk_install 0 ${vs(100, 1, 0, 0)} 777001 15 0)`, -1710),
    c("zaa.apk_nosig", `(o1_zaa_apk_install 0 ${vs(100, 2, 0, 0)} 0 15 0)`, -1711),
    c("zaa.apk_privc", `(o1_zaa_apk_install 0 ${vs(100, 2, 0, 0)} 777001 256 0)`, -1714),
    c("zaa.apk_a", `(o1_zaa_apk_install 0 ${vs(100, 2, 0, 0)} 777001 15 0)`, 65),
    c("zaa.apk_b", `(o1_zaa_apk_install 0 ${vs(200, 3, 0, 0)} 777002 7 0)`, 130),
    c("zaa.apk_c", `(o1_zaa_apk_install 0 ${vs(50, 3, 0, 1)} 777003 511 0)`, 195),
    // APK upgrade: anti-downgrade, equal version, unsigned rotation, valid v3 rotation.
    c("zaa.upg_dwn", `(o1_zaa_apk_install 65 ${vs(99, 2, 0, 0)} 777001 15 0)`, -1712),
    c("zaa.upg_eq", `(o1_zaa_apk_install 65 ${vs(100, 2, 0, 0)} 777001 15 0)`, -1712),
    c("zaa.upg_sig", `(o1_zaa_apk_install 65 ${vs(101, 2, 0, 0)} 888001 15 0)`, -1713),
    c("zaa.upg_ok", `(o1_zaa_apk_install 65 ${vs(101, 3, 1, 0)} 888001 31 0)`, 65),
    c("zaa.upg_ver", "(o1_zaa_apk_op 3 65 0)", 101),
    // DEX loading across App A (65) and App B (130).
    c("zaa.dex_ver", "(o1_zaa_dex_load 65 34 4 0 0)", -1723),
    c("zaa.dex_regs", "(o1_zaa_dex_load 65 35 5 0 0)", -1721),
    c("zaa.dex_1", `(o1_zaa_dex_load 65 35 4 ${DEX1_W0} ${DEX1_W1})`, 65),
    c("zaa.dex_2", "(o1_zaa_dex_load 65 35 2 40 0)", 130),
    c("zaa.dex_3", "(o1_zaa_dex_load 65 35 2 254 0)", 195),
    c("zaa.dex_4", "(o1_zaa_dex_load 65 35 2 783 0)", 260),
    c("zaa.dex_5", "(o1_zaa_dex_load 130 35 2 14 0)", 325),
    // Zygote CoW fork: root-only, UID >= 10000 drop, cap ceiling, valid forks.
    c("zaa.fk_perm", "(o1_zaa_zygote_fork 65 10042 15 7 10042)", -1),
    c("zaa.fk_u9999", "(o1_zaa_zygote_fork 65 9999 15 7 0)", -1731),
    c("zaa.fk_u0", "(o1_zaa_zygote_fork 65 0 15 7 0)", -1731),
    c("zaa.fk_cap", "(o1_zaa_zygote_fork 65 10042 63 7 0)", -1732),
    c("zaa.fk_a1", "(o1_zaa_zygote_fork 65 10042 15 7 0)", 65),
    c("zaa.fk_b1", "(o1_zaa_zygote_fork 130 10043 7 8 0)", 130),
    // Bounded 4-register ART VM execution & cross-package DEX isolation.
    c("zaa.vm_ok", "(o1_zaa_art_exec 65 65 5 4 16)", 25),
    c("zaa.vm_fuel", "(o1_zaa_art_exec 65 130 0 0 8)", -1722),
    c("zaa.vm_op", "(o1_zaa_art_exec 65 195 0 0 8)", -1720),
    c("zaa.vm_oob", "(o1_zaa_art_exec 65 260 0 0 8)", -1721),
    c("zaa.vm_xpkg", "(o1_zaa_art_exec 65 325 0 0 8)", -1724),
    c("zaa.vm_void", "(o1_zaa_art_exec 130 325 0 0 8)", 0),
    // Process lifecycle, monotonic cap drop, uninstall/revoke guards, ABA gen bump.
    c("zaa.st_ok", "(o1_zaa_proc_or_query 10 65 2)", 2),
    c("zaa.st_bad", "(o1_zaa_proc_or_query 10 65 2)", -1733),
    c("zaa.cap_drp", "(o1_zaa_proc_or_query 11 65 7)", 7),
    c("zaa.cap_esc", "(o1_zaa_proc_or_query 11 65 15)", -1732),
    c("zaa.un_busy", "(o1_zaa_apk_op 1 65 0)", -1715),
    c("zaa.reap_a1", "(o1_zaa_proc_or_query 12 65 0)", 0),
    c("zaa.st_ex", "(o1_zaa_art_exec 65 65 1 1 8)", -9),
    c("zaa.st_rp", "(o1_zaa_proc_or_query 12 65 0)", -9),
    c("zaa.un_ok", "(o1_zaa_apk_op 1 65 0)", 0),
    c("zaa.un_fk", "(o1_zaa_zygote_fork 65 10044 1 7 0)", -9),
    c("zaa.rev_ok", "(o1_zaa_apk_op 2 130 0)", 1),
    c("zaa.rev_fk", "(o1_zaa_zygote_fork 130 10045 1 8 0)", -1716),
    c("zaa.rev_ex", "(o1_zaa_art_exec 130 325 0 0 8)", -1716),
    c("zaa.reap_b1", "(o1_zaa_proc_or_query 12 130 0)", 0),
    c("zaa.re_apk", `(o1_zaa_apk_install 0 ${vs(300, 2, 0, 0)} 777009 3 0)`, 257),
    // Atomic counters and zero lock leak readback.
    c("zaa.q_zst", "(o1_zaa_proc_or_query 0 0 0)", 3),
    c("zaa.q_pkg", "(o1_zaa_proc_or_query 1 0 0)", 3),
    c("zaa.q_dex", "(o1_zaa_proc_or_query 2 0 0)", 1),
    c("zaa.q_prc", "(o1_zaa_proc_or_query 3 0 0)", 0),
    c("zaa.q_exc", "(o1_zaa_proc_or_query 4 0 0)", 2),
    c("zaa.q_den", "(o1_zaa_proc_or_query 5 0 0)", 23),
    c("zaa.q_lck", "(o1_zaa_proc_or_query 6 0 0)", 0),
    c("zaa.q_fkc", "(o1_zaa_proc_or_query 7 0 0)", 2),
    c("zaa.q_p3v", "(o1_zaa_proc_or_query 9 3 0)", 50),
  ],
};
