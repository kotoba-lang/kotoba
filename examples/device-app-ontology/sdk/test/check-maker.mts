import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

globalThis.fetch = async () => {
  throw new Error("ontology validation must not make network requests");
};

const { model, buildDeviceAppOntology } = await import("../generated/ontology/device-app-v0.1.mts");
const modelFile = new URL("../generated/ontology/device-app-v0.1.json", import.meta.url);
assert.deepEqual(model, JSON.parse(await readFile(modelFile, "utf8")));

const ir = await buildDeviceAppOntology();
assert.deepEqual(Object.keys(ir.ontology.objectTypes).sort(), model.objectTypes.map(type => type.makerApiName).sort());
for (const expected of model.objectTypes) {
  const { objectType } = ir.ontology.objectTypes[expected.makerApiName];
  assert.equal(objectType.apiName, expected.makerApiName);
  assert.deepEqual(objectType.primaryKeys, [expected.primaryKey]);
  assert.equal(objectType.titlePropertyTypeRid, expected.titleProperty);
  assert.deepEqual(Object.fromEntries(Object.entries(objectType.propertyTypes).map(([name, property]) => [
    name, property.type.type,
  ])), expected.properties);
}

assert.equal(Object.keys(ir.ontology.linkTypes).length, model.links.length);
const actualLinks = Object.values(ir.ontology.linkTypes).map(({ linkType }) => {
  assert.equal(linkType.definition.type, "oneToMany");
  const definition = linkType.definition.oneToMany;
  assert.equal(definition.cardinalityHint, "ONE_TO_MANY");
  return definition;
});

for (const expected of model.links) {
  const source = model.objectTypes.find(type => type.apiName === expected.source)!;
  const target = model.objectTypes.find(type => type.apiName === expected.target)!;
  const outward = expected.multiplicity === "one-to-many";
  const one = outward ? source : target;
  const many = outward ? target : source;
  const forward = outward ? "oneToManyLinkMetadata" : "manyToOneLinkMetadata";
  const reverse = outward ? "manyToOneLinkMetadata" : "oneToManyLinkMetadata";
  const link = actualLinks.find(candidate => candidate[forward].apiName === expected.apiName);
  assert.ok(link, `missing directed link ${expected.apiName}`);
  assert.equal(link[reverse].apiName, expected.reverseApiName);
  assert.equal(link.objectTypeRidOneSide, one.makerApiName);
  assert.equal(link.objectTypeRidManySide, many.makerApiName);
  assert.deepEqual(link.oneSidePrimaryKeyToManySidePropertyMapping, [{
    from: { apiName: one.primaryKey, object: one.makerApiName },
    to: { apiName: expected.foreignKey, object: many.makerApiName },
  }]);
}

assert.deepEqual(ir.ontology.actionTypes, {});
console.log("PASS_DEVICE_APP_ONTOLOGY_MAKER (4 object types, 3 links in both directions)");
