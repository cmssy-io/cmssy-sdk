import type { CodegenConfig } from "@graphql-codegen/cli";

const config: CodegenConfig = {
  schema: "schema.graphql",
  documents: "packages/core/src/commerce/operations.ts",
  generates: {
    "packages/core/src/commerce/operations.generated.ts": {
      plugins: ["typescript-operations"],
      config: {
        skipTypename: true,
        useTypeImports: true,
        arrayInputCoercion: false,
        scalars: { ID: "string", DateTime: "string", JSON: "unknown" },
      },
    },
  },
};

export default config;
