// The address check of the browser runtime on the shared list of hosts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const { clientAddressScope }: { clientAddressScope(host: string): string } = await import('../src/kotoba-client-runtime.js' as string);
const hosts: Record<'private' | 'translated' | 'public', string[]> = JSON.parse(
  readFileSync(new URL('../../../test/fixtures/private-hosts.json', import.meta.url), 'utf8'));
// Origins reach the check as the URL parser spells them.
const scope = (host: string) => clientAddressScope(new URL(`https://${host}`).hostname);

test('no private or translated host counts as public', () => {
  for (const host of [...hosts.private, ...hosts.translated, '[fec0::1]', '[::ffff:0:10.0.0.1]']) assert.notEqual(scope(host), 'public', host);
});
test('public hosts stay public, also inside a translated address', () => {
  for (const host of [...hosts.public, '[2002:808:808::]', '[64:ff9b::808:808]']) assert.equal(scope(host), 'public', host);
});
