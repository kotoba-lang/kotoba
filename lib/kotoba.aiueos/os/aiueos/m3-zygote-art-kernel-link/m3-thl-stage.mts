/**
 * KOTOBA-1045 (os-treble-hal, stage bit 21): sequential M3 harness checks
 * driving all 8 exports of native/o1_treble_hal_live.kotoba.
 */
const c = (tag: string, got: string, want: number | string) => ({ tag, got, want: String(want) });
const vw = (tr: number, maj: number, mnr: number, fl: number): number =>
  tr | (maj << 8) | (mnr << 16) | (fl << 24);
const wh = (w: number, h: number): number => w | (h << 16);
const sb = (stride: number, bpp: number): number => stride | (bpp << 16);

const VW_AIDL2 = vw(1, 2, 0, 0);

export const THL_STAGE = {
  id: "thl",
  bit: 21,
  okLine: "AIUEOS_M3_TREBLE_HAL_LIVE_OK exports=8\n",
  failLine: "AIUEOS_M3_TREBLE_HAL_LIVE_FAIL\n",
  temps: [] as ReadonlyArray<readonly [string, string]>,
  checks: [
    // Init fail-closed: Green-Cross default egress MUST be 0, OS FCM in 5..12.
    c("thl.init_eg", "(o1_thl_init 8 2 1)", -1820),
    c("thl.init_fcm", "(o1_thl_init 4 2 0)", -22),
    c("thl.init", "(o1_thl_init 8 2 0)", 5),
    // VINTF AIDL/HIDL registration & FCM matrix gating.
    c("thl.reg_perm", `(o1_thl_svc_register 1 ${VW_AIDL2} 8 1000 1000)`, -1),
    c("thl.reg_dom", `(o1_thl_svc_register 9 ${VW_AIDL2} 8 1000 0)`, -1801),
    c("thl.reg_hidl", `(o1_thl_svc_register 1 ${vw(2, 2, 0, 0)} 8 1000 0)`, -1802),
    c("thl.reg_dep", `(o1_thl_svc_register 1 ${vw(1, 2, 0, 1)} 8 1000 0)`, -1802),
    c("thl.reg_min", `(o1_thl_svc_register 1 ${vw(1, 2, 1, 0)} 8 1000 0)`, -1803),
    c("thl.reg_maj", `(o1_thl_svc_register 1 ${vw(1, 5, 0, 0)} 8 1000 0)`, -1803),
    c("thl.reg_fcm_l", `(o1_thl_svc_register 1 ${VW_AIDL2} 5 1000 0)`, -1804),
    c("thl.reg_fcm_h", `(o1_thl_svc_register 1 ${VW_AIDL2} 9 1000 0)`, -1804),
    c("thl.reg_gfx", `(o1_thl_svc_register 1 ${VW_AIDL2} 8 1000 0)`, 65),
    c("thl.reg_aud", `(o1_thl_svc_register 2 ${VW_AIDL2} 8 1000 0)`, 130),
    c("thl.reg_con", `(o1_thl_svc_register 3 ${VW_AIDL2} 8 1000 0)`, 195),
    c("thl.reg_sen", `(o1_thl_svc_register 4 ${VW_AIDL2} 8 1000 0)`, 260),
    c("thl.reg_pwr", `(o1_thl_svc_register 5 ${VW_AIDL2} 8 1000 0)`, 325),
    // Gralloc DMA-BUF W^X, stride alignment, and 64 MiB surface budget.
    c("thl.gfx_dom", `(o1_thl_gfx_alloc 130 ${wh(1920, 1080)} ${sb(7680, 4)} 3 1)`, -1801),
    c("thl.gfx_cap", `(o1_thl_gfx_alloc 65 ${wh(1920, 1080)} ${sb(7680, 4)} 3 0)`, -1810),
    c("thl.gfx_str", `(o1_thl_gfx_alloc 65 ${wh(1920, 1080)} ${sb(7700, 4)} 3 1)`, -1811),
    c("thl.gfx_big", `(o1_thl_gfx_alloc 65 ${wh(4096, 4097)} ${sb(16384, 4)} 3 1)`, -1812),
    c("thl.gfx_wx", `(o1_thl_gfx_alloc 65 ${wh(1920, 1080)} ${sb(7680, 4)} 7 1)`, -1813),
    c("thl.gfx_ok", `(o1_thl_gfx_alloc 65 ${wh(1920, 1080)} ${sb(7680, 4)} 3 1)`, 65),
    c("thl.gfx_rel", "(o1_thl_policy 4 65 0 0)", 0),
    c("thl.gfx_st", "(o1_thl_policy 4 65 0 0)", -9),
    // Connectivity HAL: ADR-0093 credential leak & Green-Cross egress-off.
    c("thl.con_cred", "(o1_thl_conn_tx 195 1 144 144 1)", -1821),
    c("thl.con_unrv", "(o1_thl_conn_tx 195 1 144 144 2)", -1822),
    c("thl.con_cap", "(o1_thl_conn_tx 195 1 0 16 0)", -1823),
    c("thl.con_bt", "(o1_thl_conn_tx 195 2 32 32 0)", 32),
    c("thl.con_eoff", "(o1_thl_conn_tx 195 1 144 144 4)", -1820),
    c("thl.pol_no", "(o1_thl_policy 2 0 1 1000)", -1),
    c("thl.eg_on", "(o1_thl_policy 2 0 1 0)", 1),
    c("thl.con_egcp", "(o1_thl_conn_tx 195 1 16 16 4)", -1820),
    c("thl.con_egok", "(o1_thl_conn_tx 195 1 144 144 4)", 144),
    c("thl.eg_off", "(o1_thl_policy 2 0 0 0)", 0),
    // Audio / Sensors / Power-Thermal: kill-switch & per-UID PrivacyGuard.
    c("thl.sp_aout", "(o1_thl_sp_tx 130 1 10042 4 4)", 4),
    c("thl.sp_imu", "(o1_thl_sp_tx 260 3 10042 256 256)", 256),
    c("thl.sp_thm", "(o1_thl_sp_tx 325 6 10042 2048 2048)", 2048),
    c("thl.sp_cap", "(o1_thl_sp_tx 325 5 10042 0 1024)", -1832),
    c("thl.ks_on", "(o1_thl_policy 1 0 6 0)", 6),
    c("thl.sp_ksa", "(o1_thl_sp_tx 130 2 10042 8 8)", -1830),
    c("thl.sp_ksi", "(o1_thl_sp_tx 260 3 10042 256 256)", -1830),
    c("thl.sp_ksp", "(o1_thl_sp_tx 325 5 10042 1024 1024)", 1024),
    c("thl.ks_off", "(o1_thl_policy 1 0 0 0)", 0),
    c("thl.pg_set", "(o1_thl_policy 3 10042 512 0)", 512),
    c("thl.sp_pgno", "(o1_thl_sp_tx 260 4 10042 512 512)", -1831),
    c("thl.sp_pgok", "(o1_thl_sp_tx 260 4 10043 512 512)", 512),
    // Death recipient, crash circuit breaker, unregister, and ABA gen bump.
    c("thl.dr_sub", "(o1_thl_svc_ctl 1 130 500 0)", 500),
    c("thl.cr_1", "(o1_thl_svc_ctl 2 130 0 0)", 1),
    c("thl.dead_tx", "(o1_thl_sp_tx 130 1 10042 4 4)", -1807),
    c("thl.rst_1", "(o1_thl_svc_ctl 3 130 0 0)", 1),
    c("thl.cr_2", "(o1_thl_svc_ctl 2 130 0 0)", -1806),
    c("thl.rst_dis", "(o1_thl_svc_ctl 3 130 0 0)", -1806),
    c("thl.unreg", "(o1_thl_svc_ctl 4 65 0 0)", 0),
    c("thl.st_gfx", `(o1_thl_gfx_alloc 65 ${wh(1920, 1080)} ${sb(7680, 4)} 3 1)`, -9),
    c("thl.re_gfx", `(o1_thl_svc_register 1 ${VW_AIDL2} 8 1000 0)`, 385),
    // Atomic counters and zero lock leak readback.
    c("thl.q_act", "(o1_thl_query 0 0)", 4),
    c("thl.q_tx", "(o1_thl_query 1 0)", 8),
    c("thl.q_den", "(o1_thl_query 2 0)", 23),
    c("thl.q_buf", "(o1_thl_query 3 0)", 0),
    c("thl.q_dth", "(o1_thl_query 4 0)", 2),
    c("thl.q_ks", "(o1_thl_query 5 0)", 0),
    c("thl.q_eg", "(o1_thl_query 6 0)", 0),
    c("thl.q_lck", "(o1_thl_query 7 0)", 0),
    c("thl.q_s2", "(o1_thl_query 8 2)", 3),
    c("thl.q_dn2", "(o1_thl_query 9 2)", 2),
  ],
};
