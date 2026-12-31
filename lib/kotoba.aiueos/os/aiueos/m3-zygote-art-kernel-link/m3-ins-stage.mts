/**
 * KOTOBA-1045 (os-init-netstack, stage bit 18): sequential M3 harness checks
 * driving all 8 exports of native/o1_init_netstack_live.kotoba.
 */
const c = (tag: string, got: string, want: number | string) => ({ tag, got, want: String(want) });

export const INS_STAGE = {
  id: "ins",
  bit: 18,
  okLine: "AIUEOS_M3_INIT_NETSTACK_OK exports=8\n",
  failLine: "AIUEOS_M3_INIT_NETSTACK_FAIL\n",
  temps: [] as ReadonlyArray<readonly [string, string]>,
  checks: [
    // Init fail-closed: Green-Cross default egress MUST be 0.
    c("ins.init_eg", "(o1_ins_init 1 4)", -1520),
    c("ins.init_bad", "(o1_ins_init 0 0)", -22),
    c("ins.init", "(o1_ins_init 0 4)", 5),
    // PID 1 supervisor: dependencies, root-only ctl, crash-loop circuit breaker.
    c("ins.s1_reg", "(o1_ins_svc_register 1 0 1 0 3)", 1),
    c("ins.s2_reg", "(o1_ins_svc_register 2 0 2 2 2)", 2),
    c("ins.s1_dup", "(o1_ins_svc_register 1 0 1 0 3)", -1511),
    c("ins.s_perm", "(o1_ins_svc_ctl 1 1 10042 0)", -1),
    c("ins.s2_dep", "(o1_ins_svc_ctl 2 1 0 0)", -1512),
    c("ins.s1_on", "(o1_ins_svc_ctl 1 1 0 0)", 2),
    c("ins.s2_on", "(o1_ins_svc_ctl 2 1 0 0)", 2),
    c("ins.s2_cr1", "(o1_ins_svc_ctl 2 3 0 0)", 1),
    c("ins.s2_rst", "(o1_ins_svc_ctl 2 4 0 0)", 2),
    c("ins.s2_cr2", "(o1_ins_svc_ctl 2 3 0 0)", -1513),
    c("ins.s2_dis", "(o1_ins_svc_ctl 2 4 0 0)", -1513),
    // System properties: ro.* write-once immutability & domain gating.
    c("ins.p_ro", "(o1_ins_prop_set 1 9 0 1)", -1515),
    c("ins.p_dom", "(o1_ins_prop_set 4 1 0 9)", -1514),
    c("ins.p_ok", "(o1_ins_prop_set 4 1 0 1)", 1),
    c("ins.p_new", "(o1_ins_prop_set 6 77 1 1)", 77),
    c("ins.p_ro2", "(o1_ins_prop_set 6 88 1 1)", -1515),
    // Sockets, privileged-port guard, duplicate-port bind.
    c("ins.h1_op", "(o1_ins_sock_open 2 1000 10)", 65),
    c("ins.priv_no", "(o1_ins_sock_op 65 1 80 0 10)", -1523),
    c("ins.h1_bnd", "(o1_ins_sock_op 65 1 8080 0 10)", 8080),
    c("ins.h2_op", "(o1_ins_sock_open 2 1000 10)", 130),
    c("ins.dup_p", "(o1_ins_sock_op 130 1 8080 0 10)", -1522),
    c("ins.h2_bnd", "(o1_ins_sock_op 130 1 8081 0 10)", 8081),
    c("ins.h3_op", "(o1_ins_sock_open 2 0 1)", 195),
    c("ins.priv_rt", "(o1_ins_sock_op 195 1 443 0 1)", 443),
    // Green-Cross egress-off by default, UID grant, SSRF 169.254.169.254 / 0.0.0.0 blocks.
    c("ins.eg_off", "(o1_ins_sock_op 65 2 16843009 443 10)", -1520),
    c("ins.pol_no", "(o1_ins_net_policy 2 0 1 1000)", -1),
    c("ins.eg_gl", "(o1_ins_net_policy 2 0 1 0)", 1),
    c("ins.eg_nouid", "(o1_ins_sock_op 65 2 16843009 443 10)", -1520),
    c("ins.uid_gr", "(o1_ins_net_policy 1 1000 1 0)", 1),
    c("ins.ssrf_md", "(o1_ins_sock_op 65 2 2852039166 80 10)", -1524),
    c("ins.ssrf_z", "(o1_ins_sock_op 65 2 0 80 10)", -1524),
    c("ins.eg_rt", "(o1_ins_sock_op 195 2 16843009 443 1)", -1520),
    c("ins.h4_op", "(o1_ins_sock_open 1 1000 10)", 260),
    c("ins.h4_con", "(o1_ins_sock_op 260 2 16843009 53 10)", 3),
    c("ins.h4_snd", "(o1_ins_sock_op 260 4 123456 8 10)", 8),
    c("ins.uid_rv", "(o1_ins_net_policy 1 1000 0 0)", 0),
    c("ins.eg_rst", "(o1_ins_net_policy 2 0 0 0)", 0),
    // Loopback 127.0.0.1 TCP 3-way & payload round-trip with egress OFF.
    c("ins.lb_con1", "(o1_ins_sock_op 65 2 2130706433 8081 10)", 2),
    c("ins.lb_acc1", "(o1_ins_sock_op 65 3 0 0 10)", 3),
    c("ins.lb_con2", "(o1_ins_sock_op 130 2 2130706433 8080 10)", 2),
    c("ins.lb_acc2", "(o1_ins_sock_op 130 3 0 0 10)", 3),
    c("ins.lb_snd", "(o1_ins_sock_op 130 4 987654321 8 10)", 8),
    c("ins.lb_rcv", "(o1_ins_sock_op 65 5 130 0 10)", 987654321),
    // Close & monotonic-gen stale handle ABA refusal.
    c("ins.h1_cls", "(o1_ins_sock_op 65 6 0 0 10)", 0),
    c("ins.aba_no", "(o1_ins_sock_op 65 4 111 8 10)", -9),
    c("ins.h5_op", "(o1_ins_sock_open 2 1000 10)", 321),
    // Atomic counters & state readback.
    c("ins.q_run", "(o1_ins_query 0 0)", 1),
    c("ins.q_dis", "(o1_ins_query 1 0)", 1),
    c("ins.q_pden", "(o1_ins_query 2 0)", 3),
    c("ins.q_eden", "(o1_ins_query 3 0)", 5),
    c("ins.q_eg", "(o1_ins_query 6 0)", 0),
    c("ins.q_lck", "(o1_ins_query 7 0)", 0),
    c("ins.q_p4", "(o1_ins_query 8 4)", 1),
    c("ins.q_s2", "(o1_ins_query 9 2)", 4),
  ],
};
