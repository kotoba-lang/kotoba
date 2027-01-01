/**
 * KOTOBA-1045 (os-webview, stage bit 23): sequential M3 harness checks
 * driving all 8 exports of native/o1_webview_live.kotoba.
 */
const c = (tag: string, got: string, want: number | string) => ({ tag, got, want: String(want) });
const ip4 = (a: number, b: number, cOct: number, d: number): number =>
  (((a & 255) << 24) | ((b & 255) << 16) | ((cOct & 255) << 8) | (d & 255)) >>> 0;

export const WVW_STAGE = {
  id: "wvw",
  bit: 23,
  okLine: "AIUEOS_M3_WEBVIEW_LIVE_OK exports=8\n",
  failLine: "AIUEOS_M3_WEBVIEW_LIVE_FAIL\n",
  temps: [] as ReadonlyArray<readonly [string, string]>,
  checks: [
    // Init validation: provider floor >= 149 and Green-Cross default-egress-off.
    c("wvw.init_ver", "(o1_wvw_init 148 0)", -22),
    c("wvw.init_egr", "(o1_wvw_init 157 1)", -2001),
    c("wvw.init", "(o1_wvw_init 157 0)", 1),
    // WebView creation: caller, isolated app UID, RC147 provider floor (157 vs 149), sandbox flags, ADR-0093 caps.
    c("wvw.cr_call", "(o1_wvw_create 10042 157 3 5 10043)", -1),
    c("wvw.cr_uid", "(o1_wvw_create 1000 157 3 5 1000)", -2010),
    c("wvw.cr_v149", "(o1_wvw_create 10042 149 3 5 10042)", -2011),
    c("wvw.cr_noiso", "(o1_wvw_create 10042 157 0 5 10042)", -2012),
    c("wvw.cr_file", "(o1_wvw_create 10042 157 5 5 10042)", -2013),
    c("wvw.cr_mix", "(o1_wvw_create 10042 157 9 5 10042)", -2014),
    c("wvw.cr_sec", "(o1_wvw_create 10042 157 3 65536 10042)", -2015),
    c("wvw.cr_a", "(o1_wvw_create 10042 157 3 5 10042)", 65),
    c("wvw.cr_b", "(o1_wvw_create 10043 157 3 3 10043)", 130),
    // Policy: privileged caller, SSRF IPv4 blocks, public IPv4 allowlist entries.
    c("wvw.pol_perm", "(o1_wvw_policy 1 1 0 0 10042)", -1),
    c("wvw.ss_127", `(o1_wvw_policy 2 10042 7001 ${ip4(127, 0, 0, 1)} 1000)`, -2021),
    c("wvw.ss_meta", `(o1_wvw_policy 2 10042 7001 ${ip4(169, 254, 169, 254)} 1000)`, -2021),
    c("wvw.ss_10", `(o1_wvw_policy 2 10042 7001 ${ip4(10, 0, 0, 1)} 1000)`, -2021),
    c("wvw.ss_cg", `(o1_wvw_policy 2 10042 7001 ${ip4(100, 82, 98, 110)} 1000)`, -2021),
    c("wvw.al_a1", `(o1_wvw_policy 2 10042 7001 ${ip4(1, 1, 1, 1)} 1000)`, 65),
    c("wvw.al_a2", `(o1_wvw_policy 2 10042 7002 ${ip4(93, 184, 216, 34)} 1000)`, 130),
    c("wvw.al_b1", `(o1_wvw_policy 2 10043 7001 ${ip4(1, 1, 1, 1)} 1000)`, 195),
    // Navigate: scheme checks, SSRF, Green-Cross default-egress-off, allowlist, site isolation.
    c("wvw.nv_http", `(o1_wvw_navigate 65 2 7001 ${ip4(1, 1, 1, 1)} 10042)`, -2020),
    c("wvw.nv_file", `(o1_wvw_navigate 65 3 7001 ${ip4(1, 1, 1, 1)} 10042)`, -2013),
    c("wvw.nv_js", `(o1_wvw_navigate 65 4 7001 ${ip4(1, 1, 1, 1)} 10042)`, -2024),
    c("wvw.nv_ssrf", `(o1_wvw_navigate 65 1 7001 ${ip4(169, 254, 169, 254)} 10042)`, -2021),
    c("wvw.nv_eoff", `(o1_wvw_navigate 65 1 7001 ${ip4(1, 1, 1, 1)} 10042)`, -2022),
    c("wvw.eg_on", "(o1_wvw_policy 1 1 0 0 1000)", 1),
    c("wvw.nv_unll", `(o1_wvw_navigate 65 1 7999 ${ip4(1, 1, 1, 1)} 10042)`, -2022),
    c("wvw.nv_a", `(o1_wvw_navigate 65 1 7001 ${ip4(1, 1, 1, 1)} 10042)`, 7001),
    c("wvw.nv_b", `(o1_wvw_navigate 130 1 7001 ${ip4(1, 1, 1, 1)} 10043)`, 7001),
    c("wvw.nv_xst", `(o1_wvw_navigate 65 1 7002 ${ip4(93, 184, 216, 34)} 10042)`, -2023),
    c("wvw.nv_same", `(o1_wvw_navigate 65 1 7001 ${ip4(1, 1, 1, 1)} 10042)`, 7001),
    // Partitioned storage / cookie-jar isolation and ADR-0093 secret guard.
    c("wvw.cr_c", "(o1_wvw_create 10042 157 3 1 10042)", 195),
    c("wvw.st_unb", "(o1_wvw_storage 2 195 7001 0 10042)", -2030),
    c("wvw.st_xorg", "(o1_wvw_storage 2 65 7002 0 10042)", -2031),
    c("wvw.st_sec", "(o1_wvw_storage 1 65 7001 65537 10042)", -2032),
    c("wvw.st_aw1", "(o1_wvw_storage 1 65 7001 42 10042)", 2),
    c("wvw.st_br1", "(o1_wvw_storage 2 130 7001 0 10043)", 1),
    c("wvw.st_bw1", "(o1_wvw_storage 1 130 7001 99 10043)", 2),
    c("wvw.st_aw2", "(o1_wvw_storage 1 65 7001 43 10042)", 3),
    // Bounded host-bridge IPC channel origin binding, capability intersection, and secret guard.
    c("wvw.ip_unb", "(o1_wvw_ipc_open 195 7001 1 10042)", -2040),
    c("wvw.ip_xorg", "(o1_wvw_ipc_open 65 7002 1 10042)", -2040),
    c("wvw.ip_cap", "(o1_wvw_ipc_open 65 7001 8 10042)", -2041),
    c("wvw.ip_oa", "(o1_wvw_ipc_open 65 7001 5 10042)", 65),
    c("wvw.is_xorg", "(o1_wvw_ipc_send 65 7002 1 0 10042)", -2044),
    c("wvw.is_mth", "(o1_wvw_ipc_send 65 7001 2 0 10042)", -2045),
    c("wvw.is_sec", "(o1_wvw_ipc_send 65 7001 1 1 10042)", -2046),
    c("wvw.is_ok1", "(o1_wvw_ipc_send 65 7001 1 0 10042)", 1),
    c("wvw.is_ok2", "(o1_wvw_ipc_send 65 7001 4 0 10042)", 2),
    // Lifecycle kill, post-kill IPC refusal, ABA gen bump, allowlist revoke, egress-off restoration.
    c("wvw.kl_c", "(o1_wvw_policy 4 195 0 0 1000)", 0),
    c("wvw.kl_cst", "(o1_wvw_policy 4 195 0 0 1000)", -9),
    c("wvw.cr_d", "(o1_wvw_create 10042 157 3 1 10042)", 259),
    c("wvw.nv_d", `(o1_wvw_navigate 259 1 7002 ${ip4(93, 184, 216, 34)} 10042)`, 7002),
    c("wvw.ip_od", "(o1_wvw_ipc_open 259 7002 1 10042)", 130),
    c("wvw.kl_d", "(o1_wvw_policy 4 259 0 0 1000)", 0),
    c("wvw.is_dead", "(o1_wvw_ipc_send 130 7002 1 0 10042)", -2043),
    c("wvw.ip_cls", "(o1_wvw_ipc_send 130 0 0 0 10042)", 0),
    c("wvw.ip_cst", "(o1_wvw_ipc_send 130 0 0 0 10042)", -9),
    c("wvw.al_rev", "(o1_wvw_policy 3 130 0 0 1000)", 0),
    c("wvw.eg_off", "(o1_wvw_policy 1 0 0 0 1000)", 0),
    c("wvw.nv_off2", `(o1_wvw_navigate 65 1 7001 ${ip4(1, 1, 1, 1)} 10042)`, -2022),
    // Atomic counters and zero lock leak readback.
    c("wvw.q_views", "(o1_wvw_query 0 0)", 2),
    c("wvw.q_allow", "(o1_wvw_query 1 0)", 2),
    c("wvw.q_ipc", "(o1_wvw_query 2 0)", 2),
    c("wvw.q_egr", "(o1_wvw_query 3 0)", 0),
    c("wvw.q_ver", "(o1_wvw_query 4 0)", 157),
    c("wvw.q_den", "(o1_wvw_query 5 0)", 28),
    c("wvw.q_ssrf", "(o1_wvw_query 8 0)", 5),
    c("wvw.q_sop", "(o1_wvw_query 9 0)", 7),
    c("wvw.q_sec", "(o1_wvw_query 10 0)", 3),
    c("wvw.q_lck", "(o1_wvw_query 7 0)", 0),
  ],
};
