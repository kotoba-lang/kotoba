// Generated from the pinned Kotoba schema and synthetic fixture. Run sdk/generate.py.
import { defineLink, defineObject, defineOntology } from "@osdk/maker";

export const model = {
  "format": "device-app-ontology/model/v0.1",
  "namespace": "kotoba.deviceapp",
  "schemaVersion": "device-app-ontology/schema/v0.1",
  "mappingVersion": "device-app-ontology/mapping/v0.1",
  "vocabularyVersion": "device-app-ontology/vocabulary/v0.1",
  "fixtureVersion": "device-app-ontology/fixture/v0.1",
  "schemaSha256": "7d3f2f0e6d97d085f83daaf47bd64b7b177fd2027ccb6f70f366b0d918c56dd6",
  "fixtureSha256": "ed46054657e61250b0402b8d1826ae421becd06b5333ac2c49cbc6be4df786a8",
  "snapshotRoots": {
    "initial": "bafkreifl6k2laex4sqsptejshgnxmd5lj3yyvhe5l5f4p6kd3pnywfudbe",
    "updated": "bafkreibeujxqcloutqbzrhg4nto6zt7nbiad3vdsbl7o6edansgqviskru"
  },
  "objectTypes": [
    {
      "entity": "Device",
      "apiName": "device",
      "makerApiName": "kotoba.deviceapp.device",
      "primaryKey": "deviceId",
      "titleProperty": "label",
      "pluralDisplayName": "Devices",
      "properties": {
        "deviceId": "string",
        "issuer": "string",
        "label": "string"
      },
      "optionalProperties": []
    },
    {
      "entity": "Installation",
      "apiName": "installation",
      "makerApiName": "kotoba.deviceapp.installation",
      "primaryKey": "installationId",
      "titleProperty": "installationId",
      "pluralDisplayName": "Installations",
      "properties": {
        "installationId": "string",
        "deviceId": "string",
        "scopeId": "string",
        "appId": "string",
        "releaseCid": "string"
      },
      "optionalProperties": []
    },
    {
      "entity": "AppRelease",
      "apiName": "appRelease",
      "makerApiName": "kotoba.deviceapp.appRelease",
      "primaryKey": "releaseCid",
      "titleProperty": "displayVersion",
      "pluralDisplayName": "App releases",
      "properties": {
        "releaseCid": "string",
        "appId": "string",
        "displayVersion": "string",
        "manifestCid": "string",
        "bundleCid": "string",
        "definitionCid": "string"
      },
      "optionalProperties": [
        "definitionCid"
      ]
    },
    {
      "entity": "App",
      "apiName": "app",
      "makerApiName": "kotoba.deviceapp.app",
      "primaryKey": "appId",
      "titleProperty": "appId",
      "pluralDisplayName": "Apps",
      "properties": {
        "appId": "string",
        "issuer": "string"
      },
      "optionalProperties": []
    }
  ],
  "links": [
    {
      "apiName": "hasInstallation",
      "source": "device",
      "target": "installation",
      "reverseApiName": "device",
      "multiplicity": "one-to-many",
      "foreignKey": "deviceId"
    },
    {
      "apiName": "usesRelease",
      "source": "installation",
      "target": "appRelease",
      "reverseApiName": "installations",
      "multiplicity": "many-to-one",
      "foreignKey": "releaseCid"
    },
    {
      "apiName": "releaseOf",
      "source": "appRelease",
      "target": "app",
      "reverseApiName": "releases",
      "multiplicity": "many-to-one",
      "foreignKey": "appId"
    }
  ]
} as const;

/** Run the local Maker validator and return the converted ontology IR. */
export function buildDeviceAppOntology() {
  return defineOntology(model.namespace + ".", () => {
    const objects = new Map(model.objectTypes.map((type) => [type.apiName, defineObject({
      apiName: type.apiName,
      displayName: type.entity,
      pluralDisplayName: type.pluralDisplayName,
      primaryKeyPropertyApiName: type.primaryKey,
      titlePropertyApiName: type.titleProperty,
      properties: Object.fromEntries(Object.entries(type.properties).map(([apiName, dataType]) => [
        apiName, { type: dataType },
      ])),
    })]));
    for (const link of model.links) {
      const forward = { object: objects.get(link.source)!, metadata: { apiName: link.apiName } };
      const reverse = { object: objects.get(link.target)!, metadata: { apiName: link.reverseApiName } };
      const outward = link.multiplicity === "one-to-many";
      defineLink({
        apiName: link.apiName,
        cardinality: "OneToMany",
        one: outward ? forward : reverse,
        toMany: outward ? reverse : forward,
        manyForeignKeyProperty: link.foreignKey,
      });
    }
  }, undefined);
}
