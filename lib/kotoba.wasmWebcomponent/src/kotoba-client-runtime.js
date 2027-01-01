const NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const ENTRY = /^[A-Za-z0-9._~!$&'()+,;=@/-]+$/;
const ORIGIN = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?::(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))?$/;
const USER_SELECTED_APP = 'user-selected-app';
const USER_SELECTED_APP_LABEL = 'an app you choose on this device (not chosen by this app)';
const BROWSER_PUSH_PROVIDER = 'browser-selected-push-provider';
const BROWSER_PUSH_PROVIDER_LABEL = 'the push provider selected by this browser';
const BROWSER_PUSH_ACTIONS = new Set(['request-notification-permission', 'create-push-subscription', 'remove-push-subscription']);
const RUNTIME_KEYS = ['entry', 'host-local', 'local-state', 'operations', 'profile', 'schema', 'target', 'workers'];
// KOTOBA-159 finding 9: `disclosure` is required; validated on its own so the problem names it.
const OPERATION_REQUIRED_KEYS = ['capability', 'consent', 'data-categories', 'endpoint', 'operation', 'service'];
// KOTOBA-968 body keys: request-body / response-body ('bytes' or 'text') with their max-*-bytes, the request
// content-type and the body deadline (timeout-ms).
const BODY_KEYS = ['request-body', 'max-request-bytes', 'content-type', 'response-body', 'max-response-bytes', 'timeout-ms'];
// KOTOBA-974: `oauth` names a host-local OAuth declaration whose host-held session authorizes the request.
const OPERATION_KEYS = [...OPERATION_REQUIRED_KEYS, 'redirect-origins', 'artifact', 'disclosure', 'scope', 'oauth', ...BODY_KEYS];
// KOTOBA-968 host-local calls and binary bodies. One global cap for a binary HTTP body, a stored value and a saved file: packs are up
// to 12 MiB, so 16 MiB leaves room for framing. A descriptor that declares more is refused.
export const CLIENT_PORT_BYTES_MAX = 16777216;
// Largest host-local storage quota one app may declare (Yataverse declares 2 GiB). A larger logical value
// than max-value-bytes is stored by the app as chunks under one key prefix, committed in one storage.batch.
export const CLIENT_STORAGE_QUOTA_MAX = 4294967296;
// Largest body a request may send from, or a response may write to, host-local storage (nagare's videos are up
// to 512 MiB). The bytes stay in the host and never cross the guest bridge.
export const CLIENT_REFERENCE_BODY_MAX = 1073741824;
// Largest stored request body a host buffers in memory when it cannot stream an upload (WebKit, or Chromium over
// HTTP/1.1). A declared max-request-bytes above it needs a host that streams uploads.
export const CLIENT_UPLOAD_BUFFER_MAX = 268435456;
// Longest URL device.openLink may open.
export const CLIENT_LINK_URL_MAX = 2048;
const CLIENT_STORAGE_ENTRIES_MAX = 1000000;
// Body deadline an operation may declare (timeout-ms), and the default for a declared body.
const BODY_DEADLINE_MAX_MS = 120000;
// Per broker, the declared request + response bytes of binary operations in flight may not exceed this, so
// concurrent large bodies cannot exhaust the host tab (with the R3 slot, which still guards snapshot+consent).
const BYTES_INFLIGHT_MAX = 2 * CLIENT_PORT_BYTES_MAX;
// Files a guest may hand to the host's save prompt. Nothing that a browser or OS renders as a document with
// scripts or runs when opened: no text/html, SVG, XML, JavaScript, executables or installers.
export const CLIENT_SAVE_TYPES = Object.freeze({
  'application/json': Object.freeze(['json']), 'application/x-ndjson': Object.freeze(['ndjson', 'jsonl']),
  'text/plain': Object.freeze(['txt']), 'text/csv': Object.freeze(['csv']), 'text/tab-separated-values': Object.freeze(['tsv']),
  'application/pdf': Object.freeze(['pdf']), 'image/png': Object.freeze(['png']), 'image/jpeg': Object.freeze(['jpg', 'jpeg']),
  'image/webp': Object.freeze(['webp']), 'application/gzip': Object.freeze(['gz']), 'application/zip': Object.freeze(['zip']),
  'application/warc': Object.freeze(['warc']),
  // Opaque app files (Bunsho .bs1 …): only with extensions the descriptor declares in save.octet-stream-extensions.
  'application/octet-stream': Object.freeze([]),
});
// Extensions an app may never declare for an opaque file: anything a system runs, installs or renders with scripts.
const UNSAFE_EXTENSIONS = new Set(['exe', 'msi', 'msix', 'bat', 'cmd', 'com', 'scr', 'pif', 'cpl', 'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'mjs',
  'wsf', 'wsh', 'hta', 'html', 'htm', 'xhtml', 'shtml', 'mht', 'mhtml', 'svg', 'svgz', 'xml', 'xsl', 'jar', 'jnlp', 'app', 'dmg', 'pkg',
  'mpkg', 'deb', 'rpm', 'apk', 'aab', 'ipa', 'xap', 'appx', 'sh', 'bash', 'zsh', 'csh', 'command', 'tool', 'desktop', 'lnk', 'url',
  'webloc', 'inetloc', 'reg', 'dll', 'so', 'dylib', 'sys', 'drv', 'py', 'pyc', 'pyw', 'rb', 'pl', 'php', 'iso', 'img', 'vhd', 'vhdx',
  'library-ms', 'settingcontent-ms', 'scf', 'chm', 'hlp', 'gadget', 'msc', 'msp', 'mst', 'application', 'xbap', 'xll', 'docm',
  'xlsm', 'pptm', 'swf', 'workflow', 'scpt', 'action', 'run', 'bin', 'elf', 'out', 'wasm']);
export const CLIENT_STORAGE_CONFORMANCE_SCHEMA = 'kotoba.host-storage-conformance.v1';
// Legal (2026-11-22): a host gets the storage port only when it declares every one of these MUSTs.
// (no-cloud-backup and key-custody are checked on their own: see clientStorageBackendProblems.)
const STORAGE_MUSTS = ['no-logging', 'encrypted-at-rest', 'encrypted-names', 'user-clearable', 'removed-with-app'];
// Largest snapshot transfer a scoped peer operation may declare (KOTOBA-159 D2). The broker checks it
// again, and the host adapter's declared enforcement bound may only lower it.
export const PEER_TRANSFER_MAX_BYTES = 268435456;
export const PEER_SCOPE_ENFORCEMENT_SCHEMA = 'kotoba.peer-scope-enforcement.v1';

// KOTOBA-159 findings 8, P1, D1: internal addresses. A service origin, redirect origin, peer address,
// circuit-relay hop or receive listener on loopback, RFC 1918, link-local (169.254.169.254 included),
// CGNAT, 0.0.0.0/8 or the IPv6 equivalents (::1, fc00::/7, fe80::/10, IPv4-mapped/compatible and NAT64
// forms) reaches the user's device, LAN or cloud metadata. They are refused unless the operation
// declares `scope: "lan"`, which the consent dialog prints. Multicast/reserved space is always refused.
function ipv4Parts(text) {
  if (typeof text !== 'string' || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(text)) return null;
  const parts = text.split('.').map(Number);
  return parts.every((n, i) => n <= 255 && String(n) === text.split('.')[i]) ? parts : null;
}
function ipv4Scope([a, b]) {
  if (a === 0) return 'unspecified';
  if (a === 127) return 'loopback';
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private';
  if (a === 169 && b === 254) return 'link-local';
  if (a === 100 && b >= 64 && b <= 127) return 'cgnat';
  if (a >= 224) return 'reserved';
  return 'public';
}
function ipv6Hextets(text) {
  if (typeof text !== 'string' || text.length > 64 || !/^[0-9A-Fa-f:.]+$/.test(text)) return null;
  let tail = [];
  const dotted = text.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) {
    const v4 = ipv4Parts(dotted[2]); if (!v4) return null;
    text = `${dotted[1]}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const parse = (part) => (part === '' ? [] : part.split(':'));
  const head = parse(halves[0]); tail = halves.length === 2 ? parse(halves[1]) : [];
  if (![...head, ...tail].every((h) => /^[0-9A-Fa-f]{1,4}$/.test(h))) return null;
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  return [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail].map((h) => parseInt(h, 16));
}
function ipv6Scope(h) {
  const embedded = (x = h[6]) => ipv4Scope([x >> 8, x & 255]);
  if (h.every((x) => x === 0)) return 'unspecified';
  if (h.slice(0, 7).every((x) => x === 0) && h[7] === 1) return 'loopback';
  if (h.slice(0, 5).every((x) => x === 0) && h[5] === 0xffff) return embedded();        // ::ffff:a.b.c.d
  if (h.slice(0, 4).every((x) => x === 0) && (h[4] === 0 || h[4] === 0xffff) && h[5] === 0) return embedded(); // ::a.b.c.d, ::ffff:0:a.b.c.d
  if (h[0] === 0x64 && h[1] === 0xff9b && h.slice(2, 6).every((x) => x === 0)) return embedded(); // 64:ff9b::/96
  if (h[0] === 0x2002) return embedded(h[1]);                                           // 2002:a.b.c.d::/48, 6to4
  if ((h[0] & 0xfe00) === 0xfc00 || (h[0] & 0xffc0) === 0xfec0) return 'private';
  if ((h[0] & 0xffc0) === 0xfe80) return 'link-local'; if ((h[0] & 0xff00) === 0xff00) return 'reserved';
  return 'public';
}
const LAN_NAMES = /(?:^|\.)(?:localhost|local|home\.arpa|internal)$/;
/** Classify a host (IPv4, IPv6 with or without brackets, or DNS name) as 'public' or the kind of
 * internal address it names: loopback, private, link-local, cgnat, unspecified, reserved, lan-name. */
export function clientAddressScope(host) {
  if (typeof host !== 'string' || host.length === 0) return 'reserved';
  let text = host.toLowerCase();
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1);
  if (text.includes('%')) return 'link-local';                      // a zone id names a local interface
  const v4 = ipv4Parts(text);
  if (v4) return ipv4Scope(v4);
  if (text.includes(':')) { const h = ipv6Hextets(text); return h ? ipv6Scope(h) : 'reserved'; }
  const name = text.replace(/\.$/, '');
  if (name === 'localhost' || name.endsWith('.localhost')) return 'loopback';
  return LAN_NAMES.test(name) ? 'lan-name' : 'public';
}
function originHost(origin) {
  if (typeof origin !== 'string') return null;
  if (origin.startsWith('https://*.')) return origin.slice('https://*.'.length);
  try { return new URL(origin).hostname; } catch { return null; }
}
function hostAllowed(host, lan) {
  const scope = clientAddressScope(host);
  return scope === 'public' || (lan && scope !== 'reserved');
}

// KOTOBA-159 finding 9 (Legal design and wording, 2026-11-22): what the user is told before sending.
// Every field is declared by the app and shown as written; nothing is inferred from the payload.
// recipient: the legal entity's official name (not an origin or abbreviation). data: categories in
// words a user reads (氏名、メールアドレス、相談内容 …). purpose: one specific sentence. withdrawal: the
// name of the place in settings (「設定 › 許可した送信」). special-care: 要配慮個人情報 or a GDPR special
// category; when true, special-care-kinds names them (病歴 …). A recipient outside Japan also carries
// country-name and foreign-info-url, a page with the 施行規則 17 条 2 項 information: the country, its
// data-protection regime and the recipient's measures.
// Country status (AWAI-3883): the consent dialog reads the machine country field for display, so an
// unconfirmed country must never be written as a code. `countryStatus: "pending"` requires
// `country: null` plus a user-visible `note` and a `confirmCondition` (what would confirm it);
// the dialog then shows 未確認/Unconfirmed and no code. `countryStatus: "confirmed"` (or a legacy
// disclosure without countryStatus) requires a two-letter code. A pending disclosure carrying a
// code is invalid: the state space grows by one state, the code requirement itself is not weakened.
// withdrawal is required for a continuous operation only (Legal, 2026-11-22): a one-time permission is not
// saved, so there is nothing to withdraw; a one-time operation may still declare it, and it is not shown.
const DISCLOSURE_KEYS = ['recipient', 'country', 'data', 'special-care', 'purpose', 'frequency'];
const FOREIGN_DISCLOSURE_KEYS = ['country-name', 'foreign-info-url'];
// Plain words: no control, bidi-override or zero-width characters that could disguise the text.
function plainWords(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max && value.trim() === value
    && !/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/.test(value)
    // JUN-1575 review: no lone surrogate, so every implementation (a Rust String included) holds the same text.
    && !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(value);
}
const plainList = (value, max) => Array.isArray(value) && value.length >= 1 && value.length <= 32
  && value.every((item) => plainWords(item, max)) && new Set(value).size === value.length;
function validHttpsUrl(value) {
  if (typeof value !== 'string' || value.length > 512) return false;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && url.href === value; } catch { return false; }
}
/** Problems with an operation's `disclosure` (finding 9). Empty when it is complete. */
export function clientDisclosureProblems(value) {
  if (!record(value)) return ['missing-disclosure'];
  const pending = value.countryStatus === 'pending';
  const foreign = !pending && value.country !== 'JP';
  const special = value['special-care'] === true;
  const withdrawal = value.frequency !== 'one-time' || Object.hasOwn(value, 'withdrawal');
  const keys = [...DISCLOSURE_KEYS, ...(withdrawal ? ['withdrawal'] : []), ...(special ? ['special-care-kinds'] : []), ...(foreign ? FOREIGN_DISCLOSURE_KEYS : []),
    ...(Object.hasOwn(value, 'note') ? ['note'] : []),
    ...(Object.hasOwn(value, 'countryStatus') ? ['countryStatus'] : []),
    ...(pending && Object.hasOwn(value, 'confirmCondition') ? ['confirmCondition'] : [])];
  const problems = [];
  if (!exactKeys(value, keys)) problems.push('invalid-disclosure-keys');
  // Optional app note: plain text up to 200 characters, no control characters; shown as text only.
  // Mandatory when pending: it is the user-visible wording for the unconfirmed country.
  if (Object.hasOwn(value, 'note') && !plainWords(value.note, 200)) problems.push('invalid-note');
  if (pending && !plainWords(value.note, 200)) problems.push('invalid-note');
  if (!plainWords(value.recipient, 120)) problems.push('invalid-recipient');
  if (Object.hasOwn(value, 'countryStatus') && !['pending', 'confirmed'].includes(value.countryStatus)) problems.push('invalid-country-status');
  if (pending) {
    // Unconfirmed must be expressed as unconfirmed: no code, ever.
    if (value.country !== null) problems.push('invalid-country');
    if (!plainWords(value.confirmCondition, 200)) problems.push('invalid-confirm-condition');
  } else if (typeof value.country !== 'string' || !/^[A-Z]{2}$/.test(value.country)) problems.push('invalid-country');
  if (!plainList(value.data, 80)) problems.push('invalid-data');
  if (typeof value['special-care'] !== 'boolean') problems.push('invalid-special-care');
  if (special && !plainList(value['special-care-kinds'], 60)) problems.push('invalid-special-care-kinds');
  if (!plainWords(value.purpose, 120)) problems.push('invalid-purpose');
  if (!['one-time', 'continuous'].includes(value.frequency)) problems.push('invalid-frequency');
  if (withdrawal && !plainWords(value.withdrawal, 120)) problems.push('invalid-withdrawal');
  if (foreign) {
    if (!plainWords(value['country-name'], 60)) problems.push('invalid-country-name');
    if (!validHttpsUrl(value['foreign-info-url'])) problems.push('invalid-foreign-info-url');
  }
  return problems;
}
export const CLIENT_INFERENCE_PROTOCOL = 'kotoba.inference.v1';
const INFERENCE_REQUEST_KEYS = Object.freeze({
  load: ['approvedOperations', 'history', 'modelId'],
  generate: ['prompt'],
  cancel: [],
  reset: [],
});

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, keys) {
  return record(value)
    && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key));
}

function validName(value) {
  return typeof value === 'string' && NAME.test(value);
}

function validEntry(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 512
    && ENTRY.test(value)
    && !value.startsWith('/')
    && !value.endsWith('/')
    && !value.includes('//')
    && !/(^|\/)\.{1,2}(\/|$)/.test(value);
}

function validOrigin(value) {
  if (typeof value !== 'string' || !ORIGIN.test(value)) return false;
  try { return new URL(value).origin === value; } catch { return false; }
}

const ENDPOINT_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const METHOD_OVERRIDE_HEADERS = ['x-http-method-override', 'x-http-method', 'x-method-override'];
const ENDPOINT_SEGMENT = /^[A-Za-z0-9._~!$&'()*+,;=:@_-]+$/;
const ENDPOINT_PARAMETER = /^:[A-Za-z][A-Za-z0-9_]*$/;
const ENDPOINT_QUERY_PARAMETER = /^[A-Za-z0-9._~_-]{1,128}$/;
const WILDCARD_HTTPS_ORIGIN = /^https:\/\/\*\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function validRedirectOrigin(value) {
  return validOrigin(value) || (typeof value === 'string' && WILDCARD_HTTPS_ORIGIN.test(value));
}

function redirectOriginAllows(declaredOrigin, actualOrigin) {
  if (declaredOrigin === actualOrigin) return true;
  if (typeof declaredOrigin !== 'string' || !WILDCARD_HTTPS_ORIGIN.test(declaredOrigin)) return false;
  try {
    const actual = new URL(actualOrigin);
    const suffix = declaredOrigin.slice('https://*.'.length);
    return actual.protocol === 'https:'
      && actual.port === ''
      && actual.hostname !== suffix
      && actual.hostname.endsWith(`.${suffix}`);
  } catch {
    return false;
  }
}

// KOTOBA-968: a path parameter may be constrained to a fixed set of values or a character class and length
// (`path-params: { topic: { charset: 'lower-alnum-dash', 'min-length': 1, 'max-length': 64 } }` or
// `{ enum: ['a', 'b'] }`). A path made only of parameters is accepted when every one is constrained.
const PATH_PARAM_CHARSETS = Object.freeze({ 'lower-alnum-dash': /^[a-z0-9-]+$/, alnum: /^[A-Za-z0-9]+$/, hex: /^[0-9a-f]+$/, digits: /^[0-9]+$/ });
const pathParamNames = (path) => (typeof path === 'string' ? path.split('/').filter((segment) => ENDPOINT_PARAMETER.test(segment)).map((segment) => segment.slice(1)) : []);
function validParamRule(rule) {
  return (exactKeys(rule, ['enum']) && Array.isArray(rule.enum) && rule.enum.length > 0 && rule.enum.length <= 64 && new Set(rule.enum).size === rule.enum.length
      && rule.enum.every((value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._~:@_-]{0,63}$/.test(value)))
    || (exactKeys(rule, ['charset', 'min-length', 'max-length']) && Object.hasOwn(PATH_PARAM_CHARSETS, rule.charset)
      && Number.isSafeInteger(rule['min-length']) && Number.isSafeInteger(rule['max-length'])
      && rule['min-length'] >= 1 && rule['min-length'] <= rule['max-length'] && rule['max-length'] <= 128);
}
function validPathParams(params, path) {
  if (!record(params) || Object.keys(params).length === 0) return false;
  const names = pathParamNames(path);
  return Object.entries(params).every(([name, rule]) => names.includes(name) && validParamRule(rule));
}
// KOTOBA-968, Legal 2026-11-22: a link opened without a full disclosure carries only public or fixed data. A link
// target is a fixed URL (origin and path) or a template whose every path and query parameter is constrained
// (enum or charset); no free text, no undeclared query parameter, no fragment.
function validLinkTarget(target) {
  const optional = ['path-params', 'query-params'].filter((key) => record(target) && Object.hasOwn(target, key));
  if (!exactKeys(target, ['origin', 'path', ...optional]) || !validOrigin(target.origin) || !validEndpointPath(target.path)) return false;
  const names = pathParamNames(target.path);
  if (names.length > 0 !== Object.hasOwn(target, 'path-params')) return false;
  if (names.length > 0 && (!validPathParams(target['path-params'], target.path) || !names.every((name) => Object.hasOwn(target['path-params'], name)))) return false;
  if (Object.hasOwn(target, 'query-params')) {
    const query = target['query-params'];
    if (!record(query) || Object.keys(query).length === 0 || Object.keys(query).length > 16
        || !Object.entries(query).every(([name, rule]) => ENDPOINT_QUERY_PARAMETER.test(name) && validParamRule(rule))) return false;
  }
  return true;
}
function linkTargetAllows(target, url) {
  if (url.origin !== target.origin || url.hash !== '' || url.href.includes('#')) return false;
  if (!endpointPathMatches(target.path, url.pathname, target['path-params'] ?? null)) return false;
  const query = target['query-params'] ?? {};
  const names = [...new Set(url.searchParams.keys())];
  if (url.search !== '' && url.searchParams.size !== names.length) return false;
  return names.every((name) => Object.hasOwn(query, name) && pathParamAllows(query[name], url.searchParams.get(name)));
}
function pathParamAllows(rule, value) {
  if (!rule) return true;
  if (Array.isArray(rule.enum)) return rule.enum.includes(value);
  return value.length >= rule['min-length'] && value.length <= rule['max-length'] && PATH_PARAM_CHARSETS[rule.charset].test(value);
}

function validEndpointPath(value) {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/')
      || value.startsWith('//') || value.includes('?') || value.includes('#')
      || value.includes('\\') || value.includes('//')) return false;
  if (value === '/') return true;
  const segments = value.slice(1).split('/');
  return segments.every((segment) => segment.length > 0
    && segment !== '.' && segment !== '..'
    && (ENDPOINT_PARAMETER.test(segment) || ENDPOINT_SEGMENT.test(segment)));
}

// A peer is a cryptographic identity, never a fabricated HTTPS origin.
function literalPeerAddress(address, peer, listener = false, lan = false) {
  if (typeof address !== 'string' || address.length > 512) return false;
  const match = address.match(/^\/ip4\/(\d{1,3}(?:\.\d{1,3}){3})\/(?:udp\/(\d{1,5})\/(quic-v1|webrtc-direct\/certhash\/u[A-Za-z0-9_-]{46})|tcp\/(\d{1,5}))(.*)$/);
  if (!match || !match[1].split('.').every(n => String(Number(n)) === n && Number(n) <= 255)
      || match[1] === '0.0.0.0' || Number(match[1].split('.')[0]) >= 224
      || Number(match[2] ?? match[4]) < 1 || Number(match[2] ?? match[4]) > 65535
      || !hostAllowed(match[1], lan)) return false;
  const suffix = match[5];
  const id = '[1-9A-HJ-NP-Za-km-z]{32,128}';
  if (listener) return !match[3]?.startsWith('webrtc')
    && (suffix === '' || new RegExp(`^/p2p/(${id})/p2p-circuit$`).test(suffix));
  if (suffix === `/p2p/${peer}`) return true;
  const circuit = suffix.match(new RegExp(`^/p2p/(${id})/p2p-circuit/p2p/(${id})$`));
  return !match[3]?.startsWith('webrtc') && !!circuit && circuit[1] !== peer && circuit[2] === peer;
}
function peerScopeValid(value, receive, lan) {
  const keys = receive ? ['snapshot-cid','max-transfer-bytes','listen-address','receive-ms','allow-read-back'] : ['snapshot-cid','max-transfer-bytes'];
  return exactKeys(value, keys)
    && typeof value['snapshot-cid'] === 'string' && /^b[a-z2-7]{30,127}$/.test(value['snapshot-cid'])
    && Number.isSafeInteger(value['max-transfer-bytes']) && value['max-transfer-bytes'] > 0 && value['max-transfer-bytes'] <= 268435456
    && (!receive || (typeof value['allow-read-back'] === 'boolean' && literalPeerAddress(value['listen-address'], null, true, lan)
      && Number.isSafeInteger(value['receive-ms']) && value['receive-ms'] > 0 && value['receive-ms'] <= 21600000));
}
/** `options.scope === 'lan'` admits internal addresses (findings P1, D1); otherwise they are refused. */
export function clientPeerEndpointProblems(value, options = {}) {
  const lan = record(options) && options.scope === 'lan';
  const keys = ['transport','peer-id','addresses','protocol','action','max-request-bytes','max-response-bytes','timeout-ms'];
  const scoped = record(value) && Object.hasOwn(value, 'scope');
  const receive = value?.action === 'receive-snapshot';
  if (!exactKeys(value, scoped ? [...keys, 'scope'] : keys)
      || value.transport !== 'libp2p'
      || typeof value['peer-id'] !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,128}$/.test(value['peer-id'])
      || !Array.isArray(value.addresses) || value.addresses.length < (receive ? 0 : 1) || value.addresses.length > 4
      || new Set(value.addresses).size !== value.addresses.length
      || !value.addresses.every(address => literalPeerAddress(address, value['peer-id'], false, lan))
      || typeof value.protocol !== 'string' || !/^\/[A-Za-z0-9._/-]{1,110}\/\d+\.\d+\.\d+$/.test(value.protocol)
      || !validName(value.action)
      || (scoped && (!['sync-push','sync-pull','pin-query','receive-snapshot'].includes(value.action)
        || value.protocol !== '/awai/yataverse/1.0.0' || !peerScopeValid(value.scope, receive, lan)))
      || (receive && !scoped)
      || !Number.isSafeInteger(value['max-request-bytes']) || value['max-request-bytes'] < 1 || value['max-request-bytes'] > 1048576
      || !Number.isSafeInteger(value['max-response-bytes']) || value['max-response-bytes'] < 1 || value['max-response-bytes'] > 1048576
      || !Number.isSafeInteger(value['timeout-ms']) || value['timeout-ms'] < 1 || value['timeout-ms'] > 60000) {
    return ['invalid-peer-endpoint'];
  }
  return [];
}

// Nearby-device operations (AWAI-3059) reach a device before its identity is known, so they
// declare an action and the allowed bearers, never a peer-id, address or origin. The host
// adapter owns discovery and sockets. It must map a peer token only to a device it discovered
// for this session, keep connections on link-local, private (RFC 1918 / ULA) or P2P/BLE group
// addresses, and stop when the operation's signal aborts. Trust comes from the app's own
// pairing (a confirmation code and a signed link), never from discovery or consent.
const NEARBY_ACTIONS = new Set(['advertise', 'browse', 'connect', 'send']);
const NEARBY_BEARERS = new Set(['nsd', 'ble', 'wifi-direct', 'wifi-aware']);
const NEARBY_PEER_TOKEN = /^[a-z0-9]{8,64}$/;
export function clientNearbyEndpointProblems(value) {
  if (!exactKeys(value, ['transport', 'action', 'bearers', 'max-request-bytes', 'max-response-bytes', 'timeout-ms'])
      || value.transport !== 'nearby'
      || !NEARBY_ACTIONS.has(value.action)
      || !Array.isArray(value.bearers) || value.bearers.length < 1
      || !value.bearers.every((bearer) => NEARBY_BEARERS.has(bearer))
      || new Set(value.bearers).size !== value.bearers.length
      || !Number.isSafeInteger(value['max-request-bytes']) || value['max-request-bytes'] < 1 || value['max-request-bytes'] > 1048576
      || !Number.isSafeInteger(value['max-response-bytes']) || value['max-response-bytes'] < 1 || value['max-response-bytes'] > 1048576
      || !Number.isSafeInteger(value['timeout-ms']) || value['timeout-ms'] < 1 || value['timeout-ms'] > 120000) {
    return ['invalid-nearby-endpoint'];
  }
  return [];
}
/** A nearby payload names one declared bearer; connect and send name a discovered peer token; only send carries data. */
function nearbyPayloadProblem(endpoint, payload) {
  const targeted = endpoint.action === 'connect' || endpoint.action === 'send';
  const allowed = ['bearer', ...(targeted ? ['peer'] : []), ...(endpoint.action === 'send' ? ['data'] : [])];
  if (!record(payload) || Object.keys(payload).some((key) => !allowed.includes(key))) return 'nearby payload has undeclared fields';
  if (typeof payload.bearer !== 'string' || !endpoint.bearers.includes(payload.bearer)) return 'nearby bearer is not declared';
  if (targeted && !(typeof payload.peer === 'string' && NEARBY_PEER_TOKEN.test(payload.peer))) return 'nearby action requires a discovered peer token';
  return null;
}

function validEndpoint(value, lan = false) {
  // An HTTP or browser-action origin must name a public host unless the operation is `scope: "lan"`.
  if (record(value) && Object.hasOwn(value, 'origin') && !hostAllowed(originHost(value.origin), lan)) return false;
  return (record(value) && value.transport === 'libp2p' && clientPeerEndpointProblems(value, { scope: lan ? 'lan' : undefined }).length === 0)
    || (record(value) && value.transport === 'nearby' && clientNearbyEndpointProblems(value).length === 0)
    // JUN-1575: an SSH operation run by a desktop host on a host record the person added.
    || (record(value) && value.transport === 'ssh' && clientSshEndpointProblems(value).length === 0)
    // JUN-1602: the desktop host updating itself from one declared release service.
    || (record(value) && value.transport === 'https' && clientAppUpdateEndpointProblems(value).length === 0)
    // JUN-1592: a local agent CLI the desktop host starts.
    || (record(value) && value.transport === 'native-process' && clientAgentEndpointProblems(value).length === 0)
    || (exactKeys(value, ['origin', 'browser-action'])
      && validOrigin(value.origin) && validName(value['browser-action']))
    // AWAI-3336: a browser-native hand-off whose receiver the user picks in the OS (a share sheet).
    // There is no service origin to declare, so none is fabricated; the recipient is a fixed marker.
    || (exactKeys(value, ['browser-action', 'recipient'])
      && value.recipient === USER_SELECTED_APP && validName(value['browser-action']))
    || (exactKeys(value, ['browser-action', 'recipient'])
      && value.recipient === BROWSER_PUSH_PROVIDER && BROWSER_PUSH_ACTIONS.has(value['browser-action']))
    || ((exactKeys(value, ['origin', 'method', 'path']) || (exactKeys(value, ['origin', 'method', 'path', 'path-params']) && validPathParams(value['path-params'], value.path)))
      && validOrigin(value.origin)
      && typeof value.method === 'string'
      && ENDPOINT_METHODS.has(value.method)
      && validEndpointPath(value.path))
    || (exactKeys(value, ['origin', 'routes'])
      && validOrigin(value.origin)
      && Array.isArray(value.routes)
      && value.routes.length > 0
      && value.routes.length <= 128
      && value.routes.every(validEndpointRoute)
      && new Set(value.routes.map(canonical)).size === value.routes.length);
}

// KOTOBA-159 finding 7: a generic network rail is refused by its shape, whatever it is called.
// A wildcard or non-literal service origin (any host), or a path made only of parameters (no path
// restriction: `/:a`, `/:a/:b`), lets the guest choose where a request goes.
function genericNetworkEndpoint(endpoint) {
  if (!record(endpoint)) return false;
  if (typeof endpoint.origin === 'string' && /[*?{}<>\s]/.test(endpoint.origin)) return true;
  // A parameter-only path is generic unless every parameter is constrained (KOTOBA-968 path-params).
  const unrestricted = (path, params) => typeof path === 'string' && path !== '/'
    && path.slice(1).split('/').every((segment) => ENDPOINT_PARAMETER.test(segment))
    && !(record(params) && pathParamNames(path).every((name) => Object.hasOwn(params, name)));
  if (unrestricted(endpoint.path, endpoint['path-params'])) return true;
  return Array.isArray(endpoint.routes) && endpoint.routes.some((route) => record(route) && unrestricted(route.path, route['path-params']));
}

function validEndpointRoute(route) {
  const constrained = record(route) && Object.hasOwn(route, 'path-params');
  if (constrained && (!Object.hasOwn(route, 'path') || !validPathParams(route['path-params'], route.path))) return false;
  const extra = constrained ? ['path-params'] : [];
  const exactPath = exactKeys(route, ['method', 'path', 'query-params', ...extra])
    || exactKeys(route, ['method', 'path', 'query-params', 'query-values', ...extra]);
  const prefixPath = exactKeys(route, ['method', 'path-prefix', 'query-params'])
    || exactKeys(route, ['method', 'path-prefix', 'query-params', 'query-values']);
  if (!exactPath && !prefixPath) return false;
  if (typeof route.method !== 'string' || !ENDPOINT_METHODS.has(route.method)) return false;
  if (exactPath && !validEndpointPath(route.path)) return false;
  if (prefixPath && !validEndpointPathPrefix(route['path-prefix'])) return false;
  return Array.isArray(route['query-params'])
    && route['query-params'].length <= 64
    && route['query-params'].every((parameter) => typeof parameter === 'string'
      && ENDPOINT_QUERY_PARAMETER.test(parameter))
    && new Set(route['query-params']).size === route['query-params'].length
    && (!Object.hasOwn(route, 'query-values') || (record(route['query-values'])
      && Object.entries(route['query-values']).every(([parameter, value]) => (
        ENDPOINT_QUERY_PARAMETER.test(parameter)
          && route['query-params'].includes(parameter)
          && typeof value === 'string'
          && value.length <= 512
      ))));
}

function validEndpointPathPrefix(value) {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/')
      || value.startsWith('//') || !value.endsWith('/') || value.includes('?')
      || value.includes('#') || value.includes('\\') || value.includes('//')) return false;
  const segments = value.slice(1, -1).split('/');
  return segments.length > 0 && segments.every((segment) => segment.length > 0
    && segment !== '.' && segment !== '..' && ENDPOINT_SEGMENT.test(segment));
}

function endpointRequest(payload, endpointOrigin) {
  if (!record(payload) || !Object.hasOwn(payload, 'input')) return null;
  const input = payload.input;
  const init = record(payload.init) ? payload.init : {};
  const source = (typeof Request !== 'undefined' && input instanceof Request)
    ? input.url
    : (typeof URL !== 'undefined' && input instanceof URL)
      ? input.href
      : input;
  if (typeof source !== 'string') return null;
  try {
    const url = new URL(source, endpointOrigin);
    const method = String(init.method
      ?? ((typeof Request !== 'undefined' && input instanceof Request) ? input.method : 'GET'))
      .toUpperCase();
    return {
      origin: url.origin,
      path: url.pathname,
      method,
      search: url.search,
      queryParameters: [...new Set(url.searchParams.keys())],
      searchParams: url.searchParams,
      hash: url.hash,
      hasCredentials: Boolean(url.username || url.password),
    };
  } catch {
    return null;
  }
}

function endpointPathMatches(pattern, path, params = null) {
  if (!validEndpointPath(pattern) || typeof path !== 'string') return false;
  const expected = pattern === '/' ? [] : pattern.slice(1).split('/');
  const actual = path === '/' ? [] : path.startsWith('/') ? path.slice(1).split('/') : null;
  if (!actual || expected.length !== actual.length) return false;
  return expected.every((segment, index) => ENDPOINT_PARAMETER.test(segment)
    ? /^[A-Za-z0-9][A-Za-z0-9._~:@_-]{0,127}$/.test(actual[index]) && pathParamAllows(record(params) ? params[segment.slice(1)] : null, actual[index])
    : segment === actual[index]);
}

function endpointRequestMatches(endpoint, payload, endpointOrigin) {
  if (!record(endpoint)) return false;
  if (Array.isArray(endpoint.routes)) {
    const request = endpointRequest(payload, endpointOrigin);
    if (request === null || request.origin !== endpointOrigin || request.hash !== ''
        || !validEndpointPath(request.path)) return false;
    return endpoint.routes.some((route) => route.method === request.method
      && (Object.hasOwn(route, 'path')
        ? endpointPathMatches(route.path, request.path, route['path-params'])
        // A prefix route admits paths it did not spell out; refuse `;` there,
        // which servers such as Tomcat treat as a parameter of a dot segment
        // (`/public/..;/admin` resolves to `/admin`).
        : request.path.startsWith(route['path-prefix']) && !request.path.includes(';'))
      && request.queryParameters.every((parameter) => route['query-params'].includes(parameter))
      && (request.search === '' || request.searchParams.size === request.queryParameters.length)
      && Object.entries(route['query-values'] ?? {}).every(([parameter, value]) => (
        request.searchParams.getAll(parameter).length === 1
          && request.searchParams.get(parameter) === value
      )));
  }
  if (!Object.hasOwn(endpoint, 'path')) return true;
  const request = endpointRequest(payload, endpointOrigin);
  return request !== null
    && request.origin === endpointOrigin
    && request.method === endpoint.method
    && request.search === ''
    && request.hash === ''
    && endpointPathMatches(endpoint.path, request.path, endpoint['path-params']);
}

function endpointSupportsDeclaredRedirects(endpoint) {
  const routes = Array.isArray(endpoint?.routes)
    ? endpoint.routes
    : [{ method: endpoint?.method, 'query-params': [], 'query-values': {} }];
  return routes.every((route) => (
    ['GET', 'HEAD'].includes(route.method)
    && (route['query-params'] ?? []).every((parameter) => (
      Object.hasOwn(route['query-values'] ?? {}, parameter)
    ))
  ));
}

function snapshotPayloadValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof globalThis.structuredClone !== 'function') {
    throw new Error('client operation payload cannot be snapshotted safely');
  }
  return globalThis.structuredClone(value);
}

async function snapshotOperationPayload(payload, operation, endpointOrigin, request, signal, referenced = null) {
  if (!record(payload) || !Object.hasOwn(payload, 'input') || typeof Request === 'undefined') {
    throw new Error('client operation request cannot be snapshotted');
  }
  const input = payload.input;
  const source = (input instanceof Request)
    ? input.clone()
    : new URL(
      (typeof URL !== 'undefined' && input instanceof URL) ? input.href : input,
      endpointOrigin,
    ).href;
  // Only headers and body come from the caller's init. Other Fetch options
  // (keepalive, priority, integrity, mode, browsingTopics, ...) are not shown
  // in the consent dialog, so they are not taken.
  const init = {};
  if (record(payload.init)) {
    for (const key of ['headers', 'body']) {
      if (Object.hasOwn(payload.init, key)) init[key] = payload.init[key];
    }
  }
  // KOTOBA-968: a body by reference is read from storage only after consent and streamed then; the guest's
  // reference object is never a body.
  if (referenced) delete init.body;
  const redirectOrigins = operation['redirect-origins'] ?? [];
  const redirect = redirectOrigins.length > 0
    && ['GET', 'HEAD'].includes(request.method)
    ? 'follow'
    : 'error';
  const captured = new Request(source, {
    ...init,
    method: request.method,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect,
  });
  // A method-override header would let an approved method act as another.
  for (const name of METHOD_OVERRIDE_HEADERS) {
    if (captured.headers.has(name)) throw new Error('client request method override header refused');
  }
  // Request.clone() alone does not freeze a caller-owned ReadableStream.
  // Materialize a bounded body before showing consent; a later stream write
  // cannot change what the user is being asked to send.
  // A declared request body (KOTOBA-968) is read up to its max-request-bytes, and the stream is cancelled past
  // it, before consent; a declared content-type is the only one accepted.
  const declaredBody = Object.hasOwn(operation, 'request-body');
  if (declaredBody && Object.hasOwn(operation, 'content-type') && (captured.body || referenced)) {
    // A body without a content type is sent as the declared one; any other content type is refused.
    if (!captured.headers.has('content-type')) captured.headers.set('content-type', operation['content-type']);
    if (captured.headers.get('content-type').split(';')[0].trim().toLowerCase() !== operation['content-type']) throw new Error('request content type is not the declared one');
  }
  const bodyMax = declaredBody ? operation['max-request-bytes'] : 16777216;
  const body = referenced ? null : captured.body ? await boundedBytes(captured.body, bodyMax, declaredBody ? (operation['timeout-ms'] ?? BODY_DEADLINE_MAX_MS) : 5000, signal) : null;
  // Rebuild from the URL so no option of a caller-supplied Request carries over.
  const requestSnapshot = new Request(captured.url, {
    method: captured.method,
    headers: captured.headers,
    ...(body === null ? {} : { body }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect,
    mode: 'cors',
    cache: 'no-store',
    // The signal belongs to the Request. Passing it to fetch() as an init would
    // build a new Request and reset its referrer policy (KOTOBA-159 R1).
    ...(signal === undefined ? {} : { signal }),
  });
  const requestUrl = new URL(requestSnapshot.url);
  if (requestUrl.origin !== endpointOrigin) {
    throw new Error('client request changed while its approved scope was being captured');
  }

  const snapshot = {};
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'input' || key === 'init') continue;
    snapshot[key] = snapshotPayloadValue(value);
  }
  snapshot.input = requestSnapshot;
  // Request now owns the method, headers, body, credentials, redirect mode,
  // and other Fetch options. Do not let an adapter reapply mutable init data.
  snapshot.init = Object.freeze({ method: requestSnapshot.method });
  return { snapshot: Object.freeze(snapshot), body, headers: requestSnapshot.headers };
}

/** Pure preflight/snapshot, not an approval or a transport capability. */
export async function prepareClientOperationRequest(operation, payload, signal) {
  return (await prepareRequest(operation, payload, signal)).snapshot;
}
async function prepareRequest(operation, payload, signal, referenced = null) {
  if (signal !== undefined && !(signal instanceof AbortSignal)) throw new TypeError('invalid operation signal');
  if (signal?.aborted) throw new Error('client operation cancelled');
  if (!validEndpoint(operation?.endpoint, operation?.scope === 'lan') || Object.hasOwn(operation.endpoint, 'browser-action') || Object.hasOwn(operation.endpoint, 'transport')) throw new TypeError('HTTP endpoint declaration required');
  const pinned = freezeClone(operation), origin = pinned.endpoint.origin;
  if (origin === globalThis.location?.origin) throw new Error('app-origin API refused');
  const request = endpointRequest(payload, origin);
  if (!request || request.hasCredentials || !endpointRequestMatches(pinned.endpoint, payload, origin)) throw new Error('request scope is not declared');
  const captured = await snapshotOperationPayload(payload, pinned, origin, request, signal, referenced);
  if (signal?.aborted) throw new Error('client operation cancelled');
  if (!endpointRequestMatches(pinned.endpoint, captured.snapshot, origin)) throw new Error('request scope changed while snapshotting');
  return captured;
}

/** Match an app request against one declared endpoint. Pass `{ scope: 'lan' }` for a LAN operation. */
export function clientEndpointAllowsRequest(endpoint, input, method = 'GET', options = {}) {
  if (!record(endpoint) || !validEndpoint(endpoint, record(options) && options.scope === 'lan') || Object.hasOwn(endpoint, 'browser-action') || Object.hasOwn(endpoint, 'transport')) return false;
  const payload = { input, init: { method } };
  const request = endpointRequest(payload, endpoint.origin);
  return request !== null
    && request.origin === endpoint.origin
    && !request.hasCredentials
    && endpointRequestMatches(endpoint, payload, endpoint.origin);
}

function operationSelector(operation) {
  return JSON.stringify([operation.capability, operation.service, operation.operation]);
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (record(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function freezeClone(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(freezeClone));
  if (record(value)) {
    return Object.freeze(Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, freezeClone(child)])
    ));
  }
  return value;
}

function serviceAdapter(serviceAdapters, service, operation) {
  if (!record(serviceAdapters) || !Object.hasOwn(serviceAdapters, service)) return undefined;
  const operations = serviceAdapters[service];
  if (!record(operations) || !Object.hasOwn(operations, operation)) return undefined;
  return operations[operation];
}

/**
 * Validate a JSON-compatible kotoba.app.client-runtime.v1 descriptor.
 * appOrigins defaults to the current page/Worker origin; static builders can
 * pass every configured app origin. Release/signature and bundle-byte checks
 * remain the verifier adapter's responsibility, matching kotoba.protocol.install.
 */
export function clientRuntimeProblems(runtime, requestedCapabilities = [], appOrigins = globalThis.location?.origin) {
  const problems = [];
  const applicationOrigins = new Set((Array.isArray(appOrigins) ? appOrigins : [appOrigins])
    .filter((origin) => typeof origin === 'string' && origin.length > 0));
  if (!record(runtime)) return [{ field: 'client-runtime', error: 'invalid-shape' }];
  const requiredKeys = ['entry', 'local-state', 'operations', 'profile', 'schema', 'target'];
  if (Object.keys(runtime).some((key) => !RUNTIME_KEYS.includes(key))
      || requiredKeys.some((key) => !Object.hasOwn(runtime, key))) {
    problems.push({ field: 'client-runtime', error: 'invalid-keys' });
  }
  if (runtime.schema !== 'kotoba.app.client-runtime.v1') {
    problems.push({ field: 'schema', error: 'invalid-schema' });
  }
  // JUN-1575: 'desktop-tauri' is a desktop app whose trusted host is a native (Tauri) process; the app UI runs
  // in its webview. Only that target may declare host-executed operations (`transport: 'ssh'`).
  if (!CLIENT_RUNTIME_TARGETS.includes(runtime.target)) problems.push({ field: 'target', error: 'invalid-target' });
  if (!['trusted-page-v1', 'restricted-wasm-v1'].includes(runtime.profile)) {
    problems.push({ field: 'profile', error: 'invalid-profile' });
  }
  if (!validEntry(runtime.entry)) problems.push({ field: 'entry', error: 'invalid-entry' });

  if (Object.hasOwn(runtime, 'workers')) {
    if (!Array.isArray(runtime.workers)) {
      problems.push({ field: 'workers', error: 'invalid-workers' });
    } else {
      const ids = new Set();
      for (const worker of runtime.workers) {
        if (!exactKeys(worker, ['entry', 'id', 'protocol'])
            || !validName(worker.id) || !validEntry(worker.entry) || !validName(worker.protocol)) {
          problems.push({ field: 'workers', error: 'invalid-worker' });
          continue;
        }
        if (ids.has(worker.id)) problems.push({ field: 'workers', error: 'duplicate-worker-id' });
        ids.add(worker.id);
      }
    }
  }

  // KOTOBA-968: host-local calls (no consent; nothing leaves the device). A trusted-page-v1 app may declare them
  // too, so its last trusted-page release can move its data into host-local storage (migration).
  if (Object.hasOwn(runtime, 'host-local')) {
    problems.push(...clientHostLocalProblems(runtime['host-local']).map((error) => ({ field: 'host-local', error })));
  }

  const state = runtime['local-state'];
  if (!exactKeys(state, ['adapter', 'schema', 'version'])
      || !['memory', 'indexeddb', 'opfs', 'localstorage'].includes(state.adapter)
      || !validName(state.schema)
      || !Number.isSafeInteger(state.version)
      || state.version < 1) {
    problems.push({ field: 'local-state', error: 'invalid-local-state' });
  }

  if (!Array.isArray(runtime.operations)) {
    problems.push({ field: 'operations', error: 'invalid-operations' });
  } else {
    const requested = new Set(Array.isArray(requestedCapabilities) ? requestedCapabilities : []);
    const seen = new Set();
    for (const operation of runtime.operations) {
      if (record(operation) && genericNetworkEndpoint(operation.endpoint)) {
        problems.push({ field: 'operations', error: 'generic-network-endpoint' });
        continue;
      }
      if (record(operation) && record(operation.endpoint) && operation.endpoint.transport === 'ssh') {
        const sshProblem = sshOperationProblem(operation, runtime.target);
        if (sshProblem) { problems.push({ field: 'operations', error: sshProblem, ...(validName(operation.service) ? { selector: operationSelector(operation) } : {}) }); continue; }
      }
      if (record(operation) && record(operation.endpoint) && operation.endpoint.transport === 'https') {
        const updateProblem = appUpdateOperationProblem(operation, runtime.target, applicationOrigins);
        if (updateProblem) { problems.push({ field: 'operations', error: updateProblem, ...(validName(operation.service) ? { selector: operationSelector(operation) } : {}) }); continue; }
      }
      if (record(operation) && record(operation.endpoint) && operation.endpoint.transport === 'native-process') {
        const agentProblem = agentOperationProblem(operation, runtime.target);
        if (agentProblem) { problems.push({ field: 'operations', error: agentProblem, ...(validName(operation.service) ? { selector: operationSelector(operation) } : {}) }); continue; }
      }
      const lan = record(operation) && operation.scope === 'lan';
      if (record(operation) && Object.hasOwn(operation, 'scope') && !lan) {
        problems.push({ field: 'operations', error: 'invalid-scope' });
        continue;
      }
      const hasValidOperationKeys = record(operation)
        && OPERATION_REQUIRED_KEYS.every((key) => Object.hasOwn(operation, key))
        && Object.keys(operation).every((key) => OPERATION_KEYS.includes(key));
      if (!hasValidOperationKeys
          || !validName(operation.capability)
          || !validName(operation.service)
          || !validName(operation.operation)
          || !Array.isArray(operation['data-categories'])
          || operation['data-categories'].length > 32
          || !operation['data-categories'].every(validName)
          || new Set(operation['data-categories']).size !== operation['data-categories'].length
          // Shape first, with internal hosts admitted; the address rule below then names its own problem.
          || !validEndpoint(operation.endpoint, true)
          || (Object.hasOwn(operation, 'artifact') && !validArtifactDeclaration(operation.artifact))
          || (Object.hasOwn(operation, 'redirect-origins')
            && (!Array.isArray(operation['redirect-origins'])
              || operation['redirect-origins'].length > 16
              || !operation['redirect-origins'].every(validRedirectOrigin)
              || new Set(operation['redirect-origins']).size !== operation['redirect-origins'].length))
          || operation.consent !== 'each-operation') {
        problems.push({ field: 'operations', error: 'invalid-operation' });
        continue;
      }
      const selector = operationSelector(operation);
      if (!lan && operationHosts(operation).some((host) => !hostAllowed(host, false))) {
        problems.push({ field: 'operations', error: 'internal-address-requires-lan-scope', selector });
        continue;
      }
      const disclosureProblems = clientDisclosureProblems(operation.disclosure);
      if (disclosureProblems.length) {
        problems.push({ field: 'operations', error: 'invalid-disclosure', selector, details: disclosureProblems });
      }
      if (lan) {
        // `scope: "lan"` is printed as "a device on your local network"; it must not cover a public host.
        const hosts = operationHosts(operation);
        if (hosts.length === 0 || hosts.some((host) => clientAddressScope(host) === 'public')) {
          problems.push({ field: 'operations', error: 'lan-scope-requires-internal-addresses', selector });
        }
      }
      if (seen.has(selector)) problems.push({ field: 'operations', error: 'duplicate-operation' });
      seen.add(selector);
      if (!requested.has(operation.capability)) {
        problems.push({ field: 'operations', error: 'capability-not-requested', selector });
      }
      if (operation.endpoint !== 'user-selected'
          && record(operation.endpoint)
          && applicationOrigins.has(operation.endpoint.origin)) {
        problems.push({ field: 'operations', error: 'service-origin-is-app-origin', selector });
      }
      for (const redirectOrigin of operation['redirect-origins'] ?? []) {
        if ([...applicationOrigins].some((origin) => redirectOriginAllows(redirectOrigin, origin))) {
          problems.push({ field: 'operations', error: 'redirect-origin-is-app-origin', selector });
        }
      }
      if ((operation['redirect-origins'] ?? []).length > 0
          && !endpointSupportsDeclaredRedirects(operation.endpoint)) {
        problems.push({ field: 'operations', error: 'redirects-require-read-only-fixed-query', selector });
      }
      if ((Object.hasOwn(operation.endpoint, 'browser-action') || operation.endpoint.transport === 'libp2p' || operation.endpoint.transport === 'nearby')
          && (Object.hasOwn(operation, 'artifact') || Object.hasOwn(operation, 'redirect-origins'))) {
        problems.push({ field: 'operations', error: 'browser-operation-has-http-options', selector });
      }
      if (BODY_KEYS.some((key) => Object.hasOwn(operation, key))) {
        const problem = bodyDeclarationProblem(operation);
        if (problem) problems.push({ field: 'operations', error: problem, selector });
        // A body by reference reads or writes this app's own host-local storage, so the app must declare it.
        if ([operation['request-body'], operation['response-body']].includes('host-local') && !record(runtime['host-local']?.storage)) {
          problems.push({ field: 'operations', error: 'host-local-body-requires-storage', selector });
        }
      }
      if (Object.hasOwn(operation, 'artifact') && !endpointSupportsDeclaredRedirects(operation.endpoint)) {
        problems.push({ field: 'operations', error: 'artifact-requires-read-only-fixed-query', selector });
      }
      // KOTOBA-974: a request authorized by a host OAuth session names a declared oauth entry, over HTTP only.
      if (Object.hasOwn(operation, 'oauth') && (typeof operation.oauth !== 'string' || typeof operation.endpoint.origin !== 'string'
          || Object.hasOwn(operation.endpoint, 'browser-action') || Object.hasOwn(operation.endpoint, 'transport')
          || !(Array.isArray(runtime['host-local']?.oauth) && runtime['host-local'].oauth.some((entry) => entry?.id === operation.oauth)))) {
        problems.push({ field: 'operations', error: 'oauth-session-not-declared', selector });
      }
      // Kept from the name-based check; the structural check above is the one that does not depend on naming.
      if (operation.capability === 'net/http-post') {
        problems.push({ field: 'operations', error: 'generic-network-capability', selector });
      }
    }
    const updateProblem = appUpdateDescriptorProblem(runtime.operations);
    if (updateProblem) problems.push({ field: 'operations', error: updateProblem });
  }
  return problems;
}

export const CLIENT_HOST_LOCAL_SCHEMA = 'kotoba.host-local.v1';
// Calls a host-local declaration may name. A host implements a subset; any other call is refused as
// not-declared. KOTOBA-974 (PR 2) adds keys.*, crypto.*, device.pick/open, device.command and oauth.*.
export const CLIENT_HOST_LOCAL_CALLS = Object.freeze([
  'storage.get', 'storage.put', 'storage.delete', 'storage.list', 'storage.clear', 'storage.batch', 'storage.usage', 'storage.watch',
  'device.save', 'device.openLink', 'device.pick', 'device.open', 'keys.generate', 'keys.open', 'keys.delete',
  'crypto.hkdf', 'crypto.aesGcmEncrypt', 'crypto.aesGcmDecrypt', 'crypto.unwrapKey', 'crypto.wrapKey', 'crypto.x25519Derive',
  'crypto.hybridEncapsulate', 'crypto.hybridDecapsulate', 'crypto.generateKey', 'crypto.xchachaEncrypt', 'crypto.xchachaDecrypt',
  'crypto.aesKwpWrap', 'crypto.aesKwpUnwrap', 'crypto.release', 'crypto.sha256', 'crypto.ed25519Sign', 'crypto.ed25519Verify', 'crypto.importKey',
  'keys.sign', 'device.command', 'oauth.authorize', 'oauth.refresh', 'oauth.release',
]);
const APP_ID = /^[a-z][a-z0-9-]{0,62}(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const STORE_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const limit = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const overCap = (value, max) => Number.isSafeInteger(value) && value > max;
/** KOTOBA-968: problems with a descriptor's `host-local` declaration. Empty when valid. It names an app id,
 * device-only storage (backup excluded, encrypted at rest, erasable: Legal L1, L3, L4), its stores, quotas
 * and calls, and never a network destination (no other key is accepted). */
export function clientHostLocalProblems(value) {
  const optional = ['storage', 'stores', 'keys', 'save', 'links', 'pick', 'open', 'device-commands', 'oauth'].filter((key) => record(value) && Object.hasOwn(value, key));
  if (!exactKeys(value, ['schema', 'app-id', 'calls', ...optional])) return ['invalid-host-local-keys'];
  const problems = [];
  if (value.schema !== CLIENT_HOST_LOCAL_SCHEMA) problems.push('invalid-host-local-schema');
  if (typeof value['app-id'] !== 'string' || value['app-id'].length > 128 || !APP_ID.test(value['app-id'])) problems.push('invalid-app-id');
  const calls = value.calls;
  if (!Array.isArray(calls) || calls.length === 0 || new Set(calls).size !== calls.length
      || !calls.every((call) => CLIENT_HOST_LOCAL_CALLS.includes(call))) problems.push('invalid-calls');
  const named = (prefix) => Array.isArray(calls) && calls.some((call) => typeof call === 'string' && call.startsWith(prefix));
  if (named('storage.') !== Object.hasOwn(value, 'storage') || Object.hasOwn(value, 'storage') !== Object.hasOwn(value, 'stores')) problems.push('storage-calls-need-storage-and-stores');
  if (Object.hasOwn(value, 'storage')) {
    const storage = value.storage;
    if (!exactKeys(storage, ['class', 'backup', 'at-rest', 'erasable', 'quota-bytes', 'max-entries', 'max-value-bytes'])) problems.push('invalid-storage');
    else if (storage.class !== 'device-only' || storage.backup !== 'excluded' || storage['at-rest'] !== 'encrypted' || storage.erasable !== true) problems.push('storage-must-be-device-only-excluded-encrypted-erasable');
    else if (overCap(storage['quota-bytes'], CLIENT_STORAGE_QUOTA_MAX) || overCap(storage['max-value-bytes'], CLIENT_PORT_BYTES_MAX)
        || overCap(storage['max-entries'], CLIENT_STORAGE_ENTRIES_MAX)) problems.push('limit-over-global-cap');
    else if (!limit(storage['quota-bytes'], 1, CLIENT_STORAGE_QUOTA_MAX) || !limit(storage['max-value-bytes'], 1, storage['quota-bytes'])
        || !limit(storage['max-entries'], 1, CLIENT_STORAGE_ENTRIES_MAX)) problems.push('invalid-storage');
  }
  if (Object.hasOwn(value, 'stores') && (!Array.isArray(value.stores) || value.stores.length === 0 || value.stores.length > 16
      || new Set(value.stores).size !== value.stores.length || !value.stores.every((store) => typeof store === 'string' && STORE_NAME.test(store)))) problems.push('invalid-stores');
  // KOTOBA-974: persistent keys are declared one by one: a device secret ('secret-32', HKDF) or a signing key
  // ('ed25519', keys.sign with key approval; continuous only when declared, with its withdrawal place).
  if (Object.hasOwn(value, 'keys')) problems.push(...keyDeclarationProblems(value.keys));
  if (named('keys.') && !Object.hasOwn(value, 'keys')) problems.push('key-calls-need-keys');
  if (Array.isArray(calls) && calls.includes('keys.sign') && !(Array.isArray(value.keys) && value.keys.some((key) => key?.type === 'ed25519'))) problems.push('keys-sign-needs-signing-key');
  for (const [call, key, check] of [['device.pick', 'pick', pickDeclarationProblems], ['device.open', 'open', openDeclarationProblems],
    ['device.command', 'device-commands', deviceCommandDeclarationProblems], ['oauth.', 'oauth', oauthDeclarationProblems]]) {
    const uses = call.endsWith('.') ? named(call) : Array.isArray(calls) && calls.includes(call);
    if (uses !== Object.hasOwn(value, key)) problems.push(`${call.replace(/\.$/, '')}-needs-${key}`);
    if (Object.hasOwn(value, key)) problems.push(...check(value[key]));
  }
  if (named('device.save') !== Object.hasOwn(value, 'save')) problems.push('device-save-needs-save');
  if (Object.hasOwn(value, 'save')) {
    const save = value.save;
    const opaque = record(save) && Object.hasOwn(save, 'octet-stream-extensions');
    if (!exactKeys(save, ['max-bytes', 'mime-types', ...(opaque ? ['octet-stream-extensions'] : [])])) problems.push('invalid-save');
    else if (save['mime-types'].includes?.('application/octet-stream') !== opaque) problems.push('octet-stream-needs-extensions');
    else if (opaque && (!Array.isArray(save['octet-stream-extensions']) || save['octet-stream-extensions'].length === 0 || save['octet-stream-extensions'].length > 16
        || new Set(save['octet-stream-extensions']).size !== save['octet-stream-extensions'].length
        || !save['octet-stream-extensions'].every((ext) => typeof ext === 'string' && /^[a-z0-9]{1,8}$/.test(ext) && !UNSAFE_EXTENSIONS.has(ext)))) problems.push('save-extension-not-allowed');
    else if (overCap(save['max-bytes'], CLIENT_PORT_BYTES_MAX)) problems.push('limit-over-global-cap');
    else if (!limit(save['max-bytes'], 1, CLIENT_PORT_BYTES_MAX) || !Array.isArray(save['mime-types']) || save['mime-types'].length === 0
        || new Set(save['mime-types']).size !== save['mime-types'].length) problems.push('invalid-save');
    else if (!save['mime-types'].every((type) => typeof type === 'string' && Object.hasOwn(CLIENT_SAVE_TYPES, type))) problems.push('save-type-not-allowed');
  }
  if (named('device.openLink') !== Object.hasOwn(value, 'links')) problems.push('device-open-link-needs-links');
  if (Object.hasOwn(value, 'links')) {
    // Opening a link is egress (the URL can carry data): only to declared, public https targets whose every
    // parameter is constrained (Legal 2026-11-22), each time after the trusted host prompt names the destination.
    const links = value.links;
    if (!exactKeys(links, ['targets', 'max-url-length'])) problems.push('invalid-links');
    else if (overCap(links['max-url-length'], CLIENT_LINK_URL_MAX)) problems.push('limit-over-global-cap');
    else if (!limit(links['max-url-length'], 16, CLIENT_LINK_URL_MAX) || !Array.isArray(links.targets) || links.targets.length === 0 || links.targets.length > 64
        || new Set(links.targets.map(canonical)).size !== links.targets.length || !links.targets.every(validLinkTarget)) problems.push('invalid-links');
    else if (!links.targets.every((target) => hostAllowed(originHost(target.origin), false))) problems.push('internal-address-requires-lan-scope');
  }
  return problems;
}
// Declared bodies of an HTTP operation (KOTOBA-968). request-body / response-body are 'bytes' (Uint8Array) or
// 'text' (UTF-8), each with its max-*-bytes (at most CLIENT_PORT_BYTES_MAX). content-type, when declared, is the
// only request content type accepted. timeout-ms bounds reading each body (default and maximum 120 s).
function bodyDeclarationProblem(operation) {
  const endpoint = operation.endpoint;
  const http = record(endpoint) && typeof endpoint.origin === 'string' && !Object.hasOwn(endpoint, 'browser-action') && !Object.hasOwn(endpoint, 'transport');
  if (!http || Object.hasOwn(operation, 'artifact')) return 'body-declaration-requires-http-endpoint';
  for (const [kind, max] of [['request-body', 'max-request-bytes'], ['response-body', 'max-response-bytes']]) {
    if (Object.hasOwn(operation, kind) !== Object.hasOwn(operation, max)) return 'invalid-body-declaration';
    if (!Object.hasOwn(operation, kind)) continue;
    if (!['bytes', 'text', 'host-local'].includes(operation[kind])) return 'invalid-body-declaration';
    const cap = operation[kind] === 'host-local' ? CLIENT_REFERENCE_BODY_MAX : CLIENT_PORT_BYTES_MAX;
    if (overCap(operation[max], cap)) return 'bytes-limit-over-global-cap';
    if (!limit(operation[max], kind === 'request-body' ? 0 : 1, cap)) return 'invalid-body-declaration';
  }
  if (Object.hasOwn(operation, 'content-type') && (!Object.hasOwn(operation, 'request-body') || typeof operation['content-type'] !== 'string'
      || !/^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/.test(operation['content-type']))) return 'invalid-content-type';
  if (Object.hasOwn(operation, 'timeout-ms') && !limit(operation['timeout-ms'], 1, BODY_DEADLINE_MAX_MS)) return 'invalid-timeout';
  return null;
}
const bodyLimits = (operation) => (Object.hasOwn(operation, 'request-body') || Object.hasOwn(operation, 'response-body') ? Object.freeze({
  request: operation['request-body'] ?? null, 'max-request-bytes': operation['max-request-bytes'] ?? null,
  response: operation['response-body'] ?? null, 'max-response-bytes': operation['max-response-bytes'] ?? null,
  'content-type': operation['content-type'] ?? null, 'timeout-ms': operation['timeout-ms'] ?? BODY_DEADLINE_MAX_MS,
}) : null);

// Every host an operation reaches: service and redirect origins, peer and relay addresses, the listener.
function operationHosts(operation) {
  const endpoint = operation?.endpoint;
  const hosts = [];
  if (record(endpoint) && typeof endpoint.origin === 'string') hosts.push(originHost(endpoint.origin));
  for (const origin of Array.isArray(operation?.['redirect-origins']) ? operation['redirect-origins'] : []) hosts.push(originHost(origin));
  const ip = (address) => (typeof address === 'string' ? address.match(/^\/ip4\/([^/]+)\//)?.[1] : null);
  if (record(endpoint) && Array.isArray(endpoint.addresses)) hosts.push(...endpoint.addresses.map(ip));
  if (record(endpoint?.scope) && Object.hasOwn(endpoint.scope, 'listen-address')) hosts.push(ip(endpoint.scope['listen-address']));
  return hosts.filter((host) => typeof host === 'string');
}

function validInferenceRequestId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

function inferenceHistoryProblems(history) {
  if (!Array.isArray(history) || history.length > 8) return ['invalid-history'];
  let size = 0;
  for (const message of history) {
    if (!exactKeys(message, ['content', 'role'])
        || !['assistant', 'user'].includes(message.role)
        || typeof message.content !== 'string'
        || message.content.length > 12000) return ['invalid-history-message'];
    size += message.content.length;
    if (size > 12000) return ['history-too-large'];
  }
  return [];
}

/** Validate a host-to-Worker kotoba.inference.v1 request before dispatch. */
export function clientInferenceRequestProblems(message) {
  if (!record(message)) return [{ field: 'message', error: 'invalid-shape' }];
  const problems = [];
  const type = message.type;
  if (message.protocol !== CLIENT_INFERENCE_PROTOCOL) {
    problems.push({ field: 'protocol', error: 'invalid-protocol' });
  }
  if (!Object.hasOwn(INFERENCE_REQUEST_KEYS, type)) {
    problems.push({ field: 'type', error: 'unsupported-type' });
    return problems;
  }
  const typeKeys = INFERENCE_REQUEST_KEYS[type];
  const allowedKeys = ['protocol', 'requestId', 'type', ...typeKeys];
  if (Object.keys(message).some((key) => !allowedKeys.includes(key))) {
    problems.push({ field: 'message', error: 'unknown-fields' });
  }
  if (!validInferenceRequestId(message.requestId)) {
    problems.push({ field: 'requestId', error: 'invalid-request-id' });
  }
  if (type === 'load') {
    if (!validName(message.modelId)) problems.push({ field: 'modelId', error: 'invalid-model-id' });
    if (Object.hasOwn(message, 'history')) {
      problems.push(...inferenceHistoryProblems(message.history).map((error) => ({ field: 'history', error })));
    }
    if (Object.hasOwn(message, 'approvedOperations')
        && (!Array.isArray(message.approvedOperations)
          || message.approvedOperations.length > 64
          || !message.approvedOperations.every(record))) {
      problems.push({ field: 'approvedOperations', error: 'invalid-approved-operations' });
    }
  }
  if (type === 'generate'
      && (typeof message.prompt !== 'string' || message.prompt.length === 0 || message.prompt.length > 8000)) {
    problems.push({ field: 'prompt', error: 'invalid-prompt' });
  }
  return problems;
}

/** Validate a Worker-to-host kotoba.inference.v1 event before UI handling. */
export function clientInferenceEventProblems(message) {
  if (!record(message)) return [{ field: 'message', error: 'invalid-shape' }];
  const problems = [];
  const type = message.type;
  const eventKeys = {
    status: ['message'],
    ready: [],
    delta: ['text'],
    done: [],
    error: ['message'],
  };
  if (message.protocol !== CLIENT_INFERENCE_PROTOCOL) {
    problems.push({ field: 'protocol', error: 'invalid-protocol' });
  }
  if (!Object.hasOwn(eventKeys, type)) {
    problems.push({ field: 'type', error: 'unsupported-type' });
    return problems;
  }
  const eventFields = eventKeys[type];
  const allowedKeys = ['protocol', 'requestId', 'type', ...eventFields];
  if (Object.keys(message).some((key) => !allowedKeys.includes(key))) {
    problems.push({ field: 'message', error: 'unknown-fields' });
  }
  if (!validInferenceRequestId(message.requestId)) {
    problems.push({ field: 'requestId', error: 'invalid-request-id' });
  }
  if (type === 'delta'
      && (typeof message.text !== 'string' || message.text.length === 0 || message.text.length > 65536)) {
    problems.push({ field: 'text', error: 'invalid-delta' });
  }
  if (['status', 'error'].includes(type)
      && (typeof message.message !== 'string' || message.message.length === 0 || message.message.length > 1024)) {
    problems.push({ field: 'message', error: 'invalid-message' });
  }
  return problems;
}

/** Create an immutable, schema-checked kotoba.inference.v1 request. */
export function createClientInferenceRequest(type, requestId, fields = {}) {
  if (!record(fields)) throw new TypeError('inference request fields must be an object');
  const message = Object.freeze({ ...fields, protocol: CLIENT_INFERENCE_PROTOCOL, type, requestId });
  const problems = clientInferenceRequestProblems(message);
  if (problems.length) {
    throw new TypeError(`invalid inference request: ${problems.map(({ field, error }) => `${field}:${error}`).join(', ')}`);
  }
  return message;
}

/** Create an immutable, schema-checked kotoba.inference.v1 event. */
export function createClientInferenceEvent(type, requestId, fields = {}) {
  if (!record(fields)) throw new TypeError('inference event fields must be an object');
  const message = Object.freeze({ ...fields, protocol: CLIENT_INFERENCE_PROTOCOL, type, requestId });
  const problems = clientInferenceEventProblems(message);
  if (problems.length) {
    throw new TypeError(`invalid inference event: ${problems.map(({ field, error }) => `${field}:${error}`).join(', ')}`);
  }
  return message;
}

const OFFLINE_CONTENT_POLICY = Object.freeze([
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "connect-src 'none'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "frame-src 'none'",
  "object-src 'none'",
  "worker-src 'self' blob:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
].join('; '));

/**
 * Add a per-document policy before launching a local-only app session.
 * Static app headers remain authoritative and the extra policy can only
 * restrict their allowed sources; it cannot grant a new network destination.
 */
export function applyOfflineClientPolicy(documentObject = globalThis.document) {
  if (!documentObject?.head || typeof documentObject.createElement !== 'function') {
    throw new Error('offline client policy requires a document head');
  }
  const existing = documentObject.querySelector?.('meta[data-kotoba-offline-policy="v1"]');
  if (existing) return existing;
  const policy = documentObject.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = OFFLINE_CONTENT_POLICY;
  policy.setAttribute('data-kotoba-offline-policy', 'v1');
  documentObject.head.append(policy);
  return policy;
}

/**
 * Render a static-host connect-src directive from declared operation and
 * redirect origins. Additional sources must already be declared by an
 * operation; this helper cannot widen the app's network boundary.
 */
export function clientRuntimeConnectSrc(runtime, requestedCapabilities = [], additionalSources = [], appOrigins = globalThis.location?.origin) {
  // Validate and read one frozen copy, so a getter cannot answer differently.
  const pinned = freezeClone(runtime);
  const problems = clientRuntimeProblems(pinned, requestedCapabilities, appOrigins);
  if (problems.length) {
    throw new Error(`invalid client runtime descriptor: ${problems.map(({field, error}) => `${field}:${error}`).join(', ')}`);
  }
  const origins = new Set();
  for (const operation of pinned.operations) {
    // A browser-action operation causes no fetch from the page.
    if (Object.hasOwn(operation.endpoint, 'browser-action') || operation.endpoint.transport === 'libp2p' || operation.endpoint.transport === 'nearby'
        || operation.endpoint.transport === 'ssh' || operation.endpoint.transport === 'https' || operation.endpoint.transport === 'native-process') continue;
    origins.add(operation.endpoint.origin);
    for (const redirectOrigin of operation['redirect-origins'] ?? []) origins.add(redirectOrigin);
  }
  for (const source of additionalSources) {
    if (!validRedirectOrigin(source) || !origins.has(source)) {
      throw new Error('additional connect-src entries must be declared by a client operation');
    }
  }
  return `connect-src ${origins.size ? [...origins].sort().join(' ') : "'none'"}`;
}

/**
 * Apply the same exact intersection as kotoba.protocol.install:
 * signed operation declaration intersected with local host eligibility and
 * host-supported
 * [capability, service, operation] selectors.
 */
export function effectiveClientOperations(runtime, {
  requestedCapabilities = [],
  approvedOperations = [],
  hostSupportedOperations = [],
} = {}) {
  if (clientRuntimeProblems(runtime, requestedCapabilities).length) return [];
  const approved = new Set(approvedOperations.filter(record).map(canonical));
  const supported = new Set(hostSupportedOperations
    .filter((selector) => Array.isArray(selector) && selector.length === 3
      && selector.every((part) => typeof part === 'string'))
    .map((selector) => JSON.stringify(selector)));
  return runtime.operations.filter((operation) => (
    approved.has(canonical(operation))
    && supported.has(operationSelector(operation))
  ));
}

const consentHosts = new WeakMap();
const verifiedArtifacts = new WeakSet();
const canonicalBrokers = new WeakSet();

function plainData(value, depth = 0, ancestors = new Set()) {
  if (depth > 16) return false;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || ancestors.has(value)) return false;
  if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Object.values(descriptors).some((descriptor) => descriptor.get || descriptor.set)) return false;
  const next = new Set(ancestors); next.add(value);
  return Object.values(value).every((child) => plainData(child, depth + 1, next));
}

/** Trusted shell only. Guests must be isolated from this document and handle.
 * A callback, synthetic DOM event, cached boolean or browser permission cannot
 * grant consent. One direct trusted click resolves one displayed invocation.
 * Allow counts only after the dialog has been showing for ALLOW_ARM_MS and only
 * for a press (pointerdown, or Enter/Space keydown) that starts after that: a
 * click aimed at whatever was under the pointer when the dialog opened, or a
 * double click, does not approve (KOTOBA-159 finding 3).
 * No approval token or approval store is exposed to application code.
 */
const ALLOW_ARM_MS = 600;

// DRAFT WORDING（下書きの文言）: KOTOBA-159 findings 1 and 9. Strings from Legal's draft
// reports/kotoba-159-consent-wording.md (2026-11-22). Legal finalizes them before any public release;
// a lawyer still has to confirm the EU points (GDPR 49(1)(a) for continuous transfers, an Art. 27
// representative). Every user-facing string of the consent dialog lives here and only here, so the
// final wording replaces this one object. Do not add dialog text elsewhere.
// Rule from the draft: a line whose inserted value is missing is left out entirely, never shown blank.
// A paragraph is a string, or an array of strings and links ({ link, href }); links render as <a>.
const consentLink = (link, href) => Object.freeze({ link, href });
const CONSENT_TEXT_JA = Object.freeze({
  ariaLabel: '外部への送信の確認',
  appFallback: 'この app',
  titleRestricted: (app) => `${app} が、次の情報を送ろうとしています`,
  titleTrusted: (app) => `${app} が、次の情報を送ります`,
  recipient: (name, country) => `送り先: ${name}（${country}）`,
  japan: '日本',
  // AWAI-3883: a pending country is shown as unconfirmed, never as a code.
  countryPending: '未確認',
  data: (list) => `送る情報: ${list}`,
  listSeparator: '、',
  purpose: (text) => `目的: ${text}`,
  frequency: (text) => `送る回数: ${text}`,
  once: '1 回だけ',
  continuous: '許可を取り消すまで続けて',
  specialCare: (kinds) => `この中には、${kinds} が含まれます。`,
  restrictedNotice: (withdrawal) => `許可しない場合、この情報は送られません。許可は、あとで ${withdrawal} から取り消せます。`,
  // Legal 2026-11-22 (draft): a one-time operation says the permission is not kept, instead of where to withdraw it.
  restrictedNoticeOnce: '許可しない場合、この情報は送られません。この許可は今回の 1 回だけです。保存しません。',
  onceOnly: 'この許可は今回の 1 回だけです。保存しません。',
  foreign: (country, url) => [`送り先は日本の外（${country}）にあります。${country} の個人情報の保護に関する制度と、送り先が講じている保護の措置は、`, consentLink('こちら', url), ' で確かめられます。日本と同じ水準の保護が受けられないことがあります。'],
  // trusted-page-v1 (Itonami, AWAI-3819): the same facts, without any claim that refusing prevents sending.
  trustedWithdrawal: (withdrawal) => `許可は、あとで ${withdrawal} から取り消せます。`,
  trustedForeign: (country, url) => [`送り先は日本の外（${country}）にあります。制度と送り先の措置は `, consentLink('こちら', url), '。'],
  trustedProvider: (name, url) => [`この app は ${name} が提供する app です。通信は ${name} の`, consentLink('プライバシーポリシー', url), ' に従います。'],
  trustedNotice: 'この画面は送信の確認で、送信の制限を保証するものではありません。',
  lan: '送り先は、この端末と同じローカルネットワーク（LAN）の中の機器か、この端末そのものです。',
  details: '詳細を見る',
  deny: '許可しない',
  allow: '許可する',
  close: '閉じる',
  continue: '続ける',
  // Inside 詳細 (technical details; not part of Legal's first-screen wording).
  fullText: '全文',
  shortText: '短く表示',
  length: (n) => `${n} 文字`,
  truncated: (n) => `…（全 ${n} 文字。「全文」で表示）`,
  payload: '送る内容',
  payloadType: '内容の種類',
  payloadSize: (n) => `大きさ: ${n} バイト`,
  payloadDigest: 'SHA-256',
  payloadFields: 'フィールド名',
  payloadHeaders: 'ヘッダー名',
  payloadNone: '（送る内容はありません）',
  payloadBinary: '（文字ではない内容のため表示しません）',
  payloadCut: (n) => `（表示は先頭 ${n} 文字まで）`,
  none: '（なし）',
  // KOTOBA-968: byte limits, save and link prompts. Confirmed by Legal on 2026-11-22, with the save and link notices reworded.
  sendLimit: (size) => `送る大きさの上限: ${size}`,
  receiveLimit: (size) => `受け取る大きさの上限: ${size}`,
  byteSize: (n, unit) => (unit ? `${unit}（${n} バイト）` : `${n} バイト`),
  saveAriaLabel: 'ファイルの保存の確認',
  saveTitle: (app) => `${app} が、ファイルをこの端末に保存しようとしています`,
  saveName: (name) => `ファイル名: ${name}`,
  saveType: (type) => `種類: ${type}`,
  saveSize: (size) => `大きさ: ${size}`,
  saveNotice: '保存先はこの端末です。この操作で、app が外部に何かを送ることはありません。',
  saveDeny: '保存しない',
  saveAllow: '保存する',
  linkAriaLabel: '外部のサイトを開く確認',
  linkTitle: (app) => `${app} が、外部のサイトを開こうとしています`,
  linkOrigin: (origin) => `開く先: ${origin}`,
  linkNotice: 'このサイトは、この端末の外にあります。開くと、端末の IP アドレスなどと、URL に含まれる情報がそのサイトに送られます。URL の全文は「詳細を見る」で確かめられます。',
  linkDeny: '開かない',
  linkAllow: '開く',
  // App QA 2026-11-22 (3): the link details are consistent with linkNotice (not 「送る内容はありません」). Pending Legal.
  linkPayload: 'URL と、端末の IP アドレスなどが送られます。',
  storedResponse: '端末内に保存',
  // KOTOBA-974 (PR 2). All strings confirmed by Legal (reports/kotoba-974-pr2-consent-wording.md, 2026-11-22). The link payload line is not covered and awaits Legal.
  localAriaLabel: '端末の中の AI に渡す確認',
  localTitle: (app) => `${app} が、端末の中の AI を使おうとしています`,
  localFixed: 'この端末の中の AI（Murakumo）に渡します。端末の外には送りません。',
  localPurpose: (text) => `目的: ${text}`,
  localSpecialCare: '病歴などの健康の情報を含みます',
  localStop: 'この機能は、設定 › 端末内の AI でいつでも止められます。',
  localDeny: '渡さない',
  localAllow: '渡す',
  pickAriaLabel: 'ファイルを読み込む確認',
  pickTitle: (app) => `${app} が、この端末のファイルを 1 つ読み込もうとしています`,
  pickTypes: (list) => `読み込める種類: ${list}`,
  pickLimit: (size) => `大きさの上限: ${size}`,
  pickNotice: '次の画面で選んだファイルだけが、この app に渡ります。この操作で、app が外部に何かを送ることはありません。',
  pickDeny: '選ばない',
  pickAllow: 'ファイルを選ぶ',
  openAriaLabel: 'ファイルを別の app で開く確認',
  openTitle: (app) => `${app} が、ファイルをこの端末の別の app で開こうとしています`,
  openNotice: 'この種類のファイルを開く、この端末の既定の app に渡します。この操作で、この app が外部に何かを送ることはありません。開いたあとの扱いは、開いた app の決まりに従います。',
  openDeny: '開かない',
  openAllow: '開く',
  signAriaLabel: '署名の確認',
  signTitle: (app) => `${app} が、この端末の鍵で署名しようとしています`,
  signOperation: (text) => `操作: ${text}`,
  signRecipient: (text) => `相手: ${text}`,
  signAmount: (text) => `金額: ${text}`,
  signDigest: (hex) => `署名する内容の SHA-256: ${hex}`,
  signNotice: '署名すると、この内容をあなたが認めたことの証明になります。内容を確かめてから署名してください。',
  signContinuous: (withdrawal) => `許可すると、同じ操作と相手には、今後は確認せずに署名します。${withdrawal} からいつでも止められます。`,
  signDeny: '署名しない',
  signAllow: '署名する',
  // JUN-1575: desktop host operations over SSH (Syachi design §5). Draft, like the rest of this object.
  sshAriaLabel: 'SSH の操作の確認',
  sshTitle: (app) => `${app} が、SSH で次の操作をしようとしています`,
  sshHost: (label, address) => `接続先: ${label}（${address}）`,
  sshScope: (text) => `接続先の範囲: ${text}`,
  sshScopes: Object.freeze({ loopback: 'この端末', private: 'ローカルネットワーク', cgnat: 'ローカルネットワーク（共有アドレス）', 'link-local': 'ローカルネットワーク（リンクローカル）',
    'lan-name': 'ローカルネットワークの名前', public: 'インターネット上のアドレス', unknown: '名前で指定（範囲は確かめていません）' }),
  sshKey: (type, fingerprint, source) => `ホスト鍵: ${type} ${fingerprint}（${source}）`,
  sshKeyNone: 'ホスト鍵: まだ登録されていません',
  sshPinSources: Object.freeze({ 'fetched-compared': '取得して、別の経路で確かめた指紋と一致', 'fetched-unverified': '取得しましたが、指紋は別の経路で確かめていません',
    'copied-known-hosts': '~/.ssh/known_hosts から写したもの。この端末のほかのプログラムも書き換えられます' }),
  sshOperation: Object.freeze({
    'host-key-fetch': (address) => `操作: ${address} のホスト鍵を取得します。ログインはしません。`,
    session: (user) => `操作: ${user} として対話シェルを開きます。`,
    exec: (line) => `操作: 次のコマンドを実行します: ${line}`,
    'forward-local': (local, target) => `操作: この端末の 127.0.0.1:${local} を、接続先の localhost:${target} につなぎます。`,
    // JUN-1597
    'sftp-list': (path, max) => `操作: 接続先の ${path} にあるファイルの名前と大きさの一覧を取得します（最大 ${max} 件）。`,
    'sftp-upload': (count, size, dir) => `操作: この端末のファイル ${count} 個（合計 ${size}）を、接続先の ${dir} に送ります。`,
    'sftp-download': (count, size, dir, worktree) => `操作: 接続先の ${dir} からファイル ${count} 個（合計 ${size}まで）を、ワークツリー「${worktree}」に受け取ります。`,
    'agent-launch': (line) => `操作: 接続先でエージェントを起動します: ${line}`,
  }),
  sftpUploadNotice: '接続先に同じ名前のファイルがあると、上書きします。送ったファイルは接続先に残り、接続先の管理者やほかのプログラムが読めることがあります。',
  sftpDownloadNotice: '受け取るファイルの中身は確かめていません。合計が上の大きさを超えたら止めて、途中まで受け取ったファイルを消します。ワークツリーにある同じ名前のファイルは上書きしません。',
  agentEgress: (recipient) => `このエージェントは、プロンプト、読んだコード、コマンドの出力を ${recipient} に送ります。このアプリは、接続先のエージェントが送る内容を制限できません。`,
  agentProgram: (program) => `起動するのは、接続先の PATH とシェルの設定で決まる ${program} です。このアプリはそのプログラムを確かめていません。`,
  agentNotSession: 'この許可は、このエージェントを 1 回起動するためだけのものです。対話シェルの許可では、エージェントは起動しません。',
  // The channel is fixed wording; the host's label is shown quoted after it, because it can carry text a caller
  // chose (a worktree name, for example).
  sshRequester: (channel, label) => `依頼元: ${channel}（「${label}」）`,
  sshChannels: Object.freeze({ ui: 'このアプリの画面', 'cli-agent': 'このアプリが起動したエージェント',
    'cli-pane': 'このアプリのペインで動くプログラム（あなたかエージェントかは区別できません）', 'cli-unattributed': '識別できないプログラム' }),
  sshLifetime: (text) => `期間: ${text}`,
  sshLifetimes: Object.freeze({ once: 'この 1 回だけ', connection: 'この接続を閉じるか、接続が切れるまで' }),
  sshExecNotice: '接続先の PATH とシェルの設定で決まるプログラムが動きます。このアプリはそのプログラムを確かめていません。',
  sshForwardNotice: (local) => `つないでいる間は、この端末のほかのプログラムや、ブラウザで開いている Web ページも 127.0.0.1:${local} に接続できることがあります。`,
  sshNotCovered: '接続先で動くプログラムがほかのサービスに送る情報は、この許可に含まれません。',
  sshLocalAuth: 'この依頼は、アプリの画面ではなく、コマンドラインかエージェントから来ました。許可すると、次に Touch ID かパスワードで確かめます。',
  sshDeny: '許可しない場合、接続しません。',
  sshOnce: 'この許可は今回の 1 回だけです。保存しません。',
  sshConnection: 'この許可はこの接続の間だけです。接続し直すときは、もう一度たずねます。保存しません。',
  // JUN-1602: the desktop host updating itself (check, then download and install). Draft, like the rest of this object.
  updateAriaLabel: 'アプリのアップデートの確認',
  updateTitle: Object.freeze({
    'app-update-check': (app) => `${app} が、新しい版があるかを確かめようとしています`,
    'app-update-install': (app) => `${app} が、新しい版をダウンロードしてインストールしようとしています`,
  }),
  updateOperation: Object.freeze({
    'app-update-check': '操作: 新しい版があるかを確かめます。ダウンロードもインストールもしません。',
    'app-update-install': (version) => `操作: 版 ${version} をダウンロードし、署名を確かめてからインストールして、アプリを起動し直します。`,
  }),
  updateApp: (id, platform) => `アプリ: ${id}（${platform}）`,
  updateVersions: (current, target) => `版: ${current} から ${target} へ`,
  updateCurrent: (current) => `いまの版: ${current}`,
  updateManifest: (url) => `確かめる先: ${url}`,
  updateArtifact: (url) => `ダウンロード元: ${url}`,
  updateRedirects: (list) => `転送されることがある先: ${list}`,
  updateKey: (keyId) => `署名の鍵: minisign ${keyId}（このアプリに固定された鍵）`,
  updateSize: (size) => `ダウンロードの大きさの上限: ${size}`,
  updateCheckNotice: '確かめるだけです。新しい版が見つかっても、ダウンロードとインストールの前にもう一度たずねます。',
  updateInstallNotice: '署名が固定された鍵と合わない場合、版が上がらない場合、パッケージが違う場合は、インストールしません。',
  updateRelaunchNotice: 'インストールすると、このアプリは終了して、新しい版で起動し直します。保存していない作業は失われることがあります。',
  updateReplacesNotice: '新しい版は、このアプリが求める許可や、接続する先と操作を変えることがあります。この確認画面と、署名を確かめる鍵も新しい版のものに替わります。',
  updateDeny: '許可しない場合、接続しません。',
  // AWAI-4815: the enable card of the standing update-check consent.
  updateStandingNotice: '許可すると、この内容の確認を覚えておき、これからは起動の少しあとと、1日に1回、自動で確かめます。新しい版が見つかったら知らせます。ダウンロードとインストールは、そのたびにあなたが確かめてからです。',
  updateStandingChange: '送り先、確かめる先、送る内容、署名の鍵のどれかが変わったら、自動では確かめず、もう一度たずねます。',
  updateStandingKept: 'この許可は保存され、設定の「アップデートを自動で確かめる」をオフにすると、すぐに取り消されます。',
  // JUN-1592: a local agent CLI the desktop host starts on this device (new conversation, continued conversation,
  // agent in a terminal pane). Draft, like the rest of this object.
  agentAriaLabel: 'エージェントの起動の確認',
  agentTitle: (app) => `${app} が、この端末でエージェントを動かそうとしています`,
  agentOperation: Object.freeze({
    'agent-conversation-new': (line) => `操作: 新しい会話を始めて、下の指示を送ります: ${line}`,
    'agent-conversation-continue': (line, conversation) => `操作: 保存した会話「${conversation}」を続けて、下の指示を送ります: ${line}`,
    'agent-terminal': (line) => `操作: ターミナルのペインでエージェントを起動します: ${line}`,
  }),
  agentCwd: Object.freeze({
    worktree: (label) => `作業フォルダ: ワークツリー「${label}」`,
    folder: (label) => `作業フォルダ: フォルダ「${label}」`,
  }),
  agentPrompt: (n, preview) => `送る指示（${n} 文字）: 「${preview}」`,
  // JUN-1608: an agent that reads its prompt from a file the host writes. Shown only for `prompt-input: 'file'`.
  agentPromptFile: (bytes) => `指示の渡し方: 一時ファイル（${bytes} バイト）。:prompt-file はそのファイルの場所に置き換わり、終わったら消します。`,
  // JUN-1627: shown only for `prompt-input: 'stdin-json-line'` and for a host-minted new conversation id.
  agentPromptStdinLine: '指示の渡し方: 標準入力に、宣言された形の JSON 1 行で渡します（:prompt が指示に置き換わります）。',
  agentNewConversationId: (id) => `新しい会話の ID: ${id}（この端末が作った ID です。続きを送るときにも使います）`,
  agentLocalEgress: (recipient) => `このエージェントは、指示（プロンプト）、作業フォルダで読んだファイルやコード、コマンドの出力を ${recipient} に送ります。このアプリは、エージェントが送る内容を制限できません。`,
  agentHistory: '続ける会話のこれまでのやりとりも、もう一度送られることがあります。',
  agentLocalProgram: (program) => `起動するのは、この端末で見つかった ${program} です。このアプリはそのプログラムを確かめていません。`,
  agentTools: 'エージェントがほかのサービスに送る情報（ツールの利用など）は、この許可に含まれません。',
  agentTurn: 'この許可は、この指示 1 回分だけです。返事のあとに続けるときは、もう一度たずねます。',
  agentTerminalNotice: 'この許可は、このエージェントを 1 回起動するためだけのものです。ペインに入力した内容は、あなたの操作として送られます。',
  agentDeny: '許可しない場合、エージェントを起動せず、何も送りません。',
  agentLifetimes: Object.freeze({ once: 'この 1 回だけ', process: 'このペインを閉じるか、エージェントが終わるまで' }),
  agentProcess: 'この許可はこのペインの間だけです。もう一度起動するときは、もう一度たずねます。保存しません。',
});
const CONSENT_TEXT_EN = Object.freeze({
  ariaLabel: 'Confirm sending',
  appFallback: 'This app',
  titleRestricted: (app) => `${app} wants to send the following information`,
  titleTrusted: (app) => `${app} will send the following information`,
  recipient: (name, country) => `Recipient: ${name} (${country})`,
  japan: 'Japan',
  // AWAI-3883: a pending country is shown as unconfirmed, never as a code.
  countryPending: 'Unconfirmed',
  data: (list) => `Information: ${list}`,
  listSeparator: ', ',
  purpose: (text) => `Purpose: ${text}`,
  frequency: (text) => `Frequency: ${text}`,
  once: 'Once',
  continuous: 'Continuously, until you withdraw permission',
  specialCare: (kinds) => `This includes ${kinds}.`,
  restrictedNotice: (withdrawal) => `If you do not allow it, this information will not be sent. You can withdraw your permission at any time in ${withdrawal}. Withdrawing does not affect sending that already took place.`,
  restrictedNoticeOnce: 'If you do not allow it, this information will not be sent. This permission is for this one time only and is not saved.',
  onceOnly: 'This permission is for this one time only and is not saved.',
  foreign: (country, url) => [`The recipient is located in ${country}, outside Japan. Data protection law there may not give the same level of protection. Information about ${country}'s data protection rules and the safeguards the recipient uses is available `, consentLink('here', url), '.'],
  trustedWithdrawal: (withdrawal) => `You can withdraw your permission at any time in ${withdrawal}. Withdrawing does not affect sending that already took place.`,
  trustedForeign: (country, url) => [`The recipient is located outside Japan (${country}). Its data protection rules and the recipient's safeguards are described `, consentLink('here', url), '.'],
  trustedProvider: (name, url) => [`This app is provided by ${name}. Its network use is governed by ${name}'s `, consentLink('Privacy Policy', url), '.'],
  trustedNotice: 'This screen is a notice. It does not guarantee that sending is restricted.',
  lan: 'The recipient is a device on the same local network (LAN) as this device, or this device itself.',
  details: 'View details',
  deny: "Don't allow",
  allow: 'Allow',
  close: 'Close',
  continue: 'Continue',
  fullText: 'Full text',
  shortText: 'Show less',
  length: (n) => `${n} characters`,
  truncated: (n) => `… (${n} characters; "Full text" shows all)`,
  payload: 'Content',
  payloadType: 'Content type',
  payloadSize: (n) => `Size: ${n} bytes`,
  payloadDigest: 'SHA-256',
  payloadFields: 'Field names',
  payloadHeaders: 'Header names',
  payloadNone: '(nothing is sent)',
  payloadBinary: '(not text; not shown)',
  payloadCut: (n) => `(first ${n} characters shown)`,
  none: '(none)',
  sendLimit: (size) => `Sends at most: ${size}`,
  receiveLimit: (size) => `Receives at most: ${size}`,
  byteSize: (n, unit) => (unit ? `${unit} (${n} bytes)` : `${n} bytes`),
  saveAriaLabel: 'Confirm saving a file',
  saveTitle: (app) => `${app} wants to save a file on this device`,
  saveName: (name) => `File name: ${name}`,
  saveType: (type) => `Type: ${type}`,
  saveSize: (size) => `Size: ${size}`,
  saveNotice: 'The file is saved on this device. This action does not send anything outside it from the app.',
  saveDeny: "Don't save",
  saveAllow: 'Save',
  linkAriaLabel: 'Confirm opening an external site',
  linkTitle: (app) => `${app} wants to open an external site`,
  linkOrigin: (origin) => `Opens: ${origin}`,
  linkNotice: "This site is outside this device. Opening it sends your device's IP address and similar details, and the information in the URL, to that site. 'View details' shows the whole URL.",
  linkDeny: "Don't open",
  linkAllow: 'Open',
  linkPayload: "The URL and your device's IP address and similar details are sent.",
  storedResponse: 'saved on this device',
  localAriaLabel: 'Confirm passing data to the on-device AI',
  localTitle: (app) => `${app} wants to use the AI on this device`,
  localFixed: 'This is passed to the AI inside this device (Murakumo). It is not sent outside the device.',
  localPurpose: (text) => `Purpose: ${text}`,
  localSpecialCare: 'This includes health information such as medical history.',
  localStop: 'You can turn this off at any time in Settings › On-device AI.',
  localDeny: "Don't pass",
  localAllow: 'Pass',
  pickAriaLabel: 'Confirm reading a file',
  pickTitle: (app) => `${app} wants to read one file from this device`,
  pickTypes: (list) => `Types: ${list}`,
  pickLimit: (size) => `Size limit: ${size}`,
  pickNotice: 'Only the file you choose next is given to this app. This action does not send anything outside the device.',
  pickDeny: "Don't choose",
  pickAllow: 'Choose a file',
  openAriaLabel: 'Confirm opening a file in another app',
  openTitle: (app) => `${app} wants to open a file in another app on this device`,
  openNotice: "The file is given to this device's default app for its type. This action does not send anything outside the device. After that, the app that opens it handles it under its own rules.",
  openDeny: "Don't open",
  openAllow: 'Open',
  signAriaLabel: 'Confirm signing',
  signTitle: (app) => `${app} wants to sign with a key on this device`,
  signOperation: (text) => `Operation: ${text}`,
  signRecipient: (text) => `Recipient: ${text}`,
  signAmount: (text) => `Amount: ${text}`,
  signDigest: (hex) => `SHA-256 of what is signed: ${hex}`,
  signNotice: 'A signature proves that you approved this content. Check it before you sign.',
  signContinuous: (withdrawal) => `If you allow this, the same operation for the same recipient is signed from now on without asking. You can stop it at any time in ${withdrawal}.`,
  signDeny: "Don't sign",
  signAllow: 'Sign',
  sshAriaLabel: 'Confirm an SSH operation',
  sshTitle: (app) => `${app} wants to do the following over SSH`,
  sshHost: (label, address) => `Host: ${label} (${address})`,
  sshScope: (text) => `Host scope: ${text}`,
  sshScopes: Object.freeze({ loopback: 'this device', private: 'local network', cgnat: 'local network (shared address space)', 'link-local': 'local network (link-local)',
    'lan-name': 'a local network name', public: 'an internet address', unknown: 'a name (its scope is not checked)' }),
  sshKey: (type, fingerprint, source) => `Host key: ${type} ${fingerprint} (${source})`,
  sshKeyNone: 'Host key: none pinned yet',
  sshPinSources: Object.freeze({ 'fetched-compared': 'fetched, and it matched a fingerprint checked another way', 'fetched-unverified': 'fetched; its fingerprint was not checked another way',
    'copied-known-hosts': 'copied from ~/.ssh/known_hosts, which other programs on this device can change' }),
  sshOperation: Object.freeze({
    'host-key-fetch': (address) => `Operation: fetch the host key of ${address}. This does not log in.`,
    session: (user) => `Operation: open an interactive shell as ${user}.`,
    exec: (line) => `Operation: run this command: ${line}`,
    'forward-local': (local, target) => `Operation: connect 127.0.0.1:${local} on this device to localhost:${target} on the host.`,
    'sftp-list': (path, max) => `Operation: list the names and sizes of the files in ${path} on the host (at most ${max} entries).`,
    'sftp-upload': (count, size, dir) => `Operation: send ${count} files from this device (${size} in total) to ${dir} on the host.`,
    'sftp-download': (count, size, dir, worktree) => `Operation: receive ${count} files (at most ${size} in total) from ${dir} on the host into the worktree "${worktree}".`,
    'agent-launch': (line) => `Operation: start an agent on the host: ${line}`,
  }),
  sftpUploadNotice: 'A file with the same name on the host is overwritten. The files stay on the host, where its administrators and other programs may be able to read them.',
  sftpDownloadNotice: 'The contents of the files are not checked. If the total goes over the size above, the transfer stops and the partly received file is removed. Files with the same name in the worktree are not overwritten.',
  agentEgress: (recipient) => `This agent sends prompts, the code it reads and command output to ${recipient}. This app cannot limit what the agent on the host sends.`,
  agentProgram: (program) => `What starts is the ${program} that the host's PATH and shell settings find. This app has not checked that program.`,
  agentNotSession: 'This permission only starts this agent once. Permission for an interactive shell never starts an agent.',
  sshRequester: (channel, label) => `Requested by: ${channel} ("${label}")`,
  sshChannels: Object.freeze({ ui: 'this app window', 'cli-agent': 'an agent this app started',
    'cli-pane': 'a program in a pane of this app (it cannot tell whether that is you or an agent)', 'cli-unattributed': 'a program it cannot identify' }),
  sshLifetime: (text) => `Lasts: ${text}`,
  sshLifetimes: Object.freeze({ once: 'this one time', connection: 'until you close this connection or it drops' }),
  sshExecNotice: "The program that runs depends on the host's PATH and shell settings. This app has not checked that program.",
  sshForwardNotice: (local) => `While it is open, other programs on this device, and web pages open in a browser, may also be able to connect to 127.0.0.1:${local}.`,
  sshNotCovered: 'What programs on the host send to other services is not covered by this permission.',
  sshLocalAuth: 'This request came from the command line or an agent, not from the app window. If you allow it, Touch ID or your password is checked next.',
  sshDeny: 'If you do not allow it, nothing connects.',
  sshOnce: 'This permission is for this one time only and is not saved.',
  sshConnection: 'This permission lasts for this connection only. Reconnecting asks again. It is not saved.',
  updateAriaLabel: 'Confirm an app update',
  updateTitle: Object.freeze({
    'app-update-check': (app) => `${app} wants to check whether a new version is available`,
    'app-update-install': (app) => `${app} wants to download and install a new version`,
  }),
  updateOperation: Object.freeze({
    'app-update-check': 'Operation: check whether a new version is available. Nothing is downloaded or installed.',
    'app-update-install': (version) => `Operation: download version ${version}, check its signature, install it and restart the app.`,
  }),
  updateApp: (id, platform) => `App: ${id} (${platform})`,
  updateVersions: (current, target) => `Version: ${current} to ${target}`,
  updateCurrent: (current) => `Current version: ${current}`,
  updateManifest: (url) => `Checks: ${url}`,
  updateArtifact: (url) => `Downloads from: ${url}`,
  updateRedirects: (list) => `May be redirected to: ${list}`,
  updateKey: (keyId) => `Signing key: minisign ${keyId} (pinned in this app)`,
  updateSize: (size) => `Download size limit: ${size}`,
  updateCheckNotice: 'This only checks. If a new version is found, you are asked again before anything is downloaded or installed.',
  updateInstallNotice: 'Nothing is installed if the signature does not match the pinned key, the version is not higher, or the package is different.',
  updateRelaunchNotice: 'Installing quits this app and starts the new version. Unsaved work may be lost.',
  updateReplacesNotice: 'The new version may change the permissions this app asks for and the services and operations it connects to. This confirmation screen and the key that checks signatures are replaced by the new version\'s as well.',
  updateDeny: 'If you do not allow it, nothing connects. ',
  updateStandingNotice: 'If you allow it, this check is remembered and runs by itself shortly after launch and once a day. You are told when a new version is found. Every download and install still waits until you confirm it.',
  updateStandingChange: 'If the recipient, the address checked, the data sent or the signing key changes, nothing is checked automatically and you are asked again.',
  updateStandingKept: 'This permission is saved. Turning off "Check for updates automatically" in Settings revokes it at once.',
  agentAriaLabel: 'Confirm running an agent',
  agentTitle: (app) => `${app} wants to run an agent on this device`,
  agentOperation: Object.freeze({
    'agent-conversation-new': (line) => `Operation: start a new conversation and send the instruction below: ${line}`,
    'agent-conversation-continue': (line, conversation) => `Operation: continue the saved conversation "${conversation}" and send the instruction below: ${line}`,
    'agent-terminal': (line) => `Operation: start an agent in a terminal pane: ${line}`,
  }),
  agentCwd: Object.freeze({
    worktree: (label) => `Working folder: the worktree "${label}"`,
    folder: (label) => `Working folder: the folder "${label}"`,
  }),
  agentPrompt: (n, preview) => `Instruction (${n} characters): "${preview}"`,
  agentPromptFile: (bytes) => `Instruction passed as: a temporary file (${bytes} bytes). Its path replaces :prompt-file, and it is deleted after the run.`,
  agentPromptStdinLine: 'Instruction passed as: one JSON line of the declared form on standard input (:prompt is replaced by the instruction).',
  agentNewConversationId: (id) => `New conversation id: ${id} (made on this device; later turns use it too)`,
  agentLocalEgress: (recipient) => `This agent sends the instruction (prompt), the files and code it reads in the working folder and command output to ${recipient}. This app cannot limit what the agent sends.`,
  agentHistory: 'The earlier messages of the conversation being continued may be sent again too.',
  agentLocalProgram: (program) => `What starts is the ${program} found on this device. This app has not checked that program.`,
  agentTools: 'What the agent sends to other services (through its tools, for example) is not covered by this permission.',
  agentTurn: 'This permission covers this one instruction only. Continuing after the reply asks again.',
  agentTerminalNotice: 'This permission only starts this agent once. What you type into the pane is sent as your own action.',
  agentDeny: 'If you do not allow it, the agent does not start and nothing is sent.',
  agentLifetimes: Object.freeze({ once: 'this one time', process: 'until you close this pane or the agent exits' }),
  agentProcess: 'This permission lasts for this pane only. Starting it again asks again. It is not saved.',
});
export const CLIENT_CONSENT_TEXT = Object.freeze({
  status: 'draft', source: 'Legal draft reports/kotoba-159-consent-wording.md, 2026-11-22',
  ja: CONSENT_TEXT_JA, en: CONSENT_TEXT_EN,
});

// R5 / D4: a value longer than this is cut, with its length and the 全文 toggle shown.
const CONSENT_VALUE_MAX = 160;
// The full payload text shown behind 詳細 > 全文 is capped so a large body cannot freeze the host tab.
const CONSENT_PAYLOAD_TEXT_MAX = 65536;
const present = (value) => typeof value === 'string' && value.length > 0;

// A byte count for people: 12 MiB (12582912 bytes). Units are binary and exact to one decimal.
function byteText(n, T) {
  const unit = n >= 1048576 ? `${Number((n / 1048576).toFixed(1))} MiB` : n >= 1024 ? `${Number((n / 1024).toFixed(1))} KiB` : null;
  return T.byteSize(n, unit);
}
/** The first screen (finding 9, Legal draft): [title, list lines, paragraphs]. Missing values drop their line. */
function consentFirstScreen(details, T) {
  if (details.kind === DESKTOP_SSH_KIND) return desktopFirstScreen(details.plan, details.app, T);
  if (details.kind === 'save') {
    const app = present(details.app?.name) ? details.app.name : T.appFallback;
    return [T.saveTitle(app), [T.saveName(details.save.name), T.saveType(details.save.type), T.saveSize(byteText(details.save.bytes, T))], [T.saveNotice]];
  }
  if (details.kind === 'link') {
    const app = present(details.app?.name) ? details.app.name : T.appFallback;
    return [T.linkTitle(app), [T.linkOrigin(details.link.origin)], [T.linkNotice]];
  }
  const appName = present(details.app?.name) ? details.app.name : T.appFallback;
  // KOTOBA-974: Legal's short device-local confirmation (not the egress dialog), one time each.
  if (details.kind === 'device-local') {
    return [T.localTitle(appName), [T.localPurpose(details.deviceLocal.purpose), T.frequency(T.once)],
      [T.localFixed, ...(details.deviceLocal.specialCare ? [T.localSpecialCare] : []), T.onceOnly, T.localStop]];
  }
  if (details.kind === 'pick') return [T.pickTitle(appName), [T.pickTypes(details.pick.types.join(T.listSeparator)), T.pickLimit(byteText(details.pick.limit, T))], [T.pickNotice]];
  if (details.kind === 'open') return [T.openTitle(appName), [T.saveName(details.open.name), T.saveType(details.open.type), T.saveSize(byteText(details.open.bytes, T))], [T.openNotice]];
  if (details.kind === 'sign') {
    const d = details.sign;
    return [T.signTitle(appName), [T.signOperation(d.operation), T.signRecipient(d.recipient), ...(present(d.amount) ? [T.signAmount(d.amount)] : []), T.signDigest(d.sha256)],
      [T.signNotice, d.continuous ? T.signContinuous(d.withdrawal) : T.onceOnly]];
  }
  const d = details.disclosure;
  const trusted = details.profile !== 'restricted-wasm-v1';
  const app = present(details.app?.name) ? details.app.name : T.appFallback;
  // AWAI-3883: pending = unconfirmed country (null code); show 未確認/Unconfirmed, no code, no foreign line.
  const pending = d.countryStatus === 'pending';
  const foreign = !pending && d.country !== 'JP';
  const country = pending ? T.countryPending : foreign ? d['country-name'] : T.japan;
  // Both profiles show the same declared facts (Itonami, AWAI-3819); only the notice differs.
  const lines = [
    T.recipient(d.recipient, country),
    T.data(d.data.join(T.listSeparator)),
    T.purpose(d.purpose),
    ...(present(d.frequency) ? [T.frequency(d.frequency === 'continuous' ? T.continuous : T.once)] : []),
    // KOTOBA-968: declared body limits are shown on the first screen.
    ...(Number.isSafeInteger(details.bytes?.['max-request-bytes']) ? [T.sendLimit(byteText(details.bytes['max-request-bytes'], T))] : []),
    ...(Number.isSafeInteger(details.bytes?.['max-response-bytes']) ? [T.receiveLimit(byteText(details.bytes['max-response-bytes'], T))] : []),
  ];
  const foreignLine = foreign && present(d['country-name']) && present(d['foreign-info-url']);
  const once = d.frequency === 'one-time';
  const paragraphs = [
    ...(d['special-care'] ? [T.specialCare(d['special-care-kinds'].join(T.listSeparator))] : []),
    // The app's optional note: plain text, shown as written (textContent, never parsed).
    ...(present(d.note) ? [d.note] : []),
    ...(details.scope === 'lan' ? [T.lan] : []),
    ...(trusted
      ? [
        ...(once ? [T.onceOnly] : present(d.withdrawal) ? [T.trustedWithdrawal(d.withdrawal)] : []),
        ...(foreignLine ? [T.trustedForeign(country, d['foreign-info-url'])] : []),
        ...(present(details.app?.provider) && present(details.app?.['privacy-policy']) ? [T.trustedProvider(details.app.provider, details.app['privacy-policy'])] : []),
        T.trustedNotice]
      : [once ? T.restrictedNoticeOnce : T.restrictedNotice(d.withdrawal), ...(foreignLine ? [T.foreign(country, d['foreign-info-url'])] : [])]),
  ];
  return [trusted ? T.titleTrusted(app) : T.titleRestricted(app), lines, paragraphs];
}
// Plain text of a paragraph, for hosts without DOM nodes (and tests): a link shows its URL.
const paragraphText = (paragraph) => (typeof paragraph === 'string' ? paragraph
  : paragraph.map((part) => (typeof part === 'string' ? part : `${part.link}（${part.href}）`)).join(''));

// Technical scope behind 詳細. Fixed declared fields come before the guest-chosen Action (R5, D4).
function consentScopeEntries(details, T) {
  if (details.kind === DESKTOP_SSH_KIND) return desktopScopeEntries(details.plan);
  if (details.kind === 'link') {
    return [['Call', 'device.openLink (system browser, no opener)'], ['Destination origin', details.link.origin], ['URL', details.link.url, true]];
  }
  if (details.kind === 'device-local') {
    return [['Call', 'device.command (on this device; no network; not logged)'], ['Command', details.deviceLocal.command], ['Action', details.deviceLocal.action]];
  }
  if (details.kind === 'pick') return [['Call', 'device.pick (OS file chooser; no network)'], ['Types', details.pick.types.join(', ')], ['Size limit', `${details.pick.limit} bytes`]];
  if (details.kind === 'open') {
    return [['Call', 'device.open (default app on this device; no network)'], ['File name', details.open.name, true], ['Content type', details.open.type],
      ['Size', `${details.open.bytes} bytes`], ['Declared open limit', `${details.open.limit} bytes`]];
  }
  if (details.kind === 'sign') {
    const d = details.sign;
    return [['Call', 'keys.sign (host-held key; signs the statement shown here)'], ['Key', d.key], ['Operation', d.operation, true], ['Recipient', d.recipient, true],
      ...(present(d.amount) ? [['Amount', d.amount, true]] : []), ['Payload SHA-256', d.sha256], ['Payload size', `${d.bytes} bytes`],
      ['Signed statement', 'kotoba.key-approval.v1: app, key, operation, recipient, amount, payload-sha256'], ['Approval', d.continuous ? 'continuous for this operation and recipient, until stopped' : 'this time only']];
  }
  if (details.kind === 'save') {
    return [['Call', 'device.save (host prompt; no network)'], ['File name', details.save.name, true], ['Content type', details.save.type],
      ['Size', `${details.save.bytes} bytes`], ['Declared save limit', `${details.save.limit} bytes`]];
  }
  const peer = details.peerEndpoint; const nearby = details.nearbyEndpoint;
  const action = nearby?.action ?? peer?.action ?? details.browserAction ?? `${details.endpointMethod} ${details.endpointPath}${details.endpointSearch}`;
  return [
    ['Service', details.service], ['Operation', details.operation], ['Capability', details.capability],
    ['Endpoint', details.endpointOrigin],
    ...(details.userSelectedApp ? [['Receiver', 'the app you pick next receives the data and handles it under its own rules']] : []),
    ['Data categories', details.dataCategories.join(', ') || '(none)'],
    ['Delivery redirects', details.redirectOrigins.join(', ') || '(none)'],
    ['Network scope', details.scope === 'lan' ? 'lan (local network or this device)' : 'public'],
    ...(details.oauth ? [['OAuth', `${details.oauth.step}: ${details.oauth.issuer}, scope ${details.oauth.scope} (PKCE S256, state, DPoP ES256; the tokens and the DPoP key stay in the host)`, true],
      ['Client', details.oauth.clientId, true], ['Redirect', details.oauth.redirectUri, true]] : []),
    ...(details.oauthSession ? [['Authorization', `OAuth session ${details.oauthSession} (DPoP; the host adds the token and proof after you allow)`]] : []),
    ...(Number.isSafeInteger(details.bytes?.['max-request-bytes']) ? [['Request body', `${details.bytes.request === 'host-local' ? 'read from this app\'s storage on this device' : details.bytes.request}, at most ${details.bytes['max-request-bytes']} bytes${details.bytes['content-type'] ? `, ${details.bytes['content-type']}` : ''}`]] : []),
    ...(details.storedBody ? [['Body from storage', `${details.storedBody.store}: ${details.storedBody.keys.length} value(s), ${details.storedBody.bytes} bytes, ${details.storedBody.upload === 'stream' ? 'streamed' : 'buffered by the host'}`, true]] : []),
    ...(details.storeResponse ? [['Response written to', `this app's storage on this device: ${details.storeResponse.store}/${details.storeResponse.key}`, true]] : []),
    ...(Number.isSafeInteger(details.bytes?.['max-response-bytes']) ? [['Response body', `${details.bytes.response === 'host-local' ? T.storedResponse : details.bytes.response}, at most ${details.bytes['max-response-bytes']} bytes (a larger response is cut off and refused)`]] : []),
    ...(details.bytes ? [['Body deadline', `${details.bytes['timeout-ms']} ms`]] : []),
    ...(peer?.scope ? [['Transfer scope', canonical(peer.scope), true]] : []),
    ...(details.artifact ? [
      ['Artifact revision', details.artifact.revision],
      ['Artifact SHA-256', `${details.artifact.sha256} (a mismatch is discarded)`],
      ['Artifact byte budget', `${details.artifact['max-bytes']} bytes`],
      ['Artifact delivery', details.artifact.delivery === 'host-stream' ? 'streamed to this app on the device' : 'held in page memory'],
    ] : []),
    ...(nearby ? [
      ['Nearby device', `${nearby.action} over ${details.nearbyBearer}`],
      ['Peer', details.nearbyPeer ?? '(none: not a specific device)'],
      ['Request budget', `${nearby['max-request-bytes']} bytes`],
      ['Response budget', `${nearby['max-response-bytes']} bytes`],
      ['Deadline', `${nearby['timeout-ms']} ms`],
    ] : []),
    ...(peer ? [
      ['PeerID', peer['peer-id']], ['Addresses', peer.addresses.join(', '), true], ['Protocol', peer.protocol],
      ['Request budget', `${peer['max-request-bytes']} bytes`], ['Response budget', `${peer['max-response-bytes']} bytes`],
      ['Deadline', `${peer['timeout-ms']} ms`],
    ] : []),
    ['Action', action, true],
    ...(details.endpointSearch ? [['Query length', `${details.endpointSearch.length - 1} characters`]] : []),
  ];
}

/** Render label/value entries; values over CONSENT_VALUE_MAX are cut unless `full`. Returns [text, cut]. */
function renderEntries(entries, full, T) {
  let cut = false;
  const text = entries.map(([label, value, measured]) => {
    const raw = String(value);
    const long = raw.length > CONSENT_VALUE_MAX;
    if (long && !full) cut = true;
    const shown = long && !full ? `${raw.slice(0, CONSENT_VALUE_MAX)}${T.truncated(raw.length)}` : raw;
    return `${label}: ${shown}${measured && !long ? ` (${T.length(raw.length)})` : ''}`;
  }).join('\n');
  return [text, cut];
}

function renderPayload(payload, full, T) {
  if (!payload) return [T.payloadNone, false];
  const lines = [
    `${T.payloadType}: ${payload.contentType || T.none}`,
    T.payloadSize(payload.bytes),
    ...(payload.sha256 ? [`${T.payloadDigest}: ${payload.sha256}`] : []),
    `${T.payloadFields}: ${payload.fields.length ? payload.fields.join(', ') : T.none}`,
    ...(payload.headers ? [`${T.payloadHeaders}: ${payload.headers.length ? payload.headers.join(', ') : T.none}`] : []),
  ];
  let cut = false;
  if (payload.bytes === 0) lines.push(T.payloadNone);
  else if (payload.text === null) lines.push(T.payloadBinary);
  else {
    const limit = full ? CONSENT_PAYLOAD_TEXT_MAX : CONSENT_VALUE_MAX;
    if (payload.text.length > limit && !full) cut = true;
    lines.push(`${T.payload}:`, payload.text.length > limit
      ? `${payload.text.slice(0, limit)}${full ? T.payloadCut(limit) : T.truncated(payload.text.length)}` : payload.text);
  }
  return [lines.join('\n'), cut];
}

/** `locale` picks the draft wording: 'ja' (default) or 'en'. */
export function createClientConsentHost({ document: doc = globalThis.document, locale = 'ja' } = {}) {
  if (doc !== globalThis.document || !doc?.body || typeof doc.createElement !== 'function') {
    throw new TypeError('consent requires the trusted host document');
  }
  if (!['ja', 'en'].includes(locale)) throw new TypeError('consent locale must be ja or en');
  const T = CLIENT_CONSENT_TEXT[locale];
  const dialog = doc.createElement('dialog');
  dialog.className = 'kotoba-client-consent';
  dialog.setAttribute('aria-label', T.ariaLabel);
  dialog.setAttribute('data-wording', CLIENT_CONSENT_TEXT.status);
  dialog.setAttribute('lang', locale);
  // The heading takes focus when the dialog opens, so neither choice is selected by default.
  const title = doc.createElement('h2'); title.tabIndex = -1;
  // Created first so tests and hosts that look for the scope find it; it is shown inside 詳細.
  const scope = doc.createElement('pre'); scope.className = 'kotoba-client-consent-scope';
  // Equal visual weight (Legal draft): one class for both choices, no default, no autofocus.
  const deny = doc.createElement('button'); deny.type = 'button'; deny.textContent = T.deny;
  const allow = doc.createElement('button'); allow.type = 'button'; allow.textContent = T.allow;
  deny.className = 'kotoba-client-consent-choice'; allow.className = 'kotoba-client-consent-choice';
  allow.disabled = true;
  const summary = doc.createElement('ul'); summary.className = 'kotoba-client-consent-summary';
  // A container: each notice paragraph is its own <p> (App QA A, 2026-11-22).
  const note = doc.createElement('div'); note.className = 'kotoba-client-consent-note';
  const more = doc.createElement('details'); more.className = 'kotoba-client-consent-details';
  const moreLabel = doc.createElement('summary'); moreLabel.textContent = T.details;
  const payloadView = doc.createElement('pre'); payloadView.className = 'kotoba-client-consent-payload';
  const fullToggle = doc.createElement('button'); fullToggle.type = 'button'; fullToggle.textContent = T.fullText;
  fullToggle.className = 'kotoba-client-consent-full'; fullToggle.hidden = true;
  const actions = doc.createElement('div'); actions.className = 'kotoba-client-consent-actions';
  more.append(moreLabel, fullToggle, scope, payloadView);
  actions.append(deny, allow);
  dialog.append(title, summary, note, more, actions); doc.body.append(dialog);
  // App QA B: the details stay inside the dialog even on a host page that did not load the stylesheet.
  for (const block of [scope, payloadView]) {
    if (block.style) Object.assign(block.style, { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: '100%', overflow: 'auto', boxSizing: 'border-box' });
  }
  // App QA C: Safari's default Tab order skips buttons. Every control is explicitly tabbable, and Tab /
  // Shift+Tab cycle inside the modal. Nothing is focused by default and Allow stays disabled until armed.
  for (const control of [moreLabel, fullToggle, deny, allow]) { control.tabIndex = 0; control.setAttribute('tabindex', '0'); }
  // App QA r2: the cycle is every focusable descendant in DOM order (links included), skipping
  // disabled and hidden controls and the inside of a closed <details> other than its <summary>.
  const focusable = (node) => {
    const tag = String(node.tagName ?? '').toLowerCase();
    if (node.disabled || node.hidden) return false;
    return (tag === 'a' && !!node.href) || tag === 'summary' || tag === 'button' || (typeof node.tabIndex === 'number' && node.tabIndex >= 0 && tag !== 'h2');
  };
  const focusOrder = () => {
    const order = [];
    const walk = (node) => {
      for (const child of Array.from(node.children ?? [])) {
        if (child.hidden) continue;
        if (focusable(child)) order.push(child);
        const tag = String(child.tagName ?? '').toLowerCase();
        if (tag === 'details' && !child.open) { for (const inner of Array.from(child.children ?? [])) if (String(inner.tagName ?? '').toLowerCase() === 'summary' && !order.includes(inner)) order.push(inner); continue; }
        walk(child);
      }
    };
    walk(dialog);
    // A host DOM without element children (some test doubles) falls back to the fixed controls.
    return order.length ? order : [moreLabel, ...(more.open && !fullToggle.hidden ? [fullToggle] : []), deny, ...(allow.disabled ? [] : [allow])];
  };
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || !dialog.open) return;
    const order = focusOrder();
    const at = order.indexOf(doc.activeElement);
    const next = at < 0 ? (event.shiftKey ? order.length - 1 : 0) : (at + (event.shiftKey ? order.length - 1 : 1)) % order.length;
    event.preventDefault?.();
    order[next].focus();
  });
  const paragraphsOf = (paragraphs) => {
    if (typeof note.replaceChildren !== 'function') { note.textContent = paragraphs.map(paragraphText).join('\n\n'); return; }
    note.replaceChildren(...paragraphs.map((paragraph) => {
      const para = doc.createElement('p');
      // Text goes in through textContent only; a link is an <a> to an https URL checked by the validator.
      for (const part of typeof paragraph === 'string' ? [paragraph] : paragraph) {
        if (typeof part === 'string') { const span = doc.createElement('span'); span.textContent = part; para.append(span); continue; }
        const link = doc.createElement('a');
        link.textContent = part.link; link.href = part.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.tabIndex = 0;
        para.append(link);
      }
      return para;
    }));
  };
  const listItems = (lines) => {
    if (typeof summary.replaceChildren === 'function') summary.replaceChildren(...lines.map((line) => { const li = doc.createElement('li'); li.textContent = line; return li; }));
    else summary.textContent = lines.join('\n');
    summary.lines = Object.freeze([...lines]);
  };
  let pending = null;
  let pendingAbort = null;
  // KOTOBA-968: a host effect (the save) that runs inside the trusted Allow click, before the promise settles.
  let pendingEffect = null;
  let destroyed = false;
  let shown = null; let full = false;
  function render() {
    if (!shown) return;
    const [scopeText, scopeCut] = renderEntries(consentScopeEntries(shown, T), full, T);
    // App QA 2026-11-22 (3): a link sends the URL and the IP address, and a device-local call passes its input to
    // the on-device AI, so neither says that nothing is sent.
    const [payloadText, payloadCut] = shown.kind === 'link' ? [T.linkPayload, false] : shown.kind === 'device-local' ? [T.localFixed, false] : renderPayload(shown.payload, full, T);
    scope.textContent = scopeText;
    payloadView.textContent = payloadText;
    fullToggle.hidden = !(full || scopeCut || payloadCut);
    fullToggle.textContent = full ? T.shortText : T.fullText;
  }
  fullToggle.addEventListener('click', () => { full = !full; render(); });
  // dialog.close() queues an asynchronous `close` event. Count the closes this host issues so
  // that a late event from an already-settled request is not mistaken for a close of the next one.
  let ownCloses = 0;
  // armedAt: when Allow starts to count for the showing request; pressed: a trusted press on
  // Allow began after that. Both reset on every show and every settlement.
  const clock = () => doc.defaultView.performance.now();
  let armedAt = Infinity;
  let pressed = false;
  let armTimer = null;
  function disarm() {
    armedAt = Infinity; pressed = false;
    if (armTimer !== null) { clearTimeout(armTimer); armTimer = null; }
    allow.disabled = true;
  }
  function finish(approved) {
    if (!pending) return;
    const resolve = pending; pending = null;
    const effect = pendingEffect; pendingEffect = null;
    if (pendingAbort) { pendingAbort(); pendingAbort = null; }
    if (approved && effect) {
      // The effect is host code. If it fails, the request counts as not approved; its error is not shown or echoed.
      try { effect(); } catch { approved = false; }
    }
    disarm();
    if (dialog.open) { ownCloses += 1; dialog.close(); }
    resolve(approved);
  }
  const press = (event) => { pressed = event.isTrusted === true && dialog.open && clock() >= armedAt; };
  allow.addEventListener('pointerdown', press);
  allow.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') press(event); });
  allow.addEventListener('click', (event) => {
    const fresh = pressed; pressed = false;
    if (event.isTrusted === true && event.currentTarget === allow
        && event instanceof doc.defaultView.MouseEvent && dialog.open
        && fresh && clock() >= armedAt) finish(true);
  });
  deny.addEventListener('click', () => finish(false));
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(false); });
  dialog.addEventListener('close', () => { if (ownCloses > 0) { ownCloses -= 1; return; } finish(false); });
  const handle = Object.freeze({ destroy() { destroyed = true; finish(false); dialog.remove(); } });
  consentHosts.set(handle, async (details, signal, onApproved = null) => {
    if (signal?.aborted) return false;
    if (onApproved !== null && typeof onApproved !== 'function') throw new TypeError('invalid consent effect');
    if (destroyed || pending || !dialog.isConnected) throw new Error('trusted consent UI is unavailable or busy');
    // First screen: the declared disclosure (finding 9), the LAN scope (finding 8) and the profile
    // notice (finding 1), in the draft wording. The technical scope and the payload stay behind 詳細.
    const [heading, lines, paragraphs] = consentFirstScreen(details, T);
    title.textContent = heading;
    listItems(lines);
    paragraphsOf(paragraphs);
    dialog.setAttribute('data-wording', ['device-local', 'pick', 'open', 'sign'].includes(details.kind)
      ? 'confirmed' : CLIENT_CONSENT_TEXT.status);
    const restricted = details.profile === 'restricted-wasm-v1' || details.kind === DESKTOP_SSH_KIND;
    // KOTOBA-974: each host prompt names its own action on equal buttons.
    const prompt = { save: 'save', link: 'link', 'device-local': 'local', pick: 'pick', open: 'open', sign: 'sign' }[details.kind] ?? null;
    const sshLabel = details.kind === DESKTOP_SSH_KIND ? (details.plan.transport === 'https' ? T.updateAriaLabel : details.plan.transport === 'native-process' ? T.agentAriaLabel : T.sshAriaLabel) : null;
    dialog.setAttribute('aria-label', prompt ? T[prompt + 'AriaLabel'] : sshLabel ?? T.ariaLabel);
    deny.textContent = prompt ? T[prompt + 'Deny'] : restricted ? T.deny : T.close;
    allow.textContent = prompt ? T[prompt + 'Allow'] : restricted ? T.allow : T.continue;
    shown = details; full = false; more.open = false;
    render();
    return new Promise((resolve, reject) => {
      pending = resolve; pendingEffect = onApproved;
      try {
        if (signal) {
          const onAbort = () => finish(false);
          signal.addEventListener('abort', onAbort, { once: true });
          pendingAbort = () => signal.removeEventListener('abort', onAbort);
          if (signal.aborted) { finish(false); return; }
        }
        disarm();
        dialog.showModal(); title.focus();
        armedAt = clock() + ALLOW_ARM_MS;
        armTimer = setTimeout(() => { armTimer = null; if (pending === resolve) allow.disabled = false; }, ALLOW_ARM_MS);
      }
      catch (error) { pending = null; pendingEffect = null; if (pendingAbort) { pendingAbort(); pendingAbort = null; } disarm(); reject(error); }
    });
  });
  return handle;
}

// ---- JUN-1575: desktop host consent and the `ssh` endpoint kind ----
// A desktop app (target 'desktop-tauri') has a trusted native host process. Some operations are run by that
// host, not by the page: here, SSH through system OpenSSH. The page and any caller (a CLI, an agent) can only
// ask. The host shows the canonical card on a surface neither can answer, binds the person's answer to the
// SHA-256 digest of the exact frozen plan, keeps it in memory only and uses it once. Spec and adapter duties:
// docs/client-runtime-desktop-host-consent.md. Conformance vectors: test/vectors/desktop-host-consent-v1.json.
export const CLIENT_RUNTIME_TARGETS = Object.freeze(['browser', 'desktop-tauri']);
export const CLIENT_DESKTOP_PLAN_SCHEMA = 'kotoba.desktop-consent.plan.v1';
export const CLIENT_SSH_ACTIONS = Object.freeze(['host-key-fetch', 'session', 'exec', 'forward-local', 'sftp-list', 'sftp-upload', 'sftp-download', 'agent-launch']);
export const CLIENT_SSH_EXEC_RESPONSE_MAX = 4194304;
// JUN-1597: SFTP listing and transfer (Syachi S7, S9, S10) and remote agent launch (S11).
export const CLIENT_SFTP_LIST_ENTRIES_MAX = 1000;
export const CLIENT_SFTP_NAME_BYTES_MAX = 255;
export const CLIENT_SFTP_PATH_BYTES_MAX = 1024;
export const CLIENT_SFTP_FILES_MAX = 256;
export const CLIENT_SFTP_TRANSFER_BYTES_MAX = 4294967296;
export const CLIENT_SFTP_TIMEOUT_MAX_MS = 3600000;
export const CLIENT_DESKTOP_PENDING_MS = 120000;
export const CLIENT_DESKTOP_START_MS = 10000;
const DESKTOP_SSH_KIND = 'desktop-ssh';
const SSH_USER_SELECTED = 'user-selected';
const SSH_ENDPOINT_KEYS = Object.freeze({
  'host-key-fetch': ['transport', 'host', 'action', 'timeout-ms'],
  session: ['transport', 'host', 'action'],
  exec: ['transport', 'host', 'action', 'commands', 'max-response-bytes', 'timeout-ms'],
  'forward-local': ['transport', 'host', 'action', 'target-ports'],
  'sftp-list': ['transport', 'host', 'action', 'max-entries', 'timeout-ms'],
  'sftp-upload': ['transport', 'host', 'action', 'max-files', 'max-total-bytes', 'timeout-ms'],
  'sftp-download': ['transport', 'host', 'action', 'max-files', 'max-total-bytes', 'timeout-ms'],
  'agent-launch': ['transport', 'host', 'action', 'agents'],
});
const SFTP_ACTIONS = new Set(['sftp-list', 'sftp-upload', 'sftp-download']);
const SFTP_SHA256 = /^[0-9a-f]{64}$/;
const DESKTOP_WORKTREE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SSH_COMMAND_ID = /^[a-z][a-z0-9-]{0,63}$/;
// argv[0]: a program name or an absolute path; no shell syntax.
const SSH_PROGRAM = /^(?:\/[A-Za-z0-9_][A-Za-z0-9._+-]*)+$|^[A-Za-z0-9_][A-Za-z0-9._+-]{0,127}$/;
// JUN-1575 review: a program that runs another program or code from its arguments would turn one constrained
// argument into any command. These are refused as argv[0] (by base name); this list is not exhaustive, which is
// why every argument is also bounded and the card shows the exact line.
const SSH_INDIRECT_PROGRAMS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'fish', 'csh', 'tcsh', 'busybox', 'env', 'sudo', 'doas', 'su',
  'xargs', 'ssh', 'exec', 'eval', 'command', 'nohup', 'timeout', 'nice', 'ionice', 'setsid', 'stdbuf', 'watch', 'script', 'expect', 'python', 'python3',
  'perl', 'ruby', 'node', 'deno', 'bun', 'php', 'lua', 'tclsh', 'awk', 'gawk', 'sed', 'find', 'osascript', 'open', 'source']);
// A literal argument: printable ASCII without quotes, backslash or shell expansion characters. Quoting makes the
// remote shell see it as one word anyway; this keeps the card readable and the vectors byte-stable.
const SSH_LITERAL_ARG = /^[A-Za-z0-9._,:=@%+\/-]{1,256}$/;
const SSH_HOST_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SSH_DNS_NAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const SSH_USER = /^[a-z_][a-z0-9_.-]{0,31}$/;
const SSH_KEY_TYPES = new Set(['ssh-ed25519', 'ecdsa-sha2-nistp256', 'ecdsa-sha2-nistp384', 'ecdsa-sha2-nistp521', 'rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa']);
const SSH_FINGERPRINT = /^SHA256:[A-Za-z0-9+/]{43}$/;
const SSH_PIN_SOURCES = new Set(['fetched-compared', 'fetched-unverified', 'copied-known-hosts']);
const DESKTOP_CHANNELS = new Set(['ui', 'cli-pane', 'cli-agent', 'cli-unattributed']);
const DESKTOP_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

// An argument placeholder is an enum of literal arguments (paths allowed) or a URL-style charset rule. No value
// may start with '-'.
function validSshParamRule(rule) {
  if (exactKeys(rule, ['enum'])) {
    return Array.isArray(rule.enum) && rule.enum.length > 0 && rule.enum.length <= 64 && new Set(rule.enum).size === rule.enum.length
      && rule.enum.every((value) => typeof value === 'string' && SSH_LITERAL_ARG.test(value) && !value.startsWith('-'));
  }
  return validParamRule(rule);
}
function sshCommandProblem(command) {
  const constrained = record(command) && Object.hasOwn(command, 'arg-params');
  if (!exactKeys(command, ['id', 'argv', ...(constrained ? ['arg-params'] : [])]) || !SSH_COMMAND_ID.test(command.id)
      || !Array.isArray(command.argv) || command.argv.length < 1 || command.argv.length > 64) return 'invalid-ssh-command';
  if (typeof command.argv[0] !== 'string' || !SSH_PROGRAM.test(command.argv[0]) || command.argv[0].split('/').some((part) => part === '.' || part === '..')) return 'invalid-ssh-command';
  if (SSH_INDIRECT_PROGRAMS.has(command.argv[0].split('/').pop().replace(/[0-9.]+$/, ''))) return 'indirect-ssh-program';
  const names = [];
  for (const arg of command.argv.slice(1)) {
    if (typeof arg !== 'string') return 'invalid-ssh-command';
    if (ENDPOINT_PARAMETER.test(arg)) { names.push(arg.slice(1)); continue; }
    if (!SSH_LITERAL_ARG.test(arg)) return 'invalid-ssh-command';
  }
  if (new Set(names).size !== names.length) return 'invalid-ssh-command';
  // Every placeholder is constrained (enum or charset); a free-text argument would be a generic command rail.
  if (names.length > 0 !== constrained) return 'unbounded-ssh-command';
  if (constrained && (!record(command['arg-params']) || Object.keys(command['arg-params']).length !== names.length
      || !names.every((name) => Object.hasOwn(command['arg-params'], name) && validSshParamRule(command['arg-params'][name])))) return 'unbounded-ssh-command';
  return null;
}

// JUN-1597: an agent template is a command template (same rules as exec) plus an optional working directory: a
// literal path or a constrained `:name` placeholder. The line becomes `cd -- '<dir>' && '<argv0>' …`.
function sshAgentProblem(agent) {
  if (!record(agent)) return 'invalid-ssh-agent';
  const cwd = Object.hasOwn(agent, 'cwd');
  if (!exactKeys(agent, ['id', 'argv', ...(Object.hasOwn(agent, 'arg-params') ? ['arg-params'] : []), ...(cwd ? ['cwd'] : [])])) return 'invalid-ssh-agent';
  if (cwd && (typeof agent.cwd !== 'string' || agent.cwd.startsWith('-') || agent.cwd.split('/').includes('..'))) return 'invalid-ssh-agent';
  const { cwd: dir, ...template } = agent;
  const problem = sshCommandProblem(cwd && Array.isArray(agent.argv) ? { ...template, argv: [...agent.argv, dir] } : template);
  return problem === 'invalid-ssh-command' ? 'invalid-ssh-agent' : problem;
}

/** Problems with an `ssh` endpoint. Empty when valid. The hosts are never declared: `host: 'user-selected'`
 * means a host record the person added in the desktop host's own UI, with a pinned host key. */
export function clientSshEndpointProblems(value) {
  if (!record(value) || value.transport !== 'ssh') return ['invalid-ssh-endpoint'];
  if (!CLIENT_SSH_ACTIONS.includes(value.action) || !exactKeys(value, SSH_ENDPOINT_KEYS[value.action])) return ['invalid-ssh-endpoint'];
  if (value.host !== SSH_USER_SELECTED) return ['invalid-ssh-host'];
  const problems = [];
  if (value.action === 'host-key-fetch' && !limit(value['timeout-ms'], 1, 30000)) problems.push('invalid-ssh-timeout');
  if (value.action === 'exec') {
    if (!limit(value['timeout-ms'], 1, BODY_DEADLINE_MAX_MS)) problems.push('invalid-ssh-timeout');
    if (!limit(value['max-response-bytes'], 1, CLIENT_SSH_EXEC_RESPONSE_MAX)) problems.push('invalid-ssh-response-limit');
    if (!Array.isArray(value.commands) || value.commands.length < 1 || value.commands.length > 32) problems.push('invalid-ssh-command');
    else {
      for (const command of value.commands) { const problem = sshCommandProblem(command); if (problem) { problems.push(problem); break; } }
      if (new Set(value.commands.map((command) => command?.id)).size !== value.commands.length) problems.push('duplicate-ssh-command');
    }
  }
  if (SFTP_ACTIONS.has(value.action)) {
    if (!limit(value['timeout-ms'], 1, CLIENT_SFTP_TIMEOUT_MAX_MS)) problems.push('invalid-ssh-timeout');
    if (value.action === 'sftp-list' && !limit(value['max-entries'], 1, CLIENT_SFTP_LIST_ENTRIES_MAX)) problems.push('invalid-sftp-limit');
    if (value.action !== 'sftp-list' && !(limit(value['max-files'], 1, CLIENT_SFTP_FILES_MAX) && limit(value['max-total-bytes'], 1, CLIENT_SFTP_TRANSFER_BYTES_MAX))) problems.push('invalid-sftp-limit');
  }
  if (value.action === 'agent-launch') {
    if (!Array.isArray(value.agents) || value.agents.length < 1 || value.agents.length > 8) problems.push('invalid-ssh-agent');
    else {
      for (const agent of value.agents) { const problem = sshAgentProblem(agent); if (problem) { problems.push(problem); break; } }
      if (new Set(value.agents.map((agent) => agent?.id)).size !== value.agents.length) problems.push('duplicate-ssh-agent');
    }
  }
  if (value.action === 'forward-local' && !(Array.isArray(value['target-ports']) && value['target-ports'].length >= 1 && value['target-ports'].length <= 16
      && value['target-ports'].every((port) => limit(port, 1, 65535)) && new Set(value['target-ports']).size === value['target-ports'].length)) problems.push('invalid-ssh-ports');
  return problems;
}

// Per-operation rules on top of the endpoint shape: the target, and no HTTP-only or page-scope options.
function sshOperationProblem(operation, target) {
  if (target !== 'desktop-tauri') return 'ssh-requires-desktop-target';
  if (Object.hasOwn(operation, 'scope')) return 'ssh-scope-is-per-host';
  if (['artifact', 'redirect-origins', ...BODY_KEYS].some((key) => Object.hasOwn(operation, key))) return 'ssh-operation-has-http-options';
  const problems = clientSshEndpointProblems(operation.endpoint);
  if (problems.length) return problems[0];
  // A session or forward lasts as long as its connection; it is still one approval that is never saved.
  if (record(operation.disclosure) && operation.disclosure.frequency !== 'one-time') return 'ssh-frequency-must-be-one-time';
  // JUN-1597 (S11): a remote agent sends prompts, code and output to its inference provider. The card names that
  // recipient and its country (with the foreign-transfer line outside Japan), so it may not be left unconfirmed.
  if (operation.endpoint.action === 'agent-launch' && record(operation.disclosure) && operation.disclosure.countryStatus === 'pending') return 'agent-launch-recipient-unconfirmed';
  return null;
}

// JUN-1597: remote paths and names. A remote path is what the person chose (one per approval for a listing, the
// destination or source directory for a transfer). It is sent to sftp-server inside double quotes, so quotes,
// backslashes and glob characters are refused, as are a `..` component, a leading '-' and anything plainWords refuses.
/** Problem with a remote path (`invalid-sftp-path`), or null. */
export function clientSftpRemotePathProblem(path) {
  if (typeof path !== 'string' || !plainWords(path, CLIENT_SFTP_PATH_BYTES_MAX) || utf8Length(path) > CLIENT_SFTP_PATH_BYTES_MAX
      || path.startsWith('-') || /["'\\*?[\]]/.test(path) || path.split('/').includes('..')) return 'invalid-sftp-path';
  return null;
}
/** Problem with one remote file name, or null. `use: 'listing'` checks a name an SFTP listing returned: 1-255 UTF-8
 * bytes, not `.` or `..`, no `/`, NUL, control, bidi-override or zero-width character, no lone surrogate
 * (`invalid-sftp-listing-name`; the host drops or refuses the listing, it never joins or repairs a name).
 * `use: 'transfer'` checks a name in an upload or download manifest, which also may not start with '-' or hold a
 * quote, backslash or glob character (`invalid-sftp-name`). */
export function clientSftpRemoteNameProblem(name, { use = 'transfer' } = {}) {
  if (!['listing', 'transfer'].includes(use)) throw new TypeError('use must be listing or transfer');
  const code = use === 'listing' ? 'invalid-sftp-listing-name' : 'invalid-sftp-name';
  if (typeof name !== 'string' || name.length === 0 || utf8Length(name) > CLIENT_SFTP_NAME_BYTES_MAX || name === '.' || name === '..' || name.includes('/')
      || /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/.test(name)
      || /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(name)) return code;
  if (use === 'transfer' && (name.startsWith('-') || /["'\\*?[\]]/.test(name))) return code;
  return null;
}
/** Problems with the names an `sftp-list` returned for an approved plan: more entries than the plan allows
 * (`sftp-listing-too-long`), a duplicate, or any name `clientSftpRemoteNameProblem(name, {use: 'listing'})` refuses. */
export function clientSftpListingProblems(plan, names) {
  if (!record(plan) || plan.action !== 'sftp-list' || !record(plan.limits)) throw desktopError('invalid-plan');
  if (!Array.isArray(names)) return ['invalid-sftp-listing'];
  const problems = [];
  if (names.length > plan.limits['max-entries']) problems.push('sftp-listing-too-long');
  if (names.some((name) => clientSftpRemoteNameProblem(name, { use: 'listing' }))) problems.push('invalid-sftp-listing-name');
  else if (new Set(names).size !== names.length) problems.push('duplicate-sftp-listing-name');
  return problems;
}

/** Scope of a stored host name, from its literal form only (no DNS lookup before approval):
 * loopback, private, cgnat, link-local, lan-name, public (an IP literal) or unknown (any other DNS name). */
export function clientSshHostScope(hostName) {
  if (typeof hostName !== 'string') return 'reserved';
  const scope = clientAddressScope(hostName);
  if (scope === 'public' && !ipv4Parts(hostName) && !hostName.includes(':')) return 'unknown';
  return scope;
}

/** Problems with a host record the desktop host passes with a request. Records are created only in the host's
 * own UI by the person (`added-by: 'person'` is the host's attestation); apps, agents and CLIs never create them. */
export function clientSshHostRecordProblems(value, { action = 'session' } = {}) {
  if (!exactKeys(value, ['id', 'label', 'host-name', 'port', 'user', 'host-keys', 'pin-source', 'added-by'])) return ['invalid-ssh-host-record'];
  const problems = [];
  if (!SSH_HOST_ID.test(String(value.id))) problems.push('invalid-ssh-host-id');
  if (!plainWords(value.label, 80)) problems.push('invalid-ssh-host-label');
  const name = value['host-name'];
  const literal = typeof name === 'string' && (ipv4Parts(name) || (name.includes(':') && ipv6Hextets(name)));
  // JUN-1575 review: a name whose last label does not start with a letter ('0', '127.1', '0x7f000001', '2130706433')
  // is read by the resolver as an IPv4 address, so it is not a DNS name; only the dotted-quad literal is accepted.
  const dnsName = typeof name === 'string' && SSH_DNS_NAME.test(name) && /^[a-z]/.test(name.split('.').pop());
  if (typeof name !== 'string' || !(literal || dnsName) || ['reserved', 'unspecified'].includes(clientSshHostScope(name))) problems.push('invalid-ssh-host-name');
  if (!limit(value.port, 1, 65535)) problems.push('invalid-ssh-port');
  if (typeof value.user !== 'string' || !SSH_USER.test(value.user)) problems.push('invalid-ssh-user');
  if (value['added-by'] !== 'person') problems.push('ssh-host-not-added-by-person');
  const keys = value['host-keys'];
  if (!Array.isArray(keys) || keys.length > 8 || !keys.every((key) => exactKeys(key, ['type', 'sha256']) && SSH_KEY_TYPES.has(key.type) && SSH_FINGERPRINT.test(key.sha256))
      || new Set(keys.map((key) => `${key?.type} ${key?.sha256}`)).size !== keys.length) problems.push('invalid-ssh-host-keys');
  else if (action === 'host-key-fetch') { if (keys.length !== 0 || value['pin-source'] !== 'none') problems.push('ssh-host-already-pinned'); }
  else if (keys.length === 0 || !SSH_PIN_SOURCES.has(value['pin-source'])) problems.push('ssh-host-key-unpinned');
  return problems;
}

// POSIX single-quote each word; OpenSSH sends one command string that the remote login shell parses.
const shellWord = (word) => `'${word.replaceAll("'", "'\\''")}'`;
function desktopError(code) { const error = new Error(code); error.code = code; return error; }

/** Build the frozen plan for one request against one declared, eligible operation. Throws an Error whose
 * `code` names the refusal. The host passes everything: the request id, the host record, the host-derived
 * requester and the time. The plan is the only thing the card shows and the only thing the host may run. */
export function clientDesktopOperationPlan(operation, request) {
  // JUN-1602: a host self-update operation has its own plan; everything else here is SSH.
  if (record(operation) && record(operation.endpoint) && operation.endpoint.transport === 'https' && clientAppUpdateEndpointProblems(operation.endpoint).length === 0) return appUpdatePlan(operation, request);
  // JUN-1592: a local agent CLI has its own plan.
  if (record(operation) && record(operation.endpoint) && operation.endpoint.transport === 'native-process' && clientAgentEndpointProblems(operation.endpoint).length === 0) return agentPlan(operation, request);
  if (!record(operation) || !record(operation.endpoint) || operation.endpoint.transport !== 'ssh' || clientSshEndpointProblems(operation.endpoint).length) throw desktopError('not-an-ssh-operation');
  const endpoint = operation.endpoint;
  if (!exactKeys(request, ['request-id', 'selector', 'host', 'args', 'requester', 'created-at'])) throw desktopError('invalid-request');
  if (typeof request['request-id'] !== 'string' || !DESKTOP_REQUEST_ID.test(request['request-id'])) throw desktopError('invalid-request-id');
  if (!Number.isSafeInteger(request['created-at']) || request['created-at'] < 0) throw desktopError('invalid-request');
  if (operationSelector(request.selector ?? {}) !== operationSelector(operation)) throw desktopError('selector-mismatch');
  const requester = request.requester;
  if (!exactKeys(requester, ['channel', 'label']) || !DESKTOP_CHANNELS.has(requester.channel) || !plainWords(requester.label, 160)) throw desktopError('invalid-requester');
  if (clientSshHostRecordProblems(request.host, { action: endpoint.action }).length) throw desktopError(clientSshHostRecordProblems(request.host, { action: endpoint.action })[0]);
  const host = request.host; const args = request.args;
  let command = null; let forward = null; let limits = null;
  // JUN-1597: these keys appear only in plans of the new actions, so plans of the earlier actions keep their bytes.
  let transfer; let agent;
  // Resolve a template's `:name` placeholders against the request's params (exec and agent-launch).
  const resolve = (template, names, params) => {
    if (!record(params) || Object.keys(params).length !== names.length || !names.every((name) => Object.hasOwn(params, name))) throw desktopError('invalid-args');
    return (arg) => {
      if (!ENDPOINT_PARAMETER.test(arg)) return arg;
      const value = params[arg.slice(1)];
      if (typeof value !== 'string' || value.startsWith('-') || !pathParamAllows(template['arg-params'][arg.slice(1)], value)) throw desktopError('invalid-args');
      return value;
    };
  };
  if (endpoint.action === 'agent-launch') {
    if (!record(args) || !Object.keys(args).every((key) => ['agent', 'params'].includes(key)) || typeof args.agent !== 'string') throw desktopError('invalid-args');
    const declared = endpoint.agents.find((candidate) => candidate.id === args.agent);
    if (!declared) throw desktopError('undeclared-agent');
    const words = [...declared.argv.slice(1), ...(Object.hasOwn(declared, 'cwd') ? [declared.cwd] : [])];
    const value = resolve(declared, words.filter((arg) => ENDPOINT_PARAMETER.test(arg)).map((arg) => arg.slice(1)), args.params ?? {});
    const argv = [declared.argv[0], ...declared.argv.slice(1).map(value)];
    const cwd = Object.hasOwn(declared, 'cwd') ? value(declared.cwd) : null;
    agent = { id: declared.id, argv, cwd, line: `${cwd === null ? '' : `cd -- ${shellWord(cwd)} && `}${argv.map(shellWord).join(' ')}` };
  } else if (endpoint.action === 'sftp-list') {
    if (!exactKeys(args, ['path']) || clientSftpRemotePathProblem(args.path)) throw desktopError('invalid-sftp-path');
    transfer = { direction: 'list', 'remote-path': args.path };
    limits = { 'max-entries': endpoint['max-entries'], 'timeout-ms': endpoint['timeout-ms'] };
  } else if (endpoint.action === 'sftp-upload') {
    if (!exactKeys(args, ['remote-directory', 'files']) || !Array.isArray(args.files)) throw desktopError('invalid-args');
    if (clientSftpRemotePathProblem(args['remote-directory'])) throw desktopError('invalid-sftp-path');
    if (args.files.length < 1 || args.files.length > endpoint['max-files']) throw desktopError('sftp-too-many-files');
    const files = args.files.map((file) => {
      if (!exactKeys(file, ['name', 'size', 'sha256']) || !Number.isSafeInteger(file.size) || file.size < 0
          || typeof file.sha256 !== 'string' || !SFTP_SHA256.test(file.sha256)) throw desktopError('invalid-sftp-manifest');
      if (clientSftpRemoteNameProblem(file.name)) throw desktopError('invalid-sftp-name');
      return { name: file.name, size: file.size, sha256: file.sha256 };
    });
    if (new Set(files.map((file) => file.name)).size !== files.length) throw desktopError('duplicate-sftp-name');
    const total = files.reduce((sum, file) => sum + file.size, 0);
    if (total > endpoint['max-total-bytes']) throw desktopError('sftp-over-size-limit');
    transfer = { direction: 'upload', 'remote-directory': args['remote-directory'], files, 'file-count': files.length, 'total-bytes': total };
    limits = { 'max-total-bytes': endpoint['max-total-bytes'], 'timeout-ms': endpoint['timeout-ms'] };
  } else if (endpoint.action === 'sftp-download') {
    if (!exactKeys(args, ['remote-directory', 'names', 'expected-total-bytes', 'listing-request-id', 'destination']) || !Array.isArray(args.names)) throw desktopError('invalid-args');
    if (clientSftpRemotePathProblem(args['remote-directory'])) throw desktopError('invalid-sftp-path');
    if (args.names.length < 1 || args.names.length > endpoint['max-files']) throw desktopError('sftp-too-many-files');
    if (args.names.some((name) => clientSftpRemoteNameProblem(name))) throw desktopError('invalid-sftp-name');
    if (new Set(args.names).size !== args.names.length) throw desktopError('duplicate-sftp-name');
    if (!limit(args['expected-total-bytes'], 1, endpoint['max-total-bytes'])) throw desktopError('sftp-over-size-limit');
    if (typeof args['listing-request-id'] !== 'string' || !DESKTOP_REQUEST_ID.test(args['listing-request-id'])) throw desktopError('invalid-args');
    const dest = args.destination;
    // A worktree the host stores, by id and the host's label; never a raw local path.
    if (!exactKeys(dest, ['worktree', 'label']) || typeof dest.worktree !== 'string' || !DESKTOP_WORKTREE_ID.test(dest.worktree) || !plainWords(dest.label, 80)) throw desktopError('invalid-sftp-destination');
    transfer = { direction: 'download', 'remote-directory': args['remote-directory'], names: [...args.names], 'file-count': args.names.length,
      'expected-total-bytes': args['expected-total-bytes'], 'listing-request-id': args['listing-request-id'], destination: { worktree: dest.worktree, label: dest.label } };
    limits = { 'max-total-bytes': endpoint['max-total-bytes'], 'timeout-ms': endpoint['timeout-ms'] };
  } else if (endpoint.action === 'exec') {
    if (!record(args) || !Object.keys(args).every((key) => ['command', 'params'].includes(key)) || typeof args.command !== 'string') throw desktopError('invalid-args');
    const declared = endpoint.commands.find((candidate) => candidate.id === args.command);
    if (!declared) throw desktopError('undeclared-command');
    const params = args.params ?? {};
    const names = declared.argv.slice(1).filter((arg) => ENDPOINT_PARAMETER.test(arg)).map((arg) => arg.slice(1));
    if (!record(params) || Object.keys(params).length !== names.length || !names.every((name) => Object.hasOwn(params, name))) throw desktopError('invalid-args');
    const argv = declared.argv.map((arg, index) => {
      if (index === 0 || !ENDPOINT_PARAMETER.test(arg)) return arg;
      const value = params[arg.slice(1)];
      // A value never starts with '-', so it cannot become an option of the remote program.
      if (typeof value !== 'string' || value.startsWith('-') || !pathParamAllows(declared['arg-params'][arg.slice(1)], value)) throw desktopError('invalid-args');
      return value;
    });
    command = { id: declared.id, argv, line: argv.map(shellWord).join(' ') };
    limits = { 'max-response-bytes': endpoint['max-response-bytes'], 'timeout-ms': endpoint['timeout-ms'] };
  } else if (endpoint.action === 'forward-local') {
    if (!exactKeys(args, ['target-port', 'local-port']) || !endpoint['target-ports'].includes(args['target-port']) || !limit(args['local-port'], 1024, 65535)) throw desktopError('invalid-args');
    forward = { bind: '127.0.0.1', 'local-port': args['local-port'], 'target-host': 'localhost', 'target-port': args['target-port'] };
  } else {
    if (!exactKeys(args, [])) throw desktopError('invalid-args');
    if (endpoint.action === 'host-key-fetch') limits = { 'timeout-ms': endpoint['timeout-ms'] };
  }
  const plan = {
    schema: CLIENT_DESKTOP_PLAN_SCHEMA,
    'request-id': request['request-id'], 'created-at': request['created-at'],
    capability: operation.capability, service: operation.service, operation: operation.operation,
    transport: 'ssh', action: endpoint.action,
    host: { id: host.id, label: host.label, 'host-name': host['host-name'], port: host.port, user: host.user,
      'host-keys': host['host-keys'].map((key) => ({ type: key.type, sha256: key.sha256 })), 'pin-source': host['pin-source'], scope: clientSshHostScope(host['host-name']) },
    command, forward, limits,
    ...(transfer === undefined ? {} : { transfer }),
    ...(agent === undefined ? {} : { agent }),
    lifetime: ['session', 'forward-local', 'agent-launch'].includes(endpoint.action) ? 'connection' : 'once',
    'data-categories': [...operation['data-categories']],
    disclosure: operation.disclosure,
    requester: { channel: requester.channel, label: requester.label },
    'local-authentication': requester.channel === 'ui' ? 'not-required' : 'required',
  };
  return freezeClone(JSON.parse(JSON.stringify(plan)));
}

/** Canonical JSON of a plan (keys sorted, no spaces) and its digest: `sha256:` + hex SHA-256 of the UTF-8 bytes of
 * `kotoba.desktop-consent.plan.v1` + LF + that JSON. The host compares this digest before it runs anything. */
export function clientDesktopPlanDigest(plan) {
  if (!record(plan) || plan.schema !== CLIENT_DESKTOP_PLAN_SCHEMA) throw desktopError('invalid-plan');
  const json = canonical(plan);
  const hash = createSha256();
  hash.update(new TextEncoder().encode(`${CLIENT_DESKTOP_PLAN_SCHEMA}\n${json}`));
  return Object.freeze({ json, digest: `sha256:${hash.hex()}` });
}

function desktopFirstScreen(plan, app, T) {
  if (plan.transport === 'https') return updateFirstScreen(plan, app, T);
  if (plan.transport === 'native-process') return agentFirstScreen(plan, app, T);
  const name = present(app?.name) ? app.name : T.appFallback;
  const d = plan.disclosure;
  const pending = d.countryStatus === 'pending';
  const foreign = !pending && d.country !== 'JP';
  const country = pending ? T.countryPending : foreign ? d['country-name'] : T.japan;
  const h = plan.host;
  const address = `${h.user}@${h['host-name']}:${h.port}`;
  const t = plan.transfer;
  const op = plan.action === 'agent-launch' ? T.sshOperation['agent-launch'](plan.agent.line)
    : plan.action === 'sftp-list' ? T.sshOperation['sftp-list'](t['remote-path'], plan.limits['max-entries'])
    : plan.action === 'sftp-upload' ? T.sshOperation['sftp-upload'](t['file-count'], byteText(t['total-bytes'], T), t['remote-directory'])
    : plan.action === 'sftp-download' ? T.sshOperation['sftp-download'](t['file-count'], byteText(t['expected-total-bytes'], T), t['remote-directory'], t.destination.label)
    : plan.action === 'exec' ? T.sshOperation.exec(plan.command.line)
    : plan.action === 'forward-local' ? T.sshOperation['forward-local'](plan.forward['local-port'], plan.forward['target-port'])
      : plan.action === 'session' ? T.sshOperation.session(h.user) : T.sshOperation['host-key-fetch'](`${h['host-name']}:${h.port}`);
  const lines = [
    T.sshHost(h.label, address),
    T.sshScope(T.sshScopes[h.scope] ?? T.sshScopes.unknown),
    ...(h['host-keys'].length ? h['host-keys'].map((key) => T.sshKey(key.type, key.sha256, T.sshPinSources[h['pin-source']])) : [T.sshKeyNone]),
    op,
    T.recipient(d.recipient, country),
    T.data(d.data.join(T.listSeparator)),
    T.purpose(d.purpose),
    T.sshRequester(T.sshChannels[plan.requester.channel], plan.requester.label),
    T.sshLifetime(T.sshLifetimes[plan.lifetime]),
  ];
  const paragraphs = [
    ...(d['special-care'] ? [T.specialCare(d['special-care-kinds'].join(T.listSeparator))] : []),
    ...(present(d.note) ? [d.note] : []),
    ...(plan.action === 'exec' ? [T.sshExecNotice] : []),
    ...(plan.action === 'forward-local' ? [T.sshForwardNotice(plan.forward['local-port'])] : []),
    ...(plan.action === 'sftp-upload' ? [T.sftpUploadNotice] : []),
    ...(plan.action === 'sftp-download' ? [T.sftpDownloadNotice] : []),
    // S11: the agent's own sending is the point of this card, so it replaces the "not covered" line.
    ...(plan.action === 'agent-launch' ? [T.agentEgress(d.recipient), T.agentProgram(plan.agent.argv[0]), T.agentNotSession] : [T.sshNotCovered]),
    ...(plan['local-authentication'] === 'required' ? [T.sshLocalAuth] : []),
    `${T.sshDeny}${plan.lifetime === 'connection' ? T.sshConnection : T.sshOnce}`,
    ...(foreign && present(d['country-name']) && present(d['foreign-info-url']) ? [T.foreign(country, d['foreign-info-url'])] : []),
  ];
  return [T.sshTitle(name), lines, paragraphs];
}
function desktopScopeEntries(plan) {
  if (plan.transport === 'https') return updateScopeEntries(plan);
  if (plan.transport === 'native-process') return agentScopeEntries(plan);
  return [
    ['Service', plan.service], ['Operation', plan.operation], ['Capability', plan.capability],
    ['Transport', 'ssh (system OpenSSH, run by the desktop host)'], ['SSH action', plan.action],
    ['Host record', plan.host.id], ['Address', `${plan.host.user}@${plan.host['host-name']}:${plan.host.port}`, true],
    ['Data categories', plan['data-categories'].join(', ') || '(none)'],
    ...(plan.command ? [['Command id', plan.command.id], ['argv', JSON.stringify(plan.command.argv), true], ['Command line sent', plan.command.line, true]] : []),
    ...(plan.agent ? [['Agent id', plan.agent.id], ['argv', JSON.stringify(plan.agent.argv), true], ...(plan.agent.cwd === null ? [] : [['Working directory', plan.agent.cwd, true]]), ['Command line sent', plan.agent.line, true]] : []),
    ...(plan.transfer?.direction === 'list' ? [['Remote path', plan.transfer['remote-path'], true]] : []),
    ...(plan.transfer?.direction === 'upload' ? [['Remote directory', plan.transfer['remote-directory'], true], ['Total', `${plan.transfer['total-bytes']} bytes`],
      ...plan.transfer.files.map((file) => [`File ${file.name}`, `${file.size} bytes, SHA-256 ${file.sha256}`])] : []),
    ...(plan.transfer?.direction === 'download' ? [['Remote directory', plan.transfer['remote-directory'], true], ['Names', JSON.stringify(plan.transfer.names), true],
      ['Expected total at most', `${plan.transfer['expected-total-bytes']} bytes`], ['From listing', plan.transfer['listing-request-id']], ['Worktree', plan.transfer.destination.worktree]] : []),
    ...(plan.forward ? [['Forward', `${plan.forward.bind}:${plan.forward['local-port']} -> ${plan.forward['target-host']}:${plan.forward['target-port']}`]] : []),
    ...(plan.limits?.['max-response-bytes'] ? [['Output limit', `${plan.limits['max-response-bytes']} bytes`]] : []),
    ...(plan.limits?.['max-entries'] ? [['Entry limit', `${plan.limits['max-entries']}`]] : []),
    ...(plan.limits?.['max-total-bytes'] ? [['Transfer limit', `${plan.limits['max-total-bytes']} bytes`]] : []),
    ...(plan.limits?.['timeout-ms'] ? [['Deadline', `${plan.limits['timeout-ms']} ms`]] : []),
    ['Requester channel', plan.requester.channel], ['Request', plan['request-id']],
    ['Plan digest', clientDesktopPlanDigest(plan).digest],
  ];
}

/** The card as plain text, for a native panel (Syachi decision 2, fallback) or a test: the same wording the
 * canonical modal shows. `{title, lines, paragraphs, details, deny, allow}`; links in paragraphs show their URL. */
export function clientDesktopConsentCard(plan, { locale = 'ja', app = null } = {}) {
  if (!['ja', 'en'].includes(locale)) throw new TypeError('consent locale must be ja or en');
  const T = CLIENT_CONSENT_TEXT[locale];
  clientDesktopPlanDigest(plan);
  const [title, lines, paragraphs] = desktopFirstScreen(plan, app, T);
  const [details] = renderEntries(desktopScopeEntries(plan), true, T);
  return Object.freeze({ title, lines: Object.freeze([...lines]), paragraphs: Object.freeze(paragraphs.map(paragraphText)), details, deny: T.deny, allow: T.allow });
}

/** The desktop consent surface. Runs in the host's consent window (a window the native host creates, loading
 * only host-shipped assets: this module and a fixed page), never in the app page. For each request the host
 * sends, it builds the plan, shows the canonical modal, and gives the host one decision through `decide`
 * (captured here, like browser adapters). It returns no approval token: the decision carries the plan and its
 * digest, and the host's ledger alone holds and consumes the approval.
 * Result: { 'request-id', decision: 'approved' | 'denied' | 'refused', error?, plan?, 'op-digest'?, 'local-authentication'? } */
export function createClientDesktopConsentSurface(options) {
  const { runtime, requestedCapabilities = [], approvedOperations = [], hostSupportedOperations = [], consentHost, app = null, decide } = options ?? {};
  const confirm = consentHosts.get(consentHost);
  if (!confirm) throw new TypeError('a canonical trusted consent host is required');
  if (typeof decide !== 'function') throw new TypeError('the desktop host decision callback is required');
  if (app !== null && !(record(app) && Object.keys(app).every((key) => key === 'name') && plainWords(app.name, 80))) throw new TypeError('invalid app identity');
  const descriptor = freezeClone(runtime);
  const problems = clientRuntimeProblems(descriptor, requestedCapabilities, []);
  if (problems.length) throw new TypeError(`invalid client runtime descriptor: ${JSON.stringify(problems)}`);
  if (descriptor.target !== 'desktop-tauri') throw new TypeError('the desktop consent surface requires target desktop-tauri');
  const operations = effectiveClientOperations(descriptor, { requestedCapabilities, approvedOperations, hostSupportedOperations })
    .filter((operation) => ['ssh', 'https', 'native-process'].includes(operation.endpoint.transport));
  const bySelector = new Map(operations.map((operation) => [operationSelector(operation), operation]));
  const appIdentity = app === null ? null : freezeClone(app);
  const seen = new Set();
  let busy = false;
  const send = (result) => { const frozen = freezeClone(result); decide(frozen); return frozen; };
  return Object.freeze({
    operations: Object.freeze(operations),
    async present(request, { signal } = {}) {
      const id = record(request) && typeof request['request-id'] === 'string' && DESKTOP_REQUEST_ID.test(request['request-id']) ? request['request-id'] : null;
      if (id === null) return send({ 'request-id': null, decision: 'refused', error: 'invalid-request-id' });
      if (seen.has(id)) return send({ 'request-id': id, decision: 'refused', error: 'duplicate-request' });
      seen.add(id);
      if (busy) return send({ 'request-id': id, decision: 'refused', error: 'approval-busy' });
      busy = true;
      try {
        const operation = bySelector.get(operationSelector(record(request.selector) ? request.selector : {}));
        if (!operation) return send({ 'request-id': id, decision: 'refused', error: 'not-eligible' });
        let plan;
        try { plan = clientDesktopOperationPlan(operation, freezeClone(JSON.parse(JSON.stringify(request)))); }
        catch (error) { return send({ 'request-id': id, decision: 'refused', error: error.code ?? 'invalid-request' }); }
        const { json, digest } = clientDesktopPlanDigest(plan);
        let allowed = false;
        try { allowed = await confirm(Object.freeze({ kind: DESKTOP_SSH_KIND, profile: descriptor.profile, app: appIdentity, plan, payload: null }), signal); }
        catch { allowed = false; }
        return send({ 'request-id': id, decision: allowed === true ? 'approved' : 'denied', plan: json, 'op-digest': digest, 'local-authentication': plan['local-authentication'] });
      } finally { busy = false; }
    },
  });
}

/** Reference approval ledger for a desktop host: the rules a host adapter (Syachi's Rust host) implements and
 * checks against the vectors. In memory only: no export, list or restore. `now()` is the host clock in ms.
 * - open(id, { 'op-digest' }) when the host sends a request; the digest is the one the host computed itself from
 *   that request (clientDesktopOperationPlan + clientDesktopPlanDigest, or an adapter that reproduces the vectors).
 * - decide(id, result) with the surface's decision; for a request from the CLI or an agent the host first runs a
 *   fresh LocalAuthentication check and adds 'local-authentication-result': 'passed' | 'failed'.
 * - consume(id, digest) right before the host runs the plan, with the digest it recomputed for that plan.
 * - end(id) when a session or forward connection closes.
 * The first decision is final. Every refusal is { ok: false, error }. */
export function createClientDesktopApprovalLedger({ now = () => Date.now(), pendingMs = CLIENT_DESKTOP_PENDING_MS, startMs = CLIENT_DESKTOP_START_MS } = {}) {
  if (typeof now !== 'function' || !limit(pendingMs, 1, 600000) || !limit(startMs, 1, 60000)) throw new TypeError('invalid ledger options');
  const entries = new Map();
  const fail = (error) => Object.freeze({ ok: false, error });
  const ok = (extra = {}) => Object.freeze({ ok: true, ...extra });
  const DIGEST = /^sha256:[0-9a-f]{64}$/;
  const close = (entry, state) => { entry.state = state; entry.plan = null; };
  // JUN-1602: a consumed app-update-check opens a slot for what its manifest offered; an install plan is approved
  // and consumed only for an unused slot holding exactly its version, artifact URL and signature.
  const checks = new Map();
  const checkProblem = (plan) => {
    const slot = checks.get(plan.update['check-request-id']);
    if (!slot || slot.used || !slot.offer) return 'update-check-mismatch';
    if (now() > slot.at + CLIENT_APP_UPDATE_CHECK_MS) return 'update-check-expired';
    const a = plan.update.artifact;
    return slot.offer.version === plan.update['target-version'] && slot.offer.url === a.url && slot.offer.signature === a.signature ? null : 'update-check-mismatch';
  };
  // A finished entry is kept as a small tombstone until both windows have passed, then dropped: an id seen after
  // that is unknown, and an unknown id can neither be decided nor consumed.
  const sweep = () => { const t = now(); for (const [key, entry] of entries) if (entry.state !== 'pending' && entry.state !== 'approved' && t > entry.at + pendingMs + startMs) entries.delete(key); };
  return Object.freeze({
    open(id, expected) {
      if (typeof id !== 'string' || !DESKTOP_REQUEST_ID.test(id)) return fail('invalid-request-id');
      if (entries.has(id)) return fail('duplicate-request');
      if (!exactKeys(expected, ['op-digest']) || !DIGEST.test(expected['op-digest'])) return fail('invalid-expectation');
      sweep();
      entries.set(id, { state: 'pending', at: now(), digest: expected['op-digest'], plan: null });
      return ok();
    },
    decide(id, result) {
      const entry = entries.get(id);
      if (!entry) return fail('unknown-request');
      if (entry.state !== 'pending') return fail('already-decided');
      if (now() > entry.at + pendingMs) { close(entry, 'expired'); return fail('expired'); }
      if (!record(result) || result['request-id'] !== id) { close(entry, 'denied'); return fail('request-mismatch'); }
      if (result.decision !== 'approved') { close(entry, 'denied'); return fail(result.decision === 'refused' ? 'refused' : 'denied'); }
      let computed;
      try { computed = clientDesktopPlanDigest(JSON.parse(result.plan)); } catch { close(entry, 'denied'); return fail('invalid-plan'); }
      // The decision must carry exactly the plan the host built for this request: same bytes, same digest.
      if (computed.json !== result.plan || computed.digest !== result['op-digest'] || computed.digest !== entry.digest) { close(entry, 'denied'); return fail('digest-mismatch'); }
      const plan = JSON.parse(computed.json);
      if (plan['request-id'] !== id) { close(entry, 'denied'); return fail('request-mismatch'); }
      if (plan['local-authentication'] === 'required' && result['local-authentication-result'] !== 'passed') { close(entry, 'denied'); return fail('local-authentication-failed'); }
      if (plan.action === 'app-update-install') { const problem = checkProblem(plan); if (problem) { close(entry, 'denied'); return fail(problem); } }
      entry.state = 'approved'; entry.at = now(); entry.plan = computed.json;
      return ok({ 'op-digest': computed.digest });
    },
    consume(id, digest) {
      const entry = entries.get(id);
      if (!entry) return fail('unknown-request');
      if (entry.state === 'consumed') return fail('already-consumed');
      if (entry.state !== 'approved') return fail(entry.state === 'pending' ? 'not-decided' : entry.state);
      if (now() > entry.at + startMs) { close(entry, 'expired'); return fail('expired'); }
      // A different plan at start burns the approval: nothing may run under it afterwards.
      if (digest !== entry.digest) { close(entry, 'denied'); return fail('digest-mismatch'); }
      const plan = entry.plan;
      const parsed = JSON.parse(plan);
      if (parsed.action === 'app-update-install') {
        const problem = checkProblem(parsed);
        if (problem) { close(entry, 'denied'); return fail(problem); }
        checks.get(parsed.update['check-request-id']).used = true;
      }
      if (parsed.action === 'app-update-check') {
        for (const [key, slot] of checks) if (now() > slot.at + CLIENT_APP_UPDATE_CHECK_MS) checks.delete(key);
        checks.set(id, { at: now(), offer: null, used: false });
      }
      close(entry, 'consumed');
      return ok({ plan });
    },
    /** JUN-1602: what the manifest of consumed check `id` offered (`{ version, url, signature }`), recorded once by
     * the host after the fetch. Only an install plan naming this check and exactly this offer can then be approved. */
    recordUpdateCheck(id, offer) {
      const slot = checks.get(id);
      if (!slot) return fail('unknown-check');
      if (slot.offer) return fail('already-recorded');
      if (now() > slot.at + CLIENT_APP_UPDATE_CHECK_MS) return fail('update-check-expired');
      if (!exactKeys(offer, ['version', 'url', 'signature']) || ![offer.version, offer.url, offer.signature].every((v) => typeof v === 'string')) return fail('invalid-offer');
      slot.offer = { version: offer.version, url: offer.url, signature: offer.signature };
      return ok();
    },
    end(id) { const entry = entries.get(id); if (!entry) return fail('unknown-request'); close(entry, 'consumed'); return ok(); },
  });
}

// ---- JUN-1602: the desktop host updating itself (`transport: 'https'`, app-update-check / app-update-install) ----
// A desktop host checks for, downloads and installs a new version of itself from one declared release service.
// The contract's standing-update exception covers apps a trusted host installed, not the host itself, so each
// step here is a fresh each-operation approval on the canonical card, bound to the plan digest, used once.
// Spec: docs/client-runtime-desktop-host-consent.md, section "Host self-update". Vectors:
// test/vectors/desktop-host-update-v1.json (test/desktop-host-update-vectors.mts).
export const CLIENT_APP_UPDATE_ACTIONS = Object.freeze(['app-update-check', 'app-update-install']);
export const CLIENT_APP_UPDATE_MANIFEST_MAX = 1048576;
export const CLIENT_APP_UPDATE_ARTIFACT_MAX = 2147483648;
/** How long a check's offer can be installed after the check was consumed. */
export const CLIENT_APP_UPDATE_CHECK_MS = 1800000;
const APP_UPDATE_ENDPOINT_KEYS = Object.freeze({
  'app-update-check': ['transport', 'action', 'manifest', 'redirect-origins', 'max-response-bytes', 'timeout-ms', 'package-id', 'platforms', 'publisher-key'],
  'app-update-install': ['transport', 'action', 'artifact-origin', 'artifact-path-prefix', 'redirect-origins', 'max-response-bytes', 'timeout-ms', 'package-id', 'platforms', 'publisher-key'],
});
const APP_UPDATE_LIMITS = Object.freeze({
  'app-update-check': { bytes: CLIENT_APP_UPDATE_MANIFEST_MAX, ms: 60000 },
  'app-update-install': { bytes: CLIENT_APP_UPDATE_ARTIFACT_MAX, ms: 3600000 },
});
// A reverse-DNS package id, as macOS bundle identifiers and Tauri `identifier` use.
const APP_UPDATE_PACKAGE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*){1,15}$/;
// Tauri updater platform keys (`<os>-<arch>`).
const APP_UPDATE_PLATFORMS = new Set(['darwin-aarch64', 'darwin-x86_64', 'linux-x86_64', 'linux-aarch64', 'windows-x86_64', 'windows-aarch64']);
// MAJOR.MINOR.PATCH, digits only, no leading zeros. Pre-release and build suffixes are refused (they would need
// SemVer precedence rules every adapter must agree on).
const APP_UPDATE_VERSION = /^(?:0|[1-9][0-9]{0,8})\.(?:0|[1-9][0-9]{0,8})\.(?:0|[1-9][0-9]{0,8})$/;
// An update URL, read as a string (no URL parser, so every adapter reads it the same way): https, a lower-case
// DNS name without port or user info, then a path of unreserved characters. No query, fragment or escapes.
const APP_UPDATE_URL = /^https:\/\/([a-z0-9.-]{1,253})(\/[A-Za-z0-9._~\/-]{0,1024})$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function appUpdateUrlParts(value) {
  const match = typeof value === 'string' && value.length <= 1024 ? APP_UPDATE_URL.exec(value) : null;
  if (!match) return null;
  const host = match[1];
  // A public DNS name with at least two labels whose last label starts with a letter: never an IP literal,
  // `localhost` or a local-network name.
  if (!SSH_DNS_NAME.test(host) || !host.includes('.') || !/^[a-z]/.test(host.split('.').pop()) || clientAddressScope(host) !== 'public') return null;
  const segments = match[2].split('/').slice(1);
  if (segments.some((segment, index) => segment === '.' || segment === '..' || (segment === '' && index !== segments.length - 1))) return null;
  return { origin: `https://${host}`, path: match[2] };
}
const appUpdateOrigin = (origin) => typeof origin === 'string' && appUpdateUrlParts(`${origin}/`)?.origin === origin;
// Strict base64 (canonical padding and trailing bits), so every adapter decodes the same bytes or refuses.
function base64Bytes(text, max) {
  if (typeof text !== 'string' || text.length === 0 || text.length > max || !BASE64.test(text)) return null;
  let binary;
  try { binary = atob(text); } catch { return null; }
  if (btoa(binary) !== text) return null;
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
// minisign shows a key id as the upper-case hex of the little-endian 64-bit number.
const minisignKeyId = (bytes) => [...bytes.slice(2, 10)].reverse().map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
/** The key id of a minisign public key (the base64 line of a `.pub` file, `RW…`), or null. */
export function clientMinisignPublicKeyId(publicKey) {
  const bytes = base64Bytes(publicKey, 64);
  return bytes && bytes.length === 42 && bytes[0] === 0x45 && bytes[1] === 0x64 ? minisignKeyId(bytes) : null;
}
/** The key id of a Tauri updater signature (base64 of a minisign `.sig` file), or null when it is not one.
 * The file is four lines: `untrusted comment: …`, the signature (algorithm `Ed` or prehashed `ED`, key id, 64
 * bytes), `trusted comment: …` and the 64-byte global signature; a final line feed is allowed. */
export function clientMinisignSignatureKeyId(signature) {
  const file = base64Bytes(signature, 4096);
  if (!file || ![...file].every((b) => b === 0x0a || b === 0x09 || (b >= 0x20 && b <= 0x7e))) return null;
  const lines = String.fromCharCode(...file).split('\n');
  if (lines.length === 5 && lines[4] === '') lines.pop();
  if (lines.length !== 4 || !lines[0].startsWith('untrusted comment: ') || !lines[2].startsWith('trusted comment: ')) return null;
  const sig = base64Bytes(lines[1], 128); const global = base64Bytes(lines[3], 128);
  if (!sig || sig.length !== 74 || sig[0] !== 0x45 || ![0x64, 0x44].includes(sig[1]) || !global || global.length !== 64) return null;
  return minisignKeyId(sig);
}
const versionParts = (v) => v.split('.').map(Number);
/** -1, 0 or 1. Both versions must match MAJOR.MINOR.PATCH (digits only). */
export function clientAppVersionCompare(a, b) {
  const x = versionParts(a); const y = versionParts(b);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
function publisherKeyProblem(value) {
  if (exactKeys(value, ['format', 'status']) && value.format === 'minisign' && value.status === 'pending') return null;
  if (!exactKeys(value, ['format', 'public-key']) || value.format !== 'minisign' || clientMinisignPublicKeyId(value['public-key']) === null) return 'invalid-update-publisher-key';
  return null;
}

/** Problems with a host self-update endpoint. Empty when valid. */
export function clientAppUpdateEndpointProblems(value) {
  if (!record(value) || value.transport !== 'https') return ['invalid-update-endpoint'];
  if (!CLIENT_APP_UPDATE_ACTIONS.includes(value.action) || !exactKeys(value, APP_UPDATE_ENDPOINT_KEYS[value.action])) return ['invalid-update-endpoint'];
  const problems = [];
  if (value.action === 'app-update-check') {
    const manifest = appUpdateUrlParts(value.manifest);
    if (!manifest || !manifest.path.endsWith('.json')) problems.push('invalid-update-manifest');
  } else {
    const prefix = value['artifact-path-prefix'];
    // The prefix bounds which release assets may be installed; it must name at least one directory.
    if (!appUpdateOrigin(value['artifact-origin']) || typeof prefix !== 'string' || prefix.length < 2 || !prefix.endsWith('/')
        || appUpdateUrlParts(`${value['artifact-origin']}${prefix}`)?.path !== prefix) problems.push('invalid-update-artifact-origin');
  }
  const redirects = value['redirect-origins'];
  if (!Array.isArray(redirects) || redirects.length > 4 || new Set(redirects).size !== redirects.length
      || !redirects.every(appUpdateOrigin)) problems.push('invalid-update-redirect-origins');
  const caps = APP_UPDATE_LIMITS[value.action];
  if (!limit(value['max-response-bytes'], 1, caps.bytes)) problems.push('invalid-update-response-limit');
  if (!limit(value['timeout-ms'], 1, caps.ms)) problems.push('invalid-update-timeout');
  if (typeof value['package-id'] !== 'string' || value['package-id'].length > 255 || !APP_UPDATE_PACKAGE.test(value['package-id'])) problems.push('invalid-update-package-id');
  if (!Array.isArray(value.platforms) || value.platforms.length < 1 || value.platforms.length > 6 || new Set(value.platforms).size !== value.platforms.length
      || !value.platforms.every((platform) => APP_UPDATE_PLATFORMS.has(platform))) problems.push('invalid-update-platforms');
  const keyProblem = publisherKeyProblem(value['publisher-key']);
  if (keyProblem) problems.push(keyProblem);
  return problems;
}

// Per-operation rules: the target, no page options, one-time disclosure. `appOrigins` are the app's own origins.
function appUpdateOperationProblem(operation, target, appOrigins) {
  if (target !== 'desktop-tauri') return 'update-requires-desktop-target';
  if (Object.hasOwn(operation, 'scope')) return 'update-scope-not-allowed';
  if (['artifact', 'redirect-origins', ...BODY_KEYS].some((key) => Object.hasOwn(operation, key))) return 'update-operation-has-page-options';
  const problems = clientAppUpdateEndpointProblems(operation.endpoint);
  if (problems.length) return problems[0];
  const endpoint = operation.endpoint;
  const origins = [...endpoint['redirect-origins'], endpoint.action === 'app-update-check' ? appUpdateUrlParts(endpoint.manifest).origin : endpoint['artifact-origin']];
  if (origins.some((origin) => appOrigins.has(origin))) return 'service-origin-is-app-origin';
  // Each step is approved once; nothing about an update is a standing approval.
  if (record(operation.disclosure) && operation.disclosure.frequency !== 'one-time') return 'update-frequency-must-be-one-time';
  return null;
}
// Across the descriptor: every update operation names the same package and the same publisher key.
function appUpdateDescriptorProblem(operations) {
  const updates = operations.filter((operation) => record(operation) && record(operation.endpoint) && operation.endpoint.transport === 'https');
  if (updates.length < 2) return null;
  const package_ = new Set(updates.map((operation) => operation.endpoint['package-id']));
  const keys = new Set(updates.map((operation) => canonical(operation.endpoint['publisher-key'])));
  const platforms = new Set(updates.map((operation) => canonical(operation.endpoint.platforms)));
  return package_.size === 1 && keys.size === 1 && platforms.size === 1 ? null : 'update-operations-disagree';
}

function appUpdatePlan(operation, request) {
  const endpoint = operation.endpoint;
  if (!exactKeys(request, ['request-id', 'selector', 'app', 'args', 'requester', 'created-at'])) throw desktopError('invalid-request');
  if (typeof request['request-id'] !== 'string' || !DESKTOP_REQUEST_ID.test(request['request-id'])) throw desktopError('invalid-request-id');
  if (!Number.isSafeInteger(request['created-at']) || request['created-at'] < 0) throw desktopError('invalid-request');
  if (operationSelector(request.selector ?? {}) !== operationSelector(operation)) throw desktopError('selector-mismatch');
  const requester = request.requester;
  if (!exactKeys(requester, ['channel', 'label']) || !DESKTOP_CHANNELS.has(requester.channel) || !plainWords(requester.label, 160)) throw desktopError('invalid-requester');
  // Only the person in the app window starts an update: never the command line or an agent.
  if (requester.channel !== 'ui') throw desktopError('update-requires-ui');
  const key = endpoint['publisher-key'];
  if (key.status === 'pending') throw desktopError('update-key-not-pinned');
  const keyId = clientMinisignPublicKeyId(key['public-key']);
  const app = request.app;
  if (!exactKeys(app, ['package-id', 'version', 'platform']) || typeof app.version !== 'string' || !APP_UPDATE_VERSION.test(app.version)) throw desktopError('invalid-app');
  if (app['package-id'] !== endpoint['package-id']) throw desktopError('package-mismatch');
  if (!endpoint.platforms.includes(app.platform)) throw desktopError('platform-not-declared');
  const args = request.args;
  const update = { 'package-id': endpoint['package-id'], platform: app.platform, 'current-version': app.version,
    'publisher-key': { format: 'minisign', 'key-id': keyId }, 'redirect-origins': [...endpoint['redirect-origins']] };
  if (endpoint.action === 'app-update-check') {
    if (!exactKeys(args, [])) throw desktopError('invalid-args');
    update.manifest = endpoint.manifest;
  } else {
    if (!exactKeys(args, ['check-request-id', 'version', 'url', 'signature']) || typeof args['check-request-id'] !== 'string'
        || !DESKTOP_REQUEST_ID.test(args['check-request-id']) || args['check-request-id'] === request['request-id']) throw desktopError('invalid-args');
    if (typeof args.version !== 'string' || !APP_UPDATE_VERSION.test(args.version)) throw desktopError('invalid-version');
    if (clientAppVersionCompare(args.version, app.version) <= 0) throw desktopError('not-newer');
    const url = appUpdateUrlParts(args.url);
    if (!url || url.origin !== endpoint['artifact-origin'] || !url.path.startsWith(endpoint['artifact-path-prefix']) || url.path.endsWith('/')) throw desktopError('artifact-url-not-declared');
    const signer = clientMinisignSignatureKeyId(args.signature);
    if (signer === null) throw desktopError('invalid-signature');
    if (signer !== keyId) throw desktopError('signer-mismatch');
    update['check-request-id'] = args['check-request-id'];
    update['target-version'] = args.version;
    update.artifact = { url: args.url, signature: args.signature, 'key-id': signer, 'path-prefix': endpoint['artifact-path-prefix'] };
    update.install = 'replace-and-relaunch';
  }
  const plan = {
    schema: CLIENT_DESKTOP_PLAN_SCHEMA,
    'request-id': request['request-id'], 'created-at': request['created-at'],
    capability: operation.capability, service: operation.service, operation: operation.operation,
    transport: 'https', action: endpoint.action,
    update,
    limits: { 'max-response-bytes': endpoint['max-response-bytes'], 'timeout-ms': endpoint['timeout-ms'] },
    lifetime: 'once',
    'data-categories': [...operation['data-categories']],
    disclosure: operation.disclosure,
    requester: { channel: requester.channel, label: requester.label },
    'local-authentication': 'not-required',
  };
  return freezeClone(JSON.parse(JSON.stringify(plan)));
}

function updateFirstScreen(plan, app, T) {
  const name = present(app?.name) ? app.name : T.appFallback;
  const d = plan.disclosure;
  const u = plan.update;
  const pending = d.countryStatus === 'pending';
  const foreign = !pending && d.country !== 'JP';
  const country = pending ? T.countryPending : foreign ? d['country-name'] : T.japan;
  const install = plan.action === 'app-update-install';
  const standing = !install && plan.requester.channel === 'ui' && plan.requester.label === CLIENT_UPDATE_CHECK_CONSENT_ENABLE_LABEL;
  const lines = [
    T.recipient(d.recipient, country),
    install ? T.updateArtifact(u.artifact.url) : T.updateManifest(u.manifest),
    ...(u['redirect-origins'].length ? [T.updateRedirects(u['redirect-origins'].join(T.listSeparator))] : []),
    install ? T.updateOperation['app-update-install'](u['target-version']) : T.updateOperation['app-update-check'],
    T.updateApp(u['package-id'], u.platform),
    install ? T.updateVersions(u['current-version'], u['target-version']) : T.updateCurrent(u['current-version']),
    T.updateKey(u['publisher-key']['key-id']),
    ...(install ? [T.updateSize(byteText(plan.limits['max-response-bytes'], T))] : []),
    T.data(d.data.join(T.listSeparator)),
    T.purpose(d.purpose),
    T.sshRequester(T.sshChannels[plan.requester.channel], plan.requester.label),
    T.sshLifetime(T.sshLifetimes[plan.lifetime]),
  ];
  const paragraphs = [
    ...(present(d.note) ? [d.note] : []),
    ...(install ? [T.updateInstallNotice, T.updateReplacesNotice, T.updateRelaunchNotice] : [T.updateCheckNotice]),
    // AWAI-4815: the enable card of the standing check consent says what is kept, how often and how to stop it.
    ...(standing ? [T.updateStandingNotice, T.updateStandingChange, `${T.updateDeny}${T.updateStandingKept}`] : [`${T.updateDeny}${T.sshOnce}`]),
    ...(foreign && present(d['country-name']) && present(d['foreign-info-url']) ? [T.foreign(country, d['foreign-info-url'])] : []),
  ];
  return [T.updateTitle[plan.action](name), lines, paragraphs];
}
function updateScopeEntries(plan) {
  const u = plan.update;
  return [
    ['Service', plan.service], ['Operation', plan.operation], ['Capability', plan.capability],
    ['Transport', 'https (run by the desktop host)'], ['Update action', plan.action],
    ['Package', `${u['package-id']} (${u.platform})`],
    ...(plan.action === 'app-update-check' ? [['Manifest', u.manifest, true]] : [['Artifact', u.artifact.url, true], ['Signature key id', u.artifact['key-id']], ['Check request', u['check-request-id']]]),
    ['Redirect origins', u['redirect-origins'].join(', ') || '(none)'],
    ['Publisher key id', u['publisher-key']['key-id']],
    ['Data categories', plan['data-categories'].join(', ') || '(none)'],
    ['Size limit', `${plan.limits['max-response-bytes']} bytes`], ['Deadline', `${plan.limits['timeout-ms']} ms`],
    ['Requester channel', plan.requester.channel], ['Request', plan['request-id']],
    ['Plan digest', clientDesktopPlanDigest(plan).digest],
  ];
}

// ---- JUN-1592: a local agent CLI the desktop host starts (`transport: 'native-process'`) ----
// The desktop host starts a provider's agent CLI on this device: to begin a new conversation (Syachi's
// 「新規 <CLI> チャット」), to continue a saved one, or in a terminal pane. The agent sends the prompt, the files it
// reads and its output to the inference provider, so each start is a fresh each-operation approval on the
// canonical card, bound to the plan digest and used once. Spec: docs/client-runtime-desktop-host-consent.md,
// section "Local agent CLI". Vectors: test/vectors/desktop-host-agent-v1.json (test/desktop-host-agent-vectors.mts).
export const CLIENT_AGENT_ACTIONS = Object.freeze(['agent-conversation-new', 'agent-conversation-continue', 'agent-terminal']);
export const CLIENT_AGENT_PROMPT_BYTES_MAX = 262144;
export const CLIENT_AGENT_OUTPUT_BYTES_MAX = 16777216;
export const CLIENT_AGENT_TIMEOUT_MAX_MS = 3600000;
/** Data categories every agent operation must declare; a continued conversation also resends its history. */
export const CLIENT_AGENT_DATA_CATEGORIES = Object.freeze({
  'agent-conversation-new': Object.freeze(['prompts', 'files-read', 'agent-output']),
  'agent-conversation-continue': Object.freeze(['prompts', 'files-read', 'agent-output', 'conversation-history']),
  'agent-terminal': Object.freeze(['prompts', 'files-read', 'agent-output']),
});
const AGENT_ENDPOINT_KEYS = Object.freeze({
  'agent-conversation-new': ['transport', 'action', 'agents', 'cwd-kinds', 'max-prompt-bytes', 'max-output-bytes', 'timeout-ms'],
  'agent-conversation-continue': ['transport', 'action', 'agents', 'cwd-kinds', 'max-prompt-bytes', 'max-output-bytes', 'timeout-ms'],
  'agent-terminal': ['transport', 'action', 'agents', 'cwd-kinds'],
});
const AGENT_CWD_KINDS = new Set(['worktree', 'folder']);
// The only placeholder an agent argv may hold: the stored id of the conversation a continue request names.
const AGENT_CONVERSATION_PLACEHOLDER = ':conversation';
const AGENT_CONVERSATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
// A prompt is data, never argv: any text but NUL and other C0/C1 controls (tab and line breaks allowed),
// bidi-override, isolate and zero-width characters (they could make the card show other text), or a lone surrogate.
const AGENT_PROMPT_REFUSED = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

// JUN-1608: an agent that reads its prompt from a file names it with this one fixed word. The host replaces it with
// the path of a file it creates (0600, in a host-private 0700 directory) and writes the exact prompt to; the path is
// chosen after approval, so it is never in the plan or the digest. The plan carries the prompt's byte length and
// SHA-256 instead, which the host checks against what it wrote.
const AGENT_PROMPT_FILE_PLACEHOLDER = ':prompt-file';
const AGENT_PROMPT_INPUTS = new Set(['stdin', 'file', 'stdin-json-line']);

// JUN-1627: a CLI that takes the id of a new conversation from its caller (for example `--session-id <uuid>`) declares
// `'new-conversation-id': 'host-uuid'` on its `agent-conversation-new` template, whose argv then holds `:conversation`
// once. The host mints a new lowercase UUID v4 for each new conversation and passes it as `args.conversation`; the plan,
// digest and card carry it, so the host knows the conversation's id before the first turn runs.
const AGENT_NEW_CONVERSATION_IDS = new Set(['host-uuid']);
const AGENT_HOST_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// JUN-1627: a CLI that reads its prompt on standard input only inside a JSON event (for example
// `--input-format stream-json`) declares `'prompt-input': 'stdin-json-line'` and a `'stdin-envelope'`: a small JSON
// object of fixed literals with exactly one string value that is the word `:prompt`. The host writes that object, the
// word replaced by the prompt, as one line of canonical JSON (keys sorted, no spaces) and LF, then closes stdin.
const AGENT_STDIN_PROMPT_PLACEHOLDER = ':prompt';
const AGENT_STDIN_ENVELOPE_MAX_BYTES = 1024;
const AGENT_STDIN_ENVELOPE_DEPTH = 4;
const AGENT_STDIN_ENVELOPE_KEYS = 16;
const AGENT_STDIN_ENVELOPE_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const AGENT_STDIN_ENVELOPE_LITERAL = /^[\x20-\x7e]{0,128}$/;

// True when an envelope is not a declared stdin JSON line: objects (1-16 keys, depth 4) of plain keys whose values are
// printable-ASCII literals or booleans, exactly one value `:prompt` and no other value containing it, 1 KiB at most.
function agentStdinEnvelopeProblem(envelope) {
  if (!record(envelope)) return true;
  let prompts = 0;
  const walk = (value, depth) => {
    if (record(value)) {
      const keys = Object.keys(value);
      return depth <= AGENT_STDIN_ENVELOPE_DEPTH && keys.length >= 1 && keys.length <= AGENT_STDIN_ENVELOPE_KEYS
        && keys.every((key) => AGENT_STDIN_ENVELOPE_KEY.test(key) && walk(value[key], depth + 1));
    }
    if (value === AGENT_STDIN_PROMPT_PLACEHOLDER) { prompts += 1; return true; }
    if (typeof value === 'string') return AGENT_STDIN_ENVELOPE_LITERAL.test(value) && !value.includes(AGENT_STDIN_PROMPT_PLACEHOLDER);
    return typeof value === 'boolean';
  };
  if (!walk(envelope, 1) || prompts !== 1) return true;
  return utf8Length(canonical(envelope)) > AGENT_STDIN_ENVELOPE_MAX_BYTES;
}

function agentStdinEnvelopeWith(value, prompt) {
  if (record(value)) return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, agentStdinEnvelopeWith(inner, prompt)]));
  return value === AGENT_STDIN_PROMPT_PLACEHOLDER ? prompt : value;
}

/** The exact standard input of a `prompt-input: 'stdin-json-line'` plan: the declared envelope with `:prompt` replaced
 * by `plan.agent.prompt`, as canonical JSON (keys sorted by code unit, no spaces) followed by one LF. Null for other plans. */
export function clientAgentStdinLine(plan) {
  const a = record(plan) ? plan.agent : null;
  if (!record(a) || a['prompt-input'] !== 'stdin-json-line' || typeof a.prompt !== 'string' || agentStdinEnvelopeProblem(a['stdin-envelope'])) return null;
  return `${canonical(agentStdinEnvelopeWith(a['stdin-envelope'], a.prompt))}\n`;
}

// An agent template: `{ id, argv, 'prompt-input'? }`. argv[0] is a fixed program (the exec rules: no shells,
// interpreters or other indirect programs); every other word is a fixed literal. A continue template holds
// `:conversation` exactly once; a `prompt-input: 'file'` template holds `:prompt-file` exactly once, as a whole word,
// and no other template holds it anywhere. Any other placeholder is a free-form argument.
function agentTemplateProblem(agent, action) {
  const prompt = action !== 'agent-terminal';
  // JUN-1627: two optional keys. `new-conversation-id` only on a new-conversation template; `stdin-envelope` exactly
  // when the prompt goes in as a stdin JSON line.
  const hostId = action === 'agent-conversation-new' && record(agent) && Object.hasOwn(agent, 'new-conversation-id');
  const jsonLine = prompt && record(agent) && agent['prompt-input'] === 'stdin-json-line';
  const keys = prompt ? ['id', 'argv', 'prompt-input', ...(jsonLine ? ['stdin-envelope'] : []), ...(hostId ? ['new-conversation-id'] : [])] : ['id', 'argv'];
  if (!exactKeys(agent, keys)) return 'invalid-agent';
  if (prompt && !AGENT_PROMPT_INPUTS.has(agent['prompt-input'])) return 'invalid-agent';
  if (hostId && !AGENT_NEW_CONVERSATION_IDS.has(agent['new-conversation-id'])) return 'invalid-agent';
  if (jsonLine && agentStdinEnvelopeProblem(agent['stdin-envelope'])) return 'invalid-agent-stdin-envelope';
  if (!Array.isArray(agent.argv)) return 'invalid-agent';
  // `:prompt-file` is a literal-looking word, so it is checked before the literal rule: exactly once, as a whole
  // word after argv[0], only with `prompt-input: 'file'` (never in stdin or terminal templates, never inside a word).
  const file = prompt && agent['prompt-input'] === 'file';
  const fileWords = agent.argv.filter((arg) => typeof arg === 'string' && arg.includes(AGENT_PROMPT_FILE_PLACEHOLDER));
  if (file ? (fileWords.length !== 1 || fileWords[0] !== AGENT_PROMPT_FILE_PLACEHOLDER || agent.argv[0] === AGENT_PROMPT_FILE_PLACEHOLDER)
    : fileWords.length > 0) return 'invalid-agent-prompt-file';
  const placeholders = agent.argv.slice(1).filter((arg) => typeof arg === 'string' && ENDPOINT_PARAMETER.test(arg));
  // A continue template, or a new one whose host mints the id (JUN-1627), holds `:conversation` exactly once.
  const conversation = action === 'agent-conversation-continue' || hostId;
  if (placeholders.some((arg) => !conversation || arg !== AGENT_CONVERSATION_PLACEHOLDER)) return 'unbounded-agent-argv';
  if (conversation && placeholders.length !== 1) return 'invalid-agent';
  // Checked as an exec template whose one placeholder is a fixed enum, so the program and literal rules are shared.
  const problem = sshCommandProblem({ id: agent.id, argv: agent.argv, ...(conversation ? { 'arg-params': { conversation: { enum: ['x'] } } } : {}) });
  if (problem === 'indirect-ssh-program') return 'indirect-agent-program';
  return problem ? 'invalid-agent' : null;
}

/** Problems with a `native-process` endpoint (a local agent CLI the desktop host starts). Empty when valid. */
export function clientAgentEndpointProblems(value) {
  if (!record(value) || value.transport !== 'native-process') return ['invalid-agent-endpoint'];
  if (!CLIENT_AGENT_ACTIONS.includes(value.action) || !exactKeys(value, AGENT_ENDPOINT_KEYS[value.action])) return ['invalid-agent-endpoint'];
  const problems = [];
  if (!Array.isArray(value.agents) || value.agents.length < 1 || value.agents.length > 8) problems.push('invalid-agent');
  else {
    for (const agent of value.agents) { const problem = agentTemplateProblem(agent, value.action); if (problem) { problems.push(problem); break; } }
    if (new Set(value.agents.map((agent) => agent?.id)).size !== value.agents.length) problems.push('duplicate-agent');
  }
  const kinds = value['cwd-kinds'];
  if (!Array.isArray(kinds) || kinds.length < 1 || new Set(kinds).size !== kinds.length || !kinds.every((kind) => AGENT_CWD_KINDS.has(kind))) problems.push('invalid-agent-cwd-kinds');
  if (value.action !== 'agent-terminal' && !(limit(value['max-prompt-bytes'], 1, CLIENT_AGENT_PROMPT_BYTES_MAX)
      && limit(value['max-output-bytes'], 1, CLIENT_AGENT_OUTPUT_BYTES_MAX) && limit(value['timeout-ms'], 1, CLIENT_AGENT_TIMEOUT_MAX_MS))) problems.push('invalid-agent-limit');
  return problems;
}

// Per-operation rules: the target, no page options, a one-time disclosure naming a confirmed inference provider,
// and the data categories the agent sends.
function agentOperationProblem(operation, target) {
  if (target !== 'desktop-tauri') return 'agent-requires-desktop-target';
  if (Object.hasOwn(operation, 'scope')) return 'agent-scope-not-allowed';
  if (['artifact', 'redirect-origins', ...BODY_KEYS].some((key) => Object.hasOwn(operation, key))) return 'agent-operation-has-page-options';
  const problems = clientAgentEndpointProblems(operation.endpoint);
  if (problems.length) return problems[0];
  // Each turn sends a new prompt: one approval covers one turn (or one pane), never a standing approval.
  if (record(operation.disclosure) && operation.disclosure.frequency !== 'one-time') return 'agent-frequency-must-be-one-time';
  // The recipient is the inference provider; the card names it and its country (foreign-transfer line outside JP).
  if (record(operation.disclosure) && operation.disclosure.countryStatus === 'pending') return 'agent-recipient-unconfirmed';
  const categories = Array.isArray(operation['data-categories']) ? operation['data-categories'] : [];
  if (!CLIENT_AGENT_DATA_CATEGORIES[operation.endpoint.action].every((category) => categories.includes(category))) return 'agent-data-categories-incomplete';
  return null;
}

/** Problem with a prompt for an agent plan, or null: `invalid-agent-prompt` or `agent-prompt-too-long`. */
export function clientAgentPromptProblem(prompt, maxBytes = CLIENT_AGENT_PROMPT_BYTES_MAX) {
  if (typeof prompt !== 'string' || prompt.trim().length === 0 || AGENT_PROMPT_REFUSED.test(prompt)) return 'invalid-agent-prompt';
  if (utf8Length(prompt) > maxBytes) return 'agent-prompt-too-long';
  return null;
}

function agentPlan(operation, request) {
  const endpoint = operation.endpoint;
  const action = endpoint.action;
  if (!exactKeys(request, ['request-id', 'selector', 'args', 'requester', 'created-at'])) throw desktopError('invalid-request');
  if (typeof request['request-id'] !== 'string' || !DESKTOP_REQUEST_ID.test(request['request-id'])) throw desktopError('invalid-request-id');
  if (!Number.isSafeInteger(request['created-at']) || request['created-at'] < 0) throw desktopError('invalid-request');
  if (operationSelector(request.selector ?? {}) !== operationSelector(operation)) throw desktopError('selector-mismatch');
  const requester = request.requester;
  if (!exactKeys(requester, ['channel', 'label']) || !DESKTOP_CHANNELS.has(requester.channel) || !plainWords(requester.label, 160)) throw desktopError('invalid-requester');
  const args = request.args;
  // JUN-1627: a new conversation of an agent whose host mints the id also names that id.
  const declared = record(args) && typeof args.agent === 'string' ? endpoint.agents.find((candidate) => candidate.id === args.agent) : undefined;
  const hostId = action === 'agent-conversation-new' && declared?.['new-conversation-id'] === 'host-uuid';
  const keys = hostId ? ['agent', 'cwd', 'conversation', 'prompt']
    : { 'agent-conversation-new': ['agent', 'cwd', 'prompt'], 'agent-conversation-continue': ['agent', 'cwd', 'conversation', 'prompt'], 'agent-terminal': ['agent', 'cwd'] }[action];
  // No argv, flags, program path or environment from a caller: only the declared agent's id.
  if (!exactKeys(args, keys) || typeof args.agent !== 'string') throw desktopError('invalid-args');
  if (!declared) throw desktopError('undeclared-agent');
  // The working directory is a worktree or folder the host stores, by id and the host's label; never a raw path.
  const cwd = args.cwd;
  if (!exactKeys(cwd, ['kind', 'id', 'label']) || !AGENT_CWD_KINDS.has(cwd.kind) || typeof cwd.id !== 'string' || !DESKTOP_WORKTREE_ID.test(cwd.id)
      || !plainWords(cwd.label, 80)) throw desktopError('invalid-agent-cwd');
  if (!endpoint['cwd-kinds'].includes(cwd.kind)) throw desktopError('agent-cwd-not-declared');
  let conversation = null;
  if (action === 'agent-conversation-continue' || hostId) {
    const c = args.conversation;
    if (!exactKeys(c, ['id', 'label']) || typeof c.id !== 'string' || !AGENT_CONVERSATION_ID.test(c.id) || !plainWords(c.label, 80)) throw desktopError('invalid-agent-conversation');
    // A host-minted id is a lowercase UUID v4, never a stored or caller-chosen one.
    if (hostId && !AGENT_HOST_UUID.test(c.id)) throw desktopError('invalid-agent-conversation');
    conversation = { id: c.id, label: c.label };
  }
  let prompt = null;
  if (action !== 'agent-terminal') {
    const problem = clientAgentPromptProblem(args.prompt, endpoint['max-prompt-bytes']);
    if (problem) throw desktopError(problem);
    prompt = args.prompt;
  }
  // `:prompt-file` stays in the plan's argv: the host substitutes its own temporary path only when it spawns.
  const argv = declared.argv.map((arg, index) => (index > 0 && arg === AGENT_CONVERSATION_PLACEHOLDER ? conversation.id : arg));
  const file = action !== 'agent-terminal' && declared['prompt-input'] === 'file';
  const jsonLine = action !== 'agent-terminal' && declared['prompt-input'] === 'stdin-json-line';
  // JUN-1608: these keys appear only in file plans, so stdin and terminal plans keep their bytes.
  let promptFile = {};
  if (file) {
    const bytes = new TextEncoder().encode(prompt);
    const hash = createSha256(); hash.update(bytes);
    promptFile = { 'prompt-bytes': bytes.length, 'prompt-sha256': `sha256:${hash.hex()}` };
  }
  const plan = {
    schema: CLIENT_DESKTOP_PLAN_SCHEMA,
    'request-id': request['request-id'], 'created-at': request['created-at'],
    capability: operation.capability, service: operation.service, operation: operation.operation,
    transport: 'native-process', action,
    agent: { id: declared.id, argv, 'prompt-input': action === 'agent-terminal' ? 'none' : file ? 'file' : jsonLine ? 'stdin-json-line' : 'stdin',
      cwd: { kind: cwd.kind, id: cwd.id, label: cwd.label }, conversation, prompt, ...promptFile,
      // JUN-1627: these keys appear only in such plans, so every earlier plan keeps its bytes.
      ...(jsonLine ? { 'stdin-envelope': declared['stdin-envelope'] } : {}),
      ...(hostId ? { 'new-conversation-id': 'host-uuid' } : {}) },
    limits: action === 'agent-terminal' ? null
      : { 'max-prompt-bytes': endpoint['max-prompt-bytes'], 'max-output-bytes': endpoint['max-output-bytes'], 'timeout-ms': endpoint['timeout-ms'] },
    lifetime: action === 'agent-terminal' ? 'process' : 'once',
    'data-categories': [...operation['data-categories']],
    disclosure: operation.disclosure,
    requester: { channel: requester.channel, label: requester.label },
    'local-authentication': requester.channel === 'ui' ? 'not-required' : 'required',
  };
  return freezeClone(JSON.parse(JSON.stringify(plan)));
}

// The card shows the start of the prompt on one line with its length; 詳細 has all of it. Counted in Unicode
// code points (a Rust `chars()` count), and only tab, CR, LF and space are folded, so every adapter gets the same text.
const AGENT_PROMPT_PREVIEW = 80;
const codePoints = (text) => Array.from(text);
function agentPromptPreview(text) {
  const folded = codePoints(text.replace(/[\t\n\r ]+/g, ' ').replace(/^ | $/g, ''));
  return folded.length > AGENT_PROMPT_PREVIEW ? `${folded.slice(0, AGENT_PROMPT_PREVIEW).join('')}…` : folded.join('');
}
function agentFirstScreen(plan, app, T) {
  const name = present(app?.name) ? app.name : T.appFallback;
  const d = plan.disclosure;
  const a = plan.agent;
  const pending = d.countryStatus === 'pending';
  const foreign = !pending && d.country !== 'JP';
  const country = pending ? T.countryPending : foreign ? d['country-name'] : T.japan;
  // argv words never hold spaces or quotes (literal rule, conversation id rule), so joining them is unambiguous.
  // The host passes argv as an array to the process; there is no shell.
  const line = a.argv.join(' ');
  const lines = [
    plan.action === 'agent-conversation-continue' ? T.agentOperation[plan.action](line, a.conversation.label) : T.agentOperation[plan.action](line),
    ...(a['new-conversation-id'] === 'host-uuid' ? [T.agentNewConversationId(a.conversation.id)] : []),
    T.agentCwd[a.cwd.kind](a.cwd.label),
    ...(a.prompt === null ? [] : [T.agentPrompt(codePoints(a.prompt).length, agentPromptPreview(a.prompt))]),
    ...(a['prompt-input'] === 'file' ? [T.agentPromptFile(a['prompt-bytes'])] : []),
    ...(a['prompt-input'] === 'stdin-json-line' ? [T.agentPromptStdinLine] : []),
    T.recipient(d.recipient, country),
    T.data(d.data.join(T.listSeparator)),
    T.purpose(d.purpose),
    T.sshRequester(T.sshChannels[plan.requester.channel], plan.requester.label),
    T.sshLifetime(T.agentLifetimes[plan.lifetime]),
  ];
  const paragraphs = [
    ...(d['special-care'] ? [T.specialCare(d['special-care-kinds'].join(T.listSeparator))] : []),
    ...(present(d.note) ? [d.note] : []),
    T.agentLocalEgress(d.recipient),
    ...(plan.action === 'agent-conversation-continue' ? [T.agentHistory] : []),
    T.agentLocalProgram(a.argv[0]),
    T.agentTools,
    plan.action === 'agent-terminal' ? T.agentTerminalNotice : T.agentTurn,
    ...(plan['local-authentication'] === 'required' ? [T.sshLocalAuth] : []),
    `${T.agentDeny}${plan.lifetime === 'process' ? T.agentProcess : T.sshOnce}`,
    ...(foreign && present(d['country-name']) && present(d['foreign-info-url']) ? [T.foreign(country, d['foreign-info-url'])] : []),
  ];
  return [T.agentTitle(name), lines, paragraphs];
}
function agentScopeEntries(plan) {
  const a = plan.agent;
  return [
    ['Service', plan.service], ['Operation', plan.operation], ['Capability', plan.capability],
    ['Transport', 'native-process (a local agent CLI started by the desktop host, no shell)'], ['Agent action', plan.action],
    ['Agent id', a.id], ['argv', JSON.stringify(a.argv), true],
    ['Working folder', `${a.cwd.kind} ${a.cwd.id} (${a.cwd.label})`],
    ...(a.conversation ? [['Conversation', `${a.conversation.id} (${a.conversation.label})`]] : []),
    ...(a.prompt === null ? [] : a['prompt-input'] === 'file'
      ? [['Prompt (temporary file)', a.prompt, true], ['Prompt bytes', String(a['prompt-bytes'])], ['Prompt SHA-256', a['prompt-sha256']]]
      : a['prompt-input'] === 'stdin-json-line'
        ? [['Prompt (stdin JSON line)', a.prompt, true], ['stdin envelope', canonical(a['stdin-envelope']), true]]
        : [['Prompt (stdin)', a.prompt, true]]),
    ['Data categories', plan['data-categories'].join(', ') || '(none)'],
    ...(plan.limits ? [['Prompt limit', `${plan.limits['max-prompt-bytes']} bytes`], ['Output limit', `${plan.limits['max-output-bytes']} bytes`], ['Deadline', `${plan.limits['timeout-ms']} ms`]] : []),
    ['Requester channel', plan.requester.channel], ['Request', plan['request-id']],
    ['Plan digest', clientDesktopPlanDigest(plan).digest],
  ];
}

// In-memory artifacts are verified as one byte snapshot and stay within 512 MiB. A
// `delivery: "host-stream"` artifact is never held in page memory: the broker streams it to a
// host-supported sink with an incremental SHA-256 and the same byte budget, up to 64 GiB.
const ARTIFACT_MEMORY_MAX_BYTES = 536870912;
const ARTIFACT_STREAM_MAX_BYTES = 68719476736;
function hostStreamArtifact(value) { return record(value) && value.delivery === 'host-stream'; }
function validArtifactDeclaration(value) {
  const streamed = record(value) && Object.hasOwn(value, 'delivery');
  return exactKeys(value, streamed ? ['revision', 'sha256', 'max-bytes', 'delivery'] : ['revision', 'sha256', 'max-bytes'])
    && (!streamed || value.delivery === 'host-stream')
    && typeof value.revision === 'string' && /^[0-9a-f]{40}$/.test(value.revision)
    && typeof value.sha256 === 'string' && /^[0-9a-f]{64}$/.test(value.sha256)
    && Number.isSafeInteger(value['max-bytes']) && value['max-bytes'] > 0
    && value['max-bytes'] <= (streamed ? ARTIFACT_STREAM_MAX_BYTES : ARTIFACT_MEMORY_MAX_BYTES);
}

const hexBytes = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const decodeHex = (text) => Uint8Array.from(text.match(/../g) ?? [], (byte) => parseInt(byte, 16));
const sha256 = async (bytes) => hexBytes(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes)));

/** Immutable Blob, pinned revision, independent digest verification. No execute. */
export async function verifyClientArtifact(bytes, declaration) {
  if (!validArtifactDeclaration(declaration) || hostStreamArtifact(declaration) || !(bytes instanceof Uint8Array)) throw new TypeError('artifact requires bytes, immutable revision and expected digest');
  declaration = freezeClone(declaration);
  const snapshot = new Uint8Array(bytes);
  if (snapshot.byteLength > declaration['max-bytes']) throw new Error('artifact exceeds declared byte budget');
  const digest = await sha256(snapshot);
  if (digest !== declaration.sha256) throw new Error('artifact digest mismatch; execution refused');
  const result = Object.freeze({ blob: new Blob([snapshot]), sha256: digest, revision: declaration.revision, verified: true });
  verifiedArtifacts.add(result);
  return result;
}

// CSP has no directive for WebRTC, so `connect-src 'none'` does not stop a guest from sending bytes to any host
// through ICE servers (a TURN username reaches the server, KOTOBA-159 R6). This runs before any guest script and
// removes the constructors from the guest realm. A nested about:blank frame of an opaque-origin sandbox is
// cross-origin and workers do not expose them (Chromium 156), so the guest cannot recover a fresh copy. Host-realm
// peer handlers are not affected. This is defense in depth for one browser, not a CSP guarantee.
const GUEST_PREAMBLE = '<script>for(const n of["RTCPeerConnection","webkitRTCPeerConnection"])try{Object.defineProperty(window,n,{value:undefined,writable:false,configurable:false})}catch{}</script>';

/** Isolated, self-contained HTML app only. The trusted host must first admit
 * its publisher and descriptor. Host-issued eligibility and adapters never
 * cross the port. CSP prevents the guest from issuing service requests itself.
 */
export async function mountRestrictedClientApp({ artifact, container, broker, hostLocal = null }) {
  // R4: only a broker made by createClientOperationBroker (which always asks the trusted consent host)
  // is mounted. There is no exported way to register another object.
  if (!verifiedArtifacts.has(artifact) || !(container instanceof globalThis.HTMLElement)
      || !canonicalBrokers.has(broker)) throw new TypeError('verified app artifact and trusted host broker required');
  // KOTOBA-968: host-local calls only from createClientHostLocal, for the same descriptor as the broker.
  const local = hostLocal === null ? null : canonicalHostLocals.get(hostLocal);
  if (hostLocal !== null && (!local || local.descriptor !== brokerDescriptors.get(broker))) throw new TypeError('host-local calls must come from createClientHostLocal for the broker descriptor');
  const html = await artifact.blob.text();
  if (!container.isConnected || container.ownerDocument !== globalThis.document || container.getRootNode() !== document || typeof MutationObserver !== 'function')
    throw new TypeError('connected host container and DOM observation required');
  if (html.length > 8388608) throw new Error('app HTML exceeds byte budget');
  const frame = document.createElement('iframe');
  frame.title = 'Restricted Kotoba application';
  frame.sandbox = 'allow-scripts';
  frame.referrerPolicy = 'no-referrer';
  frame.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src \'none\'; script-src \'unsafe-inline\' blob: \'wasm-unsafe-eval\'; style-src \'unsafe-inline\'; img-src data: blob:; media-src blob:; worker-src blob:; frame-src \'none\'; object-src \'none\'; form-action \'none\'; base-uri \'none\'">' + GUEST_PREAMBLE + html;
  let closed = false;
  let loaded = false;
  const lifetime = new AbortController();
  const channel = new MessageChannel();
  const observer = new MutationObserver((records) => {
    if (!frame.isConnected || frame.parentNode !== container || records.some(({ removedNodes }) =>
      Array.from(removedNodes).some((node) => node === frame || node.contains?.(frame)))) close();
  });
  function close() {
    if (closed) return;
    closed = true; observer.disconnect(); lifetime.abort(); channel.port1.close(); frame.remove();
  }
  observer.observe(document, { childList: true, subtree: true });
  // Results that carry bytes are transferred, not copied; every buffer is a fresh copy made by the host.
  const post = (message) => {
    const transfer = [];
    const walk = (value, depth) => {
      if (value instanceof Uint8Array) { if (value.byteOffset === 0 && value.byteLength === value.buffer.byteLength && !transfer.includes(value.buffer)) transfer.push(value.buffer); return; }
      if (depth < 4 && record(value)) for (const child of Object.values(value)) walk(child, depth + 1);
    };
    walk(message, 0);
    channel.port1.postMessage(message, transfer);
  };
  channel.port1.onmessage = async ({ data }) => {
    if (closed) return;
    if (record(data) && data.protocol === CLIENT_LOCAL_PROTOCOL) {
      // KOTOBA-968 host-local call. Errors are fixed codes only (Legal L2).
      if (!exactKeys(data, ['protocol', 'id', 'call', 'args']) || !validName(data.id)) return;
      try {
        if (!local) throw localError('not-declared');
        const result = await local.dispatch(data.call, data.args, lifetime.signal,
          (event) => { if (!closed) channel.port1.postMessage({ protocol: CLIENT_LOCAL_PROTOCOL, ...event }); });
        if (!closed) post({ id: data.id, ok: true, result: result ?? null });
      } catch (error) { if (!closed) channel.port1.postMessage({ id: data.id, ok: false, error: error instanceof ClientLocalError ? error.message : 'unavailable' }); }
      return;
    }
    // A declared binary request body may be a byte array; everything else in an operation message is plain data.
    const body = record(data) && record(data.payload) && record(data.payload.init) && Object.hasOwn(data.payload.init, 'body') ? data.payload.init.body : undefined;
    const bodyFree = body === undefined ? data : { ...data, payload: { ...data.payload, init: { ...data.payload.init, body: null } } };
    if (!plainData(bodyFree) || !(body === undefined || body === null || typeof body === 'string' || isBytes(body) || (record(body) && plainData(body)))
        || !exactKeys(data, ['protocol', 'id', 'selector', 'payload'])
        || data.protocol !== 'kotoba.client.operation.v1' || !validName(data.id)) return;
    try {
      const result = await broker.invoke(data.selector, data.payload, { signal: lifetime.signal });
      if (closed) return;
      if (bodyResults.has(result)) {
        // KOTOBA-968: a declared response body, already bounded by the broker: bytes or text.
        post({ id: data.id, ok: true, status: result.status, headers: { ...result.headers },
          ...(Object.hasOwn(result, 'bytes') ? { bytes: result.bytes } : Object.hasOwn(result, 'stored') ? { stored: { ...result.stored } } : { content: result.content }) });
      } else if (result instanceof Response) {
        // Bridge bounded service data, never the host's transport/credentials.
        const bytes = result.body ? await boundedBytes(result.body, 1048576, 30000, lifetime.signal) : new Uint8Array();
        const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (!closed) channel.port1.postMessage({ id: data.id, ok: true, status: result.status, content });
      } else if (!closed) channel.port1.postMessage({ id: data.id, ok: true, result });
    } catch (error) { if (!closed) channel.port1.postMessage({ id: data.id, ok: false, error: String(error.message).slice(0, 1024) }); }
  };
  frame.addEventListener('load', () => {
    if (closed) return;
    // A later completed navigation replaces the admitted guest. Invalidate its
    // channel and pending work; load does not detect navigation at its start.
    if (loaded) { close(); return; }
    loaded = true;
    frame.contentWindow.postMessage({ protocol: 'kotoba.client.host.v1' }, '*', [channel.port2]);
  });
  container.append(frame);
  return Object.freeze({ close });
}

/** Verify exact descriptor bytes against a host-pinned Ed25519 publisher key.
 * The pinned key/revision/digest are trusted installer inputs, never guest
 * declarations. The signature is over the exact bytes, without re-encoding.
 */
export async function verifySignedClientDescriptor({ bytes, signature, publicKey, pinnedPublicKey, revision, digest, requestedCapabilities = [], appOrigins = globalThis.location?.origin }) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 262144
      || !/^[0-9a-f]{64}$/.test(publicKey) || publicKey !== pinnedPublicKey
      || !/^[0-9a-f]{128}$/.test(signature)) throw new TypeError('descriptor publisher pin or signature is invalid');
  const artifact = await verifyClientArtifact(bytes, { revision, sha256: digest, 'max-bytes': 262144 });
  const snapshot = new Uint8Array(await artifact.blob.arrayBuffer());
  const key = await globalThis.crypto.subtle.importKey('raw', decodeHex(publicKey), 'Ed25519', false, ['verify']);
  if (!await globalThis.crypto.subtle.verify('Ed25519', key, decodeHex(signature), snapshot)) throw new Error('descriptor signature mismatch');
  const runtime = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(snapshot));
  const problems = clientRuntimeProblems(runtime, requestedCapabilities, appOrigins);
  if (problems.length) throw new Error(`invalid signed descriptor: ${JSON.stringify(problems)}`);
  const admitted = Object.freeze({ runtime: freezeClone(runtime), revision, digest, publicKey });
  admittedDescriptors.add(admitted);
  return admitted;
}

// A response that will not be read is cancelled, so its connection and buffered data are released (KOTOBA-159 R2).
function discardBody(response) {
  try { response?.body?.cancel().catch(() => {}); } catch { /* locked or already consumed */ }
}

// FIPS 180-4 SHA-256 with incremental update, for streamed artifacts (WebCrypto has no streaming digest).
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
export function createSha256() {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64); const block = new Uint8Array(64); let used = 0; let total = 0; let done = false;
  function compress(bytes, offset) {
    for (let i = 0; i < 16; i++) { const j = offset + i * 4; w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]; }
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (k + S1 + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += k;
  }
  return Object.freeze({
    update(bytes) {
      if (done || !(bytes instanceof Uint8Array)) throw new TypeError('sha256 update after digest or with non-bytes');
      total += bytes.length; let i = 0;
      if (used) { const take = Math.min(64 - used, bytes.length); block.set(bytes.subarray(0, take), used); used += take; i = take; if (used === 64) { compress(block, 0); used = 0; } }
      for (; i + 64 <= bytes.length; i += 64) compress(bytes, i);
      if (i < bytes.length) { block.set(bytes.subarray(i), 0); used = bytes.length - i; }
    },
    hex() {
      if (done) throw new TypeError('sha256 digest already taken');
      done = true; const bits = total * 8;
      block[used++] = 0x80; if (used > 56) { block.fill(0, used); compress(block, 0); used = 0; }
      block.fill(0, used, 56);
      const high = Math.floor(bits / 0x100000000), low = bits >>> 0;
      block[56] = high >>> 24; block[57] = high >>> 16; block[58] = high >>> 8; block[59] = high;
      block[60] = low >>> 24; block[61] = low >>> 16; block[62] = low >>> 8; block[63] = low;
      compress(block, 0);
      return Array.from(h, (x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
    },
  });
}

const ARTIFACT_STREAM_IDLE_MS = 60000;
const plainSinkResult = (value) => (value === undefined ? null : (plainData(value) ? freezeClone(value) : null));

/** Stream a declared host-stream artifact into a host sink. The sink receives byte copies; it is
 * closed only after the whole body matches the declared SHA-256 within the byte budget, and is
 * aborted on any mismatch, overrun, idle timeout, cancellation or read error. */
async function streamArtifact(response, declaration, sinkFactory, selector, signal) {
  if (!response.body) throw new Error('artifact response has no readable body');
  const sink = await sinkFactory(Object.freeze({ selector, artifact: freezeClone(declaration) }));
  if (!sink || typeof sink.write !== 'function' || typeof sink.close !== 'function' || typeof sink.abort !== 'function') {
    discardBody(response); throw new TypeError('artifact sink must provide write, close and abort');
  }
  const reader = response.body.getReader();
  const hash = createSha256(); let bytes = 0; let finished = false;
  const fail = async (reason) => {
    if (finished) return; finished = true;
    try { await reader.cancel(); } catch { /* already closed */ }
    try { await sink.abort(reason); } catch { /* the host cleans up on its own failure */ }
  };
  let timer; let onAbort;
  const stalled = () => new Promise((_, reject) => { clearTimeout(timer); timer = setTimeout(() => reject(new Error('artifact stream idle deadline exceeded')), ARTIFACT_STREAM_IDLE_MS); });
  const cancelled = signal && new Promise((_, reject) => {
    onAbort = () => reject(new Error('client operation cancelled'));
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
  try {
    while (true) {
      const { done, value } = await Promise.race(cancelled ? [reader.read(), stalled(), cancelled] : [reader.read(), stalled()]);
      if (done) break;
      bytes += value.byteLength;
      if (bytes > declaration['max-bytes']) { await fail('byte-budget'); throw new Error('artifact exceeds declared byte budget'); }
      const copy = new Uint8Array(value);
      hash.update(copy);
      await sink.write(copy);
    }
    const sha256 = hash.hex();
    if (sha256 !== declaration.sha256) { await fail('digest-mismatch'); throw new Error('artifact digest mismatch; execution refused'); }
    finished = true;
    const closed = await sink.close(Object.freeze({ sha256, bytes, revision: declaration.revision }));
    return Object.freeze({ verified: true, sha256, bytes, revision: declaration.revision, sink: plainSinkResult(closed) });
  } catch (error) {
    await fail(String(error?.message ?? 'artifact stream failed').slice(0, 120));
    throw error;
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', onAbort);
  }
}

// KOTOBA-968: the body of an operation that declares response-body. A declared Content-Length over the limit is refused
// before reading; otherwise the body is read up to the limit and the stream is cancelled past it.
const BYTES_RESPONSE_HEADERS = ['content-type', 'content-length', 'content-range', 'etag', 'last-modified'];
const bodyResults = new WeakSet();
async function boundedBodyResponse(response, limits, signal) {
  const maxBytes = limits['max-response-bytes'];
  const declared = response.headers?.get?.('content-length');
  if (declared !== null && declared !== undefined && /^\d+$/.test(declared) && Number(declared) > maxBytes) {
    discardBody(response); throw new Error('response exceeds declared byte budget');
  }
  let bytes;
  try { bytes = response.body ? await boundedBytes(response.body, maxBytes, limits['timeout-ms'], signal) : new Uint8Array(); }
  catch (error) { discardBody(response); throw String(error?.message).includes('byte budget') ? new Error('response exceeds declared byte budget') : error; }
  const headers = {};
  for (const name of BYTES_RESPONSE_HEADERS) { const value = response.headers?.get?.(name); if (typeof value === 'string') headers[name] = value.slice(0, 512); }
  let content = null;
  if (limits.response === 'text') {
    try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new Error('response is not UTF-8 text'); }
  }
  const result = Object.freeze({ status: response.status, ok: response.ok === true, headers: Object.freeze(headers),
    ...(content === null ? { bytes } : { content }) });
  bodyResults.add(result);
  return result;
}

// KOTOBA-968: bodies by reference. A request body names stored values of this app: { 'host-local': { store,
// keys } } (in order). Before consent only their sizes and versions are read (no value is decrypted), and the total
// is checked against max-request-bytes. After consent each value is read, checked against the version that was
// approved and streamed into the request one at a time, so the whole body is never held in memory (Yataverse
// review (c)). A value that changed after approval stops the request.
async function planStoredBody(link, body, maxBytes) {
  const ref = record(body) ? body['host-local'] : null;
  if (!exactKeys(body, ['host-local']) || !exactKeys(ref, ['store', 'keys']) || !link.declaration.stores.includes(ref.store)
      || !Array.isArray(ref.keys) || ref.keys.length === 0 || ref.keys.length > 4096 || !ref.keys.every(validStorageKey)) {
    throw new TypeError('a stored request body names a declared store and its keys');
  }
  const names = ref.keys.map((key) => `${ref.store}/${key}`);
  const usage = await link.core.run(() => link.core.load());
  let bytes = 0;
  const versions = [];
  for (const full of names) {
    if (!usage.has(full)) throw new Error('a stored request body value was not found');
    bytes += usage.get(full).bytes;
    versions.push(usage.get(full).version);
  }
  if (bytes > maxBytes) throw new Error('body exceeds declared byte budget');
  return Object.freeze({ names: Object.freeze(names), versions: Object.freeze(versions), bytes, store: ref.store, keys: Object.freeze([...ref.keys]) });
}
// Can this engine send a ReadableStream as a request body (duplex 'half')? WebKit cannot. Chromium can, but only
// over HTTP/2 or later, which the host attests with uploadStreams.
function requestStreamsSupported() {
  try {
    let duplexAccessed = false;
    const probe = new Request('https://upload-stream.invalid/', { method: 'POST', body: new ReadableStream(), get duplex() { duplexAccessed = true; return 'half'; } });
    return duplexAccessed && !probe.headers.has('content-type');
  } catch { return false; }
}
// After consent: read each value, check it against the approved version, then stream it (one value at a time)
// or buffer it in the host (bounded by max-request-bytes and CLIENT_UPLOAD_BUFFER_MAX), as chosen before consent.
async function storedBodyRequest(approved, plan, link, maxBytes) {
  const readValue = async (index) => {
    let found;
    try { found = await link.core.run(() => link.core.read(plan.names[index])); } catch { throw new Error('a stored request body could not be read'); }
    if (!found || found.version !== plan.versions[index]) throw new Error('a stored request body changed after approval');
    return found.value;
  };
  const init = { method: approved.method, headers: approved.headers, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: approved.redirect, mode: 'cors', cache: 'no-store', signal: approved.signal };
  if (plan.upload === 'buffer') {
    const parts = []; let sent = 0;
    for (let index = 0; index < plan.names.length; index++) {
      if (approved.signal?.aborted) throw new Error('client operation cancelled');
      const value = await readValue(index);
      sent += value.byteLength;
      if (sent > maxBytes || sent > CLIENT_UPLOAD_BUFFER_MAX) throw new Error('body exceeds declared byte budget');
      parts.push(value);
    }
    return new Request(approved.url, { ...init, body: new Blob(parts) });
  }
  let next = 0; let sent = 0;
  const stream = new ReadableStream({
    async pull(controller) {
      if (approved.signal?.aborted) { controller.error(new Error('client operation cancelled')); return; }
      if (next >= plan.names.length) { controller.close(); return; }
      try {
        const value = await readValue(next++);
        sent += value.byteLength;
        if (sent > maxBytes) throw new Error('body exceeds declared byte budget');
        controller.enqueue(value);
      } catch (error) { controller.error(error); }
    },
  }, { highWaterMark: 0 });
  return new Request(approved.url, { ...init, body: stream, duplex: 'half' });
}
function storedBodyTarget(link, target) {
  if (!exactKeys(target, ['store', 'key']) || !link.declaration.stores.includes(target.store) || !validStorageKey(target.key) || target.key.length > 1000) {
    throw new TypeError('store-response names a declared store and a key');
  }
  return Object.freeze({ store: target.store, key: target.key });
}
// A response written to storage: chunks of max-value-bytes under `${key}/000000`, …, then a manifest at `key`
// (the commit marker: { schema, bytes, chunks, sha256, content-type }). Over the limit, at the deadline, on
// cancellation or a failed write, the stream is cancelled and the chunks written so far are deleted.
async function storeBodyResponse(response, limits, link, target, signal) {
  const maxBytes = limits['max-response-bytes'];
  const declared = response.headers?.get?.('content-length');
  if (declared !== null && declared !== undefined && /^\d+$/.test(declared) && Number(declared) > maxBytes) { discardBody(response); throw new Error('response exceeds declared byte budget'); }
  const storage = link.declaration.storage;
  const chunkSize = storage['max-value-bytes'];
  const written = []; const hash = createSha256(); let total = 0; let buffer = new Uint8Array(0);
  const write = async (full, value) => { await link.core.run(() => link.core.commit([{ put: { key: full, value } }], storage)); };
  const flush = async (chunk) => {
    const full = `${target.store}/${target.key}/${String(written.length).padStart(6, '0')}`;
    await write(full, chunk); written.push(full);
  };
  const reader = response.body ? response.body.getReader() : null;
  let timer; let onAbort;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('body deadline exceeded')), limits['timeout-ms']); });
  const cancelled = signal && new Promise((_, reject) => { onAbort = () => reject(new Error('client operation cancelled')); signal.addEventListener('abort', onAbort, { once: true }); if (signal.aborted) onAbort(); });
  try {
    while (reader) {
      const { done, value } = await Promise.race(cancelled ? [reader.read(), deadline, cancelled] : [reader.read(), deadline]);
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new Error('response exceeds declared byte budget');
      hash.update(value);
      const joined = new Uint8Array(buffer.byteLength + value.byteLength); joined.set(buffer); joined.set(value, buffer.byteLength); buffer = joined;
      while (buffer.byteLength >= chunkSize) { const chunk = buffer.slice(0, chunkSize); buffer = buffer.slice(chunkSize); await flush(chunk); }
    }
    if (buffer.byteLength > 0 || written.length === 0) await flush(buffer);
    const sha256 = hash.hex();
    const manifest = { schema: 'kotoba.host-local.stored-body.v1', bytes: total, chunks: written.length, sha256, 'content-type': (response.headers?.get?.('content-type') ?? '').slice(0, 128) };
    await write(`${target.store}/${target.key}`, new TextEncoder().encode(JSON.stringify(manifest)));
    const headers = {};
    for (const name of BYTES_RESPONSE_HEADERS) { const value = response.headers?.get?.(name); if (typeof value === 'string') headers[name] = value.slice(0, 512); }
    const result = Object.freeze({ status: response.status, ok: response.ok === true, headers: Object.freeze(headers),
      stored: Object.freeze({ store: target.store, key: target.key, bytes: total, chunks: written.length, sha256 }) });
    bodyResults.add(result);
    return result;
  } catch (error) {
    try { await reader?.cancel(); } catch { /* already closed */ }
    discardBody(response);
    if (written.length) { try { await link.core.run(() => link.core.commit(written.map((key) => ({ delete: { key } })), storage)); } catch { /* left for the app's orphan sweep */ } }
    throw error instanceof ClientLocalError ? new Error(`stored response failed: ${error.message}`) : error;
  } finally { clearTimeout(timer); if (onAbort) signal.removeEventListener('abort', onAbort); }
}

async function boundedArtifact(response, declaration) {
  if (!response.body) throw new Error('artifact response has no readable body');
  return verifyClientArtifact(await boundedBytes(response.body, declaration['max-bytes'], 120000), declaration);
}

async function boundedBytes(stream, maxBytes, deadlineMs, signal) {
  if (signal?.aborted) throw new Error('client operation cancelled');
  const reader = stream.getReader();
  const chunks = []; let size = 0;
  let timer, onAbort;
  const deadline = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('body snapshot deadline exceeded')), deadlineMs); });
  const cancelled = signal && new Promise((resolve, reject) => {
    onAbort = () => reject(new Error('client operation cancelled'));
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
  try {
    while (true) {
      const { done, value } = await Promise.race(cancelled ? [reader.read(), deadline, cancelled] : [reader.read(), deadline]);
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error('body exceeds declared byte budget');
      chunks.push(value);
    }
  } catch (error) { reader.cancel().catch(() => {}); throw error; }
  finally { clearTimeout(timer); if (onAbort) signal.removeEventListener('abort', onAbort); try { reader.releaseLock(); } catch { /* cancelled pending read */ } }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

// Finding 9: a technical summary of what will be sent, for the 詳細 disclosure only. Field names are
// shown as data; the plain-word categories on the first screen come from the descriptor, never from here.
// Synchronous (the incremental SHA-256 below), so showing the dialog takes no extra task.
function payloadSummary(bytes, contentType, headerNames = null) {
  let text = null;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = null; }
  let fields = [];
  if (text !== null && text.length > 0) {
    if (/json/i.test(contentType)) {
      try { const parsed = JSON.parse(text); if (record(parsed)) fields = Object.keys(parsed); } catch { /* not JSON */ }
    } else if (/application\/x-www-form-urlencoded/i.test(contentType)) {
      fields = [...new Set(new URLSearchParams(text).keys())];
    }
  }
  return Object.freeze({
    contentType, bytes: bytes.byteLength, sha256: (() => { const h = createSha256(); h.update(bytes); return h.hex(); })(),
    fields: Object.freeze(fields.slice(0, 64)), text, headers: headerNames ? Object.freeze(headerNames) : null,
  });
}

// D2: a scoped peer operation (snapshot CID, transfer bound, listener, read-back) is enforced by the host
// adapter, not by the broker. The adapter must say so: `{ handle, scopeEnforcement: { schema, enforces,
// 'max-transfer-bytes' } }`. A plain function is refused for a scoped operation. The declaration is a
// claim; `verifyPeerAdapterScopeConformance` is the test each host runs and records to back it.
function scopeKeysFor(endpoint) {
  return endpoint.action === 'receive-snapshot'
    ? ['snapshot-cid', 'max-transfer-bytes', 'listen-address', 'receive-ms', 'allow-read-back']
    : ['snapshot-cid', 'max-transfer-bytes'];
}
function scopedPeerAdapterProblem(entry, endpoint) {
  if (!record(entry) || typeof entry.handle !== 'function') return 'scoped peer adapter must be { handle, scopeEnforcement }';
  const declared = entry.scopeEnforcement;
  if (!exactKeys(declared, ['schema', 'enforces', 'max-transfer-bytes']) || declared.schema !== PEER_SCOPE_ENFORCEMENT_SCHEMA
      || !Array.isArray(declared.enforces) || !scopeKeysFor(endpoint).every((key) => declared.enforces.includes(key))) {
    return 'peer adapter does not declare enforcement of this scope';
  }
  if (!Number.isSafeInteger(declared['max-transfer-bytes']) || declared['max-transfer-bytes'] < 1
      || declared['max-transfer-bytes'] > PEER_TRANSFER_MAX_BYTES) return 'peer adapter transfer bound is invalid';
  if (!(endpoint.scope['max-transfer-bytes'] <= declared['max-transfer-bytes'])) return 'transfer scope exceeds what the peer adapter enforces';
  return null;
}

/** Host-adapter conformance check for scoped peer operations (KOTOBA-159 D2). Hosts must run it in their
 * own test suite against their real adapter and a fixture peer, and record the report with the runtime
 * digest they vendor. Each `violations` payload must be rejected by the adapter; `inScope` must succeed.
 * Required violation cases: `snapshot-cid` (a different snapshot), `max-transfer-bytes` (a transfer over
 * the bound) and, for receive-snapshot with allow-read-back false, `allow-read-back`. */
export async function verifyPeerAdapterScopeConformance(adapter, { operation, inScope, violations = {}, timeoutMs = 10000 } = {}) {
  const results = [];
  const endpoint = operation?.endpoint;
  const fail = (name, message) => { results.push(Object.freeze({ case: name, passed: false, message })); };
  if (!record(endpoint) || endpoint.transport !== 'libp2p' || !record(endpoint.scope)
      || clientPeerEndpointProblems(endpoint, { scope: operation.scope }).length) {
    fail('operation', 'a valid scoped libp2p operation is required');
  } else {
    const problem = scopedPeerAdapterProblem(adapter, endpoint);
    results.push(Object.freeze({ case: 'declaration', passed: problem === null, message: problem ?? 'declared' }));
    const required = ['snapshot-cid', 'max-transfer-bytes', ...(endpoint.action === 'receive-snapshot' && endpoint.scope['allow-read-back'] === false ? ['allow-read-back'] : [])];
    for (const key of required) if (!record(violations) || !Object.hasOwn(violations, key)) fail(key, 'violation case not supplied');
    const frozen = freezeClone(operation);
    const run = async (payload) => {
      const controller = new AbortController();
      let timer;
      try {
        return await Promise.race([
          Promise.resolve().then(() => adapter.handle({ operation: frozen, payload: freezeClone(payload), signal: controller.signal })),
          new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('conformance case timed out')); }, timeoutMs); }),
        ]);
      } finally { clearTimeout(timer); }
    };
    if (problem === null && typeof adapter?.handle === 'function') {
      for (const [key, payload] of Object.entries(record(violations) ? violations : {})) {
        try { await run(payload); fail(key, 'adapter accepted a payload outside the declared scope'); }
        catch (error) {
          const timedOut = String(error?.message) === 'conformance case timed out';
          results.push(Object.freeze({ case: key, passed: !timedOut, message: timedOut ? 'timed out instead of refusing' : 'refused' }));
        }
      }
      try { await run(inScope); results.push(Object.freeze({ case: 'in-scope', passed: true, message: 'accepted' })); }
      catch (error) { fail('in-scope', `adapter refused an in-scope payload: ${String(error?.message).slice(0, 200)}`); }
    }
  }
  return Object.freeze({
    schema: 'kotoba.peer-scope-conformance.v1', conformant: results.length > 0 && results.every((r) => r.passed),
    results: Object.freeze(results),
  });
}

/** Trusted host owns eligibility/handlers and exposes only bounded invoke to
 * its isolated guest. HTTP transport is the captured browser fetch, not an
 * app-supplied adapter. Changing a callback to return true cannot grant access.
 * The older approvedOperations name is an eligibility ceiling, never consent.
 * One request at a time is snapshotted and shown (R3): a second invoke while one is being snapshotted
 * or awaits consent is refused at once, before its body is read.
 */
export function createClientOperationBroker(options) {
  const { runtime, requestedCapabilities = [], approvedOperations = [], hostSupportedOperations = [], browserAdapters = {}, peerAdapters = {}, artifactSinks = {}, consentHost, app = null, hostLocal = null, uploadStreams = false } = options;
  // uploadStreams: the host attests that its declared targets accept streamed request bodies (HTTP/2 or later)
  // and that its engine supports them. Without it, a stored request body is buffered (up to 256 MiB).
  if (typeof uploadStreams !== 'boolean') throw new TypeError('uploadStreams must be a boolean');
  // Host-supplied app identity for the dialog (from the host's own registry, not the guest):
  // { name, provider, 'privacy-policy' }. A missing field leaves its line out of the dialog.
  if (app !== null && !(record(app) && Object.keys(app).every((key) => ['name', 'provider', 'privacy-policy'].includes(key))
      && (!Object.hasOwn(app, 'name') || plainWords(app.name, 80)) && (!Object.hasOwn(app, 'provider') || plainWords(app.provider, 120))
      && (!Object.hasOwn(app, 'privacy-policy') || validHttpsUrl(app['privacy-policy'])))) throw new TypeError('invalid app identity');
  const appIdentity = app === null ? null : freezeClone(app);
  if (Object.hasOwn(options, 'confirmOperation') || Object.hasOwn(options, 'serviceAdapters')) throw new TypeError('caller-supplied confirmation and HTTP adapters are not authority');
  const confirm = consentHosts.get(consentHost);
  if (!confirm) throw new TypeError('a canonical trusted consent host is required');
  const descriptor = freezeClone(runtime);
  const problems = clientRuntimeProblems(descriptor, requestedCapabilities);
  if (problems.length) throw new TypeError(`invalid client runtime descriptor: ${JSON.stringify(problems)}`);
  const operations = effectiveClientOperations(descriptor, { requestedCapabilities, approvedOperations, hostSupportedOperations });
  const bySelector = new Map(operations.map((operation) => [operationSelector(operation), operation]));
  // Capture supported browser handlers before the guest runs. Reassigning the
  // caller's map during consent cannot change the operation that will execute.
  const handlers = new Map(operations.filter((op) => Object.hasOwn(op.endpoint, 'browser-action'))
    .map((op) => [operationSelector(op), serviceAdapter(browserAdapters, op.service, op.operation)]));
  // Unscoped peer operations take a handler function; scoped ones a declared adapter (D2).
  const peerHandlers = new Map(operations.filter((op) => op.endpoint.transport === 'libp2p' || op.endpoint.transport === 'nearby')
    .map((op) => {
      const entry = serviceAdapter(peerAdapters, op.service, op.operation);
      if (!op.endpoint.scope) return [operationSelector(op), { handle: entry, problem: typeof entry === 'function' ? null : 'peer operation is not host-supported' }];
      const problem = scopedPeerAdapterProblem(entry, op.endpoint);
      return [operationSelector(op), { handle: problem ? null : entry.handle.bind(entry), problem }];
    }));
  // Host sinks for streamed artifacts, captured before any guest runs, like browser handlers.
  const sinks = new Map(operations.filter((op) => hostStreamArtifact(op.artifact))
    .map((op) => [operationSelector(op), serviceAdapter(artifactSinks, op.service, op.operation)]));
  // KOTOBA-968: bodies by reference read from / write to this app's host-local storage only.
  const storageLink = hostLocal === null ? null : canonicalHostLocals.get(hostLocal)?.storage ?? null;
  // KOTOBA-974: OAuth sessions held by this app's host-local handle (tokens and DPoP key stay in the host).
  const keyLink = hostLocal === null ? null : canonicalHostLocals.get(hostLocal)?.keys ?? null;
  if (hostLocal !== null && (canonicalHostLocals.get(hostLocal)?.descriptor !== canonical(descriptor))) throw new TypeError('hostLocal must come from createClientHostLocal for this descriptor');
  const fetchRequest = globalThis.fetch.bind(globalThis);
  let slotTaken = false;
  let inflightBytes = 0; let referenceBytes = 0;
  const broker = Object.freeze({
    operations: Object.freeze(operations),
    async invoke(selector, payload, { signal } = {}) {
      if (signal !== undefined && !(signal instanceof AbortSignal)) throw new TypeError('invalid operation signal');
      if (signal?.aborted) throw new Error('client operation cancelled');
      const operation = bySelector.get(JSON.stringify([selector?.capability, selector?.service, selector?.operation]));
      if (!operation) throw new Error('client operation is not eligible and supported');
      // JUN-1575: the page broker never runs a host-executed operation; the desktop host runs it after
      // createClientDesktopConsentSurface has shown the card and the host ledger has consumed the approval.
      if (operation.endpoint.transport === 'ssh') throw new Error('ssh operations are run by the desktop host, not the page broker');
      if (operation.endpoint.transport === 'https') throw new Error('app update operations are run by the desktop host, not the page broker');
      if (operation.endpoint.transport === 'native-process') throw new Error('agent operations are run by the desktop host, not the page broker');
      const nearbyEndpoint = operation.endpoint.transport === 'nearby' ? operation.endpoint : null;
      // Both peer kinds run through the host adapter with the same budgets, deadline and abort signal.
      const peerEndpoint = operation.endpoint.transport === 'libp2p' || nearbyEndpoint ? operation.endpoint : null;
      const userSelectedApp = operation.endpoint.recipient === USER_SELECTED_APP;
      const endpointOrigin = nearbyEndpoint ? 'nearby device (discovered locally)' : peerEndpoint ? `libp2p:${peerEndpoint['peer-id']}`
        : userSelectedApp ? USER_SELECTED_APP_LABEL
        : operation.endpoint.recipient === BROWSER_PUSH_PROVIDER ? BROWSER_PUSH_PROVIDER_LABEL : operation.endpoint.origin;
      if (endpointOrigin === globalThis.location?.origin) throw new Error('service endpoint must be distinct from the app origin');
      const browserAction = operation.endpoint['browser-action'];
      // R3: take the broker's single slot before any payload or body is read.
      if (slotTaken) throw new Error('another client operation is awaiting consent');
      // KOTOBA-968: a binary operation reserves its declared request + response bytes before any body is read.
      const bytesLimits = bodyLimits(operation);
      // Bodies by reference have their own budget (one 1 GiB transfer at a time); the rest share 32 MiB.
      const byReference = (kind) => operation[kind] === 'host-local';
      const reserved = bytesLimits ? (byReference('request-body') ? 0 : bytesLimits['max-request-bytes'] ?? 0) + (byReference('response-body') ? 0 : bytesLimits['max-response-bytes'] ?? 0) : 0;
      const referenced = bytesLimits ? (byReference('request-body') ? bytesLimits['max-request-bytes'] : 0) + (byReference('response-body') ? bytesLimits['max-response-bytes'] : 0) : 0;
      if (reserved > 0 && inflightBytes + reserved > BYTES_INFLIGHT_MAX) throw new Error('the byte budget for binary operations is in use');
      if (referenced > 0 && referenceBytes + referenced > CLIENT_REFERENCE_BODY_MAX) throw new Error('the byte budget for stored bodies is in use');
      if (referenced > 0 && !storageLink) throw new Error('host-local storage is not available to this broker');
      slotTaken = true; inflightBytes += reserved; referenceBytes += referenced;
      let storedBody = null; let storeTarget = null; let oauthSession = null;
      try {
        let approvedPayload; let request = null; let summary = null;
        try {
          if (peerEndpoint) {
            const peerHandler = peerHandlers.get(operationSelector(operation));
            if (peerHandler?.problem) throw new Error(peerHandler.problem);
            if (peerEndpoint.scope && !(peerEndpoint.scope['max-transfer-bytes'] <= PEER_TRANSFER_MAX_BYTES)) throw new Error('transfer scope exceeds the runtime bound');
            if (!plainData(payload)) throw new TypeError('peer operation requires bounded plain data');
            const json = canonical(payload);
            const encoded = typeof json === 'string' ? new TextEncoder().encode(json) : null;
            if (!encoded || encoded.length > peerEndpoint['max-request-bytes']) throw new Error('peer operation payload exceeds budget');
            approvedPayload = freezeClone(JSON.parse(json));
            if (nearbyEndpoint) {
              const problem = nearbyPayloadProblem(nearbyEndpoint, approvedPayload);
              if (problem) throw new TypeError(problem);
            }
            summary = payloadSummary(encoded, 'application/json');
          } else if (browserAction) {
            const handler = handlers.get(operationSelector(operation));
            if (typeof handler !== 'function') throw new Error('browser operation is not host-supported');
            // Browser API parameters must be bounded, plain JSON data. Functions,
            // streams, getters and mutable shared/transfer buffers are not a rail.
            if (!plainData(payload)) throw new TypeError('browser operation requires bounded plain data');
            const json = canonical(payload);
            if (typeof json !== 'string' || json.length > 65536) throw new Error('browser operation payload exceeds budget');
            approvedPayload = freezeClone(JSON.parse(json));
            summary = payloadSummary(new TextEncoder().encode(json), 'application/json');
          } else {
            request = endpointRequest(payload, endpointOrigin);
            if (!request || request.hasCredentials || !endpointRequestMatches(operation.endpoint, payload, endpointOrigin)) throw new Error('request does not match declared service method/path/query');
            // The target of a stored response is checked, and shown, before consent.
            if (record(payload) && Object.hasOwn(payload, 'store-response') !== byReference('response-body')) throw new TypeError('store-response is required exactly when the response body is declared host-local');
            if (byReference('response-body')) storeTarget = storedBodyTarget(storageLink, payload['store-response']);
            if (byReference('request-body')) {
              storedBody = await planStoredBody(storageLink, payload?.init?.body, bytesLimits['max-request-bytes']);
              // Choose how the body will be sent now, so the request never fails after consent for a reason known before it.
              const upload = uploadStreams && requestStreamsSupported() ? 'stream' : bytesLimits['max-request-bytes'] <= CLIENT_UPLOAD_BUFFER_MAX ? 'buffer' : null;
              if (!upload) throw new Error('this host cannot stream an upload, and the declared body is larger than it buffers');
              storedBody = Object.freeze({ ...storedBody, upload });
            }
            // KOTOBA-974: an OAuth-authorized request names its host session; the guest never sets the token or proof.
            if (operation.oauth) {
              if (!keyLink || byReference('request-body')) throw new Error('an OAuth session is not available to this broker');
              try { oauthSession = oauthSessionFor(keyLink, signal, payload?.session, operation.oauth); } catch { throw new Error('the OAuth session is not valid for this app'); }
            }
            const captured = await prepareRequest(operation, payload, signal, storedBody);
            if (operation.oauth && (captured.headers.has('authorization') || captured.headers.has('dpop'))) throw new Error('the host adds the OAuth authorization; the app may not');
            approvedPayload = captured.snapshot;
            request = endpointRequest(approvedPayload, endpointOrigin);
            if (!request || request.hasCredentials || !endpointRequestMatches(operation.endpoint, approvedPayload, endpointOrigin)) throw new Error('request scope changed while snapshotting');
            summary = storedBody
              ? Object.freeze({ contentType: captured.headers.get('content-type') ?? '', bytes: storedBody.bytes, sha256: null, fields: Object.freeze([]), text: null, headers: Object.freeze([...captured.headers.keys()]) })
              : payloadSummary(captured.body ?? new Uint8Array(), captured.headers.get('content-type') ?? '', [...captured.headers.keys()]);
          }
          if (hostStreamArtifact(operation.artifact) && typeof sinks.get(operationSelector(operation)) !== 'function') {
            throw new Error('artifact sink is not host-supported');
          }
          if (signal?.aborted) throw new Error('client operation cancelled');
          const allowed = await confirm(Object.freeze({
            profile: descriptor.profile, app: appIdentity, disclosure: operation.disclosure, scope: operation.scope ?? null, payload: summary,
            capability: operation.capability, service: operation.service, operation: operation.operation,
            endpointOrigin, userSelectedApp, peerEndpoint: nearbyEndpoint ? null : peerEndpoint, browserAction, endpointMethod: request?.method ?? null,
            nearbyEndpoint, nearbyBearer: nearbyEndpoint ? approvedPayload.bearer : null, nearbyPeer: nearbyEndpoint ? (approvedPayload.peer ?? null) : null,
            endpointPath: request?.path ?? null, endpointSearch: request?.search ?? '',
            dataCategories: operation['data-categories'], redirectOrigins: Object.freeze([...(operation['redirect-origins'] ?? [])]),
            artifact: operation.artifact ? freezeClone(operation.artifact) : null, bytes: bytesLimits,
            storedBody: storedBody ? Object.freeze({ store: storedBody.store, keys: storedBody.keys, bytes: storedBody.bytes, upload: storedBody.upload }) : null,
            storeResponse: storeTarget ? Object.freeze({ store: storeTarget.store, key: storeTarget.key }) : null,
            oauthSession: oauthSession ? operation.oauth : null,
          }), signal);
          if (signal?.aborted) throw new Error('client operation cancelled');
          if (allowed !== true) throw new Error('client operation was not approved');
        } finally {
          slotTaken = false;
        }
        if (peerEndpoint) {
          const peerHandle = peerHandlers.get(operationSelector(operation)).handle;
          const controller = new AbortController();
          let rejectCancelled;
          const cancelled = new Promise((_, reject) => { rejectCancelled = reject; });
          const abort = () => { controller.abort(); rejectCancelled(new Error('peer operation cancelled or timed out')); };
          signal?.addEventListener('abort', abort, { once: true });
          const timeout = setTimeout(abort, peerEndpoint['timeout-ms']);
          try {
            if (signal?.aborted) abort();
            const result = await Promise.race([
              Promise.resolve().then(() => {
                if (controller.signal.aborted) throw new Error('peer operation cancelled');
                return peerHandle({ operation, payload: approvedPayload, signal: controller.signal });
              }), cancelled,
            ]);
            if (!plainData(result)) throw new Error('peer response must be bounded plain data');
            const json = canonical(result);
            if (typeof json !== 'string' || new TextEncoder().encode(json).length > peerEndpoint['max-response-bytes']) throw new Error('peer response exceeds budget');
            return freezeClone(JSON.parse(json));
          } finally {
            clearTimeout(timeout); signal?.removeEventListener('abort', abort);
          }
        }
        if (browserAction) return handlers.get(operationSelector(operation))({ operation, payload: approvedPayload });
        // No init: the approved Request already carries its signal, referrer policy and options. A body by
        // reference is streamed from storage now, one value at a time (Yataverse review (c)).
        let result;
        if (oauthSession) {
          // After consent the host adds `Authorization: DPoP <token>` and a fresh ES256 proof (htm, htu, ath, nonce),
          // retrying once when the server asks for a DPoP nonce (RFC 9449).
          const base = approvedPayload.input;
          const body = base.body ? new Uint8Array(await base.clone().arrayBuffer()) : null;
          const authorized = async () => {
            const headers = new Headers(base.headers);
            headers.set('authorization', `DPoP ${oauthSession.access}`);
            headers.set('dpop', await dpopProof(oauthSession, base.method, base.url, oauthSession.access));
            return new Request(base.url, { method: base.method, headers, ...(body ? { body } : {}), credentials: 'omit', referrerPolicy: 'no-referrer', redirect: base.redirect, mode: 'cors', cache: 'no-store', signal: base.signal });
          };
          result = await fetchRequest(await authorized());
          const nonce = result.headers.get('dpop-nonce');
          if (result.status === 401 && nonce && /^[\x21-\x7e]{1,256}$/.test(nonce) && /use_dpop_nonce/.test(result.headers.get('www-authenticate') ?? '')) {
            oauthSession.nonces.set(new URL(base.url).origin, nonce);
            discardBody(result);
            result = await fetchRequest(await authorized());
          } else if (nonce && /^[\x21-\x7e]{1,256}$/.test(nonce)) oauthSession.nonces.set(new URL(base.url).origin, nonce);
        } else result = await fetchRequest(storedBody ? await storedBodyRequest(approvedPayload.input, storedBody, storageLink, bytesLimits['max-request-bytes']) : approvedPayload.input);
        if (signal?.aborted) { discardBody(result); throw new Error('client operation cancelled'); }
        if (result.type === 'opaqueredirect' || (result.status >= 300 && result.status < 400) || !result.url) { discardBody(result); throw new Error('service response redirect could not be verified'); }
        const responseOrigin = new URL(result.url).origin;
        if (![endpointOrigin, ...(operation['redirect-origins'] ?? [])].some((origin) => redirectOriginAllows(origin, responseOrigin))) { discardBody(result); throw new Error('service response redirect origin is not declared'); }
        if (operation.artifact) {
          if (!result.ok) { discardBody(result); throw new Error('artifact download failed'); }
          if (hostStreamArtifact(operation.artifact)) {
            return streamArtifact(result, operation.artifact, sinks.get(operationSelector(operation)), Object.freeze({ capability: operation.capability, service: operation.service, operation: operation.operation }), signal);
          }
          return boundedArtifact(result, operation.artifact);
        }
        if (storeTarget) return storeBodyResponse(result, bytesLimits, storageLink, storeTarget, signal);
        if (bytesLimits?.response) return boundedBodyResponse(result, bytesLimits, signal);
        return result;
      } finally {
        inflightBytes -= reserved; referenceBytes -= referenced;
      }
    },
  });
  canonicalBrokers.add(broker);
  brokerDescriptors.set(broker, canonical(descriptor));
  return broker;
}

// ---- KOTOBA-968: host-local calls for restricted-wasm-v1 guests (storage, device.save) ----
// A host-local call never reaches the network. Storage needs no consent (nothing leaves the device, Legal
// 2026-11-22); device.save asks the trusted host prompt and runs only inside its trusted click.
// Guest protocol: { protocol: 'kotoba.client.local.v1', id, call, args } -> { id, ok: true, result } or
// { id, ok: false, error } with a fixed code. A code never carries a key, value, file name or content (L2).
export const CLIENT_LOCAL_PROTOCOL = 'kotoba.client.local.v1';
export const CLIENT_LOCAL_ERRORS = Object.freeze(['not-declared', 'invalid-key', 'invalid-arguments', 'not-found', 'key-exists',
  'version-conflict', 'too-large', 'quota-exceeded', 'busy', 'unavailable', 'not-approved']);
// Calls this runtime implements. A declared call outside this list is refused as not-declared.
const LOCAL_IMPLEMENTED = new Set(CLIENT_HOST_LOCAL_CALLS);
const KEY_CALL = (call) => call.startsWith('keys.') || call.startsWith('crypto.');
class ClientLocalError extends Error {}
const localError = (code) => new ClientLocalError(code);
const admittedDescriptors = new WeakSet();
const canonicalHostLocals = new WeakMap();
const brokerDescriptors = new WeakMap();
const STORAGE_PENDING_MAX = 16;
// Total bytes the queued calls of one app may hold at once (Yataverse review (b)): two full batches.
const STORAGE_PENDING_BYTES_MAX = 2 * 4 * 16777216;
const BATCH_OPS_MAX = 1000;
const BATCH_BYTES_MAX = 4 * CLIENT_PORT_BYTES_MAX;
const LIST_LIMIT_MAX = 1000;
const WATCHES_MAX = 16;
// Change notices per app id: every mount of the app in this document, and (BroadcastChannel) the host's
// other tabs of the same origin. A notice names the store and keys only, never a value.
const localWatchers = new Map();
const localChannels = new Map();
function changeChannel(appId) {
  if (typeof globalThis.BroadcastChannel !== 'function') return null;
  if (!localChannels.has(appId)) {
    const channel = new globalThis.BroadcastChannel(`kotoba.client.local.v1:${appId}`);
    channel.onmessage = ({ data }) => { if (record(data) && Array.isArray(data.keys)) deliverChange(appId, data.keys, true); };
    channel.unref?.();
    localChannels.set(appId, channel);
  }
  return localChannels.get(appId);
}
function deliverChange(appId, keys, remote) {
  for (const watcher of localWatchers.get(appId) ?? []) watcher(keys, remote);
}
function announceChange(appId, keys) {
  if (keys.length === 0) return;
  deliverChange(appId, keys, false);
  try { changeChannel(appId)?.postMessage({ keys }); } catch { /* no other tabs */ }
}
const utf8Length = (text) => new TextEncoder().encode(text).length;

// A storage key is a relative path: 1..1024 characters, no control, bidi or zero-width characters, no
// backslash, no leading slash, no empty, `.` or `..` segment. The host never treats it as a file path.
function validStorageKey(key) {
  return typeof key === 'string' && key.length > 0 && key.length <= 1024 && !key.startsWith('/') && !key.includes('\\')
    && !/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/.test(key)
    && key.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

// Bytes a guest hands over: a Uint8Array over an ordinary ArrayBuffer, or an ArrayBuffer. Always copied.
function guestBytes(value) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (value instanceof Uint8Array && value.buffer instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}
const isBytes = (value) => value instanceof ArrayBuffer || (value instanceof Uint8Array && value.buffer instanceof ArrayBuffer);
// Plain data whose leaves may also be byte arrays (guest host-local arguments).
function plainLocalData(value, depth = 0) {
  // Byte arrays are already in host memory; each call checks their size against its own declared limit.
  if (isBytes(value)) return true;
  if (depth > 8) return false;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))) return false;
  if (Object.values(Object.getOwnPropertyDescriptors(value)).some((descriptor) => descriptor.get || descriptor.set)) return false;
  const children = Object.values(value);
  return children.length <= BATCH_OPS_MAX && children.every((child) => plainLocalData(child, depth + 1));
}

// Total bytes in a call's arguments, counted before the call is queued (Yataverse review 2026-11-22, finding 5).
function argumentBytes(value, depth = 0) {
  if (isBytes(value)) return value.byteLength;
  if (depth > 8 || value === null || typeof value !== 'object') return 0;
  let total = 0;
  for (const child of Object.values(value)) total += argumentBytes(child, depth + 1);
  return total;
}

/** Problems with a host storage backend: its methods and its declaration of Legal's MUSTs. Empty when it may
 * get the storage calls. The declaration is the host's attestation, with its own evidence; there is no default.
 * `verifyHostStorageConformance` checks the behaviour it can observe.
 * Backend contract (partition = the app id; keys are store-qualified names):
 * - get(partition, key) -> { value: Uint8Array, version } | null
 * - list(partition) -> [{ key, bytes, modified, version }]
 * - batch(partition, ops) -> { versions: { [key]: version } } | { conflict: true }. ops: [{ put: { key, value } } |
 *   { delete: { key } }], each with an optional `expect` (the version the key must have; 0: absent). Applied in
 *   order, all or nothing, in one transaction. A put gets the key's current version + 1; a delete leaves 0.
 * - clear(partition)
 * - storedBytes(key, bytes) -> the bytes one entry takes at rest (optional; a pure function of the name and the
 *   value's length). The quota counts them. Without it the quota counts the name and the value only, so a backend
 *   that pads, encrypts or keeps a record per key must supply it.
 * - conformance: { schema, host, 'key-custody': 'platform-keystore' | 'host-profile',
 *   'no-cloud-backup': true | 'no-os-backup', 'no-logging', 'encrypted-at-rest', 'encrypted-names',
 *   'user-clearable', 'removed-with-app' }. A key kept in the host profile next to the data is accepted only
 *   for a host with no OS backup at all (a plain browser); any other host keeps its keys in the platform keystore. */
export function clientStorageBackendProblems(backend) {
  const problems = [];
  for (const method of ['get', 'list', 'batch', 'clear']) if (typeof backend?.[method] !== 'function') problems.push(`missing-${method}`);
  const declared = backend?.conformance;
  if (!record(declared) || declared.schema !== CLIENT_STORAGE_CONFORMANCE_SCHEMA || !plainWords(declared.host, 64)) return [...problems, 'missing-conformance-declaration'];
  if (declared['no-cloud-backup'] !== true && declared['no-cloud-backup'] !== 'no-os-backup') problems.push('not-declared:no-cloud-backup');
  for (const must of STORAGE_MUSTS) if (declared[must] !== true) problems.push(`not-declared:${must}`);
  if (!['platform-keystore', 'host-profile'].includes(declared['key-custody'])) problems.push('not-declared:key-custody');
  else if (declared['key-custody'] === 'host-profile' && declared['no-cloud-backup'] !== 'no-os-backup') problems.push('key-custody-requires-platform-keystore');
  return problems;
}

function captureBackend(backend) {
  const bound = {};
  for (const method of ['get', 'list', 'batch', 'clear']) bound[method] = backend[method].bind(backend);
  bound.storedBytes = typeof backend.storedBytes === 'function' ? backend.storedBytes.bind(backend) : null;
  return Object.freeze(bound);
}

// One storage core per (backend, app id) in this document: every mount of the app shares its queue and its
// cache, so one mount never acts on another's stale view (Yataverse review, finding 1). Versions and
// compare-and-swap are decided inside the backend's transaction; the cache only plans quotas and lists.
const storageCores = new WeakMap();
function storageCore(backend, partition) {
  let byPartition = storageCores.get(backend);
  if (!byPartition) { byPartition = new Map(); storageCores.set(backend, byPartition); }
  if (!byPartition.has(partition)) byPartition.set(partition, createStorageCore(captureBackend(backend), partition));
  return byPartition.get(partition);
}
function createStorageCore(store, partition) {
  let usage = null; // `${store}/${key}` -> { bytes, size, modified, version }; bytes = value length, size = what the quota counts
  let queue = Promise.resolve(); let waiting = 0;
  // Another tab of this app changed the store: drop the cached sizes and versions, so they are read again.
  if (!localWatchers.has(partition)) localWatchers.set(partition, new Set());
  localWatchers.get(partition).add((keys, remote) => { if (remote) usage = null; });
  changeChannel(partition);
  // What an entry costs against the quota: the stored size the backend reports (padding, tags, meta record),
  // never less than the name and the value themselves (Yataverse review 1372, follow-up (a); KOTOBA-969).
  const sizeOf = (full, n) => {
    const plain = utf8Length(full) + n;
    if (!store.storedBytes) return plain;
    let stored; try { stored = store.storedBytes(full, n); } catch { throw localError('unavailable'); }
    if (!Number.isSafeInteger(stored) || stored < 0) throw localError('unavailable');
    return Math.max(plain, stored);
  };
  const total = (map) => { let sum = 0; for (const entry of map.values()) sum += entry.size; return sum; };
  // A backend error may carry stored data in its message; it is replaced by a code, never forwarded.
  const backend = async (fn) => { try { return await fn(); } catch { throw localError('unavailable'); } };
  async function load() {
    if (usage) return usage;
    const entries = await backend(() => store.list(partition));
    if (!Array.isArray(entries) || !entries.every((entry) => record(entry) && typeof entry.key === 'string'
        && Number.isSafeInteger(entry.bytes) && entry.bytes >= 0 && Number.isFinite(entry.modified)
        && Number.isSafeInteger(entry.version) && entry.version >= 1)) throw localError('unavailable');
    usage = new Map(entries.map((entry) => [entry.key, { bytes: entry.bytes, size: sizeOf(entry.key, entry.bytes), modified: entry.modified, version: entry.version }]));
    return usage;
  }
  async function read(full) {
    const found = await backend(() => store.get(partition, full));
    if (found === null || found === undefined) return null;
    if (!record(found) || !(found.value instanceof Uint8Array) || !Number.isSafeInteger(found.version)) throw localError('unavailable');
    return found;
  }
  // Plan quota and entries on the cache, then let the backend apply the writes atomically, check every
  // `expect` and assign versions. A conflict drops the cache (it was stale) and changes nothing.
  async function commit(writes, limits) {
    await load();
    const next = new Map(usage);
    const now = Date.now();
    for (const write of writes) {
      if (write.put) {
        if (!next.has(write.put.key) && next.size >= limits['max-entries']) throw localError('quota-exceeded');
        next.set(write.put.key, { bytes: write.put.value.byteLength, size: sizeOf(write.put.key, write.put.value.byteLength), modified: now, version: 0 });
        if (total(next) > limits['quota-bytes']) throw localError('quota-exceeded');
      } else next.delete(write.delete.key);
    }
    if (writes.length === 0) return {};
    const result = await backend(() => store.batch(partition, writes));
    if (record(result) && result.conflict === true) { usage = null; throw localError('version-conflict'); }
    if (!record(result) || !record(result.versions)) { usage = null; throw localError('unavailable'); }
    for (const [key, entry] of next) if (entry.version === 0) entry.version = result.versions[key] ?? 1;
    usage = next;
    announceChange(partition, [...new Set(writes.map((write) => (write.put ?? write.delete).key))]);
    return result.versions;
  }
  async function clear() {
    const keys = [...(await load()).keys()];
    await backend(() => store.clear(partition));
    usage = new Map();
    announceChange(partition, keys);
  }
  // One call at a time per app, in order; at most STORAGE_PENDING_MAX waiting, holding at most
  // STORAGE_PENDING_BYTES_MAX of argument bytes together.
  let pendingBytes = 0;
  function run(fn, bytes = 0) {
    if (waiting >= STORAGE_PENDING_MAX || pendingBytes + bytes > STORAGE_PENDING_BYTES_MAX) return Promise.reject(localError('busy'));
    waiting += 1; pendingBytes += bytes;
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result.finally(() => { waiting -= 1; pendingBytes -= bytes; });
  }
  return Object.freeze({ partition, load, read, commit, clear, run });
}

function createStorage(core, declaration) {
  const limits = declaration.storage;
  const stores = new Set(declaration.stores);
  const partition = core.partition;
  const name = (storeName, key) => `${storeName}/${key}`;
  const storeOf = (storeName) => { if (typeof storeName !== 'string' || !stores.has(storeName)) throw localError('not-declared'); return storeName; };
  const keyOf = (key) => { if (!validStorageKey(key)) throw localError('invalid-key'); return key; };
  const valueOf = (value) => {
    const bytes = guestBytes(value);
    if (!bytes) throw localError('invalid-arguments');
    if (bytes.byteLength > limits['max-value-bytes']) throw localError('too-large');
    return bytes;
  };
  const args = (input, required, optional = []) => {
    if (!record(input) || !required.every((key) => Object.hasOwn(input, key)) || Object.keys(input).some((key) => !required.includes(key) && !optional.includes(key))) throw localError('invalid-arguments');
    return input;
  };
  const versionOf = (value) => { if (!limit(value, 0, Number.MAX_SAFE_INTEGER)) throw localError('invalid-arguments'); return value; };
  const expectOf = (input) => (Object.hasOwn(input, 'ifVersion') ? { expect: versionOf(input.ifVersion) } : {});
  // Arguments are checked here, before the call is queued; the queued part only touches the backend.
  const prepare = {
    'storage.get'(input) {
      args(input, ['store', 'key'], ['offset', 'length']);
      const full = name(storeOf(input.store), keyOf(input.key));
      const offset = input.offset ?? 0; const length = input.length ?? limits['max-value-bytes'];
      if (!limit(offset, 0, CLIENT_PORT_BYTES_MAX) || !limit(length, 0, limits['max-value-bytes'])) throw localError('invalid-arguments');
      return async () => {
        const found = await core.read(full);
        return found === null ? null : { value: found.value.slice(offset, offset + length), size: found.value.byteLength, version: found.version };
      };
    },
    'storage.put'(input) {
      args(input, ['store', 'key', 'value'], ['ifAbsent', 'ifVersion']);
      const full = name(storeOf(input.store), keyOf(input.key));
      const value = valueOf(input.value);
      if (Object.hasOwn(input, 'ifAbsent') && typeof input.ifAbsent !== 'boolean') throw localError('invalid-arguments');
      const write = { put: { key: full, value }, ...expectOf(input) };
      return async () => {
        if (input.ifAbsent === true) {
          if ((await core.load()).has(full)) throw localError('key-exists');
          if (!Object.hasOwn(write, 'expect')) write.expect = 0;
        }
        const versions = await core.commit([write], limits);
        return { size: value.byteLength, version: versions[full] };
      };
    },
    'storage.delete'(input) {
      args(input, ['store', 'key'], ['ifVersion']);
      const full = name(storeOf(input.store), keyOf(input.key));
      const write = { delete: { key: full }, ...expectOf(input) };
      return async () => {
        const existed = (await core.load()).has(full);
        if (existed || Object.hasOwn(write, 'expect')) await core.commit([write], limits);
        return { deleted: existed };
      };
    },
    'storage.list'(input) {
      args(input, ['store'], ['prefix', 'cursor', 'limit']);
      const storeName = storeOf(input.store);
      const prefix = input.prefix ?? ''; const cursor = input.cursor ?? null; const count = input.limit ?? LIST_LIMIT_MAX;
      if (typeof prefix !== 'string' || prefix.length > 1024 || (cursor !== null && !validStorageKey(cursor)) || !limit(count, 1, LIST_LIMIT_MAX)) throw localError('invalid-arguments');
      return async () => {
        const usage = await core.load();
        const head = `${storeName}/`;
        const keys = [...usage.keys()].filter((full) => full.startsWith(head)).map((full) => full.slice(head.length))
          .filter((key) => key.startsWith(prefix) && (cursor === null || key > cursor)).sort();
        const page = keys.slice(0, count);
        return {
          entries: page.map((key) => { const entry = usage.get(head + key); return { key, size: entry.bytes, modified: entry.modified, version: entry.version }; }),
          cursor: keys.length > count ? page[page.length - 1] : null,
        };
      };
    },
    'storage.clear'(input) {
      args(input, [], ['store']);
      if (!Object.hasOwn(input, 'store')) return async () => { await core.clear(); return { cleared: true }; };
      const head = `${storeOf(input.store)}/`;
      return async () => {
        const usage = await core.load();
        await core.commit([...usage.keys()].filter((full) => full.startsWith(head)).map((key) => ({ delete: { key } })), limits);
        return { cleared: true };
      };
    },
    'storage.batch'(input) {
      args(input, ['ops']);
      if (!Array.isArray(input.ops) || input.ops.length === 0 || input.ops.length > BATCH_OPS_MAX) throw localError('invalid-arguments');
      const steps = [];
      for (const op of input.ops) {
        if (!record(op) || Object.keys(op).length !== 1) throw localError('invalid-arguments');
        if (op.put) {
          args(op.put, ['store', 'key', 'value'], ['ifVersion']);
          steps.push({ put: { key: name(storeOf(op.put.store), keyOf(op.put.key)), value: valueOf(op.put.value) }, ...expectOf(op.put) });
        } else if (op.delete) {
          args(op.delete, ['store', 'key'], ['ifVersion']);
          steps.push({ delete: { key: name(storeOf(op.delete.store), keyOf(op.delete.key)) }, ...expectOf(op.delete) });
        } else if (op.move) {
          args(op.move, ['from', 'to']);
          if (!Array.isArray(op.move.from) || op.move.from.length !== 2 || !Array.isArray(op.move.to) || op.move.to.length !== 2) throw localError('invalid-arguments');
          steps.push({ move: { from: name(storeOf(op.move.from[0]), keyOf(op.move.from[1])), to: name(storeOf(op.move.to[0]), keyOf(op.move.to[1])) } });
        } else throw localError('invalid-arguments');
      }
      return async () => {
        const usage = await core.load();
        // Every byte the batch holds counts, moved values included (finding 4); checked before a value is read.
        const pending = new Map(); let bytes = 0;
        const sizeNow = (full) => (pending.has(full) ? (pending.get(full)?.byteLength ?? null) : (usage.has(full) ? usage.get(full).bytes : null));
        for (const step of steps) {
          if (step.put) { bytes += step.put.value.byteLength; pending.set(step.put.key, step.put.value); }
          else if (step.delete) pending.set(step.delete.key, null);
          else {
            const size = sizeNow(step.move.from);
            if (size === null) throw localError('not-found');
            bytes += size; pending.set(step.move.to, { byteLength: size }); pending.set(step.move.from, null);
          }
        }
        if (bytes > BATCH_BYTES_MAX) throw localError('too-large');
        const writes = []; const values = new Map();
        for (const step of steps) {
          if (!step.move) { writes.push(step); values.set((step.put ?? step.delete).key, step.put ? step.put.value : null); continue; }
          let value = values.has(step.move.from) ? values.get(step.move.from) : (await core.read(step.move.from))?.value ?? null;
          if (value === null) throw localError('not-found');
          writes.push({ put: { key: step.move.to, value } }, { delete: { key: step.move.from } });
          values.set(step.move.to, value); values.set(step.move.from, null);
        }
        await core.commit(writes, limits);
        return { applied: input.ops.length };
      };
    },
    'storage.usage'(input) {
      args(input, []);
      return async () => {
        const usage = await core.load();
        let bytes = 0; for (const entry of usage.values()) bytes += entry.size;
        return { bytes, entries: usage.size, quotaBytes: limits['quota-bytes'] };
      };
    },
  };
  // storage.watch: change notices (store and keys, never values) for this app's own keys, until the guest closes.
  const watching = new WeakMap();
  function watch(input, emit, signal) {
    args(input, ['store'], ['prefix']);
    const storeName = storeOf(input.store); const prefix = input.prefix ?? '';
    if (typeof prefix !== 'string' || prefix.length > 1024) throw localError('invalid-arguments');
    if (typeof emit !== 'function' || !signal) throw localError('not-declared');
    const mine = watching.get(signal) ?? 0;
    if (mine >= WATCHES_MAX) throw localError('busy');
    const head = `${storeName}/`;
    const watcher = (keys) => {
      const changed = keys.filter((full) => full.startsWith(head)).map((full) => full.slice(head.length)).filter((key) => key.startsWith(prefix));
      if (changed.length) emit({ event: 'storage.changed', store: storeName, keys: changed.slice(0, LIST_LIMIT_MAX) });
    };
    localWatchers.get(partition).add(watcher); watching.set(signal, mine + 1);
    signal.addEventListener('abort', () => localWatchers.get(partition)?.delete(watcher), { once: true });
    return { watching: true };
  }
  function call(method, input, emit, signal) {
    try {
      if (method === 'storage.watch') return Promise.resolve(watch(input, emit, signal));
      if (!Object.hasOwn(prepare, method)) throw localError('not-declared');
      return core.run(prepare[method](input), argumentBytes(input));
    } catch (error) { return Promise.reject(error); }
  }
  return Object.freeze({ call, clearAll: () => core.run(() => core.clear()) });
}

// ---- KOTOBA-974 (KOTOBA-159 PR 2): key handles, crypto, device-local host commands, key approval, OAuth ----
// The host performs every operation. A guest holds only opaque handles: random strings that name an entry in a
// table of its own mount (one table per mount signal, per app), so a handle from another mount or another app
// names nothing. Every derive, unwrap and decapsulate returns a handle, never bytes. Private, secret and
// sealing keys never leave the host; content keys leave only wrapped (wrapKey / aesKwpWrap).
//
// Key classes (the class decides what a key may do; the guest cannot change it):
// - secret: a device secret ('secret-32', HKDF only). From the host key store (platform keystore) or derived.
// - sealing: crypto.hkdf from a secret, as 'aes-256-gcm'. Only wrapKey / unwrapKey, never encrypt or decrypt,
//   and never wrapped. A guest cannot know its value, so it is the only class that may wrap private keys. Its
//   wraps bind the target type in the additional data (CLIENT_KEY_WRAP_TAG), so a wrap of one type never unwraps
//   as another.
// - content: 'aes-256-gcm' / 'xchacha20-poly1305' (generated, unwrapped, or derived from a key agreement whose
//   peer the guest chose). Encrypt, decrypt, wrap content keys, and be wrapped. A guest may know its value
//   (it chose the peer), so it never wraps a private key.
// - private: 'x25519-private', 'ml-kem-768-private'. Key agreement and decapsulation only; wrapped only under a
//   sealing key. Its public key is returned; the private key never is.
// - signing: 'ed25519'. Ephemeral ones sign with crypto.ed25519Sign; a declared, persistent one signs only
//   through keys.sign, after the host shows what is signed (key approval).
// ML-KEM-768, XChaCha20-Poly1305, AES-256-KWP and X25519 run in the host realm from the pinned libraries in
// CLIENT_CRYPTO_LIBRARIES (vendored @noble, loaded on first use); AES-GCM, HKDF, SHA-256, Ed25519 and ES256
// use the host's WebCrypto with non-extractable CryptoKeys.
const vendorUrl = (path) => new URL(`./vendor/${path}`, import.meta.url).href;
/** The pin ledger of the host-realm crypto libraries (vendored, verbatim but for import paths). `integrity` is the npm package SRI (sha512 of the tarball), not a per-file hash; verify-client-keys-20261122 pins the per-file sha512 of the vendored bytes. */
export const CLIENT_CRYPTO_LIBRARIES = Object.freeze([
  Object.freeze({ name: '@noble/post-quantum', version: '0.5.4', use: 'ML-KEM-768 (FIPS 203)', integrity: 'sha512-leww0zzIirrvwaYMPI9fj6aRIlA/c6Y0/lifQQ1YOOyHEr0MNH3yYpjXeiVG+tWdPps4XxGclFWX2INPO3Yo5w==', files: Object.freeze(['post-quantum/ml-kem.js', 'post-quantum/_crystals.js', 'post-quantum/utils.js']) }),
  Object.freeze({ name: '@noble/ciphers', version: '2.0.1', use: 'XChaCha20-Poly1305, AES-256-KWP (RFC 5649)', integrity: 'sha512-xHK3XHPUW8DTAobU+G0XT+/w+JLM7/8k1UFdB5xg/zTFPnFCobhftzw8wl4Lw2aq/Rvir5pxfZV5fEazmeCJ2g==', files: Object.freeze(['ciphers/chacha.js', 'ciphers/_arx.js', 'ciphers/_poly1305.js', 'ciphers/aes.js', 'ciphers/_polyval.js', 'ciphers/utils.js']) }),
  Object.freeze({ name: '@noble/hashes', version: '2.0.1', use: 'SHA-3 / SHAKE for ML-KEM', integrity: 'sha512-XlOlEbQcE9fmuXxrVTXCTlG2nlRXa9Rj3rr5Ue/+tX+nmkgbX720YHh0VR3hBF9xDvwnb8D2shVGOwNx+ulArw==', files: Object.freeze(['hashes-2/sha3.js', 'hashes-2/_u64.js', 'hashes-2/utils.js']) }),
  Object.freeze({ name: '@noble/curves', version: '2.0.1', use: 'NTT for ML-KEM (abstract/fft.js only)', integrity: 'sha512-vs1Az2OOTBiP4q0pwjW5aF0xp9n4MxVrmkFBxc6EKZc6ddYx5gaZiAsZoq0uRRXWbi3AT/sBqn05eRPtn1JCPw==', files: Object.freeze(['curves-2/abstract/fft.js']) }),
  Object.freeze({ name: '@noble/curves', version: '1.9.7', use: 'X25519 (already vendored for actor-host)', integrity: 'see src/vendor/README.md', files: Object.freeze(['curves/ed25519.js']) }),
]);
let cryptoLibraries = null;
function loadCryptoLibraries() {
  cryptoLibraries ??= Promise.all([
    import(vendorUrl('post-quantum/ml-kem.js')), import(vendorUrl('ciphers/chacha.js')), import(vendorUrl('ciphers/aes.js')), import(vendorUrl('curves/ed25519.js')),
  ]).then(([kem, chacha, aes, curves]) => Object.freeze({ mlkem: kem.ml_kem768, xchacha: chacha.xchacha20poly1305, aeskwp: aes.aeskwp, x25519: curves.x25519 }));
  return cryptoLibraries;
}
export const CLIENT_KEY_TYPES = Object.freeze(['secret-32', 'aes-256-gcm', 'xchacha20-poly1305', 'x25519', 'ml-kem-768', 'ed25519']);
// Bounds on every crypto input (KOTOBA-974 "bound every input size").
const CRYPTO_DATA_MAX = CLIENT_PORT_BYTES_MAX;
const CRYPTO_AAD_MAX = 65536;
const CRYPTO_LABEL_MAX = 1024;
const CRYPTO_WRAPPED_MAX = 4096;
const HANDLES_PER_MOUNT = 4096;
const KEY_WRAP_TAG = 'kotoba.key-wrap.v1';
const SIGN_PAYLOAD_MAX = 1048576;
const subtle = () => globalThis.crypto.subtle;
const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const hexOf = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const b64url = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const concatBytes = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.byteLength; } return out; };
const wipe = (bytes) => { try { bytes?.fill?.(0); } catch { /* frozen */ } };
const PKCS8_X25519 = Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20]);
// Bytes of exactly `size`, or within [min, max]; a copy the guest cannot change afterwards.
function bytesArg(value, { size = null, min = 0, max = CRYPTO_DATA_MAX } = {}) {
  const bytes = guestBytes(value);
  if (!bytes) throw localError('invalid-arguments');
  if (size !== null ? bytes.byteLength !== size : bytes.byteLength < min || bytes.byteLength > max) throw localError(bytes.byteLength > max ? 'too-large' : 'invalid-arguments');
  return bytes;
}
function cryptoArgs(input, required, optional = []) {
  if (!record(input) || !required.every((key) => Object.hasOwn(input, key)) || Object.keys(input).some((key) => !required.includes(key) && !optional.includes(key))) throw localError('invalid-arguments');
  return input;
}
async function hkdfBits(baseKey, salt, info, bits = 256) {
  return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, baseKey, bits));
}
async function importSecret(bytes) { return subtle().importKey('raw', bytes, 'HKDF', false, ['deriveBits']); }
async function importGcm(bytes) { return subtle().importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']); }
const wrapAad = (type, aad) => concatBytes(new TextEncoder().encode(`${KEY_WRAP_TAG}\u0000${type}\u0000`), aad);

/** Host key store: persistent, declared keys (keys.generate / keys.open / keys.delete) for one app partition.
 * Contract: get(partition, id) -> { type, key: CryptoKey, publicKey?: Uint8Array } | null; create(partition, id,
 * type) -> the same (refuses when the id exists); delete(partition, id); clear(partition); conformance: {
 * schema: 'kotoba.host-key-conformance.v1', host, 'key-custody': 'platform-keystore' | 'host-profile',
 * 'no-cloud-backup': true | 'no-os-backup', 'no-logging', 'user-clearable', 'removed-with-app' }. Every key it
 * returns must be a non-extractable CryptoKey (a 'secret-32' is an HKDF key; an 'ed25519' an Ed25519 private key). */
export const CLIENT_KEY_CONFORMANCE_SCHEMA = 'kotoba.host-key-conformance.v1';
export function clientKeyStoreProblems(store) {
  const problems = [];
  for (const method of ['get', 'create', 'delete', 'clear']) if (typeof store?.[method] !== 'function') problems.push(`missing-${method}`);
  const declared = store?.conformance;
  if (!record(declared) || declared.schema !== CLIENT_KEY_CONFORMANCE_SCHEMA || !plainWords(declared.host, 64)) return [...problems, 'missing-conformance-declaration'];
  if (declared['no-cloud-backup'] !== true && declared['no-cloud-backup'] !== 'no-os-backup') problems.push('not-declared:no-cloud-backup');
  for (const must of ['no-logging', 'user-clearable', 'removed-with-app']) if (declared[must] !== true) problems.push(`not-declared:${must}`);
  if (!['platform-keystore', 'host-profile'].includes(declared['key-custody'])) problems.push('not-declared:key-custody');
  // Legal L1/L3 as in PR 1: a Tauri or Android host keeps its keys in the platform keystore.
  else if (declared['key-custody'] === 'host-profile' && declared['no-cloud-backup'] !== 'no-os-backup') problems.push('key-custody-requires-platform-keystore');
  return problems;
}
/** A key store over a host key-value store that keeps CryptoKey objects as they are (IndexedDB does). The keys
 * are created here, non-extractable; acceptable only for a plain browser host (key-custody 'host-profile'). A
 * Tauri or Android host passes its own platform-keystore store. */
export function createClientKeyStore({ kv, conformance }) {
  for (const method of ['get', 'update', 'deletePrefix']) if (typeof kv?.[method] !== 'function') throw new TypeError('invalid key-value store');
  if (!record(conformance)) throw new TypeError('the host must supply its key conformance declaration');
  const name = (partition, id) => `k\u0000${partition}\u0000${id}`;
  return Object.freeze({
    conformance: freezeClone({ schema: CLIENT_KEY_CONFORMANCE_SCHEMA, 'key-custody': 'host-profile', ...conformance }),
    async get(partition, id) { return (await kv.get(name(partition, id))) ?? null; },
    async create(partition, id, type) {
      let entry;
      if (type === 'secret-32') { const bytes = randomBytes(32); entry = { type, key: await importSecret(bytes) }; wipe(bytes); }
      else if (type === 'ed25519') {
        const pair = await subtle().generateKey('Ed25519', false, ['sign', 'verify']);
        entry = { type, key: pair.privateKey, publicKey: new Uint8Array(await subtle().exportKey('raw', pair.publicKey)) };
      } else throw new TypeError('unsupported key type');
      const stored = await kv.update([name(partition, id)], ([current]) => (current ? { abort: true, result: false } : { writes: [['put', name(partition, id), entry]], result: true }));
      return stored === false ? null : entry;
    },
    async delete(partition, id) { await kv.update([name(partition, id)], () => ({ writes: [['delete', name(partition, id)]], result: true })); },
    async clear(partition) { await kv.deletePrefix(`k\u0000${partition}\u0000`); },
  });
}
export function createIndexedDbClientKeyStore({ indexedDB = globalThis.indexedDB, name = 'kotoba-client-host-keys-v1', conformance } = {}) {
  return createClientKeyStore({ kv: indexedDbKv(indexedDB, name), conformance: { ...conformance, 'no-cloud-backup': 'no-os-backup' } });
}

// One handle table per mount (keyed by its lifetime signal) and per app. Cleared when the mount closes.
function createKeyTables() {
  const tables = new WeakMap();
  const tableFor = (signal) => {
    if (!signal) throw localError('unavailable');
    let table = tables.get(signal);
    if (!table) {
      table = new Map(); tables.set(signal, table);
      signal.addEventListener('abort', () => { for (const entry of table.values()) wipe(entry.bytes); table.clear(); }, { once: true });
    }
    return table;
  };
  return Object.freeze({
    add(signal, entry) {
      const table = tableFor(signal);
      if (table.size >= HANDLES_PER_MOUNT) throw localError('busy');
      const handle = `kh.${hexOf(randomBytes(16))}`;
      table.set(handle, entry);
      return handle;
    },
    get(signal, handle, test = () => true) {
      if (typeof handle !== 'string' || !/^kh\.[0-9a-f]{32}$/.test(handle)) throw localError('invalid-key');
      const entry = signal ? tables.get(signal)?.get(handle) : null;
      if (!entry) throw localError('invalid-key');
      if (!test(entry)) throw localError('invalid-arguments');
      return entry;
    },
    release(signal, handle) { const table = tables.get(signal); const entry = table?.get(handle); if (!entry) throw localError('invalid-key'); wipe(entry.bytes); table.delete(handle); },
  });
}

function keyDeclarationProblems(keys) {
  if (!Array.isArray(keys) || keys.length > 16) return ['invalid-keys'];
  const problems = [];
  for (const key of keys) {
    if (record(key) && key.type === 'ed25519') {
      const continuous = key.approval === 'continuous';
      if (!exactKeys(key, ['id', 'type', 'use', 'approval', 'operations', ...(continuous ? ['withdrawal'] : [])]) || !validName(key.id)
          || !Array.isArray(key.use) || key.use.length !== 1 || key.use[0] !== 'sign' || !['each-operation', 'continuous'].includes(key.approval)
          || !plainList(key.operations, 60)) problems.push('invalid-keys');
      // Continuous signing only when declared, with the place the user stops it (revocable).
      else if (continuous && !plainWords(key.withdrawal, 120)) problems.push('continuous-signing-needs-withdrawal');
    } else if (!(exactKeys(key, ['id', 'type', 'use']) && validName(key.id) && key.type === 'secret-32' && Array.isArray(key.use) && key.use.length === 1 && key.use[0] === 'hkdf')) problems.push('invalid-keys');
  }
  if (new Set(keys.map((key) => key?.id)).size !== keys.length) problems.push('invalid-keys');
  return [...new Set(problems)];
}

// Crypto and key calls for one app (createClientHostLocal). `confirm` is the canonical consent host (key approval).
function createKeyCalls({ appId, declaration, keyStore, confirm, profile, appIdentity }) {
  const tables = createKeyTables();
  const declaredKeys = new Map((declaration.keys ?? []).map((key) => [key.id, key]));
  const continuousGrants = new Map();   // key id -> Set of canonical [operation, recipient]; in host memory, revocable
  const store = () => { if (!keyStore) throw localError('unavailable'); return keyStore; };
  const fromStore = (entry, id) => {
    const key = entry?.key;
    // Only non-extractable CryptoKeys from the host key store (T3 of PR 1, KOTOBA-974 "key extraction").
    if (!entry || !(key instanceof globalThis.CryptoKey) || key.extractable !== false) throw localError('unavailable');
    const declared = declaredKeys.get(id);
    if (entry.type !== declared.type) throw localError('unavailable');
    return declared.type === 'secret-32' ? { cls: 'secret', type: 'secret-32', key } : { cls: 'signing', type: 'ed25519', key, publicKey: entry.publicKey, persistent: id };
  };
  const keyId = (id) => { if (typeof id !== 'string' || !declaredKeys.has(id)) throw localError('not-declared'); return id; };
  const publicOf = (entry) => (entry.publicKey ? { publicKey: new Uint8Array(entry.publicKey) } : {});
  async function contentEntry(type, bytes) {
    return { cls: 'content', type, bytes, key: type === 'aes-256-gcm' ? await importGcm(bytes) : null };
  }
  async function privateEntry(type, bytes) {
    const libs = await loadCryptoLibraries();
    if (type === 'x25519-private') {
      if (bytes.byteLength !== 32) throw localError('invalid-arguments');
      return { cls: 'private', type, bytes, publicKey: libs.x25519.getPublicKey(bytes) };
    }
    if (bytes.byteLength === 64) { const pair = libs.mlkem.keygen(bytes); wipe(bytes); return { cls: 'private', type, bytes: pair.secretKey, publicKey: pair.publicKey }; }
    if (bytes.byteLength !== 2400) throw localError('invalid-arguments');
    // FIPS 203 decapsulation key: dk_pke || ek || H(ek) || z. The public key is ek.
    return { cls: 'private', type, bytes, publicKey: bytes.slice(1152, 1152 + 1184) };
  }
  const AS_CONTENT = new Set(['aes-256-gcm', 'xchacha20-poly1305']);
  const AS_PRIVATE = new Set(['x25519-private', 'ml-kem-768-private']);
  const isAesKek = (entry) => (entry.cls === 'content' && entry.type === 'aes-256-gcm');
  const calls = {
    async 'keys.generate'(input, signal) {
      cryptoArgs(input, ['id'], ['type']);
      const id = keyId(input.id);
      if (Object.hasOwn(input, 'type') && input.type !== declaredKeys.get(id).type) throw localError('invalid-arguments');
      let created;
      try { created = await store().create(appId, id, declaredKeys.get(id).type); } catch (error) { if (error instanceof ClientLocalError) throw error; throw localError('unavailable'); }
      if (created === null) throw localError('key-exists');
      const entry = fromStore(created, id);
      return { handle: tables.add(signal, entry), ...publicOf(entry) };
    },
    async 'keys.open'(input, signal) {
      cryptoArgs(input, ['id']);
      const id = keyId(input.id);
      let found;
      try { found = await store().get(appId, id); } catch { throw localError('unavailable'); }
      if (found === null) return null;
      const entry = fromStore(found, id);
      return { handle: tables.add(signal, entry), ...publicOf(entry) };
    },
    async 'keys.delete'(input) {
      cryptoArgs(input, ['id']);
      const id = keyId(input.id);
      try { await store().delete(appId, id); } catch { throw localError('unavailable'); }
      continuousGrants.delete(id);
      return { deleted: true };
    },
    async 'keys.sign'(input, signal) { return sign(input, signal); },
    async 'crypto.release'(input, signal) { cryptoArgs(input, ['handle']); tables.release(signal, input.handle); return {}; },
    async 'crypto.generateKey'(input, signal) {
      cryptoArgs(input, ['as']);
      if (input.as === 'aes-256-gcm' || input.as === 'xchacha20-poly1305') return { handle: tables.add(signal, await contentEntry(input.as, randomBytes(32))) };
      if (input.as === 'x25519' || input.as === 'ml-kem-768') {
        const libs = await loadCryptoLibraries();
        const entry = input.as === 'x25519' ? await privateEntry('x25519-private', randomBytes(32))
          : await privateEntry('ml-kem-768-private', randomBytes(64));
        return { handle: tables.add(signal, entry), publicKey: new Uint8Array(entry.publicKey) };
      }
      if (input.as === 'ed25519') {
        const pair = await subtle().generateKey('Ed25519', false, ['sign', 'verify']);
        const publicKey = new Uint8Array(await subtle().exportKey('raw', pair.publicKey));
        return { handle: tables.add(signal, { cls: 'signing', type: 'ed25519', key: pair.privateKey, publicKey }), publicKey: new Uint8Array(publicKey) };
      }
      throw localError('invalid-arguments');   // a disallowed algorithm
    },
    async 'crypto.hkdf'(input, signal) {
      cryptoArgs(input, ['key', 'salt', 'info', 'length', 'as']);
      const base = tables.get(signal, input.key, (entry) => entry.cls === 'secret');
      if (input.length !== 32 || !['aes-256-gcm', 'secret-32'].includes(input.as)) throw localError('invalid-arguments');
      const bits = await hkdfBits(base.key, bytesArg(input.salt, { max: CRYPTO_LABEL_MAX }), bytesArg(input.info, { max: CRYPTO_LABEL_MAX }));
      try {
        // A key derived from a device secret is a sealing key (wraps only) or another secret (HKDF only).
        const entry = input.as === 'secret-32' ? { cls: 'secret', type: 'secret-32', key: await importSecret(bits) } : { cls: 'sealing', type: 'aes-256-gcm', key: await importGcm(bits) };
        return { handle: tables.add(signal, entry) };
      } finally { wipe(bits); }
    },
    async 'crypto.aesGcmEncrypt'(input, signal) {
      cryptoArgs(input, ['key', 'iv', 'plaintext'], ['aad']);
      const key = tables.get(signal, input.key, (entry) => entry.cls === 'content' && entry.type === 'aes-256-gcm');
      const iv = bytesArg(input.iv, { size: 12 }); const aad = bytesArg(input.aad ?? new Uint8Array(), { max: CRYPTO_AAD_MAX });
      const plaintext = bytesArg(input.plaintext);
      return { ciphertext: new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, key.key, plaintext)) };
    },
    async 'crypto.aesGcmDecrypt'(input, signal) {
      cryptoArgs(input, ['key', 'iv', 'ciphertext'], ['aad']);
      const key = tables.get(signal, input.key, (entry) => entry.cls === 'content' && entry.type === 'aes-256-gcm');
      const iv = bytesArg(input.iv, { size: 12 }); const aad = bytesArg(input.aad ?? new Uint8Array(), { max: CRYPTO_AAD_MAX });
      const ciphertext = bytesArg(input.ciphertext, { min: 16, max: CRYPTO_DATA_MAX + 16 });
      try { return { plaintext: new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, key.key, ciphertext)) }; }
      catch { throw localError('invalid-arguments'); }
    },
    async 'crypto.xchachaEncrypt'(input, signal) {
      cryptoArgs(input, ['key', 'iv', 'plaintext'], ['aad']);
      const key = tables.get(signal, input.key, (entry) => entry.cls === 'content' && entry.type === 'xchacha20-poly1305');
      const iv = bytesArg(input.iv, { size: 24 }); const aad = bytesArg(input.aad ?? new Uint8Array(), { max: CRYPTO_AAD_MAX });
      const plaintext = bytesArg(input.plaintext);
      return { ciphertext: (await loadCryptoLibraries()).xchacha(key.bytes, iv, aad).encrypt(plaintext) };
    },
    async 'crypto.xchachaDecrypt'(input, signal) {
      cryptoArgs(input, ['key', 'iv', 'ciphertext'], ['aad']);
      const key = tables.get(signal, input.key, (entry) => entry.cls === 'content' && entry.type === 'xchacha20-poly1305');
      const iv = bytesArg(input.iv, { size: 24 }); const aad = bytesArg(input.aad ?? new Uint8Array(), { max: CRYPTO_AAD_MAX });
      const ciphertext = bytesArg(input.ciphertext, { min: 16, max: CRYPTO_DATA_MAX + 16 });
      try { return { plaintext: (await loadCryptoLibraries()).xchacha(key.bytes, iv, aad).decrypt(ciphertext) }; }
      catch { throw localError('invalid-arguments'); }
    },
    async 'crypto.wrapKey'(input, signal) {
      cryptoArgs(input, ['key', 'iv', 'target'], ['aad']);
      const kek = tables.get(signal, input.key, (entry) => entry.cls === 'sealing' || isAesKek(entry));
      // A private key is wrapped only under a sealing key; a sealing, secret or signing key never.
      const target = tables.get(signal, input.target, (entry) => entry.cls === 'content' || (entry.cls === 'private' && kek.cls === 'sealing'));
      const iv = bytesArg(input.iv, { size: 12 }); const aad = bytesArg(input.aad ?? new Uint8Array(), { max: CRYPTO_AAD_MAX });
      const additionalData = kek.cls === 'sealing' ? wrapAad(target.type, aad) : aad;
      return { wrapped: new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData, tagLength: 128 }, kek.key, target.bytes)) };
    },
    async 'crypto.unwrapKey'(input, signal) {
      cryptoArgs(input, ['key', 'iv', 'wrapped', 'as'], ['aad']);
      const kek = tables.get(signal, input.key, (entry) => entry.cls === 'sealing' || isAesKek(entry));
      if (!(AS_CONTENT.has(input.as) || (AS_PRIVATE.has(input.as) && kek.cls === 'sealing'))) throw localError('invalid-arguments');
      const iv = bytesArg(input.iv, { size: 12 }); const aad = bytesArg(input.aad ?? new Uint8Array(), { max: CRYPTO_AAD_MAX });
      const wrapped = bytesArg(input.wrapped, { min: 17, max: CRYPTO_WRAPPED_MAX });
      let bytes;
      try { bytes = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: kek.cls === 'sealing' ? wrapAad(input.as, aad) : aad, tagLength: 128 }, kek.key, wrapped)); }
      catch { throw localError('invalid-arguments'); }
      if (AS_CONTENT.has(input.as)) { if (bytes.byteLength !== 32) { wipe(bytes); throw localError('invalid-arguments'); } return { handle: tables.add(signal, await contentEntry(input.as, bytes)) }; }
      const entry = await privateEntry(input.as, bytes);
      return { handle: tables.add(signal, entry), publicKey: new Uint8Array(entry.publicKey) };
    },
    async 'crypto.aesKwpWrap'(input, signal) {
      cryptoArgs(input, ['key', 'target']);
      const kek = tables.get(signal, input.key, isAesKek);
      const target = tables.get(signal, input.target, (entry) => entry.cls === 'content');
      return { wrapped: (await loadCryptoLibraries()).aeskwp(kek.bytes).encrypt(target.bytes) };
    },
    async 'crypto.aesKwpUnwrap'(input, signal) {
      cryptoArgs(input, ['key', 'wrapped', 'as']);
      const kek = tables.get(signal, input.key, isAesKek);
      if (!AS_CONTENT.has(input.as)) throw localError('invalid-arguments');
      const wrapped = bytesArg(input.wrapped, { min: 16, max: CRYPTO_WRAPPED_MAX });
      let bytes;
      try { bytes = (await loadCryptoLibraries()).aeskwp(kek.bytes).decrypt(wrapped); } catch { throw localError('invalid-arguments'); }
      if (bytes.byteLength !== 32) { wipe(bytes); throw localError('invalid-arguments'); }
      return { handle: tables.add(signal, await contentEntry(input.as, bytes)) };
    },
    async 'crypto.x25519Derive'(input, signal) {
      cryptoArgs(input, ['private', 'peerPublic', 'info', 'as'], ['salt']);
      const own = tables.get(signal, input.private, (entry) => entry.type === 'x25519-private');
      if (input.as !== 'aes-256-gcm') throw localError('invalid-arguments');
      const peer = bytesArg(input.peerPublic, { size: 32 });
      const shared = await x25519Shared(own.bytes, peer);
      try {
        const key = await hkdfFrom(shared, bytesArg(input.salt ?? new Uint8Array(), { max: CRYPTO_LABEL_MAX }), bytesArg(input.info, { max: CRYPTO_LABEL_MAX }));
        return { handle: tables.add(signal, await contentEntry('aes-256-gcm', key)) };
      } finally { wipe(shared); }
    },
    async 'crypto.hybridEncapsulate'(input, signal) {
      cryptoArgs(input, ['recipientX25519', 'recipientMlkem', 'info', 'as']);
      if (input.as !== 'aes-256-gcm') throw localError('invalid-arguments');
      const recipientX = bytesArg(input.recipientX25519, { size: 32 }); const recipientM = bytesArg(input.recipientMlkem, { size: 1184 });
      const info = bytesArg(input.info, { max: CRYPTO_LABEL_MAX });
      const libs = await loadCryptoLibraries();
      const eph = randomBytes(32); const ephemeralPublic = libs.x25519.getPublicKey(eph);
      let xShared; let encapsulated;
      try { xShared = await x25519Shared(eph, recipientX); encapsulated = libs.mlkem.encapsulate(recipientM); } catch (error) { if (error instanceof ClientLocalError) throw error; throw localError('invalid-arguments'); } finally { wipe(eph); }
      const ikm = concatBytes(xShared, encapsulated.sharedSecret);
      try {
        // Yataverse kem.cljs combiner: HKDF(no salt, x25519 || ML-KEM shared, info || eph-pub || recipient-pub || pq-ct).
        const key = await hkdfFrom(ikm, new Uint8Array(), concatBytes(info, ephemeralPublic, recipientX, encapsulated.cipherText));
        return { handle: tables.add(signal, await contentEntry('aes-256-gcm', key)), ephemeralPublic, ciphertext: encapsulated.cipherText };
      } finally { wipe(ikm); wipe(xShared); wipe(encapsulated.sharedSecret); }
    },
    async 'crypto.hybridDecapsulate'(input, signal) {
      cryptoArgs(input, ['x25519', 'mlkem', 'ephemeralPublic', 'ciphertext', 'info', 'as']);
      const x = tables.get(signal, input.x25519, (entry) => entry.type === 'x25519-private');
      const m = tables.get(signal, input.mlkem, (entry) => entry.type === 'ml-kem-768-private');
      if (input.as !== 'aes-256-gcm') throw localError('invalid-arguments');
      const eph = bytesArg(input.ephemeralPublic, { size: 32 }); const ct = bytesArg(input.ciphertext, { size: 1088 });
      const info = bytesArg(input.info, { max: CRYPTO_LABEL_MAX });
      const libs = await loadCryptoLibraries();
      const xShared = await x25519Shared(x.bytes, eph);
      let pqShared;
      try { pqShared = libs.mlkem.decapsulate(ct, m.bytes); } catch { wipe(xShared); throw localError('invalid-arguments'); }
      const ikm = concatBytes(xShared, pqShared);
      try {
        const key = await hkdfFrom(ikm, new Uint8Array(), concatBytes(info, eph, x.publicKey, ct));
        // A handle, never the shared secret or the derived key.
        return { handle: tables.add(signal, await contentEntry('aes-256-gcm', key)) };
      } finally { wipe(ikm); wipe(xShared); wipe(pqShared); }
    },
    async 'crypto.sha256'(input) {
      cryptoArgs(input, ['data']);
      return { digest: new Uint8Array(await subtle().digest('SHA-256', bytesArg(input.data))) };
    },
    async 'crypto.ed25519Sign'(input, signal) {
      cryptoArgs(input, ['key', 'data']);
      // Only an ephemeral key of this mount. A declared (persistent) signing key signs through keys.sign.
      const key = tables.get(signal, input.key, (entry) => entry.cls === 'signing' && !entry.persistent);
      return { signature: new Uint8Array(await subtle().sign('Ed25519', key.key, bytesArg(input.data, { max: SIGN_PAYLOAD_MAX }))) };
    },
    async 'crypto.ed25519Verify'(input) {
      cryptoArgs(input, ['publicKey', 'signature', 'data']);
      try {
        const key = await subtle().importKey('raw', bytesArg(input.publicKey, { size: 32 }), 'Ed25519', false, ['verify']);
        return { valid: await subtle().verify('Ed25519', key, bytesArg(input.signature, { size: 64 }), bytesArg(input.data)) };
      } catch (error) { if (error instanceof ClientLocalError) throw error; return { valid: false }; }
    },
  };
  // Migration only (host-document handle.call; never a guest): bring an existing key into a handle once.
  async function importKey(input, signal) {
    cryptoArgs(input, ['as', 'key']);
    const bytes = bytesArg(input.key, { max: 2400 });
    if (AS_CONTENT.has(input.as)) { if (bytes.byteLength !== 32) throw localError('invalid-arguments'); return { handle: tables.add(signal, await contentEntry(input.as, bytes)) }; }
    if (!AS_PRIVATE.has(input.as)) throw localError('invalid-arguments');
    const entry = await privateEntry(input.as, bytes);
    return { handle: tables.add(signal, entry), publicKey: new Uint8Array(entry.publicKey) };
  }
  async function x25519Shared(privateBytes, peer) {
    const libs = await loadCryptoLibraries();
    let shared;
    try { shared = libs.x25519.getSharedSecret(privateBytes, peer); } catch { throw localError('invalid-arguments'); }
    if (shared.every((b) => b === 0)) throw localError('invalid-arguments');   // a low-order peer point
    return shared;
  }
  // RFC 5869 (extract+expand) over HMAC-SHA-256. The combiner info (info || eph-pub || recipient-pub || pq-ct)
  // can exceed 1024 bytes and Node's subtle HKDF refuses longer info; this computes the same output.
  async function hkdfFrom(ikm, salt, info) {
    const hmacKey = (bytes) => subtle().importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const prk = new Uint8Array(await subtle().sign('HMAC', await hmacKey(salt.byteLength ? salt : new Uint8Array(32)), ikm));
    const key = await hmacKey(prk);
    const out = new Uint8Array(32); let prev = new Uint8Array(); let at = 0; let counter = 1;
    while (at < out.byteLength) {
      prev = new Uint8Array(await subtle().sign('HMAC', key, concatBytes(prev, info, new Uint8Array([counter]))));
      out.set(prev.subarray(0, Math.min(prev.length, out.byteLength - at)), at);
      at += prev.length; counter += 1;
    }
    return out;
  }
  // ---- D. key approval (rodo awai_key_approval): a declared, host-held signing key signs a statement the host
  // builds and shows: operation, recipient, amount (if any) and the payload's SHA-256. The signed bytes are that
  // statement, so what the user saw is exactly what is signed.
  const SUMMARY_KEYS = ['operation', 'recipient', 'amount'];
  async function sign(input, signal) {
    cryptoArgs(input, ['key', 'summary', 'payload']);
    const entry = tables.get(signal, input.key, (candidate) => candidate.cls === 'signing' && candidate.persistent);
    const declared = declaredKeys.get(entry.persistent);
    const summary = input.summary;
    // No summary, no signature: every field is plain words the dialog can show.
    if (!record(summary) || !['operation', 'recipient'].every((key) => Object.hasOwn(summary, key)) || Object.keys(summary).some((key) => !SUMMARY_KEYS.includes(key))
        || !plainWords(summary.operation, 60) || !plainWords(summary.recipient, 120) || (Object.hasOwn(summary, 'amount') && !plainWords(summary.amount, 60))) throw localError('invalid-arguments');
    if (!declared.operations.includes(summary.operation)) throw localError('not-declared');
    const payload = bytesArg(input.payload, { max: SIGN_PAYLOAD_MAX });
    const digest = hexOf(new Uint8Array(await subtle().digest('SHA-256', payload)));
    const statementObject = { schema: 'kotoba.key-approval.v1', app: appId, key: entry.persistent, operation: summary.operation, recipient: summary.recipient,
      ...(Object.hasOwn(summary, 'amount') ? { amount: summary.amount } : {}), 'payload-sha256': digest };
    const statement = new TextEncoder().encode(canonical(statementObject));
    const scope = canonical([summary.operation, summary.recipient]);
    // Continuous approval covers only a declared continuous key, the same operation and recipient, and no amount.
    const granted = declared.approval === 'continuous' && !Object.hasOwn(summary, 'amount') && continuousGrants.get(entry.persistent)?.has(scope);
    if (!granted) {
      const approved = await confirm(Object.freeze({ kind: 'sign', profile, app: appIdentity, payload: null,
        sign: Object.freeze({ key: entry.persistent, operation: summary.operation, recipient: summary.recipient, amount: summary.amount ?? null, sha256: digest,
          bytes: payload.byteLength, continuous: declared.approval === 'continuous' && !Object.hasOwn(summary, 'amount'), withdrawal: declared.withdrawal ?? null }) }), signal).catch(() => { throw localError('busy'); });
      if (approved !== true) throw localError('not-approved');
      if (declared.approval === 'continuous' && !Object.hasOwn(summary, 'amount')) {
        if (!continuousGrants.has(entry.persistent)) continuousGrants.set(entry.persistent, new Set());
        continuousGrants.get(entry.persistent).add(scope);
      }
    }
    const signature = new Uint8Array(await subtle().sign('Ed25519', entry.key, statement));
    return { signature, statement, publicKey: new Uint8Array(entry.publicKey) };
  }
  return Object.freeze({
    calls, importKey, tables,
    revokeSigning(id) { if (id === undefined) continuousGrants.clear(); else continuousGrants.delete(id); },
    signingApprovals() { return [...continuousGrants].map(([key, scopes]) => Object.freeze({ key, scopes: Object.freeze([...scopes].map((s) => Object.freeze(JSON.parse(s)))) })); },
    async clear() { continuousGrants.clear(); if (keyStore) await keyStore.clear(appId); },
  });
}

// ---- C. Device-local host commands (karute / rodo awai_local_inference) ----
// The host registers a fixed allowlist of named commands, each with input and output schemas and byte caps,
// and attests that the command keeps data on the device: no network I/O, no logging, no retention. The guest
// calls only commands its descriptor declares. A call with user data shows Legal's short confirmation (not the
// egress dialog); inputs and outputs are never logged.
export const CLIENT_DEVICE_COMMAND_CONFORMANCE_SCHEMA = 'kotoba.device-command-conformance.v1';
const COMMAND_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const ACTION_NAME = /^[a-z][a-z0-9_-]{0,31}$/;
function schemaProblem(schema) {
  if (!record(schema) || schema.type !== 'object' || !exactKeys(schema, ['type', 'fields', 'required']) || !record(schema.fields) || !Array.isArray(schema.required)) return 'invalid-schema';
  const names = Object.keys(schema.fields);
  if (names.length === 0 || names.length > 32 || !schema.required.every((name) => names.includes(name))) return 'invalid-schema';
  for (const [name, field] of Object.entries(schema.fields)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(name) || !record(field)) return 'invalid-schema';
    if (field.type === 'string' || field.type === 'bytes') { if (!exactKeys(field, ['type', 'max-bytes']) || !limit(field['max-bytes'], 1, CLIENT_PORT_BYTES_MAX)) return 'invalid-schema'; }
    else if (field.type === 'integer') { if (!exactKeys(field, ['type', 'min', 'max']) || !Number.isSafeInteger(field.min) || !Number.isSafeInteger(field.max) || field.min > field.max) return 'invalid-schema'; }
    else if (field.type === 'enum') { if (!exactKeys(field, ['type', 'values']) || !Array.isArray(field.values) || field.values.length === 0 || field.values.length > 64 || !field.values.every((v) => typeof v === 'string' && v.length <= 64)) return 'invalid-schema'; }
    else if (field.type === 'boolean') { if (!exactKeys(field, ['type'])) return 'invalid-schema'; }
    else return 'invalid-schema';
  }
  return null;
}
// Only enums, integers and booleans: no free text and no bytes, so no user data.
const schemaCarriesData = (schema) => Object.values(schema.fields).some((field) => field.type === 'string' || field.type === 'bytes');
function schemaValue(schema, value, maxBytes) {
  if (!record(value) || Object.keys(value).some((key) => !Object.hasOwn(schema.fields, key)) || !schema.required.every((key) => Object.hasOwn(value, key))) return null;
  const out = {}; let total = 0;
  for (const [name, item] of Object.entries(value)) {
    const field = schema.fields[name];
    if (field.type === 'string') { if (typeof item !== 'string') return null; const n = utf8Length(item); if (n > field['max-bytes']) return null; total += n; out[name] = item; }
    else if (field.type === 'bytes') { const bytes = guestBytes(item); if (!bytes || bytes.byteLength > field['max-bytes']) return null; total += bytes.byteLength; out[name] = bytes; }
    else if (field.type === 'integer') { if (!Number.isSafeInteger(item) || item < field.min || item > field.max) return null; out[name] = item; }
    else if (field.type === 'enum') { if (!field.values.includes(item)) return null; out[name] = item; }
    else if (typeof item !== 'boolean') return null; else out[name] = item;
  }
  return total > maxBytes ? null : Object.freeze(out);
}
/** Problems with one registered device-local command. Empty when it may be registered. A command that does
 * network I/O is refused: its attestation must say `network: 'none'`. */
export function clientDeviceCommandProblems(command) {
  const problems = [];
  if (!exactKeys(command, ['name', 'actions', 'run', 'conformance'])) return ['invalid-command-keys'];
  if (typeof command.name !== 'string' || !COMMAND_NAME.test(command.name)) problems.push('invalid-command-name');
  if (typeof command.run !== 'function') problems.push('missing-run');
  const c = command.conformance;
  if (!record(c) || c.schema !== CLIENT_DEVICE_COMMAND_CONFORMANCE_SCHEMA || !plainWords(c.host, 64)) problems.push('missing-conformance-declaration');
  else {
    if (c.network !== 'none') problems.push('command-does-network-io');
    for (const must of ['on-device', 'no-logging', 'no-retention']) if (c[must] !== true) problems.push(`not-declared:${must}`);
  }
  if (!record(command.actions) || Object.keys(command.actions).length === 0 || Object.keys(command.actions).length > 16) problems.push('invalid-actions');
  else for (const [action, spec] of Object.entries(command.actions)) {
    if (!ACTION_NAME.test(action) || !exactKeys(spec, ['input', 'output', 'max-input-bytes', 'max-output-bytes'])
        || !limit(spec['max-input-bytes'], 1, CLIENT_PORT_BYTES_MAX) || !limit(spec['max-output-bytes'], 1, CLIENT_PORT_BYTES_MAX)
        || schemaProblem(spec.input) || schemaProblem(spec.output)) problems.push(`invalid-action:${action}`);
  }
  return problems;
}
const deviceCommandRegistries = new WeakMap();
/** The host's fixed allowlist of device-local commands. Pass it to createClientHostLocal as `deviceCommands`. */
export function createClientDeviceCommands(commands) {
  if (!Array.isArray(commands) || commands.length === 0 || commands.length > 32) throw new TypeError('device commands must be a non-empty list');
  const byName = new Map();
  for (const command of commands) {
    const problems = clientDeviceCommandProblems(command);
    if (problems.length) throw new TypeError(`device command is not registrable: ${problems.join(', ')}`);
    if (byName.has(command.name)) throw new TypeError('duplicate device command');
    byName.set(command.name, Object.freeze({ name: command.name, actions: freezeClone(command.actions), run: command.run.bind(command), conformance: freezeClone(command.conformance) }));
  }
  const registry = Object.freeze({ names: Object.freeze([...byName.keys()]) });
  deviceCommandRegistries.set(registry, byName);
  return registry;
}
function deviceCommandDeclarationProblems(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 16) return ['invalid-device-commands'];
  for (const entry of value) {
    if (!exactKeys(entry, ['name', 'actions', 'purpose', 'special-care']) || typeof entry.name !== 'string' || !COMMAND_NAME.test(entry.name)
        || !Array.isArray(entry.actions) || entry.actions.length === 0 || !entry.actions.every((a) => typeof a === 'string' && ACTION_NAME.test(a)) || new Set(entry.actions).size !== entry.actions.length
        || !plainWords(entry.purpose, 120) || typeof entry['special-care'] !== 'boolean') return ['invalid-device-commands'];
  }
  if (new Set(value.map((entry) => entry.name)).size !== value.length) return ['invalid-device-commands'];
  return [];
}
/** Conformance helper for a registry: runs each command's probe input with the network and console trapped.
 * Fails a command that touches fetch, XMLHttpRequest, WebSocket, EventSource, sendBeacon or RTCPeerConnection,
 * that logs anything, or whose output does not match its schema. A native command (Tauri invoke) is invisible to
 * these traps: its host records its own platform evidence, and the result says `native: 'not-observed'`. */
export async function verifyDeviceCommandConformance(registry, probes = {}) {
  const byName = deviceCommandRegistries.get(registry);
  if (!byName) throw new TypeError('a registry from createClientDeviceCommands is required');
  const results = [];
  for (const command of byName.values()) {
    for (const [action, spec] of Object.entries(command.actions)) {
      const probe = probes?.[command.name]?.[action];
      if (!record(probe)) { results.push({ command: command.name, action, ok: false, problems: ['no-probe'] }); continue; }
      const touched = [];
      const saved = {};
      const trap = (name) => function trapped() { touched.push(name); throw new Error('network refused by the device-local conformance probe'); };
      for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'RTCPeerConnection']) { saved[name] = globalThis[name]; globalThis[name] = trap(name); }
      const beacon = globalThis.navigator?.sendBeacon; if (beacon) globalThis.navigator.sendBeacon = trap('sendBeacon');
      const consoleSaved = {};
      for (const name of ['log', 'info', 'warn', 'error', 'debug', 'trace']) { consoleSaved[name] = console[name]; console[name] = () => { touched.push(`log:${name}`); }; }
      const problems = [];
      try {
        const input = schemaValue(spec.input, probe, spec['max-input-bytes']);
        if (!input) problems.push('probe-does-not-match-input-schema');
        else {
          const output = await command.run({ action, input }, { signal: new AbortController().signal });
          if (!schemaValue(spec.output, output, spec['max-output-bytes'])) problems.push('output-does-not-match-schema');
        }
      } catch { problems.push('run-failed'); }
      finally {
        for (const name of Object.keys(saved)) globalThis[name] = saved[name];
        if (beacon) globalThis.navigator.sendBeacon = beacon;
        for (const name of Object.keys(consoleSaved)) console[name] = consoleSaved[name];
      }
      if (touched.some((name) => !name.startsWith('log:'))) problems.push('network-io');
      if (touched.some((name) => name.startsWith('log:'))) problems.push('logged');
      results.push({ command: command.name, action, ok: problems.length === 0, problems, native: 'not-observed' });
    }
  }
  return Object.freeze({ schema: CLIENT_DEVICE_COMMAND_CONFORMANCE_SCHEMA, ok: results.every((r) => r.ok), results: Object.freeze(results.map(Object.freeze)),
    attested: Object.freeze([...byName.values()].map((c) => Object.freeze({ command: c.name, ...c.conformance }))) });
}
function createDeviceCommandCalls({ declaration, registry, confirm, profile, appIdentity }) {
  const byName = registry ? deviceCommandRegistries.get(registry) : null;
  if (!byName) throw new TypeError('device.command requires a registry from createClientDeviceCommands');
  const declared = new Map(declaration['device-commands'].map((entry) => [entry.name, entry]));
  for (const entry of declared.values()) {
    const command = byName.get(entry.name);
    // The guest may call only what it declared and the host registered.
    if (!command || !entry.actions.every((action) => Object.hasOwn(command.actions, action))) throw new TypeError(`device command is not registered by this host: ${entry.name}`);
  }
  let running = 0;
  return async function deviceCommand(input, signal) {
    cryptoArgs(input, ['command', 'action', 'input']);
    const entry = typeof input.command === 'string' ? declared.get(input.command) : null;
    if (!entry || typeof input.action !== 'string' || !entry.actions.includes(input.action)) throw localError('not-declared');
    const command = byName.get(entry.name); const spec = command.actions[input.action];
    const value = schemaValue(spec.input, input.input, spec['max-input-bytes']);
    if (!value) throw localError(argumentBytes(input.input) > spec['max-input-bytes'] ? 'too-large' : 'invalid-arguments');
    if (running >= 4) throw localError('busy');
    running += 1;
    try {
      if (schemaCarriesData(spec.input)) {
        // Legal 2026-11-22: a short confirmation, each time, with a trusted press after the 600 ms arm.
        const approved = await confirm(Object.freeze({ kind: 'device-local', profile, app: appIdentity, payload: null,
          deviceLocal: Object.freeze({ command: entry.name, action: input.action, purpose: entry.purpose, specialCare: entry['special-care'] }) }), signal).catch(() => { throw localError('busy'); });
        if (approved !== true) throw localError('not-approved');
      }
      if (signal?.aborted) throw localError('unavailable');
      let output;
      try { output = await command.run({ action: input.action, input: value }, { signal }); } catch { throw localError('unavailable'); }   // the command's error is never echoed
      const checked = schemaValue(spec.output, output, spec['max-output-bytes']);
      if (!checked) throw localError('unavailable');
      return { ...checked };
    } finally { running -= 1; }
  };
}

// ---- B. device.pick / device.open ----
export function browserClientPickTarget({ types }) {
  const doc = globalThis.document;
  const field = doc.createElement('input');
  field.type = 'file'; field.accept = types.join(','); field.hidden = true;
  doc.body.append(field);
  const picked = new Promise((resolve) => {
    field.addEventListener('change', async () => { const file = field.files?.[0]; field.remove(); resolve(file ? { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) } : null); }, { once: true });
    field.addEventListener('cancel', () => { field.remove(); resolve(null); }, { once: true });
  });
  field.click();
  return picked;
}
export function browserClientOpenTarget({ name, type, bytes }) {
  const url = URL.createObjectURL(new File([bytes], name, { type }));
  globalThis.open?.(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const MIME_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/;
function pickDeclarationProblems(value) {
  if (!exactKeys(value, ['max-bytes', 'mime-types'])) return ['invalid-pick'];
  if (overCap(value['max-bytes'], CLIENT_PORT_BYTES_MAX)) return ['limit-over-global-cap'];
  if (!limit(value['max-bytes'], 1, CLIENT_PORT_BYTES_MAX) || !Array.isArray(value['mime-types']) || value['mime-types'].length === 0 || value['mime-types'].length > 32
      || new Set(value['mime-types']).size !== value['mime-types'].length || !value['mime-types'].every((type) => typeof type === 'string' && MIME_TYPE.test(type))) return ['invalid-pick'];
  return [];
}
function openDeclarationProblems(value) {
  if (!exactKeys(value, ['max-bytes', 'mime-types'])) return ['invalid-open'];
  if (overCap(value['max-bytes'], CLIENT_PORT_BYTES_MAX)) return ['limit-over-global-cap'];
  if (!limit(value['max-bytes'], 1, CLIENT_PORT_BYTES_MAX) || !Array.isArray(value['mime-types']) || value['mime-types'].length === 0
      || new Set(value['mime-types']).size !== value['mime-types'].length) return ['invalid-open'];
  // Opening hands the file to another app on the device: only the save types, and never an opaque file.
  if (!value['mime-types'].every((type) => typeof type === 'string' && Object.hasOwn(CLIENT_SAVE_TYPES, type) && type !== 'application/octet-stream')) return ['open-type-not-allowed'];
  return [];
}

// ---- E. Host-mediated OAuth (ATProto PDS, nagare): PKCE S256, state, PAR, DPoP (ES256, host-held key). ----
function oauthDeclarationProblems(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 4) return ['invalid-oauth'];
  const problems = [];
  for (const entry of value) {
    const par = record(entry) && Object.hasOwn(entry, 'par-endpoint');
    if (!exactKeys(entry, ['id', 'issuer', 'authorization-endpoint', 'token-endpoint', 'client-id', 'redirect-uri', 'scope', 'disclosure', ...(par ? ['par-endpoint'] : [])])) { problems.push('invalid-oauth'); continue; }
    if (!validName(entry.id) || !validOrigin(entry.issuer)) { problems.push('invalid-oauth'); continue; }
    // Every endpoint is on the declared authorization server origin; no other origin is reached.
    for (const key of ['authorization-endpoint', 'token-endpoint', ...(par ? ['par-endpoint'] : [])]) {
      if (!validHttpsUrl(entry[key]) || new URL(entry[key]).origin !== entry.issuer || new URL(entry[key]).search || new URL(entry[key]).hash) problems.push('oauth-endpoint-not-on-declared-origin');
    }
    if (!hostAllowed(originHost(entry.issuer), false)) problems.push('internal-address-requires-lan-scope');
    if (!validHttpsUrl(entry['client-id'])) problems.push('invalid-oauth-client-id');
    let redirect = null; try { redirect = new URL(entry['redirect-uri']); } catch { /* invalid */ }
    if (!redirect || redirect.href !== entry['redirect-uri'] || redirect.search || redirect.hash || redirect.username || !/^(https:|[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:)$/.test(redirect.protocol)) problems.push('invalid-oauth-redirect-uri');
    if (!plainWords(entry.scope, 256) || !/^[\x21-\x7e]+(?: [\x21-\x7e]+)*$/.test(entry.scope)) problems.push('invalid-oauth-scope');
    problems.push(...clientDisclosureProblems(entry.disclosure));
  }
  if (new Set(value.map((entry) => entry?.id)).size !== value.length) problems.push('invalid-oauth');
  return [...new Set(problems)];
}
const OAUTH_RESPONSE_MAX = 65536;
async function dpopProof(session, method, url, accessToken = null) {
  const target = new URL(url);
  const header = { typ: 'dpop+jwt', alg: 'ES256', jwk: session.jwk };
  const claims = { jti: b64url(randomBytes(16)), htm: method, htu: `${target.origin}${target.pathname}`, iat: Math.floor(Date.now() / 1000),
    ...(session.nonces.get(target.origin) ? { nonce: session.nonces.get(target.origin) } : {}),
    ...(accessToken ? { ath: b64url(new Uint8Array(await subtle().digest('SHA-256', new TextEncoder().encode(accessToken)))) } : {}) };
  const signingInput = `${b64url(new TextEncoder().encode(JSON.stringify(header)))}.${b64url(new TextEncoder().encode(JSON.stringify(claims)))}`;
  const signature = new Uint8Array(await subtle().sign({ name: 'ECDSA', hash: 'SHA-256' }, session.dpopKey, new TextEncoder().encode(signingInput)));
  return `${signingInput}.${b64url(signature)}`;
}
const dpopNonceRequested = (response) => /use_dpop_nonce/.test(response.headers.get('www-authenticate') ?? '') || response.status === 400;
async function oauthPost(fetchRequest, session, url, form, signal) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetchRequest(new Request(url, { method: 'POST', body: new URLSearchParams(form), credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', mode: 'cors', cache: 'no-store',
      headers: { 'content-type': 'application/x-www-form-urlencoded', DPoP: await dpopProof(session, 'POST', url) }, ...(signal ? { signal } : {}) }));
    const nonce = response.headers.get('dpop-nonce');
    if (nonce && /^[\x21-\x7e]{1,256}$/.test(nonce)) session.nonces.set(new URL(url).origin, nonce);
    const bytes = response.body ? await boundedBytes(response.body, OAUTH_RESPONSE_MAX, 30000, signal) : new Uint8Array();
    let body = null; try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { body = null; }
    if (response.ok && record(body)) return body;
    if (attempt === 0 && nonce && dpopNonceRequested(response) && record(body) && body.error === 'use_dpop_nonce') continue;
    throw localError('unavailable');
  }
  throw localError('unavailable');
}
function createOAuthCalls({ declaration, oauthAgent, confirm, profile, appIdentity, tables }) {
  if (typeof oauthAgent !== 'function') throw new TypeError('oauth.authorize requires the host oauthAgent (system browser / Custom Tabs / ASWebAuthenticationSession)');
  const fetchRequest = globalThis.fetch.bind(globalThis);
  const byId = new Map(declaration.oauth.map((entry) => [entry.id, entry]));
  const details = (entry, step) => Object.freeze({ kind: 'oauth', profile, app: appIdentity, disclosure: entry.disclosure, scope: null, payload: null,
    capability: 'host-local', service: 'oauth', operation: step, endpointOrigin: entry.issuer, dataCategories: Object.freeze(['oauth-authorization']), redirectOrigins: Object.freeze([]),
    oauth: Object.freeze({ id: entry.id, issuer: entry.issuer, scope: entry.scope, step, clientId: entry['client-id'], redirectUri: entry['redirect-uri'] }) });
  async function tokens(session, entry, body) {
    // Only a DPoP-bound token for the declared issuer; the tokens stay in the host.
    if (typeof body.access_token !== 'string' || body.access_token.length > 8192 || String(body.token_type).toLowerCase() !== 'dpop') throw localError('unavailable');
    if (Object.hasOwn(body, 'refresh_token') && (typeof body.refresh_token !== 'string' || body.refresh_token.length > 8192)) throw localError('unavailable');
    session.access = body.access_token; session.refresh = body.refresh_token ?? null;
    session.expires = Number.isSafeInteger(body.expires_in) ? Date.now() + body.expires_in * 1000 : null;
    session.sub = typeof body.sub === 'string' && body.sub.length <= 256 ? body.sub : null;
    session.granted = typeof body.scope === 'string' && body.scope.length <= 1024 ? body.scope : entry.scope;
    return { sub: session.sub, scope: session.granted, expiresIn: Number.isSafeInteger(body.expires_in) ? body.expires_in : null };
  }
  return {
    async 'oauth.authorize'(input, signal) {
      cryptoArgs(input, ['id'], ['loginHint']);
      const entry = typeof input.id === 'string' ? byId.get(input.id) : null;
      if (!entry) throw localError('not-declared');
      if (Object.hasOwn(input, 'loginHint') && !plainWords(input.loginHint, 256)) throw localError('invalid-arguments');
      const verifier = b64url(randomBytes(32));
      const challenge = b64url(new Uint8Array(await subtle().digest('SHA-256', new TextEncoder().encode(verifier))));
      const state = b64url(randomBytes(16));
      const pair = await subtle().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
      const jwkFull = await subtle().exportKey('jwk', pair.publicKey);
      const session = { cls: 'oauth', oauth: entry.id, issuer: entry.issuer, dpopKey: pair.privateKey, jwk: Object.freeze({ kty: 'EC', crv: 'P-256', x: jwkFull.x, y: jwkFull.y }), nonces: new Map(), access: null, refresh: null };
      const params = { client_id: entry['client-id'], response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state, redirect_uri: entry['redirect-uri'], scope: entry.scope,
        ...(input.loginHint ? { login_hint: input.loginHint } : {}) };
      let browserStarted = null;
      let authorizeUrl;
      if (entry['par-endpoint']) {
        // PAR happens before the browser opens; it is part of the approved request, so consent comes first.
        const approved = await confirm(details(entry, 'authorize'), signal).catch(() => { throw localError('busy'); });
        if (approved !== true) throw localError('not-approved');
        const pushed = await oauthPost(fetchRequest, session, entry['par-endpoint'], params, signal);
        if (typeof pushed.request_uri !== 'string' || pushed.request_uri.length > 1024) throw localError('unavailable');
        authorizeUrl = `${entry['authorization-endpoint']}?${new URLSearchParams({ client_id: entry['client-id'], request_uri: pushed.request_uri })}`;
        browserStarted = Promise.resolve().then(() => oauthAgent({ url: authorizeUrl, redirectUri: entry['redirect-uri'], signal }));
      } else {
        authorizeUrl = `${entry['authorization-endpoint']}?${new URLSearchParams(params)}`;
        // The system browser opens inside the trusted Allow click.
        const approved = await confirm(details(entry, 'authorize'), signal, () => { browserStarted = Promise.resolve(oauthAgent({ url: authorizeUrl, redirectUri: entry['redirect-uri'], signal })); }).catch(() => { throw localError('busy'); });
        if (approved !== true) throw localError('not-approved');
      }
      let redirected;
      try { redirected = new URL(await browserStarted); } catch { throw localError('not-approved'); }
      const expected = new URL(entry['redirect-uri']);
      if (redirected.origin !== expected.origin || redirected.protocol !== expected.protocol || redirected.pathname !== expected.pathname) throw localError('invalid-arguments');
      const query = redirected.searchParams.size ? redirected.searchParams : new URLSearchParams(redirected.hash.slice(1));
      // state must match exactly (CSRF / mix-up); iss, when present, must be the declared issuer (RFC 9207).
      if (query.get('state') !== state || (query.has('iss') && query.get('iss') !== entry.issuer)) throw localError('invalid-arguments');
      if (query.has('error') || !query.get('code') || query.get('code').length > 2048) throw localError('not-approved');
      const body = await oauthPost(fetchRequest, session, entry['token-endpoint'], { grant_type: 'authorization_code', code: query.get('code'), redirect_uri: entry['redirect-uri'], client_id: entry['client-id'], code_verifier: verifier }, signal);
      const shown = await tokens(session, entry, body);
      return { session: tables.add(signal, session), ...shown };
    },
    async 'oauth.refresh'(input, signal) {
      cryptoArgs(input, ['session']);
      const session = tables.get(signal, input.session, (candidate) => candidate.cls === 'oauth');
      if (!session.refresh) throw localError('not-found');
      const entry = byId.get(session.oauth);
      const approved = await confirm(details(entry, 'refresh'), signal).catch(() => { throw localError('busy'); });
      if (approved !== true) throw localError('not-approved');
      const body = await oauthPost(fetchRequest, session, entry['token-endpoint'], { grant_type: 'refresh_token', refresh_token: session.refresh, client_id: entry['client-id'] }, signal);
      return tokens(session, entry, body);
    },
    async 'oauth.release'(input, signal) {
      cryptoArgs(input, ['session']);
      const session = tables.get(signal, input.session, (candidate) => candidate.cls === 'oauth');
      session.access = null; session.refresh = null; tables.release(signal, input.session);
      return {};
    },
  };
}
// For the broker: the OAuth session a guest names in an operation payload, from the same mount and app.
function oauthSessionFor(link, signal, handle, id) {
  return link.tables.get(signal, handle, (entry) => entry.cls === 'oauth' && entry.oauth === id && typeof entry.access === 'string');
}

/** Default link target in the host document: a new top-level browsing context with no opener and no
 * referrer, opened inside the trusted click. A Tauri or Android host passes its own (the system browser). */
export function browserClientLinkTarget(url) {
  globalThis.open?.(url, '_blank', 'noopener,noreferrer');
}

/** A file name the host may save under: the last path segment only, without control, bidi or reserved
 * characters, leading or trailing dots, or a Windows device name, with an extension that matches the type
 * (the type's extension is appended when it does not). null when the type is not an allowed save type. */
export function clientSaveFileName(name, type, declaredExtensions = []) {
  const fixed = typeof type === 'string' && Object.hasOwn(CLIENT_SAVE_TYPES, type) ? CLIENT_SAVE_TYPES[type] : null;
  // An opaque file takes only the extensions its descriptor declared; never an unsafe one.
  const extensions = type === 'application/octet-stream'
    ? (Array.isArray(declaredExtensions) ? declaredExtensions.filter((ext) => typeof ext === 'string' && /^[a-z0-9]{1,8}$/.test(ext) && !UNSAFE_EXTENSIONS.has(ext)) : [])
    : fixed;
  if (!extensions || extensions.length === 0 || typeof name !== 'string' || name.length > 1024) return null;
  const trim = (text) => text.replace(/^[\s.]+|[\s.]+$/g, '');
  let base = trim(name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff<>:"|?*%]/g, ''));
  if (!base) base = 'download';
  const dot = base.lastIndexOf('.');
  const extension = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  const matches = extensions.includes(extension);
  let stem = trim((matches ? base.slice(0, dot) : base).slice(0, 120)) || 'download';
  if (/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(stem.split('.')[0])) stem = `_${stem}`;
  return `${stem}.${matches ? extension : extensions[0]}`;
}

/** Default save target in the host document: a host-origin Blob URL and <a download>, run inside the trusted
 * click. A Tauri or Android host passes its own target (the platform save dialog). */
export function browserClientSaveTarget({ name, type, bytes }) {
  const doc = globalThis.document;
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = doc.createElement('a');
  link.href = url; link.download = name; link.rel = 'noopener';
  doc.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function validAppIdentity(app) {
  return app === null || (record(app) && Object.keys(app).every((key) => ['name', 'provider', 'privacy-policy'].includes(key))
    && (!Object.hasOwn(app, 'name') || plainWords(app.name, 80)) && (!Object.hasOwn(app, 'provider') || plainWords(app.provider, 120))
    && (!Object.hasOwn(app, 'privacy-policy') || validHttpsUrl(app['privacy-policy'])));
}

/** Host-local calls for one admitted restricted-wasm-v1 app (KOTOBA-968). `admitted` is the result of
 * verifySignedClientDescriptor. `appId` is the host's own id for the app (its registry entry, the Tauri
 * identifier); it must equal the declared `host-local.app-id`, and it is the storage partition, never chosen
 * by the guest. `storage` is a conformant host backend (clientStorageBackendProblems); `consentHost` is the
 * canonical consent host, which shows the save prompt; `saveTarget` writes an approved file. Pass the handle
 * to mountRestrictedClientApp as `hostLocal`; `clearAppData()` deletes all of this app's stored data.
 * `call(call, args)` on the handle is for one thing only (KOTOBA-970): the app's own host-document code, in its last
 * trusted-page-v1 release, copies its data in before the app moves to restricted-wasm-v1. It is not a general host
 * API and not a bridge for other apps. A host drops its use of `call` once the app has moved; a restricted guest
 * calls over its own port. */
export function createClientHostLocal({ admitted, appId, storage = null, consentHost = null, saveTarget = browserClientSaveTarget, linkTarget = browserClientLinkTarget, app = null,
  keyStore = null, deviceCommands = null, oauthAgent = null, pickTarget = browserClientPickTarget, openTarget: fileOpenTarget = browserClientOpenTarget } = {}) {
  if (!admittedDescriptors.has(admitted)) throw new TypeError('an admitted descriptor from verifySignedClientDescriptor is required');
  const declaration = admitted.runtime['host-local'];
  if (!record(declaration)) throw new TypeError('the descriptor declares no host-local calls');
  if (typeof appId !== 'string' || appId !== declaration['app-id']) throw new TypeError('the declared app id is not the host app id');
  if (!validAppIdentity(app)) throw new TypeError('invalid app identity');
  const allowed = new Set(declaration.calls.filter((call) => LOCAL_IMPLEMENTED.has(call)));
  let storageCalls = null;
  if (declaration.storage) {
    const problems = clientStorageBackendProblems(storage);
    if (problems.length) throw new TypeError(`storage backend is not conformant: ${problems.join(', ')}`);
    storageCalls = createStorage(storageCore(storage, appId), declaration);
  }
  let confirm = null;
  const signing = (declaration.keys ?? []).some((key) => key.type === 'ed25519');
  if (declaration.save || declaration.links || declaration.pick || declaration.open || declaration['device-commands'] || declaration.oauth || signing) {
    confirm = consentHosts.get(consentHost);
    if (!confirm) throw new TypeError('device.save, device.openLink, device.pick, device.open, device.command, keys.sign and oauth.* require the canonical trusted consent host');
    if (typeof saveTarget !== 'function' || typeof linkTarget !== 'function' || typeof pickTarget !== 'function' || typeof fileOpenTarget !== 'function') throw new TypeError('invalid save, link, pick or open target');
  }
  // KOTOBA-974: persistent keys need a conformant host key store (platform keystore on Tauri / Android).
  if (declaration.keys) {
    const problems = clientKeyStoreProblems(keyStore);
    if (problems.length) throw new TypeError(`key store is not conformant: ${problems.join(', ')}`);
  }
  const profile = admitted.runtime.profile;
  const appIdentityEarly = app === null ? null : freezeClone(app);
  const keyCalls = createKeyCalls({ appId, declaration, keyStore: declaration.keys ? keyStore : null, confirm, profile, appIdentity: appIdentityEarly });
  const deviceCommand = declaration['device-commands'] ? createDeviceCommandCalls({ declaration, registry: deviceCommands, confirm, profile, appIdentity: appIdentityEarly }) : null;
  const oauthCalls = declaration.oauth ? createOAuthCalls({ declaration, oauthAgent, confirm, profile, appIdentity: appIdentityEarly, tables: keyCalls.tables }) : null;
  let picking = false;
  // device.pick: the host prompt, then the OS file chooser opened inside its trusted click; only the chosen file
  // reaches the guest. device.open: hands a file to the device's default app for its type, after the prompt.
  async function pick(input, signal) {
    cryptoArgs(input, [], ['types']);
    const types = input.types ?? declaration.pick['mime-types'];
    if (!Array.isArray(types) || types.length === 0 || !types.every((type) => declaration.pick['mime-types'].includes(type))) throw localError('not-declared');
    if (picking) throw localError('busy');
    picking = true;
    try {
      let chosen = null;
      const approved = await confirm(Object.freeze({ kind: 'pick', profile, app: appIdentityEarly, payload: null, pick: Object.freeze({ types: Object.freeze([...types]), limit: declaration.pick['max-bytes'] }) }),
        signal, () => { chosen = Promise.resolve(pickTarget(Object.freeze({ types: Object.freeze([...types]), maxBytes: declaration.pick['max-bytes'] }))); }).catch(() => { throw localError('busy'); });
      if (approved !== true) throw localError('not-approved');
      let file;
      try { file = await chosen; } catch { throw localError('unavailable'); }
      if (file === null || file === undefined) throw localError('not-approved');
      const bytes = record(file) ? guestBytes(file.bytes) : null;
      if (!bytes || typeof file.name !== 'string' || typeof file.type !== 'string') throw localError('unavailable');
      if (bytes.byteLength > declaration.pick['max-bytes']) throw localError('too-large');
      if (!types.includes(file.type)) throw localError('not-declared');
      const name = file.name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').slice(0, 255) || 'file';
      return { name, type: file.type, value: bytes };
    } finally { picking = false; }
  }
  async function openFile(input, signal) {
    if (!exactKeys(input, ['name', 'type', 'value'])) throw localError('invalid-arguments');
    if (!declaration.open['mime-types'].includes(input.type)) throw localError('not-declared');
    const bytes = guestBytes(input.value);
    if (!bytes) throw localError('invalid-arguments');
    if (bytes.byteLength > declaration.open['max-bytes']) throw localError('too-large');
    const name = clientSaveFileName(input.name, input.type);
    if (!name) throw localError('invalid-arguments');
    if (picking) throw localError('busy');
    picking = true;
    try {
      const file = Object.freeze({ name, type: input.type, bytes });
      const approved = await confirm(Object.freeze({ kind: 'open', profile, app: appIdentityEarly, payload: payloadSummary(bytes, input.type),
        open: Object.freeze({ name, type: input.type, bytes: bytes.byteLength, limit: declaration.open['max-bytes'] }) }), signal, () => fileOpenTarget(file)).catch(() => { throw localError('busy'); });
      if (approved !== true) throw localError('not-approved');
      return { opened: true, name };
    } finally { picking = false; }
  }
  const openTarget = linkTarget;
  const appIdentity = app === null ? null : freezeClone(app);
  const target = saveTarget;
  let saving = false;
  async function save(input, signal) {
    if (!exactKeys(input, ['name', 'type', 'value'])) throw localError('invalid-arguments');
    if (!declaration.save['mime-types'].includes(input.type)) throw localError('not-declared');
    const bytes = guestBytes(input.value);
    if (!bytes) throw localError('invalid-arguments');
    if (bytes.byteLength > declaration.save['max-bytes']) throw localError('too-large');
    const name = clientSaveFileName(input.name, input.type, declaration.save['octet-stream-extensions'] ?? []);
    if (!name) throw localError('invalid-arguments');
    if (saving) throw localError('busy');
    saving = true;
    try {
      const file = Object.freeze({ name, type: input.type, bytes });
      let approved;
      try {
        approved = await confirm(Object.freeze({
          kind: 'save', profile: admitted.runtime.profile, app: appIdentity, payload: payloadSummary(bytes, input.type),
          save: Object.freeze({ name, type: input.type, bytes: bytes.byteLength, limit: declaration.save['max-bytes'] }),
        }), signal, () => target(file));
      } catch { throw localError('busy'); }
      if (approved !== true) throw localError('not-approved');
      return { saved: true, name };
    } finally { saving = false; }
  }
  // device.openLink is egress: the URL (its path and query) reaches the destination. Only https, only a declared
  // origin, no credentials, within the declared length; the prompt names the origin and shows the whole URL.
  async function openLink(input, signal) {
    if (!exactKeys(input, ['url']) || typeof input.url !== 'string' || input.url.length > declaration.links['max-url-length']) throw localError('invalid-arguments');
    let url;
    try { url = new URL(input.url); } catch { throw localError('invalid-arguments'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.href.length > declaration.links['max-url-length']) throw localError('invalid-arguments');
    if (!declaration.links.targets.some((target) => linkTargetAllows(target, url))) throw localError('not-declared');
    if (saving) throw localError('busy');
    saving = true;
    try {
      const href = url.href;
      let approved;
      try {
        approved = await confirm(Object.freeze({ kind: 'link', profile: admitted.runtime.profile, app: appIdentity, payload: null,
          link: Object.freeze({ origin: url.origin, url: href }) }), signal, () => openTarget(href));
      } catch { throw localError('busy'); }
      if (approved !== true) throw localError('not-approved');
      return { opened: true };
    } finally { saving = false; }
  }
  async function dispatch(call, input, signal, emit, direct = false) {
    if (typeof call !== 'string' || !allowed.has(call)) throw localError('not-declared');
    if (!record(input) || !plainLocalData(input)) throw localError('invalid-arguments');
    // The bytes a call carries are counted before it waits for anything (finding 5).
    if (argumentBytes(input) > BATCH_BYTES_MAX) throw localError('too-large');
    if (call === 'device.save') return save(input, signal);
    if (call === 'device.openLink') return openLink(input, signal);
    if (call === 'device.pick') return pick(input, signal);
    if (call === 'device.open') return openFile(input, signal);
    if (call === 'device.command') return deviceCommand(input, signal);
    if (call.startsWith('oauth.')) return oauthCalls[call](input, signal);
    // crypto.importKey brings an existing key in once, for migration: host-document code only (handle.call).
    if (call === 'crypto.importKey') { if (!direct) throw localError('not-declared'); return keyCalls.importKey(input, signal); }
    if (KEY_CALL(call)) return keyCalls.calls[call](input, signal);
    return storageCalls.call(call, input, emit, signal);
  }
  const lifetime = new AbortController();
  const handle = Object.freeze({
    // Clearing deletes the stored data and this app's persistent keys (crypto-shred, Legal L4).
    async clearAppData() { if (storageCalls) await storageCalls.clearAll(); await keyCalls.clear(); },
    // KOTOBA-974 D: continuous signing approvals are revocable from the host's settings at any time.
    revokeSigningApproval(id) { keyCalls.revokeSigning(id); },
    signingApprovals() { return keyCalls.signingApprovals(); },
    // Direct calls from host-document code: a trusted-page-v1 app's last release copies its IndexedDB data into
    // host-local storage before it moves to restricted-wasm-v1 (migration). Results and errors match the guest's.
    async call(call, args) {
      try { return { ok: true, result: (await dispatch(call, args, lifetime.signal, () => {}, true)) ?? null }; }
      catch (error) { return { ok: false, error: error instanceof ClientLocalError ? error.message : 'unavailable' }; }
    },
  });
  canonicalHostLocals.set(handle, Object.freeze({ dispatch, descriptor: canonical(admitted.runtime), keys: keyCalls,
    storage: storageCalls ? Object.freeze({ core: storageCore(storage, appId), declaration }) : null }));
  return handle;
}

/** Delete an app's host-local data, for example when the user removes the app (Legal condition 4). */
export async function clearClientAppData({ appId, storage = null, keyStore = null }) {
  if (typeof appId !== 'string' || !APP_ID.test(appId)) throw new TypeError('invalid app id');
  if (storage === null && keyStore === null) throw new TypeError('storage or keyStore is required');
  if (storage !== null) {
    const problems = clientStorageBackendProblems(storage);
    if (problems.length) throw new TypeError(`storage backend is not conformant: ${problems.join(', ')}`);
  }
  if (keyStore !== null) {
    const problems = clientKeyStoreProblems(keyStore);
    if (problems.length) throw new TypeError(`key store is not conformant: ${problems.join(', ')}`);
  }
  if (storage !== null) {
    const core = storageCore(storage, appId);
    try { await core.run(() => core.clear()); } catch { throw new Error('unavailable'); }
  }
  // KOTOBA-974: the app's persistent keys go with it.
  if (keyStore !== null) {
    try { await keyStore.clear(appId); } catch { throw new Error('unavailable'); }
  }
}

/** Wrap a raw host key-value store as a storage backend that encrypts at rest (Legal L3, Yataverse review
 * finding 3):
 * - values: AES-GCM-256, padded to a multiple of 4 KiB so the stored size shows only a bucket;
 * - names: a record is filed under HMAC-SHA256(index key, name); the name, size and time are inside an
 *   encrypted meta record, so neither file names nor exact sizes are readable at rest;
 * - the additional data binds every ciphertext to its partition and index, so a record copied elsewhere does
 *   not decrypt;
 * - keys: a non-extractable AES-GCM key and HMAC key per partition. They come from `keyProvider`
 *   ({ keys(partition, { create }) -> { encryption, index } | null, delete(partition) }), which a Tauri or
 *   Android host backs with the platform keystore. Without one they are kept in `kv`, which is acceptable
 *   only for a plain browser host with no OS backup (key-custody 'host-profile').
 * `kv`: async get(k), entries(prefix) -> [[k, v]], deletePrefix(prefix), and update(keys, decide): read `keys`
 * and apply decide(currentValues) -> { writes: [['put', k, v] | ['delete', k]], result } in one transaction
 * (abort when decide returns { abort }). It must keep CryptoKey objects as they are (IndexedDB does).
 * `conformance` is the host's attested declaration of the other MUSTs; it is required. */
export function createEncryptedClientStorageBackend({ kv, conformance, keyProvider = null }) {
  for (const method of ['get', 'entries', 'update', 'deletePrefix']) if (typeof kv?.[method] !== 'function') throw new TypeError('invalid key-value store');
  if (!record(conformance)) throw new TypeError('the host must supply its storage conformance declaration');
  if (keyProvider !== null && (typeof keyProvider.keys !== 'function' || typeof keyProvider.delete !== 'function')) throw new TypeError('invalid key provider');
  const subtle = globalThis.crypto.subtle;
  const text = new TextEncoder();
  const keyName = (partition) => `k\u0000${partition}`;
  const metaPrefix = (partition) => `m\u0000${partition}\u0000`;
  const dataPrefix = (partition) => `d\u0000${partition}\u0000`;
  const aad = (kind, partition, index) => text.encode(`kotoba.client-storage.v2\n${kind}\n${partition}\n${index}`);
  const PAD = 4096;
  const pending = new Map();
  const usable = (keys) => record(keys) && keys.encryption instanceof CryptoKey && keys.index instanceof CryptoKey
    && keys.encryption.extractable === false && keys.index.extractable === false;
  async function partitionKeys(partition, create) {
    if (keyProvider) {
      const keys = await keyProvider.keys(partition, { create });
      if (keys === null && !create) return null;
      if (!usable(keys)) throw new Error('key provider returned unusable keys');
      return keys;
    }
    const existing = await kv.get(keyName(partition));
    if (existing || !create) return existing ?? null;
    if (!pending.has(partition)) {
      pending.set(partition, (async () => {
        const encryption = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        const index = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
        return kv.update([keyName(partition)], ([current]) => (current ? { writes: [], result: current }
          : { writes: [['put', keyName(partition), { encryption, index }]], result: { encryption, index } }));
      })().finally(() => pending.delete(partition)));
    }
    return pending.get(partition);
  }
  const indexOf = async (keys, partition, name) => hexBytes(new Uint8Array(await subtle.sign('HMAC', keys.index, text.encode(`${partition}\n${name}`))));
  const seal = async (keys, kind, partition, index, bytes) => {
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    return { iv, data: new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(kind, partition, index) }, keys.encryption, bytes)) };
  };
  const open = async (keys, kind, partition, index, sealed) => new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv, additionalData: aad(kind, partition, index) }, keys.encryption, sealed.data));
  const padded = (bytes) => { const out = new Uint8Array(Math.ceil(Math.max(bytes.byteLength, 1) / PAD) * PAD); out.set(bytes); return out; };
  // The meta plaintext is padded too, so the name's length is not readable either.
  const metaBytes = (meta) => { const body = text.encode(JSON.stringify(meta)); const out = new Uint8Array(Math.ceil((body.byteLength + 4) / 256) * 256); new DataView(out.buffer).setUint32(0, body.byteLength); out.set(body, 4); return out; };
  const metaOf = (bytes) => JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(0))));
  const deleteKeys = async (partition) => {
    if (keyProvider) await keyProvider.delete(partition);
    else await kv.update([keyName(partition)], () => ({ writes: [['delete', keyName(partition)]], result: null }));
  };
  const declared = Object.freeze({ ...conformance, schema: CLIENT_STORAGE_CONFORMANCE_SCHEMA, 'encrypted-at-rest': true, 'encrypted-names': true,
    'key-custody': keyProvider ? 'platform-keystore' : 'host-profile' });
  // One entry at rest: the sealed value and the sealed meta record, each with its 12-byte IV and 16-byte GCM tag.
  const SEAL = 12 + 16;
  return Object.freeze({
    conformance: declared,
    storedBytes(name, bytes) {
      return Math.ceil(Math.max(bytes, 1) / PAD) * PAD + SEAL + metaBytes({ name, bytes, modified: Date.now() }).byteLength + SEAL;
    },
    async get(partition, name) {
      const keys = await partitionKeys(partition, false);
      if (!keys) return null;
      const index = await indexOf(keys, partition, name);
      const meta = await kv.get(`${metaPrefix(partition)}${index}`);
      if (!meta) return null;
      const info = metaOf(await open(keys, 'meta', partition, index, meta));
      const data = await kv.get(`${dataPrefix(partition)}${index}`);
      if (info.name !== name || !data) throw new Error('storage record mismatch');
      return { value: (await open(keys, 'data', partition, index, data)).slice(0, info.bytes), version: meta.version };
    },
    async list(partition) {
      const keys = await partitionKeys(partition, false);
      if (!keys) return [];
      const prefix = metaPrefix(partition);
      const out = [];
      for (const [stored, meta] of await kv.entries(prefix)) {
        const info = metaOf(await open(keys, 'meta', partition, stored.slice(prefix.length), meta));
        out.push({ key: info.name, bytes: info.bytes, modified: info.modified, version: meta.version });
      }
      return out;
    },
    // Encrypt every value first; then one transaction checks each expected version, assigns versions and writes.
    async batch(partition, ops) {
      const keys = await partitionKeys(partition, ops.some((op) => op.put));
      if (!keys) return ops.every((op) => !Object.hasOwn(op, 'expect') || op.expect === 0) ? { versions: Object.fromEntries(ops.map((op) => [op.delete.key, 0])) } : { conflict: true };
      const now = Date.now();
      const prepared = [];
      for (const op of ops) {
        const name = (op.put ?? op.delete).key;
        const index = await indexOf(keys, partition, name);
        const entry = { name, index, expect: op.expect, put: null };
        if (op.put) {
          entry.put = {
            meta: await seal(keys, 'meta', partition, index, metaBytes({ name, bytes: op.put.value.byteLength, modified: now })),
            data: await seal(keys, 'data', partition, index, padded(op.put.value)),
          };
        }
        prepared.push(entry);
      }
      const metaKeys = [...new Set(prepared.map((entry) => `${metaPrefix(partition)}${entry.index}`))];
      return kv.update(metaKeys, (current) => {
        const versions = new Map(metaKeys.map((key, i) => [key, current[i]?.version ?? 0]));
        const writes = []; const result = {};
        for (const entry of prepared) {
          const metaKey = `${metaPrefix(partition)}${entry.index}`; const dataKey = `${dataPrefix(partition)}${entry.index}`;
          const version = versions.get(metaKey);
          if (entry.expect !== undefined && entry.expect !== version) return { abort: true, result: { conflict: true } };
          if (entry.put) {
            versions.set(metaKey, version + 1);
            writes.push(['put', metaKey, { ...entry.put.meta, version: version + 1 }], ['put', dataKey, entry.put.data]);
            result[entry.name] = version + 1;
          } else {
            versions.set(metaKey, 0);
            writes.push(['delete', metaKey], ['delete', dataKey]);
            result[entry.name] = 0;
          }
        }
        return { writes, result: { versions: result } };
      });
    },
    // Deleting the partition keys as well makes any leftover copy of the ciphertext unreadable.
    async clear(partition) {
      await kv.deletePrefix(metaPrefix(partition)); await kv.deletePrefix(dataPrefix(partition));
      await deleteKeys(partition);
    },
    // Custody probe for verifyHostStorageConformance (host realm only; never handed to a guest): a
    // throwaway partition gets its keys exactly as storage does, then both keys must reject exportKey.
    // It cannot prove a provider really uses a platform keystore; that stays the host's attested duty.
    async keyCustodyProbe(partition) {
      const keys = await partitionKeys(partition, true);
      if (!usable(keys)) { await deleteKeys(partition); return false; }
      let custody = true;
      for (const key of [keys.encryption, keys.index]) {
        try { await subtle.exportKey('jwk', key); custody = false; } catch { /* non-extractable: export must fail */ }
      }
      await deleteKeys(partition);
      return custody;
    },
  });
}

function indexedDbKv(idb, name) {
  let opened = null;
  const open = () => (opened ??= new Promise((resolve, reject) => {
    const request = idb.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opened = null; reject(new Error('storage open failed')); };
  }));
  const transaction = async (mode, body) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('kv', mode); let result; let aborted = false;
      body(tx.objectStore('kv'), (value) => { result = value; }, () => { aborted = true; tx.abort(); });
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => { if (!aborted) reject(new Error('storage transaction failed')); };
      tx.onabort = () => (aborted ? resolve(result) : reject(new Error('storage transaction aborted')));
    });
  };
  const range = (prefix) => globalThis.IDBKeyRange.bound(prefix, `${prefix}￿`);
  return Object.freeze({
    get: (key) => transaction('readonly', (store, done) => { const r = store.get(key); r.onsuccess = () => done(r.result ?? null); }),
    // Read the keys, decide synchronously and write, all inside one readwrite transaction.
    update: (keys, decide) => transaction('readwrite', (store, done, abort) => {
      const current = new Array(keys.length); let left = keys.length;
      const apply = () => {
        const decision = decide(current);
        done(decision.result);
        if (decision.abort) { abort(); return; }
        for (const [kind, key, value] of decision.writes) { if (kind === 'put') store.put(value, key); else store.delete(key); }
      };
      if (left === 0) { apply(); return; }
      keys.forEach((key, i) => { const r = store.get(key); r.onsuccess = () => { current[i] = r.result ?? null; left -= 1; if (left === 0) apply(); }; });
    }),
    deletePrefix: (prefix) => transaction('readwrite', (store) => { store.delete(range(prefix)); }),
    entries: (prefix) => transaction('readonly', (store, done) => {
      const keys = store.getAllKeys(range(prefix)); const values = store.getAll(range(prefix));
      values.onsuccess = () => done(keys.result.map((key, i) => [key, values.result[i]]));
    }),
  });
}

/** A storage backend on IndexedDB in the trusted host origin, encrypted at rest with encrypted names. The host
 * supplies `conformance`, its attested declaration (there is no default). A plain browser host declares
 * 'no-cloud-backup': 'no-os-backup' (browsers do not back site data up to an OS cloud), may keep its keys in
 * IndexedDB and calls clearAppData / clearClientAppData from its settings and when the user removes the app.
 * A host whose data directory an OS backs up (a Tauri WebView on Android or macOS) declares true only with
 * backup disabled (allowBackup="false" with dataExtractionRules, or excludedFromBackup) and must pass a
 * `keyProvider` backed by the platform keystore (docs/client-runtime-review-20261122-host-local.md, T4, T6). */
export function createIndexedDbClientStorageBackend({ indexedDB = globalThis.indexedDB, name = 'kotoba-client-host-storage-v2', conformance, keyProvider = null } = {}) {
  if (!indexedDB || typeof indexedDB.open !== 'function') throw new TypeError('IndexedDB is required');
  return createEncryptedClientStorageBackend({ kv: indexedDbKv(indexedDB, name), conformance, keyProvider });
}

/** Host-adapter conformance check for host-local storage (Legal's MUSTs, 2026-11-22). Every host (browser,
 * Tauri, Android) runs it against its real backend in its own test suite and records the report with the
 * runtime digest it vendors. Behaviour it can observe is tested (isolation, round trip, versions and
 * compare-and-swap inside the backend, all-or-nothing batch, clear). For a backend from
 * createEncryptedClientStorageBackend / createIndexedDbClientStorageBackend, key custody is verified too:
 * the keyProvider (or kv-kept) keys must reject exportKey (KOTOBA-975). The remaining MUSTs it cannot
 * (OS cloud backup, platform-keystore custody as a platform fact, encryption on disk, removal with the
 * app, no logging) are reported as declared, `verified: false`, and the host attaches its own evidence
 * (Android allowBackup=false plus dataExtractionRules or noBackupFilesDir; Keystore / Keychain keys with
 * kSecAttrSynchronizable=false and a ThisDeviceOnly accessibility; files excludedFromBackup). */
export async function verifyHostStorageConformance(backend) {
  const results = [];
  const add = (name, passed, message, verified = true) => results.push(Object.freeze({ case: name, passed, verified, message }));
  const problems = clientStorageBackendProblems(backend);
  add('declaration', problems.length === 0, problems.join(', ') || 'declared');
  if (problems.length === 0) {
    const nonce = hexBytes(globalThis.crypto.getRandomValues(new Uint8Array(8)));
    const a = `conformance.a${nonce}.test`; const b = `conformance.b${nonce}.test`;
    const value = globalThis.crypto.getRandomValues(new Uint8Array(64));
    try {
      const first = await backend.batch(a, [{ put: { key: 'files/probe', value }, expect: 0 }]);
      add('version-assigned', first?.versions?.['files/probe'] === 1, 'the backend assigns version 1 to a new key');
      const back = await backend.get(a, 'files/probe');
      add('round-trip', back?.value instanceof Uint8Array && hexBytes(back.value) === hexBytes(value) && back.version === 1, 'stored bytes and version come back unchanged');
      add('compare-and-swap', (await backend.batch(a, [{ put: { key: 'files/probe', value }, expect: 0 }]))?.conflict === true
        && (await backend.get(a, 'files/probe'))?.version === 1, 'a stale expected version is refused inside the backend and changes nothing');
      add('isolation-get', (await backend.get(b, 'files/probe')) === null, 'another partition cannot read the value');
      add('isolation-list', !(await backend.list(b)).some((entry) => entry.key === 'files/probe'), 'another partition does not list the key');
      add('list', (await backend.list(a)).some((entry) => entry.key === 'files/probe' && entry.bytes === 64 && Number.isFinite(entry.modified) && entry.version === 1), 'list reports name, size, time and version');
      const atomic = await backend.batch(a, [{ put: { key: 'files/second', value } }, { delete: { key: 'files/probe' }, expect: 9 }]);
      add('atomic', atomic?.conflict === true && (await backend.get(a, 'files/second')) === null && (await backend.get(a, 'files/probe')) !== null, 'a batch with one conflict applies nothing');
      await backend.batch(a, [{ put: { key: 'files/second', value } }, { delete: { key: 'files/probe' } }]);
      add('batch', (await backend.get(a, 'files/probe')) === null && (await backend.get(a, 'files/second')) !== null, 'a batch applies its puts and deletes');
      await backend.clear(a);
      add('clear', (await backend.get(a, 'files/second')) === null && (await backend.list(a)).length === 0, 'clear removes the partition');
    } catch { add('behaviour', false, 'the backend failed during the probe'); }
    finally { try { await backend.clear(a); await backend.clear(b); } catch { /* reported above */ } }
    // Key custody the factory backends can prove: the keyProvider (or kv-kept) keys must reject exportKey.
    // A raw backend declares custody without a probe, so it stays host evidence, verified: false.
    if (typeof backend.keyCustodyProbe === 'function') {
      let custody = false;
      try { custody = (await backend.keyCustodyProbe(`conformance.custody${nonce}.test`)) === true; } catch { custody = false; }
      add('key-custody', custody, custody ? 'the storage keys reject exportKey (non-extractable)' : 'a storage key is extractable: exportKey succeeded', true);
    }
    for (const must of ['no-cloud-backup', 'key-custody', 'encrypted-at-rest', 'encrypted-names', 'removed-with-app', 'no-logging']) {
      if (must === 'key-custody' && results.some((r) => r.case === 'key-custody')) continue;
      add(must, true, `declared by the host as ${JSON.stringify(backend.conformance[must])}; attach the host evidence`, false);
    }
  }
  return Object.freeze({ schema: 'kotoba.host-storage-conformance-report.v1', conformant: results.length > 0 && results.every((r) => r.passed), results: Object.freeze(results) });
}

// ---- JUN-1611: a scoped ConsentGrant for continuing a saved agent conversation (desktop host-consent profile) ----
// Owner decision 2026-12-06 (JUN-1596): reading the full card before every turn of a saved conversation is
// redundant, so the person may, on the full card and with LocalAuthentication, issue a grant that lets later turns of
// that one conversation run without a card, inside an exact scope, until an expiry and a use limit, both bounded and
// shown. Every run is still recorded: the host writes a receipt before it spawns. The grant covers one action only,
// agent-conversation-continue; a new conversation, a terminal pane and every other operation always need the full
// card. Apps, bots, command-line clients and agents can neither mint, persist nor widen a grant: only the host holds
// the store. Spec: docs/client-runtime-desktop-host-consent.md, section "Scoped grant". Vectors:
// test/vectors/desktop-host-grant-v1.json (test/desktop-host-grant-vectors.mts). Nothing above this section changes.
export const CLIENT_CONSENT_GRANT_SCHEMA = 'kotoba.desktop-consent.grant.v1';
export const CLIENT_CONSENT_GRANT_SCOPE_SCHEMA = 'kotoba.desktop-consent.grant-scope.v1';
export const CLIENT_CONSENT_RECEIPT_SCHEMA = 'kotoba.desktop-consent.receipt.v1';
export const CLIENT_CONSENT_DISCLOSURE_SCHEMA = 'kotoba.desktop-consent.disclosure.v1';
/** The only action a grant can cover in this first version. */
export const CLIENT_CONSENT_GRANT_ACTIONS = Object.freeze(['agent-conversation-continue']);
/** Data categories a grant may cover. Anything else (credentials, keys, payment, keychain, …) is never grantable. */
export const CLIENT_CONSENT_GRANT_CATEGORIES = Object.freeze(['prompts', 'files-read', 'agent-output', 'conversation-history', 'client-address']);
/** Bounds the person chooses within (draft values for the owner): at least 1 minute, at most 24 hours; 1 to 100 runs. */
export const CLIENT_CONSENT_GRANT_MIN_MS = 60000;
export const CLIENT_CONSENT_GRANT_MAX_MS = 86400000;
export const CLIENT_CONSENT_GRANT_USES_MAX = 100;
/** Escalation reasons, in the order they are checked. Each sends the request back to the full card. */
export const CLIENT_CONSENT_GRANT_ESCALATIONS = Object.freeze([
  'new-conversation', 'terminal-not-grantable', 'action-not-grantable', 'category-not-grantable', 'requester-not-grantable',
  'grant-unknown', 'grant-invalid', 'grant-revoked', 'grant-expired', 'grant-used-up',
  'selector-changed', 'conversation-changed', 'agent-changed', 'binary-changed', 'destination-changed', 'country-changed',
  'data-categories-changed', 'folder-changed', 'disclosure-changed', 'limits-changed', 'scope-changed',
]);
const GRANT_BINARY_SHA256 = /^sha256:[0-9a-f]{64}$/;
const GRANT_DISCLOSURE_VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const grantError = (code) => desktopError(code);
const grantDigest = (domain, value) => {
  const json = canonical(value);
  const hash = createSha256();
  hash.update(new TextEncoder().encode(`${domain}\n${json}`));
  return Object.freeze({ json, digest: `sha256:${hash.hex()}` });
};

/** The versioned disclosure a grant acknowledges: `{ schema, version, sha256 }`, where sha256 covers the plan's
 * disclosure object and its data categories (sorted, unique; canonical JSON, domain-separated). The version is the host's label for the
 * card wording it showed; the host bumps it whenever that wording changes. Either one changing escalates. */
export function clientConsentDisclosure(plan, version) {
  if (!record(plan) || plan.schema !== CLIENT_DESKTOP_PLAN_SCHEMA || !record(plan.disclosure)) throw grantError('invalid-plan');
  if (typeof version !== 'string' || !GRANT_DISCLOSURE_VERSION.test(version)) throw grantError('invalid-disclosure-version');
  const { digest } = grantDigest(CLIENT_CONSENT_DISCLOSURE_SCHEMA, { disclosure: plan.disclosure,
    'data-categories': Array.isArray(plan['data-categories']) ? [...new Set(plan['data-categories'])].sort() : null });
  return Object.freeze({ schema: CLIENT_CONSENT_DISCLOSURE_SCHEMA, version, sha256: digest });
}

// Why a plan can never run under any grant, or null.
function grantabilityProblem(plan) {
  if (plan.action === 'agent-conversation-new') return 'new-conversation';
  if (plan.action === 'agent-terminal') return 'terminal-not-grantable';
  if (plan.transport !== 'native-process' || !CLIENT_CONSENT_GRANT_ACTIONS.includes(plan.action) || !record(plan.agent) || !record(plan.agent.conversation)) return 'action-not-grantable';
  if (!Array.isArray(plan['data-categories']) || !plan['data-categories'].every((c) => CLIENT_CONSENT_GRANT_CATEGORIES.includes(c))) return 'category-not-grantable';
  // A grant is issued and used from the host's own UI only. A CLI, pane or agent request keeps the full card with a
  // fresh LocalAuthentication check (Decision 3).
  if (!record(plan.requester) || plan.requester.channel !== 'ui') return 'requester-not-grantable';
  return null;
}

/** The exact scope of a grant for a plan, given what the host measured: `{ 'binary-sha256', 'disclosure-version' }`.
 * Labels are not part of the scope; stored ids are. The prompt, request id, time and requester label vary per turn
 * and are not part of it either; the receipt records them. Throws with the escalation reason for a plan that can
 * never be granted. */
export function clientConsentGrantScope(plan, context) {
  if (!record(plan) || plan.schema !== CLIENT_DESKTOP_PLAN_SCHEMA) throw grantError('invalid-plan');
  const problem = grantabilityProblem(plan);
  if (problem) throw grantError(problem);
  if (!exactKeys(context, ['binary-sha256', 'disclosure-version']) || typeof context['binary-sha256'] !== 'string' || !GRANT_BINARY_SHA256.test(context['binary-sha256'])) throw grantError('invalid-grant-context');
  const d = plan.disclosure;
  const a = plan.agent;
  const disclosure = clientConsentDisclosure(plan, context['disclosure-version']);
  const scope = {
    schema: CLIENT_CONSENT_GRANT_SCOPE_SCHEMA,
    action: plan.action,
    selector: { capability: plan.capability, service: plan.service, operation: plan.operation },
    agent: { id: a.id, argv: [...a.argv], 'prompt-input': a['prompt-input'], ...(Object.hasOwn(a, 'stdin-envelope') ? { 'stdin-envelope': a['stdin-envelope'] } : {}) },
    'binary-sha256': context['binary-sha256'],
    destination: { service: plan.service, recipient: d.recipient },
    country: { country: d.country ?? null, 'country-status': d.countryStatus ?? null, 'country-name': d['country-name'] ?? null },
    'data-categories': [...new Set(plan['data-categories'])].sort(),
    workspace: { kind: a.cwd.kind, id: a.cwd.id },
    conversation: { id: a.conversation.id },
    disclosure: { version: disclosure.version, sha256: disclosure.sha256 },
    'requester-channel': plan.requester.channel,
    limits: plan.limits,
  };
  return freezeClone(JSON.parse(JSON.stringify(scope)));
}

/** Canonical JSON of a scope and its digest: `sha256:` + hex SHA-256 of UTF-8 (`kotoba.desktop-consent.grant-scope.v1`
 * + LF + canonical JSON). */
export function clientConsentGrantScopeDigest(scope) {
  if (!record(scope) || scope.schema !== CLIENT_CONSENT_GRANT_SCOPE_SCHEMA) throw grantError('invalid-scope');
  return grantDigest(CLIENT_CONSENT_GRANT_SCOPE_SCHEMA, scope);
}

// Scope fields in check order, each with the reason its change gives.
const GRANT_SCOPE_FIELDS = Object.freeze([
  // The conversation id is checked before the agent: a continue argv holds it in place of `:conversation`.
  ['schema', 'scope-changed'], ['action', 'action-not-grantable'], ['selector', 'selector-changed'], ['conversation', 'conversation-changed'],
  ['agent', 'agent-changed'], ['binary-sha256', 'binary-changed'], ['destination', 'destination-changed'], ['country', 'country-changed'],
  ['data-categories', 'data-categories-changed'], ['workspace', 'folder-changed'],
  ['disclosure', 'disclosure-changed'], ['requester-channel', 'requester-not-grantable'], ['limits', 'limits-changed'],
]);

/** Whether `plan` may run under `grant` at time `at` (ms) with the host's measured `context`. Returns
 * `{ ok: true, 'scope-digest' }` or `{ ok: false, reason }` with the first reason of CLIENT_CONSENT_GRANT_ESCALATIONS
 * that applies. Matching is exact on every scope field; a revoked, expired or used-up grant never matches. This
 * function only checks: the host's store uses the grant (`createClientConsentGrantStore().run`). */
export function clientConsentGrantMatch(grant, plan, context, at) {
  const no = (reason) => Object.freeze({ ok: false, reason });
  if (!record(plan) || plan.schema !== CLIENT_DESKTOP_PLAN_SCHEMA) return no('action-not-grantable');
  const problem = grantabilityProblem(plan);
  if (problem) return no(problem);
  if (!record(grant)) return no('grant-unknown');
  if (grant.schema !== CLIENT_CONSENT_GRANT_SCHEMA || !record(grant.scope) || !Number.isSafeInteger(at)) return no('grant-invalid');
  let stored;
  try { stored = clientConsentGrantScopeDigest(grant.scope); } catch { return no('grant-invalid'); }
  if (stored.digest !== grant['scope-digest']) return no('grant-invalid');
  // Bounds are re-checked on every match, so a stored grant edited to a longer expiry or a larger (or non-numeric)
  // limit fails closed.
  if (!Number.isSafeInteger(grant['issued-at']) || !Number.isSafeInteger(grant['expires-at'])
      || !limit(grant['expires-at'] - grant['issued-at'], CLIENT_CONSENT_GRANT_MIN_MS, CLIENT_CONSENT_GRANT_MAX_MS)
      || !limit(grant['use-limit'], 1, CLIENT_CONSENT_GRANT_USES_MAX) || !Number.isSafeInteger(grant.uses) || grant.uses < 0
      || !(grant['revoked-at'] === null || Number.isSafeInteger(grant['revoked-at']))) return no('grant-invalid');
  if (grant['revoked-at'] !== null) return no('grant-revoked');
  // A clock before the issue time (moved backwards) fails closed, like one past the expiry.
  if (at >= grant['expires-at'] || at < grant['issued-at']) return no('grant-expired');
  if (grant.uses >= grant['use-limit']) return no('grant-used-up');
  let scope;
  try { scope = clientConsentGrantScope(plan, context); } catch (error) { return no({ 'invalid-grant-context': 'binary-changed', 'invalid-disclosure-version': 'disclosure-changed' }[error.code] ?? 'grant-invalid'); }
  for (const [field, reason] of GRANT_SCOPE_FIELDS) if (canonical(scope[field]) !== canonical(grant.scope[field])) return no(reason);
  const current = clientConsentGrantScopeDigest(scope);
  if (current.digest !== grant['scope-digest']) return no('scope-changed');
  return Object.freeze({ ok: true, 'scope-digest': current.digest });
}

/** Digest of a receipt: `sha256:` + hex SHA-256 of UTF-8 (`kotoba.desktop-consent.receipt.v1` + LF + canonical JSON).
 * Each receipt names the digest of the one before it (`previous`), so the ledger head digest covers every receipt. */
export function clientConsentReceiptDigest(receipt) {
  if (!record(receipt) || receipt.schema !== CLIENT_CONSENT_RECEIPT_SCHEMA) throw grantError('invalid-receipt');
  return grantDigest(CLIENT_CONSENT_RECEIPT_SCHEMA, receipt);
}

// The operation request a receipt records: no prompt text, no labels; the prompt's UTF-8 size and SHA-256 only.
function receiptRequest(plan) {
  if (!record(plan)) return { 'request-id': null, 'op-digest': null, 'created-at': null, action: null, 'prompt-bytes': null, 'prompt-sha256': null };
  let opDigest = null;
  try { opDigest = clientDesktopPlanDigest(plan).digest; } catch { opDigest = null; }
  const prompt = record(plan.agent) && typeof plan.agent.prompt === 'string' ? plan.agent.prompt : null;
  let bytes = null; let sha = null;
  if (prompt !== null) { const encoded = new TextEncoder().encode(prompt); const hash = createSha256(); hash.update(encoded); bytes = encoded.length; sha = `sha256:${hash.hex()}`; }
  return { 'request-id': typeof plan['request-id'] === 'string' ? plan['request-id'] : null, 'op-digest': opDigest,
    'created-at': Number.isSafeInteger(plan['created-at']) ? plan['created-at'] : null, action: typeof plan.action === 'string' ? plan.action : null,
    'prompt-bytes': bytes, 'prompt-sha256': sha };
}

/** The host's grant store and receipt ledger (reference implementation, in memory). The host holds it alone: it
 * persists grants and receipts only in host-private sealed storage, never hands them to an app, bot, CLI or agent, and
 * passes in only what its own consent surface returned. Methods:
 * - `issue(result, choice, context)`: from the full card's approved decision (the same object the approval ledger's
 *   `decide` takes, with `local-authentication-result: 'passed'` required for every channel) and the scope choice the
 *   person made on that card (`{ 'grant-id', 'expires-in-ms', 'use-limit' }`, both bounded). Acknowledges the
 *   disclosure version. Writes a `grant-issued` receipt.
 * - `run(grantId, plan, context)`: checks the match, increments `uses` and writes a `run` receipt before it returns
 *   `{ ok: true, receipt }`; the host spawns only after that. No match writes an `escalated` receipt and returns the
 *   reason: the host then shows the full card (escalate). A request id is recorded once.
 * - `recordFullCard(plan, outcome)`: the receipt for a turn decided on the full card (`approved` or `denied`). That
 *   request id can no longer run under a grant, and neither can the request a grant was issued from. One approval
 *   issues at most one grant (`duplicate-grant-request`), and only within the ledger's windows (`approval-stale`).
 * - `revoke(grantId)`: immediate; a revoked grant never matches again. Writes a `grant-revoked` receipt.
 * - `review()`: the grants, every receipt and the ledger head digest. */
export function createClientConsentGrantStore({ now = () => Date.now() } = {}) {
  if (typeof now !== 'function') throw new TypeError('invalid grant store options');
  const grants = new Map();
  const receipts = [];
  const requests = new Set();
  // The full-card requests grants were issued from: one grant per approval.
  const issuedFrom = new Set();
  let head = null;
  const fail = (error, extra = {}) => Object.freeze({ ok: false, error, ...extra });
  const append = (event, plan, basis, outcome, reason) => {
    const receipt = freezeClone({ schema: CLIENT_CONSENT_RECEIPT_SCHEMA, seq: receipts.length + 1, at: now(), event,
      request: receiptRequest(plan), basis, outcome, reason: reason ?? null, previous: head });
    const { digest } = clientConsentReceiptDigest(receipt);
    head = digest;
    receipts.push(Object.freeze({ receipt, digest }));
    return Object.freeze({ receipt, digest });
  };
  const grantBasis = (grant) => ({ kind: 'grant', 'grant-id': grant['grant-id'], 'scope-digest': grant['scope-digest'],
    'expires-at': grant['expires-at'], use: grant.uses, 'use-limit': grant['use-limit'] });
  const view = (grant) => freezeClone(JSON.parse(JSON.stringify(grant)));
  return Object.freeze({
    issue(result, choice, context) {
      if (!record(result) || result.decision !== 'approved' || typeof result.plan !== 'string') return fail('not-approved');
      let computed;
      try { computed = clientDesktopPlanDigest(JSON.parse(result.plan)); } catch { return fail('invalid-plan'); }
      if (computed.json !== result.plan || computed.digest !== result['op-digest']) return fail('digest-mismatch');
      const plan = JSON.parse(computed.json);
      if (result['request-id'] !== plan['request-id']) return fail('request-mismatch');
      const problem = grantabilityProblem(plan);
      if (problem) return fail(problem);
      // Touch ID or the device password for every grant, also from the host's own UI.
      if (result['local-authentication-result'] !== 'passed') return fail('local-authentication-required');
      if (!exactKeys(choice, ['grant-id', 'expires-in-ms', 'use-limit']) || typeof choice['grant-id'] !== 'string' || !DESKTOP_REQUEST_ID.test(choice['grant-id'])) return fail('invalid-grant-choice');
      if (!limit(choice['expires-in-ms'], CLIENT_CONSENT_GRANT_MIN_MS, CLIENT_CONSENT_GRANT_MAX_MS)) return fail('grant-expiry-out-of-bounds');
      if (!limit(choice['use-limit'], 1, CLIENT_CONSENT_GRANT_USES_MAX)) return fail('grant-use-limit-out-of-bounds');
      if (grants.has(choice['grant-id'])) return fail('duplicate-grant');
      // One approval issues at most one grant, so a second grant cannot double the uses the person chose.
      if (issuedFrom.has(plan['request-id'])) return fail('duplicate-grant-request');
      const at = now();
      // Only a fresh approval issues a grant: the request was made within the approval ledger's pending and start
      // windows (CLIENT_DESKTOP_PENDING_MS + CLIENT_DESKTOP_START_MS) of the host clock, and not after it.
      if (!Number.isSafeInteger(at) || !Number.isSafeInteger(plan['created-at']) || plan['created-at'] > at
          || at - plan['created-at'] > CLIENT_DESKTOP_PENDING_MS + CLIENT_DESKTOP_START_MS) return fail('approval-stale');
      let scope;
      try { scope = clientConsentGrantScope(plan, context); } catch (error) { return fail(error.code ?? 'invalid-grant-context'); }
      const grant = { schema: CLIENT_CONSENT_GRANT_SCHEMA, 'grant-id': choice['grant-id'], 'issued-at': at, 'expires-at': at + choice['expires-in-ms'],
        'use-limit': choice['use-limit'], uses: 0, 'revoked-at': null, scope, 'scope-digest': clientConsentGrantScopeDigest(scope).digest,
        'issued-from': { 'request-id': plan['request-id'], 'op-digest': computed.digest } };
      grants.set(grant['grant-id'], grant);
      issuedFrom.add(plan['request-id']);
      // The issuing turn runs on its full-card approval; it can never run again under the grant.
      requests.add(plan['request-id']);
      const written = append('grant-issued', plan, grantBasis(grant), 'grant-issued');
      return Object.freeze({ ok: true, grant: view(grant), receipt: written.receipt, digest: written.digest });
    },
    run(grantId, plan, context) {
      const rid = record(plan) ? plan['request-id'] : null;
      if (typeof rid !== 'string' || requests.has(rid)) return fail('duplicate-request');
      requests.add(rid);
      const grant = typeof grantId === 'string' ? grants.get(grantId) : undefined;
      const match = clientConsentGrantMatch(grant, plan, context, now());
      if (!match.ok) {
        const written = append('run', plan, grant ? grantBasis(grant) : { kind: 'grant', 'grant-id': typeof grantId === 'string' ? grantId : null,
          'scope-digest': null, 'expires-at': null, use: null, 'use-limit': null }, 'escalated', match.reason);
        return fail(match.reason, { receipt: written.receipt, digest: written.digest });
      }
      // Checked and counted in one synchronous step: no other run can take the same use.
      grant.uses += 1;
      const written = append('run', plan, grantBasis(grant), 'run-under-grant');
      return Object.freeze({ ok: true, receipt: written.receipt, digest: written.digest });
    },
    recordFullCard(plan, outcome) {
      const rid = record(plan) ? plan['request-id'] : null;
      if (typeof rid !== 'string' || !['approved', 'denied'].includes(outcome)) return fail('invalid-record');
      // A request decided on the full card (approved or denied) can never run under a grant afterwards.
      requests.add(rid);
      const written = append('run', plan, { kind: 'full-card', 'approval-id': rid }, outcome);
      return Object.freeze({ ok: true, receipt: written.receipt, digest: written.digest });
    },
    revoke(grantId) {
      const grant = typeof grantId === 'string' ? grants.get(grantId) : undefined;
      if (!grant) return fail('grant-unknown');
      if (grant['revoked-at'] !== null) return fail('already-revoked');
      grant['revoked-at'] = now();
      const written = append('grant-revoked', null, grantBasis(grant), 'grant-revoked');
      return Object.freeze({ ok: true, receipt: written.receipt, digest: written.digest });
    },
    review() {
      return Object.freeze({ grants: Object.freeze([...grants.values()].map(view)), receipts: Object.freeze(receipts.map((r) => r.receipt)), head });
    },
  });
}

/** Draft wording (ja/en) for the scope choice the full card offers for a grantable plan. Shown with the full card,
 * never instead of it; the expiry and use limit the person picks are printed exactly. */
export const CLIENT_CONSENT_GRANT_TEXT = Object.freeze({
  ja: Object.freeze({
    title: 'この会話を続けるときの確認を、次の範囲で省く',
    conversation: (label, agent) => `対象: 保存した会話「${label}」を、エージェント ${agent} で続けること`,
    folder: (label) => `作業フォルダ: 「${label}」`,
    recipient: (recipient, country) => `送り先: ${recipient}（${country}）`,
    program: (program, sha) => `プログラム: ${program}（${sha}）`,
    expiry: (minutes) => `期限: 今から ${minutes} 分`,
    uses: (n) => `回数: 最大 ${n} 回`,
    escalate: '送り先、国、送る情報の種類、作業フォルダ、プログラム、この説明のどれかが変わったとき、期限が過ぎたとき、回数を使い切ったとき、取り消したときは、またこの確認画面を出します。新しい会話とターミナルは、いつもこの確認画面を出します。',
    record: 'この範囲で動かしたときも、毎回、日時と指示の大きさと SHA-256 を記録します。指示の中身は記録しません。',
    revoke: '設定 › 許可の記録 で、いつでも取り消せます。取り消すと、すぐに使えなくなります。',
    custody: 'この範囲の許可は、この端末のホストだけが保管します。アプリやエージェントには渡しません。',
    localAuth: '範囲の許可を作るには、Touch ID かこの端末のパスワードで確認します。',
    choose: '範囲の許可を作る',
  }),
  en: Object.freeze({
    title: 'Skip the confirmation for continuing this conversation, within this scope',
    conversation: (label, agent) => `Covers: continuing the saved conversation "${label}" with the agent ${agent}`,
    folder: (label) => `Working folder: "${label}"`,
    recipient: (recipient, country) => `Recipient: ${recipient} (${country})`,
    program: (program, sha) => `Program: ${program} (${sha})`,
    expiry: (minutes) => `Expires: ${minutes} minutes from now`,
    uses: (n) => `Uses: at most ${n}`,
    escalate: 'If the recipient, country, kinds of data, working folder, program or this notice changes, when it expires, when the uses run out, or when you revoke it, this screen appears again. A new conversation and a terminal always show this screen.',
    record: 'Each run under this scope is still recorded with its time, the instruction\'s size and its SHA-256. The instruction itself is not recorded.',
    revoke: 'You can revoke it at any time in Settings › Permission record. A revoked permission stops working at once.',
    custody: 'Only the host on this device keeps this permission. It is never given to the app or an agent.',
    localAuth: 'Creating the scoped permission needs Touch ID or this device\'s password.',
    choose: 'Create the scoped permission',
  }),
});

/** The scope-choice text for a grantable plan with the person's choice and the host's context. */
export function clientConsentGrantCard(plan, choice, context, { locale = 'ja' } = {}) {
  const scope = clientConsentGrantScope(plan, context);
  if (!record(choice) || !limit(choice['expires-in-ms'], CLIENT_CONSENT_GRANT_MIN_MS, CLIENT_CONSENT_GRANT_MAX_MS)) throw grantError('grant-expiry-out-of-bounds');
  if (!limit(choice['use-limit'], 1, CLIENT_CONSENT_GRANT_USES_MAX)) throw grantError('grant-use-limit-out-of-bounds');
  const T = CLIENT_CONSENT_GRANT_TEXT[locale] ?? CLIENT_CONSENT_GRANT_TEXT.ja;
  const C = CLIENT_CONSENT_TEXT[locale] ?? CLIENT_CONSENT_TEXT.ja;
  const d = plan.disclosure;
  const country = d.country === 'JP' ? C.japan : d['country-name'];
  return Object.freeze({
    title: T.title,
    lines: Object.freeze([
      T.conversation(plan.agent.conversation.label, plan.agent.id),
      T.folder(plan.agent.cwd.label),
      T.recipient(d.recipient, country),
      T.program(plan.agent.argv[0], scope['binary-sha256']),
      T.expiry(Math.floor(choice['expires-in-ms'] / 60000)),
      T.uses(choice['use-limit']),
    ]),
    paragraphs: Object.freeze([T.escalate, T.record, T.revoke, T.custody, T.localAuth]),
    choose: T.choose,
  });
}

// ---- JUN-1614: automation grants and the transcript import of an Orca-managed account (desktop host-consent profile) ----
// Owner decisions 2026-12-06 part 3 (JUN-1596). B: an automation the host imported (from Orca, once) runs on its
// schedule only under an automation grant the person issued on the full card with LocalAuthentication; its scope is
// exact (agent and CLI binary hash, destination, data categories, stored folder, trigger rule, automation id and
// prompt digest, disclosure, limits) and bounded (expiry, use limit). Every run writes a receipt in the same hash chain
// before the spawn; any change escalates and the scheduled run does not happen unattended; an automation without a
// grant never runs. Runs come from a distinct 'scheduler' requester that is valid only with an automation grant.
// A: continuing a conversation of an Orca-managed account copies only that one transcript, by the path Syachi's own
// import record holds, into the person's default account, and the continuation is sent from that account: the card
// says so and names the original account label. Syachi never calls or reads Orca at runtime. Spec:
// docs/client-runtime-desktop-host-consent.md, sections "Automation grant" and "Transcript import". Vectors:
// test/vectors/desktop-host-grant-automation-v1.json and test/vectors/desktop-host-transcript-import-v1.json.
// Nothing above this section changes; the JUN-1611 store and its vectors keep their bytes.
// JUN-1647 (Orca parity, owner decisions 2026-12-08 on JUN-1637: D-PRECHECK=host with the canonical contract change):
// a `once` trigger; a scheduled run may continue one stored conversation (`agent-conversation-continue`, the
// conversation id in scope) so an automation that Orca ran in a bot's chat keeps posting there; and an optional
// precheck command the host runs before the spawn, bound in scope by its SHA-256 and timeout, run only after a
// read-only grant match, and recorded as a skip when it declines or fails. A scope without a precheck or a
// conversation has the same fields and digest as before.
export const CLIENT_CONSENT_AUTOMATION_GRANT_SCHEMA = 'kotoba.desktop-consent.automation-grant.v1';
export const CLIENT_CONSENT_AUTOMATION_SCOPE_SCHEMA = 'kotoba.desktop-consent.automation-grant-scope.v1';
/** The requester of a scheduled run. Valid only for a plan built by clientAutomationRunPlan and only under an
 * automation grant: clientDesktopOperationPlan still refuses it, and it is never shown on a card. */
export const CLIENT_AUTOMATION_REQUESTER = 'scheduler';
/** An automation run starts a new conversation each time, or (JUN-1647) continues the one stored conversation its
 * grant names. */
export const CLIENT_CONSENT_AUTOMATION_ACTIONS = Object.freeze(['agent-conversation-new', 'agent-conversation-continue']);
/** JUN-1647: `conversation-history` is grantable only because a continuation declares it; the scope binds the exact
 * categories, so a new-conversation grant never widens to it. */
export const CLIENT_CONSENT_AUTOMATION_CATEGORIES = Object.freeze(['prompts', 'files-read', 'agent-output', 'client-address', 'conversation-history']);
/** Draft bounds for the owner: 1 minute to 30 days, in whole minutes; 1 to 1000 runs. */
export const CLIENT_CONSENT_AUTOMATION_MIN_MS = 60000;
export const CLIENT_CONSENT_AUTOMATION_MAX_MS = 2592000000;
export const CLIENT_CONSENT_AUTOMATION_USES_MAX = 1000;
export const CLIENT_AUTOMATION_TRIGGER_KINDS = Object.freeze(['interval', 'daily', 'weekly', 'cron', 'once']);
/** JUN-1647: a precheck command is plain text of 1 to 4096 UTF-8 bytes (no NUL), with a timeout of 1 to 600 seconds. */
export const CLIENT_AUTOMATION_PRECHECK_MAX_BYTES = 4096;
export const CLIENT_AUTOMATION_PRECHECK_TIMEOUT_SECONDS = Object.freeze([1, 600]);
export const CLIENT_AUTOMATION_INTERVAL_MINUTES = Object.freeze([5, 10080]);
export const CLIENT_AUTOMATION_DAYS = Object.freeze(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
/** lastRunStatus values the host keeps per automation, derived from its latest receipt. */
export const CLIENT_AUTOMATION_RUN_STATUSES = Object.freeze(['started', 'needs-approval', 'missed', 'skipped']);
/** JUN-1647: `precheck-declined` (the precheck exited non-zero: nothing to do this time) and `precheck-failed` (it
 * timed out or could not start). Both are status `skipped` and spend no use. */
export const CLIENT_AUTOMATION_SKIP_REASONS = Object.freeze(['app-closed', 'still-running', 'precheck-declined', 'precheck-failed']);
/** Due-time refusals the ledger itself applies to a scheduled run before any grant is looked at, so a host bug cannot
 * replay a missed run or run one due time twice: `not-yet-due` (the due time is later than now), `missed-not-replayed`
 * (more than CLIENT_AUTOMATION_RUN_GRACE_MS after the due time) and `due-time-already-handled` (a due time at or before
 * one already run or skipped for that automation). Each writes an `automation-skipped` receipt and spends no use. */
export const CLIENT_AUTOMATION_DUE_REFUSALS = Object.freeze(['not-yet-due', 'missed-not-replayed', 'due-time-already-handled']);
/** Draft bound for the owner: a scheduled run starts at most one minute after its due time; later is a missed run. */
export const CLIENT_AUTOMATION_RUN_GRACE_MS = 60000;
/** JUN-1647: the grace of one scheduled run. The host runs a precheck between the due time and the run, so an
 * automation with a valid precheck gets its timeout on top of CLIENT_AUTOMATION_RUN_GRACE_MS. */
export function clientAutomationRunGraceMs(automation) {
  const p = record(automation) ? automation.precheck : undefined;
  return CLIENT_AUTOMATION_RUN_GRACE_MS + (p !== undefined && clientAutomationPrecheckProblem(p) === null ? p['timeout-seconds'] * 1000 : 0);
}
/** Escalation reasons for a scheduled run, in check order. Each means: the run does not happen; the person sees the
 * full card the next time they open the automation in the app. */
export const CLIENT_CONSENT_AUTOMATION_ESCALATIONS = Object.freeze([
  'not-an-automation', 'requester-not-grantable', 'category-not-grantable',
  'grant-unknown', 'grant-kind-mismatch', 'grant-invalid', 'grant-revoked', 'grant-expired', 'grant-used-up',
  'selector-changed', 'automation-changed', 'schedule-changed', 'prompt-changed', 'precheck-changed', 'conversation-changed',
  'agent-changed', 'binary-changed', 'destination-changed', 'country-changed', 'data-categories-changed', 'folder-changed', 'disclosure-changed',
  'limits-changed', 'scope-changed',
]);
const AUTOMATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const AUTOMATION_AT = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
const AUTOMATION_TIME_ZONE = /^(?:UTC|[A-Z][A-Za-z_]{1,31}(?:\/[A-Z][A-Za-z0-9_+-]{0,31}){1,2})$/;
const AUTOMATION_CRON_FIELD = /^[0-9*\/,-]{1,32}$/;
const AUTOMATION_ONCE_AT = /^20[0-9]{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Problem with a stored trigger rule, or null. The rule is kept exactly as stored; a grant matches it exactly.
 * `{ kind: 'interval', 'every-minutes' }` (5 to 10080), `{ kind: 'daily', at: 'HH:MM', 'time-zone' }`,
 * `{ kind: 'weekly', days: [mon … sun, in that order, unique], at, 'time-zone' }`,
 * `{ kind: 'cron', expression: five fields of [0-9*\/,-], 'time-zone' }`,
 * `{ kind: 'once', at: 'YYYY-MM-DDTHH:MM', 'time-zone' }` (JUN-1647: one due time, local to the zone). */
export function clientAutomationTriggerProblem(trigger) {
  if (!record(trigger)) return 'invalid-automation-trigger';
  const zone = (z) => typeof z === 'string' && AUTOMATION_TIME_ZONE.test(z);
  switch (trigger.kind) {
    case 'interval':
      return exactKeys(trigger, ['kind', 'every-minutes']) && limit(trigger['every-minutes'], ...CLIENT_AUTOMATION_INTERVAL_MINUTES) ? null : 'invalid-automation-trigger';
    case 'daily':
      return exactKeys(trigger, ['kind', 'at', 'time-zone']) && typeof trigger.at === 'string' && AUTOMATION_AT.test(trigger.at) && zone(trigger['time-zone']) ? null : 'invalid-automation-trigger';
    case 'weekly': {
      if (!exactKeys(trigger, ['kind', 'days', 'at', 'time-zone']) || typeof trigger.at !== 'string' || !AUTOMATION_AT.test(trigger.at) || !zone(trigger['time-zone'])) return 'invalid-automation-trigger';
      const days = trigger.days;
      if (!Array.isArray(days) || days.length === 0 || !days.every((d) => CLIENT_AUTOMATION_DAYS.includes(d))) return 'invalid-automation-trigger';
      for (let i = 1; i < days.length; i++) if (CLIENT_AUTOMATION_DAYS.indexOf(days[i]) <= CLIENT_AUTOMATION_DAYS.indexOf(days[i - 1])) return 'invalid-automation-trigger';
      return null;
    }
    case 'cron': {
      if (!exactKeys(trigger, ['kind', 'expression', 'time-zone']) || typeof trigger.expression !== 'string' || !zone(trigger['time-zone'])) return 'invalid-automation-trigger';
      const fields = trigger.expression.split(' ');
      return fields.length === 5 && fields.every((f) => AUTOMATION_CRON_FIELD.test(f)) ? null : 'invalid-automation-trigger';
    }
    case 'once':
      return exactKeys(trigger, ['kind', 'at', 'time-zone']) && typeof trigger.at === 'string' && AUTOMATION_ONCE_AT.test(trigger.at) && zone(trigger['time-zone']) ? null : 'invalid-automation-trigger';
    default:
      return 'invalid-automation-trigger';
  }
}

/** Problem with a stored precheck `{ command, 'timeout-seconds' }`, or null (JUN-1647). */
export function clientAutomationPrecheckProblem(precheck) {
  if (!exactKeys(precheck, ['command', 'timeout-seconds']) || typeof precheck.command !== 'string' || precheck.command.trim() === ''
      || precheck.command.includes('\u0000') || new TextEncoder().encode(precheck.command).length > CLIENT_AUTOMATION_PRECHECK_MAX_BYTES
      || !limit(precheck['timeout-seconds'], ...CLIENT_AUTOMATION_PRECHECK_TIMEOUT_SECONDS)) return 'invalid-automation-precheck';
  return null;
}

// The host's stored automation: id, label and trigger rule (labels are shown, never part of a scope), and (JUN-1647)
// an optional precheck.
function automationRecordProblem(automation, keys) {
  if (record(automation) && Object.hasOwn(automation, 'precheck')) {
    const p = clientAutomationPrecheckProblem(automation.precheck);
    if (p) return p;
    keys = [...keys, 'precheck'];
  }
  if (!exactKeys(automation, keys) || typeof automation.id !== 'string' || !AUTOMATION_ID.test(automation.id) || !plainWords(automation.label, 80)) return 'invalid-automation';
  if (keys.includes('due-at') && (!Number.isSafeInteger(automation['due-at']) || automation['due-at'] < 0)) return 'invalid-automation';
  return clientAutomationTriggerProblem(automation.trigger);
}

/** The plan of one scheduled run of an automation: the declared `agent-conversation-new` operation with the stored
 * prompt and folder (JUN-1647: or the declared `agent-conversation-continue` operation, with the stored conversation
 * in `args.conversation`; the automation may hold a `precheck`), the host-derived requester `{ channel: 'scheduler', label }` and the stored automation
 * `{ id, label, trigger, 'due-at' }`. `local-authentication` is `grant`: nobody is present, and the plan runs only
 * under an automation grant issued with LocalAuthentication. Such a plan is never put on a card and never consumed
 * by the approval ledger: without a matching grant the run does not happen. Request:
 * `{ 'request-id', selector, args: { agent, cwd, prompt }, automation, requester, 'created-at' }`. */
export function clientAutomationRunPlan(operation, request) {
  if (!record(operation) || !record(operation.endpoint) || operation.endpoint.transport !== 'native-process'
      || !CLIENT_CONSENT_AUTOMATION_ACTIONS.includes(operation.endpoint.action)) throw desktopError('not-an-automation');
  if (!exactKeys(request, ['request-id', 'selector', 'args', 'automation', 'requester', 'created-at'])) throw desktopError('invalid-request');
  const requester = request.requester;
  if (!exactKeys(requester, ['channel', 'label']) || requester.channel !== CLIENT_AUTOMATION_REQUESTER || !plainWords(requester.label, 160)) throw desktopError('invalid-requester');
  const problem = automationRecordProblem(request.automation, ['id', 'label', 'trigger', 'due-at']);
  if (problem) throw desktopError(problem);
  // Every other rule (selector, agent, folder, prompt, limits) is the agent plan's own.
  const base = clientDesktopOperationPlan(operation, { 'request-id': request['request-id'], selector: request.selector, args: request.args,
    requester: { channel: 'ui', label: requester.label }, 'created-at': request['created-at'] });
  const a = request.automation;
  const plan = { ...JSON.parse(JSON.stringify(base)), requester: { channel: CLIENT_AUTOMATION_REQUESTER, label: requester.label }, 'local-authentication': 'grant',
    automation: { id: a.id, label: a.label, trigger: JSON.parse(JSON.stringify(a.trigger)), 'due-at': a['due-at'],
      ...(Object.hasOwn(a, 'precheck') ? { precheck: { command: a.precheck.command, 'timeout-seconds': a.precheck['timeout-seconds'] } } : {}) } };
  return freezeClone(plan);
}

const sha256Text = (text) => { const hash = createSha256(); hash.update(new TextEncoder().encode(text)); return `sha256:${hash.hex()}`; };

// Why a plan can never run under (or issue) an automation grant, or null.
function automationGrantability(plan) {
  if (plan.transport !== 'native-process' || !CLIENT_CONSENT_AUTOMATION_ACTIONS.includes(plan.action) || !record(plan.agent)
      || typeof plan.agent.prompt !== 'string') return 'not-an-automation';
  // A new conversation names none (JUN-1627: a host-minted id is never an automation); a continuation names one.
  if (plan.action === 'agent-conversation-new' ? plan.agent.conversation !== null
    : !record(plan.agent.conversation) || typeof plan.agent.conversation.id !== 'string') return 'not-an-automation';
  if (!record(plan.requester) || ![CLIENT_AUTOMATION_REQUESTER, 'ui'].includes(plan.requester.channel)) return 'requester-not-grantable';
  if (plan.requester.channel === CLIENT_AUTOMATION_REQUESTER && automationRecordProblem(plan.automation, ['id', 'label', 'trigger', 'due-at'])) return 'not-an-automation';
  if (plan.requester.channel === 'ui' && Object.hasOwn(plan, 'automation')) return 'not-an-automation';
  if (!Array.isArray(plan['data-categories']) || !plan['data-categories'].every((c) => CLIENT_CONSENT_AUTOMATION_CATEGORIES.includes(c))) return 'category-not-grantable';
  return null;
}

/** The exact scope of an automation grant. `plan` is either the full-card plan the person approved in the app (an
 * `agent-conversation-new` plan from the `ui` requester; `context` then also holds the stored automation
 * `{ id, label, trigger }`) or a scheduled run plan (`context` is `{ 'binary-sha256', 'disclosure-version' }`). The
 * scope binds the automation id, the trigger rule, the SHA-256 of the prompt, the agent and its binary hash, the
 * selector, recipient and country, the data categories, the stored folder id, the disclosure and the limits, and
 * fixes the requester to `scheduler`. Labels, the request id, the time and the due time are not part of it. */
export function clientAutomationGrantScope(plan, context) {
  if (!record(plan) || plan.schema !== CLIENT_DESKTOP_PLAN_SCHEMA) throw grantError('invalid-plan');
  const problem = automationGrantability(plan);
  if (problem) throw grantError(problem);
  const issuing = plan.requester.channel === 'ui';
  const keys = issuing ? ['binary-sha256', 'disclosure-version', 'automation'] : ['binary-sha256', 'disclosure-version'];
  if (!exactKeys(context, keys) || typeof context['binary-sha256'] !== 'string' || !GRANT_BINARY_SHA256.test(context['binary-sha256'])) throw grantError('invalid-grant-context');
  if (issuing) { const p = automationRecordProblem(context.automation, ['id', 'label', 'trigger']); if (p) throw grantError(p); }
  const automation = issuing ? context.automation : plan.automation;
  const d = plan.disclosure;
  const a = plan.agent;
  const disclosure = clientConsentDisclosure(plan, context['disclosure-version']);
  const scope = {
    schema: CLIENT_CONSENT_AUTOMATION_SCOPE_SCHEMA,
    kind: 'automation',
    action: plan.action,
    selector: { capability: plan.capability, service: plan.service, operation: plan.operation },
    automation: { id: automation.id },
    trigger: automation.trigger,
    'prompt-sha256': sha256Text(a.prompt),
    // JUN-1647: present only when the automation has a precheck.
    ...(Object.hasOwn(automation, 'precheck') ? { precheck: { 'command-sha256': sha256Text(automation.precheck.command), 'timeout-seconds': automation.precheck['timeout-seconds'] } } : {}),
    // JUN-1627: a host-minted conversation id is never an automation (`automationGrantability`: conversation is null).
    agent: { id: a.id, argv: [...a.argv], 'prompt-input': a['prompt-input'], ...(Object.hasOwn(a, 'stdin-envelope') ? { 'stdin-envelope': a['stdin-envelope'] } : {}) },
    // JUN-1647: present only for a continuation: the one stored conversation it continues (never its label).
    ...(plan.action === 'agent-conversation-continue' ? { conversation: { id: a.conversation.id } } : {}),
    'binary-sha256': context['binary-sha256'],
    destination: { service: plan.service, recipient: d.recipient },
    country: { country: d.country ?? null, 'country-status': d.countryStatus ?? null, 'country-name': d['country-name'] ?? null },
    'data-categories': [...new Set(plan['data-categories'])].sort(),
    workspace: { kind: a.cwd.kind, id: a.cwd.id },
    disclosure: { version: disclosure.version, sha256: disclosure.sha256 },
    'requester-channel': CLIENT_AUTOMATION_REQUESTER,
    limits: plan.limits,
  };
  return freezeClone(JSON.parse(JSON.stringify(scope)));
}

/** Canonical JSON of an automation scope and its digest (domain `kotoba.desktop-consent.automation-grant-scope.v1`). */
export function clientAutomationGrantScopeDigest(scope) {
  if (!record(scope) || scope.schema !== CLIENT_CONSENT_AUTOMATION_SCOPE_SCHEMA) throw grantError('invalid-scope');
  return grantDigest(CLIENT_CONSENT_AUTOMATION_SCOPE_SCHEMA, scope);
}

const AUTOMATION_SCOPE_FIELDS = Object.freeze([
  ['schema', 'scope-changed'], ['kind', 'scope-changed'], ['action', 'not-an-automation'], ['selector', 'selector-changed'],
  ['automation', 'automation-changed'], ['trigger', 'schedule-changed'], ['prompt-sha256', 'prompt-changed'], ['precheck', 'precheck-changed'],
  ['conversation', 'conversation-changed'], ['agent', 'agent-changed'], ['binary-sha256', 'binary-changed'], ['destination', 'destination-changed'], ['country', 'country-changed'],
  ['data-categories', 'data-categories-changed'], ['workspace', 'folder-changed'], ['disclosure', 'disclosure-changed'],
  ['requester-channel', 'requester-not-grantable'], ['limits', 'limits-changed'],
]);
const automationBoundsOk = (grant) => Number.isSafeInteger(grant['issued-at']) && Number.isSafeInteger(grant['expires-at'])
  && limit(grant['expires-at'] - grant['issued-at'], CLIENT_CONSENT_AUTOMATION_MIN_MS, CLIENT_CONSENT_AUTOMATION_MAX_MS)
  && limit(grant['use-limit'], 1, CLIENT_CONSENT_AUTOMATION_USES_MAX) && Number.isSafeInteger(grant.uses) && grant.uses >= 0
  && (grant['revoked-at'] === null || Number.isSafeInteger(grant['revoked-at']));

/** Whether a scheduled run `plan` may run under the automation `grant` at time `at` with the host's measured
 * `context` (`{ 'binary-sha256', 'disclosure-version' }`). `{ ok: true, 'scope-digest' }` or `{ ok: false, reason }`
 * with the first reason of CLIENT_CONSENT_AUTOMATION_ESCALATIONS. Only a `scheduler` plan matches: a run the person
 * starts in the app always has the full card. */
export function clientAutomationGrantMatch(grant, plan, context, at) {
  const no = (reason) => Object.freeze({ ok: false, reason });
  if (!record(plan) || plan.schema !== CLIENT_DESKTOP_PLAN_SCHEMA) return no('not-an-automation');
  const problem = automationGrantability(plan);
  if (problem) return no(problem);
  if (plan.requester.channel !== CLIENT_AUTOMATION_REQUESTER) return no('requester-not-grantable');
  if (!record(grant)) return no('grant-unknown');
  if (grant.schema === CLIENT_CONSENT_GRANT_SCHEMA) return no('grant-kind-mismatch');
  if (grant.schema !== CLIENT_CONSENT_AUTOMATION_GRANT_SCHEMA || !record(grant.scope) || !Number.isSafeInteger(at)) return no('grant-invalid');
  let stored;
  try { stored = clientAutomationGrantScopeDigest(grant.scope); } catch { return no('grant-invalid'); }
  if (stored.digest !== grant['scope-digest'] || !automationBoundsOk(grant)) return no('grant-invalid');
  if (grant['revoked-at'] !== null) return no('grant-revoked');
  if (at >= grant['expires-at'] || at < grant['issued-at']) return no('grant-expired');
  if (grant.uses >= grant['use-limit']) return no('grant-used-up');
  let scope;
  try { scope = clientAutomationGrantScope(plan, context); } catch (error) { return no({ 'invalid-grant-context': 'binary-changed', 'invalid-disclosure-version': 'disclosure-changed' }[error.code] ?? 'grant-invalid'); }
  for (const [field, reason] of AUTOMATION_SCOPE_FIELDS) if (canonical(scope[field]) !== canonical(grant.scope[field])) return no(reason);
  const current = clientAutomationGrantScopeDigest(scope);
  if (current.digest !== grant['scope-digest']) return no('scope-changed');
  return Object.freeze({ ok: true, 'scope-digest': current.digest });
}

/** lastRunStatus for an automation from its latest receipt: `started` (ran under its grant), `needs-approval`
 * (escalated: no grant or out of scope; nothing ran), `missed` (the app was closed at the due time; not replayed),
 * `skipped` (the previous run was still running), or null for any other receipt. */
export function clientAutomationRunStatus(receipt) {
  if (!record(receipt) || receipt.schema !== CLIENT_CONSENT_RECEIPT_SCHEMA) return null;
  if (receipt.event === 'automation-run') return receipt.outcome === 'run-under-grant' ? 'started' : receipt.outcome === 'escalated' ? 'needs-approval' : null;
  if (receipt.event === 'automation-skipped') {
    if (['app-closed', 'missed-not-replayed'].includes(receipt.reason)) return 'missed';
    return ['still-running', 'not-yet-due', 'due-time-already-handled', 'precheck-declined', 'precheck-failed'].includes(receipt.reason) ? 'skipped' : null;
  }
  return null;
}

// ---- A: the transcript import ----
export const CLIENT_TRANSCRIPT_SOURCE_SCHEMA = 'kotoba.desktop-consent.transcript-source.v1';
export const CLIENT_TRANSCRIPT_IMPORT_SCHEMA = 'kotoba.desktop-consent.transcript-import.v1';
export const CLIENT_TRANSCRIPT_PROVIDERS = Object.freeze(['claude-code', 'codex']);
export const CLIENT_TRANSCRIPT_IMPORT_BYTES_MAX = 268435456;
export const CLIENT_TRANSCRIPT_IMPORT_OUTCOMES = Object.freeze(['copied', 'not-found', 'destination-exists', 'refused']);
export const CLIENT_TRANSCRIPT_IMPORT_REFUSALS = Object.freeze(['not-a-regular-file', 'too-large', 'changed-during-copy', 'write-failed']);
// The provider's own layout under its account root (a directory named .claude or .codex). The copy keeps the relative path, so it lands in the default
// account exactly where that provider looks for the conversation.
const TRANSCRIPT_LAYOUTS = Object.freeze({
  'claude-code': Object.freeze({ root: '.claude', pattern: (id) => new RegExp(`^(.+/\\.claude)/(projects/[^/]+/${id}\\.jsonl)$`) }),
  codex: Object.freeze({ root: '.codex', pattern: (id) => new RegExp(`^(.+/\\.codex)/(sessions/[0-9]{4}/[0-9]{2}/[0-9]{2}/rollout-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}-${id}\\.jsonl)$`) }),
});
const CODEX_DATED_ROLLOUT = (id) => new RegExp(`^sessions/[0-9]{4}/[0-9]{2}/[0-9]{2}/rollout-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}-${id}\\.jsonl$`);
// Owner decision 2026-12-06 on JUN-1615: Orca keeps a managed Codex account's conversations in its own CODEX_HOME
// (`…/codex-accounts/<id>/home`), not a directory named .codex. A Codex record may name that home as `account-root`
// (the CODEX_HOME Orca recorded for the account); the path must then be exactly that home's dated rollout layout.
function transcriptLayoutMatch(source) {
  const id = source['conversation-id'];
  if (!Object.hasOwn(source, 'account-root')) {
    const m = TRANSCRIPT_LAYOUTS[source.provider].pattern(id).exec(source['transcript-path']);
    return m ? [m[1], m[2]] : null;
  }
  const root = source['account-root'];
  const path = source['transcript-path'];
  if (!path.startsWith(`${root}/`)) return null;
  const relative = path.slice(root.length + 1);
  return CODEX_DATED_ROLLOUT(id).test(relative) ? [root, relative] : null;
}
const PATH_SEGMENT_REFUSED = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff/]/;
function absolutePathProblem(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || utf8Length(path) > 1024) return true;
  const segments = path.slice(1).split('/');
  return segments.some((s) => s.length === 0 || s === '.' || s === '..' || s.length > 255 || PATH_SEGMENT_REFUSED.test(s)
    || /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s));
}

/** Problem with the host's transcript source record, or null. The record is Syachi's own, written once by the
 * read-only Orca migration: `{ schema, provider, 'conversation-id', 'account-label', 'transcript-path' }`, and for
 * Codex optionally `'account-root'` (the CODEX_HOME Orca recorded for the account, JUN-1615). */
export function clientTranscriptSourceProblem(source) {
  const keys = ['schema', 'provider', 'conversation-id', 'account-label', 'transcript-path'];
  const withRoot = record(source) && Object.hasOwn(source, 'account-root');
  if (!exactKeys(source, withRoot ? [...keys, 'account-root'] : keys) || source.schema !== CLIENT_TRANSCRIPT_SOURCE_SCHEMA) return 'invalid-transcript-source';
  if (!CLIENT_TRANSCRIPT_PROVIDERS.includes(source.provider)) return 'invalid-transcript-provider';
  if (typeof source['conversation-id'] !== 'string' || !AGENT_CONVERSATION_ID.test(source['conversation-id'])) return 'invalid-agent-conversation';
  if (!plainWords(source['account-label'], 80)) return 'invalid-account-label';
  if (absolutePathProblem(source['transcript-path'])) return 'invalid-transcript-path';
  if (withRoot && (source.provider !== 'codex' || absolutePathProblem(source['account-root']))) return 'invalid-account-root';
  if (!transcriptLayoutMatch(source)) return 'transcript-layout-mismatch';
  return null;
}

/** The import plan: copy the one transcript at the recorded path into the person's default account
 * (`<default-home>/.claude/projects/…` or `<default-home>/.codex/sessions/…`, the provider's own layout), read-only
 * from the source, 0600 and O_EXCL | O_NOFOLLOW at the destination. Throws with a code for a bad record, a source
 * that already is the default account, or a bad home. The plan is the only thing the host may open. */
export function clientTranscriptImportPlan(source, { 'default-home': home } = {}) {
  const problem = clientTranscriptSourceProblem(source);
  if (problem) throw desktopError(problem);
  if (absolutePathProblem(home)) throw desktopError('invalid-default-home');
  const layout = TRANSCRIPT_LAYOUTS[source.provider];
  const [accountRoot, relative] = transcriptLayoutMatch(source);
  const defaultRoot = `${home}/${layout.root}`;
  if (accountRoot === defaultRoot || accountRoot.startsWith(`${defaultRoot}/`) || defaultRoot.startsWith(`${accountRoot}/`)) throw desktopError('source-is-default-account');
  const destination = `${defaultRoot}/${relative}`;
  if (absolutePathProblem(destination)) throw desktopError('invalid-default-home');
  const plan = {
    schema: CLIENT_TRANSCRIPT_IMPORT_SCHEMA,
    provider: source.provider,
    'conversation-id': source['conversation-id'],
    'original-account-label': source['account-label'],
    'source-record-digest': grantDigest(CLIENT_TRANSCRIPT_SOURCE_SCHEMA, source).digest,
    source: { path: source['transcript-path'], 'open-flags': ['O_RDONLY', 'O_NOFOLLOW', 'O_CLOEXEC'] },
    destination: { path: destination, 'account-root': defaultRoot, mode: '0600', 'parent-mode': '0700',
      'open-flags': ['O_WRONLY', 'O_CREAT', 'O_EXCL', 'O_NOFOLLOW', 'O_CLOEXEC'] },
    'max-bytes': CLIENT_TRANSCRIPT_IMPORT_BYTES_MAX,
  };
  return freezeClone(plan);
}

/** Canonical JSON and digest of an import plan (domain `kotoba.desktop-consent.transcript-import.v1`). */
export function clientTranscriptImportPlanDigest(plan) {
  if (!record(plan) || plan.schema !== CLIENT_TRANSCRIPT_IMPORT_SCHEMA) throw desktopError('invalid-import-plan');
  return grantDigest(CLIENT_TRANSCRIPT_IMPORT_SCHEMA, plan);
}

/** Problem with the host's result of one import, or null: `{ outcome: 'copied', sha256, bytes }` (the SHA-256 and
 * byte count of what it read from the source and wrote to the destination, equal), or `{ outcome, reason }` for
 * `not-found` (reason null), `destination-exists` (null) and `refused` (one of CLIENT_TRANSCRIPT_IMPORT_REFUSALS). */
export function clientTranscriptImportResultProblem(result) {
  if (!record(result)) return 'invalid-import-result';
  if (result.outcome === 'copied') {
    return exactKeys(result, ['outcome', 'sha256', 'bytes']) && typeof result.sha256 === 'string' && GRANT_BINARY_SHA256.test(result.sha256)
      && limit(result.bytes, 0, CLIENT_TRANSCRIPT_IMPORT_BYTES_MAX) ? null : 'invalid-import-result';
  }
  if (!exactKeys(result, ['outcome', 'reason'])) return 'invalid-import-result';
  if (result.outcome === 'refused') return CLIENT_TRANSCRIPT_IMPORT_REFUSALS.includes(result.reason) ? null : 'invalid-import-result';
  return ['not-found', 'destination-exists'].includes(result.outcome) && result.reason === null ? null : 'invalid-import-result';
}

/** The disclosure version for the card of a conversation imported from another account: the host's base version plus
 * `.ao-` and the first 16 hex digits of the import plan digest, so a grant issued on that card acknowledges the
 * account-origin lines too. */
export function clientAccountOriginDisclosureVersion(version, importPlan) {
  if (typeof version !== 'string' || !GRANT_DISCLOSURE_VERSION.test(version)) throw grantError('invalid-disclosure-version');
  const derived = `${version}.ao-${clientTranscriptImportPlanDigest(importPlan).digest.slice(7, 23)}`;
  if (!GRANT_DISCLOSURE_VERSION.test(derived)) throw grantError('invalid-disclosure-version');
  return derived;
}

/** Draft wording (ja/en) for automation grants and the account origin. */
export const CLIENT_CONSENT_AUTOMATION_TEXT = Object.freeze({
  ja: Object.freeze({
    title: 'この自動化を、次の範囲で、確認なしに予定どおり動かす',
    automation: (label, agent) => `対象: 自動化「${label}」を、エージェント ${agent} で、そのつど新しい会話として動かすこと`,
    automationContinue: (label, agent, conversation) => `対象: 自動化「${label}」を、エージェント ${agent} で、保存した会話「${conversation}」の続きとして動かすこと`,
    precheck: (command, seconds) => `事前確認: 毎回、先にこのコマンドを作業フォルダで動かし、成功したときだけ指示を送ります（最長 ${seconds} 秒）: ${command}`,
    schedule: (text) => `予定: ${text}`,
    folder: (label) => `作業フォルダ: 「${label}」`,
    prompt: (sha) => `指示: 保存した指示（${sha}）。指示を変えると、またこの確認画面を出します。`,
    recipient: (recipient, country) => `送り先: ${recipient}（${country}）`,
    program: (program, sha) => `プログラム: ${program}（${sha}）`,
    expiry: (text) => `期限: 今から ${text}`,
    uses: (n) => `回数: 最大 ${n} 回`,
    interval: (n) => `${n} 分ごと`,
    daily: (at, zone) => `毎日 ${at}（${zone}）`,
    weekly: (days, at, zone) => `毎週 ${days} ${at}（${zone}）`,
    cron: (expression, zone) => `cron 式「${expression}」（${zone}）`,
    once: (at, zone) => `一度だけ ${at.replace('T', ' ')}（${zone}）`,
    days: Object.freeze({ mon: '月', tue: '火', wed: '水', thu: '木', fri: '金', sat: '土', sun: '日' }),
    daySeparator: '・',
    duration: (d, h, m) => [d ? `${d} 日` : '', h ? `${h} 時間` : '', m ? `${m} 分` : ''].filter(Boolean).join(' '),
    escalate: '送り先、国、送る情報の種類、作業フォルダ、予定、指示、事前確認、続ける会話、プログラム、この説明のどれかが変わったとき、期限が過ぎたとき、回数を使い切ったとき、取り消したときは、予定の時刻になっても動かさず、次にこの自動化を開いたときにこの確認画面を出します。',
    openOnly: '予定どおりに動くのは、このアプリを開いている間だけです。閉じている間に過ぎた予定は、あとからまとめて動かしません。',
    record: '動かすたびに、動かす前に、日時と指示の大きさと SHA-256 を記録します。指示の中身は記録しません。',
    revoke: '設定 › 許可の記録 で、いつでも取り消せます。取り消すと、すぐに使えなくなります。',
    custody: 'この範囲の許可は、この端末のホストだけが保管します。アプリやエージェントには渡しません。',
    localAuth: '範囲の許可を作るには、Touch ID かこの端末のパスワードで確認します。',
    choose: '範囲の許可を作る',
    origin: (label) => `送信元: あなた自身のアカウント（もとは Orca のアカウント「${label}」の会話）`,
    originCopy: 'この会話の記録だけを、あなたの既定のアカウントに写しました。続きは、あなた自身のアカウントから送ります。もとのアカウントの認証情報、設定、ほかのファイルは読んでいません。',
  }),
  en: Object.freeze({
    title: 'Run this automation on its schedule without asking, within this scope',
    automation: (label, agent) => `Covers: running the automation "${label}" with the agent ${agent}, each time as a new conversation`,
    automationContinue: (label, agent, conversation) => `Covers: running the automation "${label}" with the agent ${agent}, each time continuing the saved conversation "${conversation}"`,
    precheck: (command, seconds) => `Check first: each time, this command runs in the working folder first, and the instruction is sent only if it succeeds (at most ${seconds} seconds): ${command}`,
    schedule: (text) => `Schedule: ${text}`,
    folder: (label) => `Working folder: "${label}"`,
    prompt: (sha) => `Instruction: the saved instruction (${sha}). Changing it shows this screen again.`,
    recipient: (recipient, country) => `Recipient: ${recipient} (${country})`,
    program: (program, sha) => `Program: ${program} (${sha})`,
    expiry: (text) => `Expires: ${text} from now`,
    uses: (n) => `Uses: at most ${n}`,
    interval: (n) => `every ${n} minutes`,
    daily: (at, zone) => `every day at ${at} (${zone})`,
    weekly: (days, at, zone) => `every week on ${days} at ${at} (${zone})`,
    cron: (expression, zone) => `cron "${expression}" (${zone})`,
    once: (at, zone) => `once, at ${at.replace('T', ' ')} (${zone})`,
    days: Object.freeze({ mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }),
    daySeparator: ', ',
    duration: (d, h, m) => [d ? `${d} days` : '', h ? `${h} hours` : '', m ? `${m} minutes` : ''].filter(Boolean).join(' '),
    escalate: 'If the recipient, country, kinds of data, working folder, schedule, instruction, check, continued conversation, program or this notice changes, when it expires, when the uses run out, or when you revoke it, the automation does not run at its time, and this screen appears the next time you open the automation.',
    openOnly: 'It runs on schedule only while this app is open. Times that pass while the app is closed are not run later.',
    record: 'Each run is recorded before it starts, with its time, the instruction\'s size and its SHA-256. The instruction itself is not recorded.',
    revoke: 'You can revoke it at any time in Settings › Permission record. A revoked permission stops working at once.',
    custody: 'Only the host on this device keeps this permission. It is never given to the app or an agent.',
    localAuth: 'Creating the scoped permission needs Touch ID or this device\'s password.',
    choose: 'Create the scoped permission',
    origin: (label) => `Sent from: your own account (originally a conversation of the Orca account "${label}")`,
    originCopy: 'Only this conversation\'s transcript was copied into your default account. The continuation is sent from your own account. The original account\'s credentials, settings and other files were not read.',
  }),
});

/** The trigger rule in words. */
export function clientAutomationTriggerText(trigger, { locale = 'ja' } = {}) {
  const problem = clientAutomationTriggerProblem(trigger);
  if (problem) throw grantError(problem);
  const T = CLIENT_CONSENT_AUTOMATION_TEXT[locale] ?? CLIENT_CONSENT_AUTOMATION_TEXT.ja;
  if (trigger.kind === 'interval') return T.interval(trigger['every-minutes']);
  if (trigger.kind === 'daily') return T.daily(trigger.at, trigger['time-zone']);
  if (trigger.kind === 'weekly') return T.weekly(trigger.days.map((d) => T.days[d]).join(T.daySeparator), trigger.at, trigger['time-zone']);
  if (trigger.kind === 'once') return T.once(trigger.at, trigger['time-zone']);
  return T.cron(trigger.expression, trigger['time-zone']);
}

const automationChoiceProblem = (choice) => {
  if (!exactKeys(choice, ['grant-id', 'expires-in-ms', 'use-limit']) || typeof choice['grant-id'] !== 'string' || !DESKTOP_REQUEST_ID.test(choice['grant-id'])) return 'invalid-grant-choice';
  // Whole minutes, so the card prints the expiry exactly.
  if (!limit(choice['expires-in-ms'], CLIENT_CONSENT_AUTOMATION_MIN_MS, CLIENT_CONSENT_AUTOMATION_MAX_MS) || choice['expires-in-ms'] % 60000 !== 0) return 'grant-expiry-out-of-bounds';
  if (!limit(choice['use-limit'], 1, CLIENT_CONSENT_AUTOMATION_USES_MAX)) return 'grant-use-limit-out-of-bounds';
  return null;
};

/** The scope-choice text shown with the full card of an automation (the `ui` plan the person approves in the app). */
export function clientAutomationGrantCard(plan, choice, context, { locale = 'ja' } = {}) {
  const scope = clientAutomationGrantScope(plan, context);
  const problem = automationChoiceProblem(choice);
  if (problem) throw grantError(problem);
  const T = CLIENT_CONSENT_AUTOMATION_TEXT[locale] ?? CLIENT_CONSENT_AUTOMATION_TEXT.ja;
  const C = CLIENT_CONSENT_TEXT[locale] ?? CLIENT_CONSENT_TEXT.ja;
  const d = plan.disclosure;
  const country = d.country === 'JP' ? C.japan : d['country-name'];
  const minutes = choice['expires-in-ms'] / 60000;
  const automation = plan.requester.channel === 'ui' ? context.automation : plan.automation;
  const label = automation.label;
  return Object.freeze({
    title: T.title,
    lines: Object.freeze([
      plan.action === 'agent-conversation-continue' ? T.automationContinue(label, plan.agent.id, plan.agent.conversation.label) : T.automation(label, plan.agent.id),
      T.schedule(clientAutomationTriggerText(scope.trigger, { locale })),
      T.folder(plan.agent.cwd.label),
      T.prompt(scope['prompt-sha256']),
      // JUN-1647: the precheck command is shown in full; the scope holds its SHA-256.
      ...(Object.hasOwn(automation, 'precheck') ? [T.precheck(automation.precheck.command, automation.precheck['timeout-seconds'])] : []),
      T.recipient(d.recipient, country),
      T.program(plan.agent.argv[0], scope['binary-sha256']),
      T.expiry(T.duration(Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), minutes % 60)),
      T.uses(choice['use-limit']),
    ]),
    paragraphs: Object.freeze([T.escalate, T.openOnly, T.record, T.revoke, T.custody, T.localAuth]),
    choose: T.choose,
  });
}

/** The account-origin disclosure for the full card of an `agent-conversation-continue` plan whose conversation the
 * host imported from another account: one line (shown right after the operation line) and one paragraph (shown
 * before the egress paragraph). The conversation ids must be equal. */
export function clientAgentAccountOriginCard(plan, importPlan, { locale = 'ja' } = {}) {
  if (!record(plan) || plan.schema !== CLIENT_DESKTOP_PLAN_SCHEMA || plan.action !== 'agent-conversation-continue' || !record(plan.agent) || !record(plan.agent.conversation)) throw desktopError('invalid-plan');
  clientTranscriptImportPlanDigest(importPlan);
  if (importPlan['conversation-id'] !== plan.agent.conversation.id) throw desktopError('account-origin-mismatch');
  const T = CLIENT_CONSENT_AUTOMATION_TEXT[locale] ?? CLIENT_CONSENT_AUTOMATION_TEXT.ja;
  return Object.freeze({ lines: Object.freeze([T.origin(importPlan['original-account-label'])]), paragraphs: Object.freeze([T.originCopy]) });
}

/** The host's consent ledger with one receipt chain for conversation grants, automation grants and transcript
 * imports (reference implementation, in memory; same custody rules as createClientConsentGrantStore, which is kept
 * unchanged). `issue`, `run`, `recordFullCard`, `revoke` and `review` behave exactly as in that store (the verifier
 * replays its vectors here). Added:
 * - `issueAutomation(result, choice, context)`: from the approved full card of an automation's `ui` plan with
 *   LocalAuthentication passed, a bounded choice (whole minutes) and the context with the stored automation. A newer
 *   grant for the same automation supersedes an active older one (a `grant-revoked` receipt, reason `superseded`).
 * - `runAutomation(grantId, plan, context)`: a scheduled run. First the due time (CLIENT_AUTOMATION_DUE_REFUSALS: not
 *   yet due, missed and not replayed, or already run or skipped: an `automation-skipped` receipt, nothing runs), then
 *   match, use and `automation-run` receipt in one step; the host spawns only after `ok: true` and a durable receipt.
 *   No match writes an `escalated` receipt; nothing runs.
 * - `matchAutomation(grantId, plan, context)` (JUN-1647): the match alone, read-only (no receipt, no use), so the
 *   host runs an automation's precheck only when the grant covers it.
 * - `recordAutomationSkipped(automationId, { 'due-at', reason })`: a due time not run (`app-closed`: missed, not
 *   replayed; `still-running`; JUN-1647 `precheck-declined`, `precheck-failed`). No use is spent.
 * - `recordTranscriptImport(importPlan, result)`: the copy of one transcript (conversation id, destination path,
 *   SHA-256, byte count, mode), or why nothing was copied. */
export function createClientConsentLedger({ now = () => Date.now() } = {}) {
  if (typeof now !== 'function') throw new TypeError('invalid consent ledger options');
  const grants = new Map();
  const receipts = [];
  const requests = new Set();
  const issuedFrom = new Set();
  // The latest due time handled (run under a grant, or skipped) per automation id: a due time runs at most once.
  const handledDue = new Map();
  const markDue = (id, dueAt) => { if (!(handledDue.get(id) >= dueAt)) handledDue.set(id, dueAt); };
  let head = null;
  const fail = (error, extra = {}) => Object.freeze({ ok: false, error, ...extra });
  const append = (event, request, basis, outcome, reason) => {
    const receipt = freezeClone({ schema: CLIENT_CONSENT_RECEIPT_SCHEMA, seq: receipts.length + 1, at: now(), event,
      request, basis, outcome, reason: reason ?? null, previous: head });
    const { digest } = clientConsentReceiptDigest(receipt);
    head = digest;
    receipts.push(Object.freeze({ receipt, digest }));
    return Object.freeze({ receipt, digest });
  };
  const grantBasis = (grant) => (grant.schema === CLIENT_CONSENT_AUTOMATION_GRANT_SCHEMA
    ? { kind: 'automation-grant', 'grant-id': grant['grant-id'], 'automation-id': grant.scope.automation.id, 'scope-digest': grant['scope-digest'],
      'expires-at': grant['expires-at'], use: grant.uses, 'use-limit': grant['use-limit'] }
    : { kind: 'grant', 'grant-id': grant['grant-id'], 'scope-digest': grant['scope-digest'], 'expires-at': grant['expires-at'], use: grant.uses, 'use-limit': grant['use-limit'] });
  const view = (grant) => freezeClone(JSON.parse(JSON.stringify(grant)));
  const automationRequest = (plan) => ({ ...receiptRequest(plan),
    automation: record(plan) && record(plan.automation) && typeof plan.automation.id === 'string'
      ? { id: plan.automation.id, 'due-at': Number.isSafeInteger(plan.automation['due-at']) ? plan.automation['due-at'] : null } : null });
  // The checks every grant issue shares: an approved, digest-bound, fresh full-card decision with LocalAuthentication.
  const approvedPlan = (result) => {
    if (!record(result) || result.decision !== 'approved' || typeof result.plan !== 'string') return { error: 'not-approved' };
    let computed;
    try { computed = clientDesktopPlanDigest(JSON.parse(result.plan)); } catch { return { error: 'invalid-plan' }; }
    if (computed.json !== result.plan || computed.digest !== result['op-digest']) return { error: 'digest-mismatch' };
    const plan = JSON.parse(computed.json);
    if (result['request-id'] !== plan['request-id']) return { error: 'request-mismatch' };
    return { plan, computed };
  };
  const fresh = (plan, at) => Number.isSafeInteger(at) && Number.isSafeInteger(plan['created-at']) && plan['created-at'] <= at
    && at - plan['created-at'] <= CLIENT_DESKTOP_PENDING_MS + CLIENT_DESKTOP_START_MS;
  return Object.freeze({
    issue(result, choice, context) {
      const { plan, computed, error } = approvedPlan(result);
      if (error) return fail(error);
      const problem = grantabilityProblem(plan);
      if (problem) return fail(problem);
      if (result['local-authentication-result'] !== 'passed') return fail('local-authentication-required');
      if (!exactKeys(choice, ['grant-id', 'expires-in-ms', 'use-limit']) || typeof choice['grant-id'] !== 'string' || !DESKTOP_REQUEST_ID.test(choice['grant-id'])) return fail('invalid-grant-choice');
      if (!limit(choice['expires-in-ms'], CLIENT_CONSENT_GRANT_MIN_MS, CLIENT_CONSENT_GRANT_MAX_MS)) return fail('grant-expiry-out-of-bounds');
      if (!limit(choice['use-limit'], 1, CLIENT_CONSENT_GRANT_USES_MAX)) return fail('grant-use-limit-out-of-bounds');
      if (grants.has(choice['grant-id'])) return fail('duplicate-grant');
      if (issuedFrom.has(plan['request-id'])) return fail('duplicate-grant-request');
      const at = now();
      if (!fresh(plan, at)) return fail('approval-stale');
      let scope;
      try { scope = clientConsentGrantScope(plan, context); } catch (e) { return fail(e.code ?? 'invalid-grant-context'); }
      const grant = { schema: CLIENT_CONSENT_GRANT_SCHEMA, 'grant-id': choice['grant-id'], 'issued-at': at, 'expires-at': at + choice['expires-in-ms'],
        'use-limit': choice['use-limit'], uses: 0, 'revoked-at': null, scope, 'scope-digest': clientConsentGrantScopeDigest(scope).digest,
        'issued-from': { 'request-id': plan['request-id'], 'op-digest': computed.digest } };
      grants.set(grant['grant-id'], grant);
      issuedFrom.add(plan['request-id']);
      requests.add(plan['request-id']);
      const written = append('grant-issued', receiptRequest(plan), grantBasis(grant), 'grant-issued');
      return Object.freeze({ ok: true, grant: view(grant), receipt: written.receipt, digest: written.digest });
    },
    run(grantId, plan, context) {
      const rid = record(plan) ? plan['request-id'] : null;
      if (typeof rid !== 'string' || requests.has(rid)) return fail('duplicate-request');
      requests.add(rid);
      const grant = typeof grantId === 'string' ? grants.get(grantId) : undefined;
      // An automation grant never covers a conversation turn: its schema is not a conversation grant's (grant-invalid).
      const match = clientConsentGrantMatch(grant, plan, context, now());
      if (!match.ok) {
        const written = append('run', receiptRequest(plan), grant ? grantBasis(grant) : { kind: 'grant', 'grant-id': typeof grantId === 'string' ? grantId : null,
          'scope-digest': null, 'expires-at': null, use: null, 'use-limit': null }, 'escalated', match.reason);
        return fail(match.reason, { receipt: written.receipt, digest: written.digest });
      }
      grant.uses += 1;
      const written = append('run', receiptRequest(plan), grantBasis(grant), 'run-under-grant');
      return Object.freeze({ ok: true, receipt: written.receipt, digest: written.digest });
    },
    recordFullCard(plan, outcome) {
      const rid = record(plan) ? plan['request-id'] : null;
      if (typeof rid !== 'string' || !['approved', 'denied'].includes(outcome)) return fail('invalid-record');
      requests.add(rid);
      const written = append('run', receiptRequest(plan), { kind: 'full-card', 'approval-id': rid }, outcome);
      return Object.freeze({ ok: true, receipt: written.receipt, digest: written.digest });
    },
    revoke(grantId) {
      const grant = typeof grantId === 'string' ? grants.get(grantId) : undefined;
      if (!grant) return fail('grant-unknown');
      if (grant['revoked-at'] !== null) return fail('already-revoked');
      grant['revoked-at'] = now();
      const written = append('grant-revoked', receiptRequest(null), grantBasis(grant), 'grant-revoked');
      return Object.freeze({ ok: true, receipt: written.receipt, digest: written.digest });
    },
    issueAutomation(result, choice, context) {
      const { plan, computed, error } = approvedPlan(result);
      if (error) return fail(error);
      const problem = automationGrantability(plan);
      if (problem) return fail(problem);
      // Issued only from the person's own full card in the app, never from a scheduled run.
      if (plan.requester.channel !== 'ui') return fail('requester-not-grantable');
      if (result['local-authentication-result'] !== 'passed') return fail('local-authentication-required');
      const choiceProblem = automationChoiceProblem(choice);
      if (choiceProblem) return fail(choiceProblem);
      if (grants.has(choice['grant-id'])) return fail('duplicate-grant');
      if (issuedFrom.has(plan['request-id'])) return fail('duplicate-grant-request');
      const at = now();
      if (!fresh(plan, at)) return fail('approval-stale');
      let scope;
      try { scope = clientAutomationGrantScope(plan, context); } catch (e) { return fail(e.code ?? 'invalid-grant-context'); }
      const grant = { schema: CLIENT_CONSENT_AUTOMATION_GRANT_SCHEMA, 'grant-id': choice['grant-id'], 'issued-at': at, 'expires-at': at + choice['expires-in-ms'],
        'use-limit': choice['use-limit'], uses: 0, 'revoked-at': null, scope, 'scope-digest': clientAutomationGrantScopeDigest(scope).digest,
        'issued-from': { 'request-id': plan['request-id'], 'op-digest': computed.digest } };
      // One active grant per automation: a newer one supersedes the older.
      for (const older of grants.values()) {
        if (older.schema === CLIENT_CONSENT_AUTOMATION_GRANT_SCHEMA && older.scope.automation.id === scope.automation.id && older['revoked-at'] === null) {
          older['revoked-at'] = at;
          append('grant-revoked', receiptRequest(null), grantBasis(older), 'grant-revoked', 'superseded');
        }
      }
      grants.set(grant['grant-id'], grant);
      issuedFrom.add(plan['request-id']);
      requests.add(plan['request-id']);
      const written = append('grant-issued', automationRequest(plan), grantBasis(grant), 'grant-issued');
      return Object.freeze({ ok: true, grant: view(grant), receipt: written.receipt, digest: written.digest });
    },
    runAutomation(grantId, plan, context) {
      const rid = record(plan) ? plan['request-id'] : null;
      if (typeof rid !== 'string' || requests.has(rid)) return fail('duplicate-request');
      requests.add(rid);
      const at = now();
      // Due time first: a missed due time is never replayed and one due time runs at most once, grant or not.
      const auto = plan.automation;
      if (plan.requester?.channel === CLIENT_AUTOMATION_REQUESTER && record(auto) && typeof auto.id === 'string' && AUTOMATION_ID.test(auto.id)
          && Number.isSafeInteger(auto['due-at']) && auto['due-at'] >= 0 && Number.isSafeInteger(at)) {
        const dueAt = auto['due-at'];
        const reason = handledDue.has(auto.id) && dueAt <= handledDue.get(auto.id) ? 'due-time-already-handled'
          : dueAt > at ? 'not-yet-due' : at - dueAt > clientAutomationRunGraceMs(auto) ? 'missed-not-replayed' : null;
        if (reason) {
          if (reason !== 'not-yet-due') markDue(auto.id, dueAt);
          const written = append('automation-skipped', { ...receiptRequest(null), automation: { id: auto.id, 'due-at': dueAt } }, { kind: 'none' }, 'skipped', reason);
          return fail(reason, { receipt: written.receipt, digest: written.digest, status: clientAutomationRunStatus(written.receipt) });
        }
      }
      const grant = typeof grantId === 'string' ? grants.get(grantId) : undefined;
      const match = clientAutomationGrantMatch(grant, plan, context, at);
      if (!match.ok) {
        const written = append('automation-run', automationRequest(plan), grant ? grantBasis(grant) : { kind: 'automation-grant', 'grant-id': typeof grantId === 'string' ? grantId : null,
          'automation-id': null, 'scope-digest': null, 'expires-at': null, use: null, 'use-limit': null }, 'escalated', match.reason);
        return fail(match.reason, { receipt: written.receipt, digest: written.digest, status: 'needs-approval' });
      }
      grant.uses += 1;
      markDue(plan.automation.id, plan.automation['due-at']);
      const written = append('automation-run', automationRequest(plan), grantBasis(grant), 'run-under-grant');
      return Object.freeze({ ok: true, receipt: written.receipt, digest: written.digest, status: 'started' });
    },
    // JUN-1647: a read-only match (no receipt, no use) the host makes before it runs an automation's precheck, so a
    // precheck command runs only under a grant whose scope binds it. The run itself still goes through runAutomation.
    matchAutomation(grantId, plan, context) {
      const grant = typeof grantId === 'string' ? grants.get(grantId) : undefined;
      return clientAutomationGrantMatch(grant, plan, context, now());
    },
    recordAutomationSkipped(automationId, skip) {
      if (typeof automationId !== 'string' || !AUTOMATION_ID.test(automationId) || !exactKeys(skip, ['due-at', 'reason'])
          || !Number.isSafeInteger(skip['due-at']) || skip['due-at'] < 0 || !CLIENT_AUTOMATION_SKIP_REASONS.includes(skip.reason)) return fail('invalid-record');
      markDue(automationId, skip['due-at']);
      const written = append('automation-skipped', { ...receiptRequest(null), automation: { id: automationId, 'due-at': skip['due-at'] } },
        { kind: 'none' }, 'skipped', skip.reason);
      return Object.freeze({ ok: true, receipt: written.receipt, digest: written.digest, status: clientAutomationRunStatus(written.receipt) });
    },
    recordTranscriptImport(importPlan, result) {
      let computed;
      try { computed = clientTranscriptImportPlanDigest(importPlan); } catch { return fail('invalid-import-plan'); }
      // Only a plan of the shape clientTranscriptImportPlan builds is recorded.
      const rebuilt = JSON.parse(computed.json);
      if (!exactKeys(rebuilt, ['schema', 'provider', 'conversation-id', 'original-account-label', 'source-record-digest', 'source', 'destination', 'max-bytes'])
          || !CLIENT_TRANSCRIPT_PROVIDERS.includes(rebuilt.provider) || typeof rebuilt['conversation-id'] !== 'string' || !AGENT_CONVERSATION_ID.test(rebuilt['conversation-id'])
          || typeof rebuilt['source-record-digest'] !== 'string' || !GRANT_BINARY_SHA256.test(rebuilt['source-record-digest'])
          || !record(rebuilt.destination) || absolutePathProblem(rebuilt.destination.path) || rebuilt.destination.mode !== '0600') return fail('invalid-import-plan');
      const problem = clientTranscriptImportResultProblem(result);
      if (problem) return fail(problem);
      const copied = result.outcome === 'copied';
      const written = append('transcript-import', {
        kind: 'transcript-import', provider: rebuilt.provider, 'conversation-id': rebuilt['conversation-id'], 'import-digest': computed.digest,
        destination: rebuilt.destination.path, mode: rebuilt.destination.mode, sha256: copied ? result.sha256 : null, bytes: copied ? result.bytes : null,
      }, { kind: 'import-record', 'source-record-digest': rebuilt['source-record-digest'] }, result.outcome, copied ? null : result.reason);
      return Object.freeze({ ok: copied, ...(copied ? {} : { error: result.outcome }), receipt: written.receipt, digest: written.digest });
    },
    review() {
      return Object.freeze({ grants: Object.freeze([...grants.values()].map(view)), receipts: Object.freeze(receipts.map((r) => r.receipt)), head });
    },
  });
}

// ---- Bot item 1321 / JUN-1611 follow-up: a scoped launch delegation for a NEW agent conversation ----
// Owner decision 2026-12-18 (Bot item 1321, option B; network-awai-apex ADR-0030): the owner may delegate, once and
// with LocalAuthentication, the start of new agent conversations from the host's own window inside one exact scope,
// with no per-launch card. This is a second named grant kind beside the JUN-1611 conversation grant, not a widening
// of it: a conversation grant's scope names the conversation it continues, which a new conversation does not have,
// so `clientConsentGrantMatch` keeps refusing agent-conversation-new with `new-conversation` and every JUN-1611 vector
// is unchanged. Both kinds share the bounds (CLIENT_CONSENT_GRANT_MIN_MS..MAX_MS, 1..CLIENT_CONSENT_GRANT_USES_MAX),
// the grantable categories, the ui-only requester and the escalation names.
// The authority of a delegation is a dango chain (kotoba-lang/kotoba lib/kotoba.dango, profile
// `dango.launch-delegation`): kind `agent/conversation-new`, resource `kotoba://desktop/launch-delegation/<scope
// digest hex>`, `:before` the expiry in epoch seconds and the caveats `[[:= :req/holder "ui"] [:>= :req/now <issued
// s>]]` in caveat-wire-v1, signed by the host root key. `clientLaunchDelegationDango` is that block's description;
// the host signs and verifies the block itself. The use limit and revocation are host ledger state.
// Vectors: test/vectors/desktop-host-launch-delegation-v1.json (test/desktop-host-launch-delegation-vectors.mts).
// Nothing above this section changes.
export const CLIENT_LAUNCH_DELEGATION_SCHEMA = 'kotoba.desktop-consent.launch-delegation.v1';
export const CLIENT_LAUNCH_DELEGATION_SCOPE_SCHEMA = 'kotoba.desktop-consent.launch-delegation-scope.v1';
/** The dango profile constants of a launch delegation (caveat-wire-v1 over the closed fact vocabulary). */
export const CLIENT_LAUNCH_DELEGATION_DANGO = Object.freeze({
  wire: 'dango/caveat-wire-v1', kind: 'agent/conversation-new', 'resource-prefix': 'kotoba://desktop/launch-delegation/', holder: 'ui',
});
/** Escalation reasons of a launch delegation, in the order they are checked (a subset of
 * CLIENT_CONSENT_GRANT_ESCALATIONS: a new conversation has no conversation to change). */
export const CLIENT_LAUNCH_DELEGATION_ESCALATIONS = Object.freeze([
  'terminal-not-grantable', 'action-not-grantable', 'category-not-grantable', 'requester-not-grantable',
  'grant-unknown', 'grant-invalid', 'grant-revoked', 'grant-expired', 'grant-used-up',
  'selector-changed', 'agent-changed', 'binary-changed', 'destination-changed', 'country-changed',
  'data-categories-changed', 'folder-changed', 'disclosure-changed', 'limits-changed', 'scope-changed',
]);

/** Why a plan can never run under a launch delegation, or null. */
export function clientLaunchDelegationProblem(plan) {
  if (!record(plan) || plan.schema !== CLIENT_DESKTOP_PLAN_SCHEMA) return 'action-not-grantable';
  if (plan.action === 'agent-terminal') return 'terminal-not-grantable';
  if (plan.action !== 'agent-conversation-new' || plan.transport !== 'native-process' || !record(plan.agent)) return 'action-not-grantable';
  // A new conversation whose id the host mints per chat carries that id in its argv: no two launches share a scope.
  if (Object.hasOwn(plan.agent, 'conversation') && plan.agent.conversation !== null) return 'action-not-grantable';
  if (!Array.isArray(plan['data-categories']) || !plan['data-categories'].every((c) => CLIENT_CONSENT_GRANT_CATEGORIES.includes(c))) return 'category-not-grantable';
  if (!record(plan.requester) || plan.requester.channel !== 'ui') return 'requester-not-grantable';
  return null;
}

/** The exact scope of a launch delegation for a new-conversation plan, given what the host measured
 * (`{ 'binary-sha256', 'disclosure-version' }`): the conversation grant's scope without a conversation. Throws with
 * the escalation reason for a plan that can never be delegated. */
export function clientLaunchDelegationScope(plan, context) {
  const problem = clientLaunchDelegationProblem(plan);
  if (problem) throw grantError(problem);
  if (!exactKeys(context, ['binary-sha256', 'disclosure-version']) || typeof context['binary-sha256'] !== 'string' || !GRANT_BINARY_SHA256.test(context['binary-sha256'])) throw grantError('invalid-grant-context');
  if (!record(plan.agent.cwd)) throw grantError('invalid-plan');
  const d = plan.disclosure;
  const a = plan.agent;
  const disclosure = clientConsentDisclosure(plan, context['disclosure-version']);
  const scope = {
    schema: CLIENT_LAUNCH_DELEGATION_SCOPE_SCHEMA,
    action: plan.action,
    selector: { capability: plan.capability, service: plan.service, operation: plan.operation },
    agent: { id: a.id, argv: [...a.argv], 'prompt-input': a['prompt-input'], ...(Object.hasOwn(a, 'stdin-envelope') ? { 'stdin-envelope': a['stdin-envelope'] } : {}) },
    'binary-sha256': context['binary-sha256'],
    destination: { service: plan.service, recipient: d.recipient },
    country: { country: d.country ?? null, 'country-status': d.countryStatus ?? null, 'country-name': d['country-name'] ?? null },
    'data-categories': [...new Set(plan['data-categories'])].sort(),
    workspace: { kind: a.cwd.kind, id: a.cwd.id },
    disclosure: { version: disclosure.version, sha256: disclosure.sha256 },
    'requester-channel': plan.requester.channel,
    limits: plan.limits,
  };
  return freezeClone(JSON.parse(JSON.stringify(scope)));
}

/** Canonical JSON of a delegation scope and its digest (domain `kotoba.desktop-consent.launch-delegation-scope.v1`). */
export function clientLaunchDelegationScopeDigest(scope) {
  if (!record(scope) || scope.schema !== CLIENT_LAUNCH_DELEGATION_SCOPE_SCHEMA) throw grantError('invalid-scope');
  return grantDigest(CLIENT_LAUNCH_DELEGATION_SCOPE_SCHEMA, scope);
}

const LAUNCH_SCOPE_DIGEST = /^sha256:([0-9a-f]{64})$/;
const epochSeconds = (ms) => Math.floor(ms / 1000);

/** The dango root block of a delegation, described: `{ wire, kind, resource, before, caveats, 'caveat-digest' }`.
 * `before` and the issue second in the caveats round DOWN to whole seconds (the window can only get shorter);
 * `caveats` is the caveat-wire-v1 text of the block's caveat vector and `caveat-digest` the SHA-256 of its UTF-8. */
export function clientLaunchDelegationDango(scopeDigest, issuedAt, expiresAt) {
  const hex = typeof scopeDigest === 'string' ? LAUNCH_SCOPE_DIGEST.exec(scopeDigest)?.[1] : undefined;
  if (!hex || !Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) || issuedAt < 0 || expiresAt <= issuedAt) throw grantError('invalid-scope');
  const D = CLIENT_LAUNCH_DELEGATION_DANGO;
  const caveats = `[[:= :req/holder "${D.holder}"] [:>= :req/now ${epochSeconds(issuedAt)}]]`;
  const hash = createSha256();
  hash.update(new TextEncoder().encode(caveats));
  return Object.freeze({ wire: D.wire, kind: D.kind, resource: `${D['resource-prefix']}${hex}`, before: epochSeconds(expiresAt), caveats, 'caveat-digest': `sha256:${hash.hex()}` });
}

/** The dango request facts of a launch: `{ kind, resource, holder, now }` (now in epoch seconds, rounded down). */
export function clientLaunchDelegationRequest(scopeDigest, requesterChannel, at) {
  const hex = typeof scopeDigest === 'string' ? LAUNCH_SCOPE_DIGEST.exec(scopeDigest)?.[1] : undefined;
  if (!hex || !Number.isSafeInteger(at) || at < 0) throw grantError('invalid-scope');
  const D = CLIENT_LAUNCH_DELEGATION_DANGO;
  return Object.freeze({ kind: D.kind, resource: `${D['resource-prefix']}${hex}`, holder: typeof requesterChannel === 'string' ? requesterChannel : null, now: epochSeconds(at) });
}

const LAUNCH_SCOPE_FIELDS = Object.freeze([
  ['schema', 'scope-changed'], ['action', 'action-not-grantable'], ['selector', 'selector-changed'], ['agent', 'agent-changed'],
  ['binary-sha256', 'binary-changed'], ['destination', 'destination-changed'], ['country', 'country-changed'],
  ['data-categories', 'data-categories-changed'], ['workspace', 'folder-changed'], ['disclosure', 'disclosure-changed'],
  ['requester-channel', 'requester-not-grantable'], ['limits', 'limits-changed'],
]);

/** Whether a new-conversation `plan` may run under `delegation` at host time `at` (ms). `{ ok: true, 'scope-digest',
 * request }` (request = the dango request facts the host's chain verifier decides) or `{ ok: false, reason }` with
 * the first reason of CLIENT_LAUNCH_DELEGATION_ESCALATIONS. A delegation whose `dango` description is not the one
 * bound to its scope digest and window is invalid. This function only checks: the host's ledger counts the use and
 * writes the receipt, and the host verifies the signed chain as well (effective authority is the intersection). */
export function clientLaunchDelegationMatch(delegation, plan, context, at) {
  const no = (reason) => Object.freeze({ ok: false, reason });
  const problem = clientLaunchDelegationProblem(plan);
  if (problem) return no(problem);
  if (!record(delegation)) return no('grant-unknown');
  if (delegation.schema !== CLIENT_LAUNCH_DELEGATION_SCHEMA || !record(delegation.scope) || !Number.isSafeInteger(at)) return no('grant-invalid');
  let stored;
  try { stored = clientLaunchDelegationScopeDigest(delegation.scope); } catch { return no('grant-invalid'); }
  if (stored.digest !== delegation['scope-digest']) return no('grant-invalid');
  if (!Number.isSafeInteger(delegation['issued-at']) || !Number.isSafeInteger(delegation['expires-at'])
      || !limit(delegation['expires-at'] - delegation['issued-at'], CLIENT_CONSENT_GRANT_MIN_MS, CLIENT_CONSENT_GRANT_MAX_MS)
      || !limit(delegation['use-limit'], 1, CLIENT_CONSENT_GRANT_USES_MAX) || !Number.isSafeInteger(delegation.uses) || delegation.uses < 0
      || !(delegation['revoked-at'] === null || Number.isSafeInteger(delegation['revoked-at']))) return no('grant-invalid');
  let bound;
  try { bound = clientLaunchDelegationDango(delegation['scope-digest'], delegation['issued-at'], delegation['expires-at']); } catch { return no('grant-invalid'); }
  if (canonical(delegation.dango) !== canonical(bound)) return no('grant-invalid');
  if (delegation['revoked-at'] !== null) return no('grant-revoked');
  if (at >= delegation['expires-at'] || at < delegation['issued-at']) return no('grant-expired');
  if (delegation.uses >= delegation['use-limit']) return no('grant-used-up');
  let scope;
  try { scope = clientLaunchDelegationScope(plan, context); } catch (error) { return no({ 'invalid-grant-context': 'binary-changed', 'invalid-disclosure-version': 'disclosure-changed' }[error.code] ?? 'grant-invalid'); }
  for (const [field, reason] of LAUNCH_SCOPE_FIELDS) if (canonical(scope[field]) !== canonical(delegation.scope[field])) return no(reason);
  const current = clientLaunchDelegationScopeDigest(scope);
  if (current.digest !== delegation['scope-digest']) return no('scope-changed');
  return Object.freeze({ ok: true, 'scope-digest': current.digest, request: clientLaunchDelegationRequest(current.digest, plan.requester.channel, at) });
}

/** A delegation record from an approved setup choice (reference shape; the host's sealed ledger issues and stores
 * it): `{ schema, 'grant-id', 'issued-at', 'expires-at', 'use-limit', uses: 0, 'revoked-at': null, scope,
 * 'scope-digest', dango }`. Throws `grant-expiry-out-of-bounds`, `grant-use-limit-out-of-bounds`,
 * `invalid-grant-choice` or the scope's reason. */
export function clientLaunchDelegation(plan, choice, context, at) {
  if (!exactKeys(choice, ['grant-id', 'expires-in-ms', 'use-limit']) || typeof choice['grant-id'] !== 'string' || !DESKTOP_REQUEST_ID.test(choice['grant-id'])) throw grantError('invalid-grant-choice');
  if (!limit(choice['expires-in-ms'], CLIENT_CONSENT_GRANT_MIN_MS, CLIENT_CONSENT_GRANT_MAX_MS)) throw grantError('grant-expiry-out-of-bounds');
  if (!limit(choice['use-limit'], 1, CLIENT_CONSENT_GRANT_USES_MAX)) throw grantError('grant-use-limit-out-of-bounds');
  if (!Number.isSafeInteger(at) || at < 0) throw grantError('invalid-grant-choice');
  const scope = clientLaunchDelegationScope(plan, context);
  const digest = clientLaunchDelegationScopeDigest(scope).digest;
  const expires = at + choice['expires-in-ms'];
  return freezeClone({ schema: CLIENT_LAUNCH_DELEGATION_SCHEMA, 'grant-id': choice['grant-id'], 'issued-at': at, 'expires-at': expires,
    'use-limit': choice['use-limit'], uses: 0, 'revoked-at': null, scope: JSON.parse(JSON.stringify(scope)), 'scope-digest': digest,
    dango: { ...clientLaunchDelegationDango(digest, at, expires) } });
}

// ---- AWAI-4815 / JUN-1602 follow-up: standing, revocable consent for the host's update CHECK only ----
// Owner request 2026-12-29 (Itonami AWAI-4815): an installed host looks for a newer version by itself, shortly after
// launch and once a day, until the person turns it off. Each check sends the same small, fixed data to the same
// declared release service, so the person may consent once to that exact check and revoke it at any time. The
// download and install stay a fresh each-operation approval on the canonical card (JUN-1602, unchanged): this consent
// never covers app-update-install, and it never installs, downloads or restarts anything.
// - The consent is issued only from an app-update-check plan the person approved on the canonical card, whose
//   requester is the app window's switch (CLIENT_UPDATE_CHECK_CONSENT_ENABLE_LABEL). That card says that the
//   permission is kept, how often it is used and how to turn it off (CLIENT_CONSENT_TEXT updateStanding*).
// - A scheduled check is a normal app-update-check plan whose requester is CLIENT_UPDATE_CHECK_CONSENT_RUN_LABEL.
//   `clientUpdateCheckConsentApproval` gives the ledger (createClientDesktopApprovalLedger, unchanged) the decision
//   in place of the card when the consent matches: same scope (recipient, manifest, redirects, key, package,
//   platform, limits, data categories and disclosure), not revoked, and at least CLIENT_UPDATE_CHECK_CONSENT_MIN_MS
//   after the last check run under it. The current version is not part of the scope, so the consent survives an
//   update; a changed key, manifest or disclosure does not match and the host asks again on the card.
// - Revocation and the last-run time are host state; the host keeps the consent record beside its settings.
// Vectors: test/vectors/desktop-host-update-check-consent-v1.json (test/desktop-host-update-check-consent-vectors.mts).
// Nothing above this section changes except the enable card's paragraphs (updateFirstScreen); every JUN-1602 vector
// keeps its bytes.
export const CLIENT_UPDATE_CHECK_CONSENT_SCHEMA = 'kotoba.desktop-consent.update-check-consent.v1';
export const CLIENT_UPDATE_CHECK_CONSENT_SCOPE_SCHEMA = 'kotoba.desktop-consent.update-check-consent-scope.v1';
/** Requester label of the plan that asks for the standing consent (the switch in the app window). */
export const CLIENT_UPDATE_CHECK_CONSENT_ENABLE_LABEL = 'アップデートの自動確認をオンにするスイッチ';
/** Requester label of a scheduled check run under the standing consent. */
export const CLIENT_UPDATE_CHECK_CONSENT_RUN_LABEL = 'アップデートの自動確認（設定でオン）';
/** Shortest time between two checks run under one consent (one hour). */
export const CLIENT_UPDATE_CHECK_CONSENT_MIN_MS = 3600000;
/** The cadence the card states: the first check this long after launch, then once per `every-ms`. */
export const CLIENT_UPDATE_CHECK_CONSENT_CADENCE = Object.freeze({ 'after-launch-ms': 120000, 'every-ms': 86400000 });
/** How old a scheduled plan may be when it is run (its created-at to the run time). */
export const CLIENT_UPDATE_CHECK_CONSENT_PLAN_MS = 60000;
/** Refusal reasons, in the order they are checked. */
export const CLIENT_UPDATE_CHECK_CONSENT_ERRORS = Object.freeze([
  'invalid-plan', 'action-not-grantable', 'requester-not-grantable', 'consent-invalid', 'consent-revoked', 'scope-changed',
  'clock-invalid', 'stale-plan', 'too-soon',
]);

const updateCheckConsentError = (code) => Object.assign(new Error(code), { code });
const updateCheckPlanOf = (planJson) => {
  if (typeof planJson !== 'string') return null;
  try {
    const computed = clientDesktopPlanDigest(JSON.parse(planJson));
    return computed.json === planJson ? { plan: JSON.parse(computed.json), digest: computed.digest } : null;
  } catch { return null; }
};
const isUpdateCheckPlan = (plan) => plan.transport === 'https' && plan.action === 'app-update-check' && record(plan.update)
  && plan.capability === 'app-update/check' && plan.lifetime === 'once';

/** The exact scope a standing check consent covers, read from an app-update-check plan. */
export function clientUpdateCheckConsentScope(plan) {
  if (!record(plan) || plan.schema !== CLIENT_DESKTOP_PLAN_SCHEMA || !isUpdateCheckPlan(plan)) throw updateCheckConsentError('action-not-grantable');
  const u = plan.update;
  return freezeClone(JSON.parse(JSON.stringify({
    schema: CLIENT_UPDATE_CHECK_CONSENT_SCOPE_SCHEMA,
    selector: { capability: plan.capability, service: plan.service, operation: plan.operation },
    transport: plan.transport, action: plan.action,
    'package-id': u['package-id'], platform: u.platform, manifest: u.manifest,
    'redirect-origins': u['redirect-origins'], 'publisher-key': u['publisher-key'],
    limits: plan.limits, 'data-categories': plan['data-categories'], disclosure: plan.disclosure,
  })));
}

/** `{ json, digest }` of a scope: sha256: + hex SHA-256 of UTF-8 (scope schema + LF + canonical JSON). */
export function clientUpdateCheckConsentScopeDigest(scope) {
  if (!record(scope) || scope.schema !== CLIENT_UPDATE_CHECK_CONSENT_SCOPE_SCHEMA) throw updateCheckConsentError('consent-invalid');
  return grantDigest(CLIENT_UPDATE_CHECK_CONSENT_SCOPE_SCHEMA, scope);
}

/** Issue the standing consent from the enable plan the ledger just consumed after the person's Allow.
 * Result: { ok: true, consent } | { ok: false, error }. */
export function clientUpdateCheckConsentIssue(planJson, { at } = {}) {
  const parsed = updateCheckPlanOf(planJson);
  if (!parsed) return Object.freeze({ ok: false, error: 'invalid-plan' });
  const { plan, digest } = parsed;
  if (!isUpdateCheckPlan(plan)) return Object.freeze({ ok: false, error: 'action-not-grantable' });
  if (!record(plan.requester) || plan.requester.channel !== 'ui' || plan.requester.label !== CLIENT_UPDATE_CHECK_CONSENT_ENABLE_LABEL) return Object.freeze({ ok: false, error: 'requester-not-grantable' });
  if (!Number.isSafeInteger(at) || at < plan['created-at']) return Object.freeze({ ok: false, error: 'clock-invalid' });
  const scope = clientUpdateCheckConsentScope(plan);
  return Object.freeze({ ok: true, consent: freezeClone({
    schema: CLIENT_UPDATE_CHECK_CONSENT_SCHEMA, 'issued-at': at, 'issued-from': digest, 'min-interval-ms': CLIENT_UPDATE_CHECK_CONSENT_MIN_MS,
    'revoked-at': null, scope: JSON.parse(JSON.stringify(scope)), 'scope-digest': clientUpdateCheckConsentScopeDigest(scope).digest,
  }) });
}

/** Revoke: the same record with `revoked-at`. A revoked consent never matches again. */
export function clientUpdateCheckConsentRevoke(consent, { at } = {}) {
  if (updateCheckConsentProblem(consent)) return Object.freeze({ ok: false, error: 'consent-invalid' });
  if (consent['revoked-at'] !== null) return Object.freeze({ ok: false, error: 'consent-revoked' });
  if (!Number.isSafeInteger(at) || at < consent['issued-at']) return Object.freeze({ ok: false, error: 'clock-invalid' });
  return Object.freeze({ ok: true, consent: freezeClone({ ...JSON.parse(JSON.stringify(consent)), 'revoked-at': at }) });
}

function updateCheckConsentProblem(consent) {
  if (!exactKeys(consent, ['schema', 'issued-at', 'issued-from', 'min-interval-ms', 'revoked-at', 'scope', 'scope-digest'])
      || consent.schema !== CLIENT_UPDATE_CHECK_CONSENT_SCHEMA || !Number.isSafeInteger(consent['issued-at']) || consent['issued-at'] < 0
      || typeof consent['issued-from'] !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(consent['issued-from'])
      || consent['min-interval-ms'] !== CLIENT_UPDATE_CHECK_CONSENT_MIN_MS
      || !(consent['revoked-at'] === null || (Number.isSafeInteger(consent['revoked-at']) && consent['revoked-at'] >= consent['issued-at']))) return 'consent-invalid';
  try { if (clientUpdateCheckConsentScopeDigest(consent.scope).digest !== consent['scope-digest']) return 'consent-invalid'; } catch { return 'consent-invalid'; }
  return null;
}

/** The decision for a scheduled check, given in place of the card when the consent matches.
 * `lastRunAt` is the time of the last check run under this consent (null for none).
 * Result: { ok: true, decision } (pass `decision` to the ledger's `decide`) | { ok: false, error }. On any error the
 * host runs nothing and, for scope-changed, asks again on the card only when the person turns the switch on. */
export function clientUpdateCheckConsentApproval(consent, planJson, { at, lastRunAt = null } = {}) {
  const fail = (error) => Object.freeze({ ok: false, error });
  const parsed = updateCheckPlanOf(planJson);
  if (!parsed) return fail('invalid-plan');
  const { plan, digest } = parsed;
  if (!isUpdateCheckPlan(plan)) return fail('action-not-grantable');
  if (!record(plan.requester) || plan.requester.channel !== 'ui' || plan.requester.label !== CLIENT_UPDATE_CHECK_CONSENT_RUN_LABEL) return fail('requester-not-grantable');
  if (updateCheckConsentProblem(consent)) return fail('consent-invalid');
  if (consent['revoked-at'] !== null) return fail('consent-revoked');
  if (clientUpdateCheckConsentScopeDigest(clientUpdateCheckConsentScope(plan)).digest !== consent['scope-digest']) return fail('scope-changed');
  if (!Number.isSafeInteger(at) || at < consent['issued-at'] || (lastRunAt !== null && (!Number.isSafeInteger(lastRunAt) || at < lastRunAt))) return fail('clock-invalid');
  if (at < plan['created-at'] || at - plan['created-at'] > CLIENT_UPDATE_CHECK_CONSENT_PLAN_MS) return fail('stale-plan');
  if (lastRunAt !== null && at - lastRunAt < consent['min-interval-ms']) return fail('too-soon');
  return Object.freeze({ ok: true, decision: Object.freeze({
    'request-id': plan['request-id'], decision: 'approved', plan: planJson, 'op-digest': digest, 'local-authentication': 'not-required',
    'standing-consent': consent['scope-digest'],
  }) });
}
