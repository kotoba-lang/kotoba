"""Refusals of the published pilot release os-20261027 (AWAI-92).

Uses the receipts and signatures as published on
https://github.com/kotoba-lang/aiueos/releases/tag/os-20261027 and the public
key of this repository. Nothing is signed here and no key is made.

Run: python3 os/aiueos/scripts/test_verify_release_signature.py
"""
import base64
import importlib.util
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent
VERIFIER = HERE / "verify-release-signature.py"
PUBLIC_KEY = HERE.parent / "qualification/release-key/release-signing-key.pub"
FIXTURES = HERE.parent / "qualification/release-key/os-20261027-receipts.json"

spec = importlib.util.spec_from_file_location("verify_release_signature", VERIFIER)
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


class PublishedReleaseTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = pathlib.Path(directory.name)
        self.paths = {}
        for name, entry in json.loads(FIXTURES.read_text(encoding="utf-8"))["releases"].items():
            receipt, signature = self.root / f"{name}.json", self.root / f"{name}.sig"
            receipt.write_text(entry["receipt"], encoding="utf-8")
            signature.write_bytes(base64.b64decode(entry["signatureBase64"]))
            self.paths[name] = receipt, signature

    def run_verifier(self, receipt, signature, *extra):
        return subprocess.run(
            [sys.executable, str(VERIFIER), "--receipt", str(receipt), "--signature", str(signature),
             "--public-key", str(PUBLIC_KEY), *extra], capture_output=True, text=True)

    def refused(self, reason, receipt, signature, *extra):
        result = self.run_verifier(receipt, signature, *extra)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("AIUEOS_RELEASE_SIGNATURE_OK", result.stdout)
        self.assertIn(reason, result.stderr)

    def revocation_list(self, text):
        path = self.root / "revoked-keys.txt"
        path.write_text(text, encoding="utf-8")
        return "--revoked-keys", str(path)

    def test_the_published_receipts_verify(self):
        for name, (receipt, signature) in self.paths.items():
            with self.subTest(name=name):
                result = self.run_verifier(receipt, signature)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("AIUEOS_RELEASE_SIGNATURE_OK", result.stdout)

    def test_a_receipt_for_another_distribution_is_refused(self):
        # The two images have the same bytes, so only the signed receipt tells
        # the distributions apart.
        aiueos, awai = self.paths["aiueos"], self.paths["awai"]
        self.refused("release signature does not verify", awai[0], aiueos[1])
        self.refused("release signature does not verify", aiueos[0], awai[1])

    def test_a_receipt_relabelled_as_another_distribution_is_refused(self):
        receipt, signature = self.paths["awai"]
        text = receipt.read_text(encoding="utf-8")
        self.assertEqual(text.count('"id": "awai"'), 1)
        receipt.write_text(text.replace('"id": "awai"', '"id": "aiueos"'), encoding="utf-8")
        self.refused("release signature does not verify", receipt, signature)

    def test_a_release_of_a_revoked_signer_is_refused(self):
        fingerprint = verifier.key_fingerprint(PUBLIC_KEY)
        listed = self.revocation_list(f"# revoked\n{fingerprint.upper()}  # withdrawn\n")
        for name, paths in self.paths.items():
            with self.subTest(name=name):
                self.refused("release signer is revoked", *paths, *listed)

    def test_another_revoked_signer_does_not_refuse_this_release(self):
        result = self.run_verifier(*self.paths["awai"], *self.revocation_list("0" * 64 + "\n"))
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_a_missing_revocation_list_is_refused(self):
        self.refused("No such file", *self.paths["awai"], "--revoked-keys", str(self.root / "absent.txt"))

    def test_a_missing_or_short_signature_is_refused(self):
        receipt, signature = self.paths["awai"]
        self.refused("No such file", receipt, self.root / "absent.sig")
        signature.write_bytes(signature.read_bytes()[:-1])
        self.refused("signature must be exactly 256 bytes", receipt, signature)


if __name__ == "__main__":
    unittest.main()
