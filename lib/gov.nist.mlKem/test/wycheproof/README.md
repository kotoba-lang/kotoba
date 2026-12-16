# Wycheproof ML-KEM-768 vectors (vendored, AWAI-117)

These files are copied unchanged from [C2SP/wycheproof](https://github.com/C2SP/wycheproof), `testvectors_v1/`, at commit `cb2308fa39a7451e03405ef4796d62dc9924d82d`. Wycheproof is licensed under Apache-2.0. They are data; nothing in them is executed.

`scripts/check-wycheproof-mlkem-native.py` pins each file's sha256 and refuses a changed file. It runs every case through the native `mlkem.core` module, along with the ML-KEM mutants of `scripts/check-pq-native.py`.

| file | cases | sha256 |
|---|---|---|
| `mlkem_768_test.json` | 201 | `c59c067ae794c343df575dd90f6f7458f51881b11a22d6e9d8677c8d9ee21e90` |
| `mlkem_768_encaps_test.json` | 265 | `9d4381f94c40853bba430245b94968b7390d9175aacd9f1ae4e250a71c78b713` |

What the native run checks:

* `mlkem_768_test.json`: for a valid case, `keygen(seed[0:32], seed[32:64])` gives the expected `ek`, and `decaps(dk, c)` gives `K`. The valid cases include 8 `MalleableCiphertext` and 1 `Strcmp` case, which must take the implicit-rejection path. For an invalid case (a seed that is not 64 bytes, or a ciphertext that is not 1088 bytes), `keygen` or `decaps` must refuse with an empty result.
* `mlkem_768_encaps_test.json`: for a valid case, `encaps(ek, m)` gives `K || c`. For an invalid case (an `ek` of the wrong length, or a `ModulusOverflow` key that fails the FIPS 203 section 7.2 modulus check), `encaps` must refuse with an empty result.

`mlkem_768_keygen_seed_test.json` and `mlkem_768_semi_expanded_decaps_test.json` are not vendored: `mlkem_768_test.json` already covers keygen from a seed, and the semi-expanded format is not an input `mlkem.core` accepts.
