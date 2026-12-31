/**
 * KOTOBA-1045 (os-system-server, stage bit 22): sequential M3 harness checks
 * driving all 8 exports of native/o1_system_server_live.kotoba.
 */
const c = (tag: string, got: string, want: number | string) => ({ tag, got, want: String(want) });
const xy = (x: number, y: number): number => x | (y << 16);
const wh = (w: number, h: number): number => w | (h << 16);
const zf = (z: number, fl: number, vis: number): number => z | (fl << 8) | (vis << 16);

export const SYS_STAGE = {
  id: "ssl",
  bit: 22,
  okLine: "AIUEOS_M3_SYSTEM_SERVER_LIVE_OK exports=8\n",
  failLine: "AIUEOS_M3_SYSTEM_SERVER_LIVE_FAIL\n",
  temps: [] as ReadonlyArray<readonly [string, string]>,
  checks: [
    // Init validation (1920x1080 display).
    c("sys.init_bad", "(o1_sys_init 100 1080)", -22),
    c("sys.init", "(o1_sys_init 1920 1080)", 1),
    // PMS package registry: privileged caller, non-zero signature.
    c("sys.pms_perm", "(o1_sys_pms_reg 10042 11111 1 0 10042)", -1),
    c("sys.pms_usig", "(o1_sys_pms_reg 10042 0 1 0 0)", -1910),
    c("sys.pms_a", "(o1_sys_pms_reg 10042 11111 1 0 0)", 65),
    c("sys.pms_b", "(o1_sys_pms_reg 10043 22222 1 0 0)", 130),
    c("sys.pms_ui", "(o1_sys_pms_reg 1000 33333 15 1 0)", 195),
    // PMS runtime dangerous permissions: default-deny, grant, check, revoke.
    c("sys.pm_no1", "(o1_sys_pms_perm 3 65 4 10042)", -1913),
    c("sys.pm_gbad", "(o1_sys_pms_perm 1 65 4 10042)", -1),
    c("sys.pm_gok", "(o1_sys_pms_perm 1 65 4 1000)", 4),
    c("sys.pm_ok", "(o1_sys_pms_perm 3 65 4 10042)", 1),
    c("sys.pm_no2", "(o1_sys_pms_perm 3 65 8 10042)", -1913),
    c("sys.pm_rv", "(o1_sys_pms_perm 2 65 4 1000)", 0),
    c("sys.pm_no3", "(o1_sys_pms_perm 3 65 4 10042)", -1913),
    c("sys.pm_re", "(o1_sys_pms_perm 1 65 4 1000)", 4),
    // AMS Intent admission: private component, broadcast spoof, BAL, fg hijack.
    c("sys.am_priv", "(o1_sys_ams_start 65 10043 0 0 101)", -1920),
    c("sys.am_bcast", "(o1_sys_ams_start 65 10042 4 1 101)", -1921),
    c("sys.am_bal", "(o1_sys_ams_start 65 10042 1 1 101)", -1922),
    c("sys.am_hjk", "(o1_sys_ams_start 65 10043 8 1 101)", -1923),
    c("sys.am_a", "(o1_sys_ams_start 65 10042 0 1 101)", 65),
    c("sys.am_b", "(o1_sys_ams_start 130 10042 0 1 102)", 130),
    c("sys.am_ui", "(o1_sys_ams_start 195 1000 0 1 103)", 195),
    // AMS Activity FSM, foreground auto-pause preemption, destroy & ABA gen bump.
    c("sys.st_skip", "(o1_sys_ams_step 65 3 0 10042)", -1926),
    c("sys.st_perm", "(o1_sys_ams_step 65 2 0 10043)", -1),
    c("sys.st_a2", "(o1_sys_ams_step 65 2 0 10042)", 2),
    c("sys.st_a3", "(o1_sys_ams_step 65 3 0 10042)", 3),
    c("sys.st_b2", "(o1_sys_ams_step 130 2 0 10043)", 2),
    c("sys.st_b3", "(o1_sys_ams_step 130 3 0 10043)", 3),
    c("sys.q_a4", "(o1_sys_query 8 1)", 4),
    c("sys.st_a5", "(o1_sys_ams_step 65 5 0 10042)", 5),
    c("sys.st_arst", "(o1_sys_ams_step 65 2 1 10042)", 2),
    c("sys.st_a3b", "(o1_sys_ams_step 65 3 0 10042)", 3),
    c("sys.st_b5", "(o1_sys_ams_step 130 5 0 10043)", 5),
    c("sys.st_b6", "(o1_sys_ams_step 130 6 0 10043)", 6),
    c("sys.st_bst", "(o1_sys_ams_step 130 2 1 10043)", -9),
    c("sys.am_b2", "(o1_sys_ams_start 130 10043 0 1 104)", 258),
    // WMS bounds, elevation ceiling, visibility, translucency, anti-tapjacking.
    c("sys.wm_oob", `(o1_sys_wms_add 65 ${xy(1500, 0)} ${wh(600, 400)} ${zf(10, 0, 1)} 10042)`, -1930),
    c("sys.wm_z", `(o1_sys_wms_add 65 ${xy(0, 0)} ${wh(100, 100)} ${zf(120, 0, 1)} 10042)`, -1931),
    c("sys.wm_inv", `(o1_sys_wms_add 65 ${xy(0, 0)} ${wh(100, 100)} ${zf(10, 0, 0)} 10042)`, 65),
    c("sys.wm_trn", `(o1_sys_wms_add 65 ${xy(0, 0)} ${wh(100, 100)} ${zf(10, 2, 1)} 10042)`, 130),
    c("sys.fc_inv", "(o1_sys_wms_focus 1 65 0 10042)", -1933),
    c("sys.fc_trn", "(o1_sys_wms_focus 1 130 0 10042)", -1934),
    c("sys.wm_a", `(o1_sys_wms_add 65 ${xy(100, 100)} ${wh(800, 600)} ${zf(10, 0, 1)} 10042)`, 195),
    c("sys.wm_ovl", `(o1_sys_wms_add 258 ${xy(200, 200)} ${wh(400, 400)} ${zf(50, 0, 1)} 10043)`, 260),
    c("sys.fc_tj", "(o1_sys_wms_focus 1 195 0 10042)", -1935),
    c("sys.wm_cls", "(o1_sys_wms_focus 2 260 0 10043)", 0),
    c("sys.wm_cst", "(o1_sys_wms_focus 2 260 0 10043)", -9),
    c("sys.fc_ok", "(o1_sys_wms_focus 1 195 0 10042)", 195),
    c("sys.wm_bar", `(o1_sys_wms_add 195 ${xy(0, 0)} ${wh(1920, 40)} ${zf(150, 0, 1)} 1000)`, 324),
    c("sys.fc_bar", "(o1_sys_wms_focus 1 195 0 10042)", 195),
    // Package revoke enforcement across AMS and PMS.
    c("sys.rv_ok", "(o1_sys_pms_perm 4 130 0 0)", 1),
    c("sys.rv_am", "(o1_sys_ams_start 130 10043 0 1 105)", -1912),
    c("sys.rv_pm", "(o1_sys_pms_perm 3 130 4 10043)", -1912),
    // Atomic counters and zero lock leak readback.
    c("sys.q_pms", "(o1_sys_query 0 0)", 3),
    c("sys.q_act", "(o1_sys_query 1 0)", 3),
    c("sys.q_win", "(o1_sys_query 2 0)", 4),
    c("sys.q_foc", "(o1_sys_query 3 0)", 195),
    c("sys.q_fg", "(o1_sys_query 4 0)", 65),
    c("sys.q_den", "(o1_sys_query 5 0)", 16),
    c("sys.q_lck", "(o1_sys_query 7 0)", 0),
    c("sys.q_a3", "(o1_sys_query 8 1)", 3),
    c("sys.q_dg1", "(o1_sys_query 9 1)", 4),
  ],
};
