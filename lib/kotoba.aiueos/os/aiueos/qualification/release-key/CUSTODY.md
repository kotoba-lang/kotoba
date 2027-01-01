# Release signing key — custody

This directory holds the **qualification** release signing key (RSA-2048),
created 2026-10-25 with the owner's OK to resolve the JUN-140 signed-release
blocker.

## The split

`src/aiueos/sbom.cljk` and `os/aiueos/scripts/verify-release-signature.py`
both document the same rule: **the signing key never enters the repository or
the image builder; signing happens offline.** The verifier performs only the
public-key operation. `sign-release-image.py` is the *caller* that signs.

## Qualification vs production

- `release-signing-key.pem` — the qualification private key (mode 0600). It is
  in-tree so the qualification receipts can be reproduced and read back. This
  is the one deliberate exception, made for JUN-140's `:release` rows, and it
  qualifies nothing outside this repository's own gates.
- `release-signing-key.pub` — the matching public key.
  `verify-release-signature.py` takes it explicitly (`--public-key`). In the
  UEFI bootloader (`os/aiueos/uefi/main.c`), normal builds do not embed or
  trust this key and refuse all update volumes unconditionally
  (`AIUEOS_UPDATE_REFUSED_no_key`) when no production update key is
  configured; this qualification/test key is compiled in only behind the
  explicit opt-in test-build switch `AIUEOS_ALLOW_TEST_UPDATE_KEY=1` (off by
  default).
- No production update key is configured yet. Any future production key is an
  owner-managed offline procedure separate from this directory; until one is
  provisioned and configured, normal bootloader builds fail closed on all
  updates.

## Scheme

RSASSA-PKCS1-v1_5 over SHA-256, 256-byte signatures — identical to the
application-catalog admission (`make-aiuefs-image.py`) so the machine's one
RSA verifier covers both.
