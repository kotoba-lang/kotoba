import assert from "node:assert/strict";
import test from "node:test";
import {
  CLAIM_CEILING,
  DHCP_MAGIC_COOKIE,
  DHCP_XID,
  DNS_IPV4_BE,
  EXPECTED_OK_LINE,
  GATEWAY_IPV4_BE,
  GATEWAY_MAC_LE,
  GATEWAY_MAC_STR,
  GUEST_IPV4_BE,
  GUEST_MAC_LE,
  GUEST_MAC_STR,
  ICMP_ID,
  ICMP_SEQ,
  NETSTACK_EXPORTS,
  NETSTACK_MUTANTS,
  QEMU_RESTRICT_ARGS,
  SUBNET_MASK_BE,
  auditNetstackSources,
  macToLe,
  rfc1071Checksum,
} from "./verify-o1-virtio-net-tcpip.mts";

test("KOTOBA-1048: pure-Kotoba netstack, raw helper & harness pass static/Dual-ISA/ADR-0400/mutant audit", () => {
  const report = auditNetstackSources();
  assert.deepEqual(report.errors, []);
  assert.equal(report.netstackExports, NETSTACK_EXPORTS.length);
  assert.ok(report.netstackExports <= 8);
  assert.ok(report.harnessExterns <= 16);
  assert.equal(report.mutantCount, NETSTACK_MUTANTS.length);
  assert.ok(report.mutantCount >= 8);
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
  assert.equal(CLAIM_CEILING.requiresOwnerPhysicalGate, true);
  assert.ok(QEMU_RESTRICT_ARGS[1].includes("restrict=on"));
});

test("KOTOBA-1048: IPv4/DHCP/ARP/ICMP constants and RFC 1071 checksum match wire expectations", () => {
  assert.equal(macToLe(GUEST_MAC_STR), GUEST_MAC_LE);
  assert.equal(macToLe(GATEWAY_MAC_STR), GATEWAY_MAC_LE);
  assert.equal(GUEST_IPV4_BE, 0x0a00020f);
  assert.equal(GATEWAY_IPV4_BE, 0x0a000202);
  assert.equal(DNS_IPV4_BE, 0x0a000203);
  assert.equal(SUBNET_MASK_BE, 0xffffff00);
  assert.equal(DHCP_MAGIC_COOKIE, 1669485411);
  assert.equal(DHCP_XID, 0x51a07c43);
  assert.equal(ICMP_ID, 0x4b4f);
  assert.equal(ICMP_SEQ, 7);
  assert.ok(EXPECTED_OK_LINE.includes("AIUEOS_O1_NETSTACK_OK"));
  assert.ok(EXPECTED_OK_LINE.includes("ip=10.0.2.15"));
  assert.ok(EXPECTED_OK_LINE.includes("gw=10.0.2.2"));
  assert.ok(EXPECTED_OK_LINE.includes("dns=10.0.2.3"));
  assert.ok(EXPECTED_OK_LINE.includes(`mac=${GATEWAY_MAC_STR}`));

  // RFC 1071 round-trip on an IPv4 header + ICMP Echo Request
  const ip = new Uint8Array(20);
  ip[0] = 0x45;
  ip[2] = 0x00;
  ip[3] = 0x2e; // total=46
  ip[6] = 0x40; // DF
  ip[8] = 64; // TTL
  ip[9] = 1; // ICMP
  ip.set([10, 0, 2, 15], 12);
  ip.set([10, 0, 2, 2], 16);
  const csum = rfc1071Checksum(ip);
  ip[10] = (csum >>> 8) & 0xff;
  ip[11] = csum & 0xff;
  assert.equal(rfc1071Checksum(ip), 0);

  // Flipping one bit must break verification
  ip[10] ^= 0xff;
  assert.notEqual(rfc1071Checksum(ip), 0);
});
