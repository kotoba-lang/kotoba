# open-wellbecoming

Canonical EDN specification for the open well-becoming self-improvement protocol. Executable Lexicons and BPMN remain shared root contracts referenced by `contract.edn`.

This repository is owned by `kotoba-lang` as a reusable protocol contract. It is not an Etzhayyim/Tamaki organism actor.

## Measurement contract (ADR-2611071400, AWAI-471)

`contract.edn` holds the self-referenced wellbecoming measurement in EDN: the five
dimensions and their SAMHSA mapping, the v0 windows and constants (14 / 90 days,
floor 0.05, dead band 0.5, worsening confirmed in 1 window and the rest in 2),
the only record that leaves the device (D7), and the field names that must not
exist in the economy, trust or public layers (D8). The numeric local index stays
on the person's device and is shown only with the person's own opt-in consent
record (D5, owner-gates rule 4).

`contract.test.mts` is the negative control: a record that carries a population
comparison, rank or score field is rejected, and the v0 constants reproduce the
ADR's worked examples. Run `node --test lib/kotoba.openWellbecoming/contract.test.mts`.
