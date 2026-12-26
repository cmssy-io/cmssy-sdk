import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildSchema, Kind, parse, validate, type DocumentNode } from "graphql";
import { describe, expect, it } from "vitest";

import * as adminClient from "../admin-client";
import { DEFINITIONS_QUERY, SITE_CONFIG_QUERY } from "../types-command";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../..");
const schemaPath = process.env.CMSSY_SCHEMA_FILE
  ? resolve(repoRoot, process.env.CMSSY_SCHEMA_FILE)
  : resolve(repoRoot, "schema.graphql");
const schema = buildSchema(readFileSync(schemaPath, "utf8"));
const deliverySchema = process.env.CMSSY_DELIVERY_SCHEMA_FILE
  ? buildSchema(
      readFileSync(
        resolve(repoRoot, process.env.CMSSY_DELIVERY_SCHEMA_FILE),
        "utf8",
      ),
    )
  : schema;

const operations = Object.entries(adminClient).flatMap(([name, value]) => {
  if (typeof value !== "string" || !/^\s*(query|mutation)\b/.test(value)) {
    return [];
  }
  const doc: DocumentNode = parse(value);
  return doc.definitions.some((d) => d.kind === Kind.OPERATION_DEFINITION)
    ? [[name, doc] as const]
    : [];
});

describe("CLI admin operations validate against the backend SDL", () => {
  it("discovers the admin client's operations", () => {
    expect(operations.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        "SAVE_BLOCK_MANIFEST_MUTATION",
        "BLOCK_MANIFEST_IMPACT_QUERY",
        "WORKSPACES_MINE_QUERY",
        "WEBHOOKS_QUERY",
        "CREATE_WEBHOOK_MUTATION",
      ]),
    );
  });

  it.each(operations)("%s is valid against the schema", (_name, doc) => {
    expect(validate(schema, doc).map((e) => e.message)).toEqual([]);
  });
});

describe("cmssy types' delivery reads validate against the backend SDL", () => {
  it.each([
    ["SITE_CONFIG_QUERY", SITE_CONFIG_QUERY],
    ["DEFINITIONS_QUERY", DEFINITIONS_QUERY],
  ])("%s is valid against the schema", (_name, query) => {
    expect(
      validate(deliverySchema, parse(query)).map((e) => e.message),
    ).toEqual([]);
  });
});
