import assert from "node:assert/strict";
import test from "node:test";
import {
  CLAIM_CEILING,
  DRIVER_EXPORTS,
  EXPECTED_OK_PREFIX,
  GATEWAY_IPV4_BE,
  GATEWAY_MAC_LE,
  GATEWAY_MAC_STR,
  GUEST_IPV4_BE,
  GUEST_MAC_LE,
  GUEST_MAC_STR,
  VIRTIO_NET_MUTANTS,
  VIRTIO_NET_PCI_ID,
  VIRTIO_NET_PCI_ID_DEC,
  auditVirtioNetSources,
  buildArpReplyFrame,
  macToLe,
} from "./verify-o1-virtio-net.mts";

test("KOTOBA-1048: pure-Kotoba virtio-net driver & harness pass static/ADR-0400/mutant audit", () => {
  const report = auditVirtioNetSources();
  assert.deepEqual(report.errors, []);
  assert.equal(report.mutantCount, VIRTIO_NET_MUTANTS.length);
  assert.ok(report.mutantCount >= 6);
  assert.equal(DRIVER_EXPORTS.length, 7);
  assert.equal(VIRTIO_NET_PCI_ID, VIRTIO_NET_PCI_ID_DEC);
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
});

test("KOTOBA-1048: modern virtio-net MAC and ARP reply wire vectors match harness constants", () => {
  assert.equal(macToLe(GUEST_MAC_STR), GUEST_MAC_LE);
  assert.equal(macToLe(GATEWAY_MAC_STR), GATEWAY_MAC_LE);
  assert.ok(EXPECTED_OK_PREFIX.includes(`mac=${GUEST_MAC_STR}`));
  assert.ok(EXPECTED_OK_PREFIX.includes(`peer=${GATEWAY_MAC_STR}`));

  const reply = buildArpReplyFrame();
  assert.equal(reply.length, 72);
  assert.equal(reply.readUInt16LE(10), 1);
  assert.equal(reply.readUInt16BE(24), 0x0806);
  assert.equal(reply.readUInt16BE(32), 2);
  assert.equal(reply.readUInt32BE(40), GATEWAY_IPV4_BE);
  assert.equal(reply.readUInt32BE(50), GUEST_IPV4_BE);
});
