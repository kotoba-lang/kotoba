// Bot item 1321 / JUN-1611 follow-up: the launch delegation of the desktop host-consent profile (agent-conversation-new
// from the host's own window, expressed as a dango chain). Runs against the real runtime: an independent canonical JSON
// and SHA-256 recompute every digest, every vector is replayed, the dango description is checked against the dango
// oracle's chain vectors, and every earlier vector file is checked unchanged.
// `node test/verify-client-desktop-launch-delegation.mts`
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildVectors, serialize, VECTORS_PATH } from './desktop-host-launch-delegation-vectors.mts';
import * as grantVectors from './desktop-host-grant-vectors.mts';
import * as automationVectors from './desktop-host-grant-automation-vectors.mts';
import * as sshVectors from './desktop-host-consent-vectors.mts';
import * as updateVectors from './desktop-host-update-vectors.mts';
import * as agentVectors from './desktop-host-agent-vectors.mts';

(globalThis as any).fetch = async () => { throw new Error('no fetch expected'); };
const m: any = await import('../src/kotoba-client-runtime.js');
const vectors = JSON.parse(readFileSync(VECTORS_PATH, 'utf8'));
let checks = 0;
const check = (fn: () => void) => { fn(); checks++; };

// 1. This file is what the runtime produces; every earlier vector file is unchanged.
check(() => assert.equal(readFileSync(VECTORS_PATH, 'utf8'), serialize(buildVectors(m)), 'launch-delegation vectors are up to date (--write)'));
for (const [name, v] of [['grant', grantVectors], ['automation grant', automationVectors], ['ssh', sshVectors], ['update', updateVectors], ['agent', agentVectors]] as any[]) {
  check(() => assert.equal(readFileSync(v.VECTORS_PATH, 'utf8'), v.serialize(v.buildVectors(m)), `${name} vectors unchanged`));
}

// 2. Digests with an independent canonical JSON and SHA-256.
const canon = (v: any): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v);
const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
for (const v of vectors.scopes) {
  check(() => {
    const scope = JSON.parse(v.scope);
    const plan = JSON.parse(v.plan);
    assert.equal(canon(scope), v.scope);
    assert.equal(v['scope-digest'], `sha256:${sha(`kotoba.desktop-consent.launch-delegation-scope.v1\n${v.scope}`)}`);
    assert.equal(scope.action, 'agent-conversation-new');
    assert.ok(!('conversation' in scope), 'a launch delegation names no conversation');
    assert.ok(!v.scope.includes(plan.agent.prompt) && !v.scope.includes(plan['request-id']) && !v.scope.includes('"label"'));
  });
}

// 3. The dango description: independent rounding and caveat digest, and the dango oracle's chain vector.
for (const v of vectors.dango) {
  check(() => {
    const hex = v['scope-digest'].slice('sha256:'.length);
    const caveats = `[[:= :req/holder "ui"] [:>= :req/now ${Math.floor(v['issued-at'] / 1000)}]]`;
    assert.deepEqual(v.dango, { wire: 'dango/caveat-wire-v1', kind: 'agent/conversation-new', resource: `kotoba://desktop/launch-delegation/${hex}`,
      before: Math.floor(v['expires-at'] / 1000), caveats, 'caveat-digest': `sha256:${sha(caveats)}` });
  });
}
const oracle = JSON.parse(readFileSync(fileURLToPath(new URL('../../kotoba.dango/oracle/vectors/launch-delegation-chain-v1.json', import.meta.url)), 'utf8'));
check(() => {
  const d = m.clientLaunchDelegationDango(oracle.delegation['scope-digest'], oracle.delegation['issued-at'], oracle.delegation['expires-at']);
  assert.equal(d.kind, oracle.root.kind);
  assert.equal(d.resource, oracle.root.resource);
  assert.equal(d.before, oracle.root.before);
  assert.equal(d.caveats, oracle.root.caveats);
  const valid = oracle.cases.find((c: any) => c.name === 'valid');
  const r = m.clientLaunchDelegationRequest(oracle.delegation['scope-digest'], 'ui', oracle.delegation['issued-at'] + 1);
  assert.deepEqual({ ...r }, valid.request, 'the request facts the runtime hands the chain verifier are the oracle case');
});

// 4. Every match vector replays; ok results carry the dango request facts.
for (const v of vectors.matches) {
  check(() => {
    const r = m.clientLaunchDelegationMatch(v.delegation, JSON.parse(v.plan), v.context, v.at);
    assert.deepEqual(JSON.parse(JSON.stringify(r)), v.expect, v.name);
    if (r.ok) assert.equal(r.request.now, Math.floor(v.at / 1000));
  });
}
for (const v of vectors['issue-refusals']) {
  check(() => assert.throws(() => m.clientLaunchDelegation(JSON.parse(v.plan), v.choice, vectors.scopes[0].context, vectors['issued-at']), (e: any) => e.code === v.code, v.name));
}

// 5. Two named kinds: the conversation grant still refuses a new conversation, and neither record matches the other.
check(() => assert.deepEqual(vectors['conversation-grant-on-new'], { ok: false, reason: 'new-conversation' }));
check(() => {
  const plan = JSON.parse(vectors.matches[0].plan);
  assert.equal(m.clientConsentGrantMatch(vectors.delegation, plan, vectors.scopes[0].context, vectors.matches[0].at).reason, 'new-conversation');
});
check(() => assert.ok(vectors.escalations.every((e: string) => m.CLIENT_CONSENT_GRANT_ESCALATIONS.includes(e)), 'escalation names are the conversation grant names'));

// 6. A delegation record holds no key material and no prompt.
check(() => {
  const text = JSON.stringify(vectors.delegation);
  assert.ok(!/seed|secret|private/i.test(text));
  assert.ok(!text.includes('委任の設定'));
});

console.log(`desktop launch delegation: ${checks} checks passed`);
