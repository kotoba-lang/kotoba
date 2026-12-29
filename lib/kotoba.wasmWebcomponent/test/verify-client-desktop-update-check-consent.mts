// AWAI-4815 / JUN-1602 follow-up: standing, revocable consent for the host's update check only.
// `node test/verify-client-desktop-update-check-consent.mts`
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildVectors, serialize, VECTORS_PATH } from './desktop-host-update-check-consent-vectors.mts';
import * as updateVectors from './desktop-host-update-vectors.mts';

const m: any = await import('../src/kotoba-client-runtime.js');
const vectors = JSON.parse(readFileSync(VECTORS_PATH, 'utf8'));
let checks = 0;
const check = (fn: () => void) => { fn(); checks++; };

// 1. The vector file is what the runtime produces; the JUN-1602 vectors keep their bytes.
check(() => assert.equal(readFileSync(VECTORS_PATH, 'utf8'), serialize(buildVectors(m)), 'vectors up to date (node test/desktop-host-update-check-consent-vectors.mts --write)'));
check(() => assert.equal(readFileSync(updateVectors.VECTORS_PATH, 'utf8'), updateVectors.serialize(updateVectors.buildVectors(m)), 'JUN-1602 vectors unchanged'));

// 2. Scope digest with an independent canonical JSON and SHA-256; the scope leaves out version, ids, time, requester.
const canon = (v: any): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v);
for (const v of vectors.plans) check(() => {
  const scope = m.clientUpdateCheckConsentScope(JSON.parse(v.plan));
  const digest = `sha256:${createHash('sha256').update(`${vectors['scope-schema']}\n${canon(scope)}`).digest('hex')}`;
  assert.equal(digest, v['scope-digest'], v.name);
  for (const key of ['current-version', 'request-id', 'created-at', 'requester']) assert.equal(JSON.stringify(scope).includes(`"${key}"`), false, `${v.name}: ${key}`);
});
const byName = Object.fromEntries(vectors.plans.map((v: any) => [v.name, v]));
check(() => assert.equal(byName['run-after-launch']['scope-digest'], byName['run-after-update']['scope-digest'], 'an update keeps the scope'));
check(() => assert.notEqual(byName['run-after-launch']['scope-digest'], byName['run-other-key']['scope-digest'], 'a new key changes the scope'));

// 3. Install is never covered; nor is any non-check plan.
const update = JSON.parse(readFileSync(updateVectors.VECTORS_PATH, 'utf8'));
for (const v of update.plans.filter((x: any) => x.name.startsWith('install'))) check(() => {
  const consent = vectors.issues[0].expect.consent;
  assert.deepEqual({ ...m.clientUpdateCheckConsentApproval(consent, v.plan, { at: 1764900200000 }) }, { ok: false, error: 'action-not-grantable' }, v.name);
  assert.deepEqual({ ...m.clientUpdateCheckConsentIssue(v.plan, { at: 1764900200000 }) }, { ok: false, error: 'action-not-grantable' }, v.name);
  assert.throws(() => m.clientUpdateCheckConsentScope(JSON.parse(v.plan)), /action-not-grantable/);
});

// 4. Every issue, approval and revocation reproduces; every error is a declared one; successes are frozen.
const plain = (x: any) => JSON.parse(JSON.stringify(x));
for (const v of vectors.issues) check(() => assert.deepEqual(plain(m.clientUpdateCheckConsentIssue(v.plan, { at: v.at })), v.expect, v.name));
for (const v of vectors.approvals) check(() => {
  const got = m.clientUpdateCheckConsentApproval(v.consent, v.plan, { at: v.at, lastRunAt: v['last-run-at'] });
  assert.deepEqual(plain(got), v.expect, v.name);
  if (got.ok) { assert.ok(Object.isFrozen(got.decision)); assert.equal(got.decision.plan, v.plan); }
  else assert.ok(m.CLIENT_UPDATE_CHECK_CONSENT_ERRORS.includes(got.error), v.name);
});
for (const v of vectors.revocations) check(() => assert.deepEqual(plain(m.clientUpdateCheckConsentRevoke(v.consent, { at: v.at })), v.expect, v.name));

// 5. The ledger is unchanged: replay every step.
for (const s of vectors.ledger) check(() => {
  let clock = 0;
  const l = m.createClientDesktopApprovalLedger({ now: () => clock });
  for (const st of s.steps) {
    clock = st.at;
    const r = l[st.call](st['request-id'], st.arg);
    const got = r.ok ? { ok: true, ...(st.call === 'decide' ? { 'op-digest': r['op-digest'] } : {}), ...(st.call === 'consume' ? { 'plan-digest': m.clientDesktopPlanDigest(JSON.parse(r.plan)).digest } : {}) } : { ok: false, error: r.error };
    assert.deepEqual(got, st.expect, `${s.name} ${st.call}`);
  }
});

// 6. The enable card says the permission is kept and how to revoke it; the button card still says once.
check(() => {
  const ja = vectors['enable-card'].ja.paragraphs.join('\n');
  assert.match(ja, /1日に1回/); assert.match(ja, /オフにすると、すぐに取り消されます/); assert.doesNotMatch(ja, /今回の 1 回だけ/);
  const en = vectors['enable-card'].en.paragraphs.join('\n');
  assert.match(en, /once a day/); assert.match(en, /revokes it at once/);
  const button = update.plans.find((x: any) => x.name === 'check-ui').card.ja.paragraphs.join('\n');
  assert.doesNotMatch(button, /1日に1回/); assert.match(button, /今回の 1 回だけ/);
});

console.log(`verify-client-desktop-update-check-consent: ${checks} checks passed`);
