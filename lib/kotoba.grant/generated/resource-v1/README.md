# kotoba.resource.v1 — generated forms

Generated from `../../resources/aiueos/resource_ontology_v1.edn` (ADR-0288). Do not edit these files; change the EDN and run, from
the repository root:

```sh
python3 lib/kotoba.grant/scripts/gen_resource_ontology.py
python3 lib/kotoba.grant/scripts/gen_resource_ontology.py --check
```

| File | Form |
| --- | --- |
| `kotoba-resource-v1.schema.json` | JSON Schema, draft 2020-12; one `$defs` entry per object type and named enum |
| `kotoba_resource_v1.cljc` | namespace `kotoba.resource.v1`: the vocabulary as data (load it as `kotoba/resource/v1.cljc`) |
| `kotoba-resource-v1.mts` | TypeScript types and constants |

In JSON and TypeScript a keyword is a string without its leading colon (`"net/fetch"`). These files are not on any classpath and
nothing reads them to decide, grant or enforce anything.
