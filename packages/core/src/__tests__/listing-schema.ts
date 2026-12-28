import { readFileSync } from "node:fs";
import { extendSchema, parse, type GraphQLSchema } from "graphql";

const extension = new URL("../../../../schema.listings.graphql", import.meta.url);

// The listing fields ship ahead of the vendored schema. A schema that already
// declares them is used as it is, so a later sync cannot define them twice.
export function withListings(schema: GraphQLSchema): GraphQLSchema {
  return schema.getType("ListingQueries")
    ? schema
    : extendSchema(schema, parse(readFileSync(extension, "utf8")));
}
