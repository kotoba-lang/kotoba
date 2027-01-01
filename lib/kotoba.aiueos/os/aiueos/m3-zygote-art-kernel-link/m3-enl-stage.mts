/**
 * KOTOBA-1045 (os-ext-native-libs, stage bit 25): sequential M3 harness checks
 * driving all 8 exports of native/o1_ext_native_libs_live.kotoba.
 */
const c = (tag: string, got: string, want: number | string) => ({ tag, got, want: String(want) });
const atp = (minApi: number, tier: number, pub: number): number =>
  minApi + tier * 256 + pub * 4096;
const cc = (capBit: number, cost: number): number =>
  capBit + cost * 65536;
const meta = (abi: number, kind: number, api: number, harden: number): number =>
  abi + kind * 16 + api * 256 + harden * 65536;

export const ENL_STAGE = {
  id: "enl",
  bit: 25,
  okLine: "AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_OK exports=8\n",
  failLine: "AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_FAIL\n",
  temps: [] as ReadonlyArray<readonly [string, string]>,
  checks: [
    // Init validation: NDK API floor 29..40 and host ABI mask 1..3.
    c("enl.init_lo", "(o1_enl_init 28 1)", -22),
    c("enl.init_abi", "(o1_enl_init 35 0)", -22),
    c("enl.init", "(o1_enl_init 35 1)", 1),
    // NDK public symbol allowlist: privileged caller, private grey-list refusal.
    c("enl.sym_perm", `(o1_enl_ndk_sym 1 8001 ${atp(35, 2, 1)} ${cc(1, 100)} 10042)`, -1),
    c("enl.sym_priv", `(o1_enl_ndk_sym 1 8000 ${atp(35, 2, 0)} ${cc(1, 100)} 1000)`, -2205),
    c("enl.sym_1", `(o1_enl_ndk_sym 1 8001 ${atp(35, 2, 1)} ${cc(1, 100)} 1000)`, 65),
    c("enl.sym_2", `(o1_enl_ndk_sym 1 8002 ${atp(35, 1, 1)} ${cc(2, 250)} 1000)`, 130),
    c("enl.sym_3", `(o1_enl_ndk_sym 1 8003 ${atp(35, 3, 1)} ${cc(4, 400)} 1000)`, 195),
    // Admit .so: KOTOBA-262 Hermes deny, SHA, ABI, API floor, 7-bit hardening, ADR-0093.
    c("enl.ad_perm", `(o1_enl_admit 10042 ${meta(1, 1, 35, 127)} 11111 3 10042)`, -1),
    c("enl.ad_uid", `(o1_enl_admit 1000 ${meta(1, 1, 35, 127)} 11111 3 1000)`, -2210),
    c("enl.ad_herm", `(o1_enl_admit 10042 ${meta(1, 7, 35, 127)} 11111 3 1000)`, -2211),
    c("enl.ad_sha", `(o1_enl_admit 10042 ${meta(1, 1, 35, 127)} 0 3 1000)`, -2212),
    c("enl.ad_abi", `(o1_enl_admit 10042 ${meta(2, 1, 35, 127)} 11111 3 1000)`, -2213),
    c("enl.ad_api", `(o1_enl_admit 10042 ${meta(1, 1, 34, 127)} 11111 3 1000)`, -2214),
    c("enl.ad_wx", `(o1_enl_admit 10042 ${meta(1, 1, 35, 126)} 11111 3 1000)`, -2215),
    c("enl.ad_nx", `(o1_enl_admit 10042 ${meta(1, 1, 35, 125)} 11111 3 1000)`, -2215),
    c("enl.ad_rlr", `(o1_enl_admit 10042 ${meta(1, 1, 35, 123)} 11111 3 1000)`, -2215),
    c("enl.ad_txr", `(o1_enl_admit 10042 ${meta(1, 1, 35, 119)} 11111 3 1000)`, -2215),
    c("enl.ad_pqs", `(o1_enl_admit 10042 ${meta(1, 1, 35, 95)} 11111 3 1000)`, -2215),
    c("enl.ad_lic", `(o1_enl_admit 10042 ${meta(1, 1, 35, 63)} 11111 3 1000)`, -2215),
    c("enl.ad_sec", `(o1_enl_admit 10042 ${meta(1, 1, 35, 127)} 11111 65536 1000)`, -2216),
    c("enl.ad_a", `(o1_enl_admit 10042 ${meta(1, 1, 35, 127)} 11111 3 1000)`, 65),
    c("enl.ad_b", `(o1_enl_admit 10043 ${meta(1, 4, 35, 127)} 22222 5 1000)`, 130),
    // Sandbox bind: strict seccomp, egress-off, bounded fuel.
    c("enl.bd_call", "(o1_enl_bind 65 3 300 10043)", -1),
    c("enl.bd_scmp", "(o1_enl_bind 65 2 300 10042)", -2221),
    c("enl.bd_egr", "(o1_enl_bind 65 1 300 10042)", -2222),
    c("enl.bd_f0", "(o1_enl_bind 65 3 0 10042)", -2223),
    c("enl.bd_fbig", "(o1_enl_bind 65 3 2000000 10042)", -2223),
    c("enl.bd_a", "(o1_enl_bind 65 3 300 10042)", 65),
    c("enl.bd_b", "(o1_enl_bind 130 3 500 10043)", 130),
    // Bounded seccomp/JNI calls: escape refusal, ADR-0093, NDK caps, fuel accounting.
    c("enl.cl_call", "(o1_enl_call 65 8001 0 0 10043)", -1),
    c("enl.cl_exec", "(o1_enl_call 65 8001 1 0 10042)", -2230),
    c("enl.cl_sock", "(o1_enl_call 65 8001 2 0 10042)", -2230),
    c("enl.cl_dev", "(o1_enl_call 65 8001 4 0 10042)", -2230),
    c("enl.cl_sec", "(o1_enl_call 65 8001 0 1 10042)", -2231),
    c("enl.cl_unk", "(o1_enl_call 65 8999 0 0 10042)", -2232),
    c("enl.cl_cap", "(o1_enl_call 65 8003 0 0 10042)", -2233),
    c("enl.cl_a1", "(o1_enl_call 65 8001 0 0 10042)", 200),
    c("enl.cl_fuel", "(o1_enl_call 65 8002 0 0 10042)", -2234),
    c("enl.fl_perm", "(o1_enl_fuel 65 200 10042)", -1),
    c("enl.fl_ovf", "(o1_enl_fuel 65 1048500 1000)", -2223),
    c("enl.fl_ok", "(o1_enl_fuel 65 200 1000)", 400),
    c("enl.cl_a2", "(o1_enl_call 65 8002 0 0 10042)", 150),
    c("enl.cl_b1", "(o1_enl_call 130 8003 0 0 10043)", 100),
    // Lifecycle, ABA rebind, kill-switch revoke, unload, symbol revoke.
    c("enl.ct_del", "(o1_enl_revoke 1 130 10043)", 0),
    c("enl.ct_st", "(o1_enl_revoke 1 130 10043)", -9),
    c("enl.bd_b2", "(o1_enl_bind 130 3 500 10043)", 194),
    c("enl.lb_rev", "(o1_enl_revoke 2 130 1000)", 1),
    c("enl.cl_rev", "(o1_enl_call 194 8001 0 0 10043)", -2220),
    c("enl.fl_rev", "(o1_enl_fuel 194 100 1000)", -2220),
    c("enl.bd_rev", "(o1_enl_bind 130 3 100 10043)", -2220),
    c("enl.lb_unl", "(o1_enl_revoke 3 130 1000)", 0),
    c("enl.lb_st", "(o1_enl_revoke 3 130 1000)", -9),
    c("enl.sm_rev", "(o1_enl_ndk_sym 2 195 0 0 1000)", 0),
    c("enl.sm_st", "(o1_enl_ndk_sym 2 195 0 0 1000)", -9),
    // Atomic counters and zero lock leak readback.
    c("enl.q_libs", "(o1_enl_query 0 0)", 1),
    c("enl.q_ctx", "(o1_enl_query 1 0)", 2),
    c("enl.q_ok", "(o1_enl_query 2 0)", 3),
    c("enl.q_api", "(o1_enl_query 3 0)", 35),
    c("enl.q_abi", "(o1_enl_query 4 0)", 1),
    c("enl.q_den", "(o1_enl_query 5 0)", 28),
    c("enl.q_hrd", "(o1_enl_query 8 0)", 8),
    c("enl.q_abm", "(o1_enl_query 9 0)", 5),
    c("enl.q_sbx", "(o1_enl_query 10 0)", 14),
    c("enl.q_lck", "(o1_enl_query 7 0)", 0),
  ],
};
