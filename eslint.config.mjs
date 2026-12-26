// @ts-check
// `pnpm lint` passes this file with --config: ESLint 10 otherwise reads the nearest config to each file,
// and packages/cli/assets/init/eslint.config.mjs is a template for a consumer's app, not a config of this repo

import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(globalIgnores(["**/dist/"]), {
  files: ["**/*.{js,mjs,cjs,jsx,ts,tsx}"],
  extends: [js.configs.recommended, tseslint.configs.recommended],
  languageOptions: { globals: globals.node },
  rules: {
    "@typescript-eslint/no-empty-object-type": ["error", { allowWithName: "^CmssyRegister$" }],
    // a leading underscore marks a binding that exists only to be type-checked or skipped
    "@typescript-eslint/no-unused-vars": [
      "error",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
        destructuredArrayIgnorePattern: "^_",
      },
    ],
    // an empty catch is how the bridge and the middleware say "best effort"
    "no-empty": ["error", { allowEmptyCatch: true }],
  },
});
