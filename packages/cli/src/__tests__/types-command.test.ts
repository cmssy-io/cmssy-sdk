import {
  existsSync,
  linkSync,
  symlinkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { typesArgs } from "../args";
import { runTypes, type TypesDeps } from "../types-command";

const OLD_PREAMBLE = `/** A translatable field: one string, or one per enabled language. */
export type CmssyLocalized = string | Record<string, string>;

/**
 * What a media field reads back. Mirrors \`ResolvedMedia\` in @cmssy/types.
 * A single media field is \`CmssyMedia | null\`: a reference whose asset was
 * deleted resolves to nothing. A gallery drops such entries instead.
 */
export interface CmssyMedia {
  id: string;
  url: string | null;
  visibility: "public" | "private";
  alt?: string;
  width?: number;
  height?: number;
}

/** What a file field holds. Mirrors \`FileFieldValue\` in @cmssy/types. */
export type CmssyFile = string;

/** A record as \`public.model.records\` returns it, with \`data\` typed. */
export interface CmssyRecordOf<Data> {
  id: string;
  modelId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  data: Data;
}`;

const PRODUCT = {
  slug: "product",
  name: "Product",
  displayField: "title",
  fields: [
    {
      key: "title",
      label: { en: "Title", pl: "Tytuł" },
      type: "text",
      required: true,
      localized: true,
    },
    { key: "price", type: "number", required: true },
  ],
};

const MODELS = [PRODUCT];

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

interface Recorded {
  url: string;
  headers: Headers;
  body: { query: string; variables: Record<string, unknown> };
}

function makeDeps(
  overrides: {
    env?: Record<string, string | undefined>;
    siteConfig?: unknown;
    pages?: unknown;
    definitions?: unknown | ((variables: Record<string, unknown>) => unknown);
    status?: number;
    errorBody?: unknown;
    throttle?: { answers: number; retryAfter: string };
  } = {},
): { deps: TypesDeps; lines: string[]; calls: Recorded[]; cwd: string } {
  const cwd = mkdtempSync(join(tmpdir(), "cmssy-types-"));
  const lines: string[] = [];
  const calls: Recorded[] = [];
  let throttled = 0;
  const deps: TypesDeps = {
    cwd,
    env: overrides.env ?? {
      CMSSY_ORG_SLUG: "acme",
      CMSSY_WORKSPACE_SLUG: "shop",
    },
    log: (line) => lines.push(line),
    fetch: (async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Recorded["body"];
      calls.push({ url: String(url), body, headers: new Headers(init.headers) });
      if (body.query.includes("CliPageTypes")) return jsonResponse(overrides.pages);
      if (overrides.throttle && throttled < overrides.throttle.answers) {
        throttled += 1;
        return new Response("", {
          status: 429,
          headers: { "retry-after": overrides.throttle.retryAfter },
        });
      }
      if (overrides.status && overrides.status !== 200) {
        return overrides.errorBody === undefined
          ? new Response("nope", { status: overrides.status })
          : new Response(JSON.stringify(overrides.errorBody), {
              status: overrides.status,
              headers: { "content-type": "application/json" },
            });
      }
      if (body.query.includes("CliSiteConfig")) {
        return jsonResponse(
          overrides.siteConfig ?? {
            data: {
              public: {
                siteConfig: { workspaceId: "ws_1", defaultLanguage: "pl" },
              },
            },
          },
        );
      }
      if (typeof overrides.definitions === "function") {
        return jsonResponse(overrides.definitions(body.variables));
      }
      return jsonResponse(
        overrides.definitions ?? {
          data: { public: { model: { definitions: MODELS } } },
        },
      );
    }) as unknown as typeof globalThis.fetch,
  };
  return { deps, lines, calls, cwd };
}

describe("runTypes", () => {
  it("writes and checks registration according to the command flags", async () => {
    const { deps, cwd } = makeDeps({ pages: { data: { pageType: { list: [] } } } });
    deps.env.CMSSY_API_TOKEN = "admin-token";
    const run = (...args: string[]) =>
      runTypes(typesArgs(["--no-operations", "--include-pages", ...args]), deps);
    const read = () => readFileSync(join(cwd, "cmssy/models.ts"), "utf8");

    expect(await run("--no-register")).toBe(0);
    expect(read()).toContain("types --include-pages --no-register`");
    expect(read()).not.toContain("CmssyRegister");
    expect(await run("--check", "--no-register")).toBe(0);
    expect(await run("--check")).toBe(1);
    expect(await run()).toBe(0);
    expect(read()).toContain("interface CmssyRegister");
    expect(await run("--check")).toBe(0);
    expect(await run("--check", "--no-register")).toBe(1);
  });

  it("uses independent public field capabilities even on product numbers", async () => {
    const fields = [
      { key: "quantity", type: "number", filterable: false, sortable: false },
      { key: "weight", type: "number", filterable: true, sortable: false },
      { key: "rank", type: "number", filterable: false, sortable: true },
      { key: "secret", type: "text", filterable: false, sortable: false },
    ];
    const { deps, cwd, calls } = makeDeps({ definitions: { data: { public: { model: {
      definitions: [{ slug: "item", productRoles: { price: "price" }, fields }],
    } } } } });
    expect(await runTypes({ noOperations: true }, deps)).toBe(0);
    expect(calls.at(-1)?.body.query).toMatch(/filterable\s+sortable/);
    const source = readFileSync(join(cwd, "cmssy/models.ts"), "utf8");
    expect(source).toContain("filter: { status?: string; weight?: number; }");
    expect(source).toContain('sort: "createdAt" | "updatedAt" | "status" | "rank";');
  });

  it("retries definitions without capabilities only for older schemas", async () => {
    let runs = 0;
    const { deps, calls, lines } = makeDeps({ definitions: () => ++runs === 1
      ? { errors: [{ message: 'Cannot query field "filterable" on type "PropertyField".' }] }
      : { data: { public: { model: { definitions: MODELS } } } } });
    expect(await runTypes({ noOperations: true }, deps)).toBe(0);
    expect(calls.at(-2)?.body.query).toContain("filterable");
    expect(calls.at(-1)?.body.query).not.toContain("filterable");
    expect(lines.join(" ")).toContain("older");
  });

  it("only sends admin credentials to pageType.list and checks page drift without writes", async () => {
    const pages = [{ slug: "blog", fields: [
      { key: "author", type: "text" },
      { key: "internal", type: "text", hidden: true },
      { key: "credential", type: "password" },
      { key: "owner", type: "relation", relationTo: "users" },
    ] }];
    const { deps, calls, cwd } = makeDeps({
      pages: { data: { pageType: { list: pages } } },
      definitions: { data: { public: { model: { definitions: [] } } } },
    });
    deps.env.CMSSY_API_TOKEN = "admin-token";
    deps.env.CMSSY_API_URL = "https://local.example/graphql";
    const options = { includePages: true, noOperations: true };
    expect(await runTypes(options, deps)).toBe(0);
    const admin = calls.find(({ body }) => body.query.includes("CliPageTypes"));
    expect(admin?.url).toBe("https://local.example/graphql");
    expect(admin?.headers.get("authorization")).toBe("Bearer admin-token");
    expect(admin?.headers.get("x-workspace-id")).toBe("ws_1");
    expect(calls.filter(item => item.headers.has("authorization"))).toEqual([admin]);
    const path = join(cwd, "cmssy/models.ts");
    const result = readFileSync(path, "utf8");
    expect(result).toContain("export interface PageTypes");
    expect(result).toContain("author?: string");
    expect(result).not.toMatch(/internal|credential|owner|admin-token/);
    expect(await runTypes({ ...options, check: true }, deps)).toBe(0);

    pages[0]!.fields.push({ key: "date", type: "date" });
    expect(await runTypes({ ...options, check: true }, deps)).toBe(1);
    expect(readFileSync(path, "utf8")).toBe(result);
  });

  it("fails --include-pages before writing when no admin token was supplied", async () => {
    const { deps, cwd, lines } = makeDeps();
    expect(await runTypes({ includePages: true }, deps)).toBe(1);
    expect(lines.join("\n")).toContain("CMSSY_API_TOKEN");
    expect(existsSync(join(cwd, "cmssy"))).toBe(false);
  });

  it("reports missing page type permissions and preserves the generated models", async () => {
    const { deps, cwd, lines } = makeDeps({
      pages: { errors: [{ message: "Unauthorized", extensions: { code: "FORBIDDEN" } }] },
    });
    expect(await runTypes({ noOperations: true }, deps)).toBe(0);
    const path = join(cwd, "cmssy/models.ts");
    const before = readFileSync(path, "utf8");
    expect(await runTypes({ includePages: true, token: "admin-token", noOperations: true }, deps)).toBe(1);
    expect(lines.join("\n")).toContain("PAGE_TYPES_VIEW");
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  it("repeats what the delivery API refused with, instead of blaming the slugs", async () => {
    const { deps, lines } = makeDeps({
      status: 400,
      errorBody: {
        errors: [
          {
            message:
              "Query is too expensive: 35253 exceeds the delivery budget of 20000 per request.",
            extensions: { code: "BAD_USER_INPUT" },
          },
        ],
      },
    });

    const code = await runTypes({}, deps);
    const said = lines.join("\n");

    expect(code).not.toBe(0);
    expect(
      said,
      "the server refuses an over-budget query with its own number (CMS-2052); sending the reader to CMSSY_ORG_SLUG costs them an afternoon on an environment that is correct",
    ).toContain("exceeds the delivery budget of 20000");
    expect(said).not.toContain("CMSSY_ORG_SLUG");
  });

  it("still names the slugs when the refusal carries an empty errors list", async () => {
    const { deps, lines } = makeDeps({
      status: 400,
      errorBody: { errors: [] },
    });

    const code = await runTypes({}, deps);

    expect(code).not.toBe(0);
    expect(
      lines.join("\n"),
      "an empty errors array is a body that parses and says nothing - joining it produces an empty fix line, which reads as the CLI having no idea rather than as a missing slug",
    ).toContain("CMSSY_ORG_SLUG");
  });

  it.each([
    ["a bare null", null],
    ["a bare string", "gateway timeout"],
    ["a bare array", [{ message: "nope" }]],
  ])(
    "still names the slugs when the refusal body parses to %s",
    async (_label, errorBody) => {
      const { deps, lines } = makeDeps({ status: 502, errorBody });

      const code = await runTypes({}, deps);

      expect(
        code,
        "a proxy or a CDN can answer a non-2xx with a body that is valid JSON and not an object. Reading .errors off it throws out of the helper, so the reader gets a stack trace instead of the fix line",
      ).not.toBe(0);
      expect(lines.join("\n")).toContain("CMSSY_ORG_SLUG");
    },
  );

  it("still names the slugs when the refusal says nothing a reader can use", async () => {
    const { deps, lines } = makeDeps({ status: 404 });

    const code = await runTypes({}, deps);
    const said = lines.join("\n");

    expect(code).not.toBe(0);
    expect(
      said,
      "the control: a body that carries no GraphQL errors must keep the old hint, or the test above would pass on code that dropped the hint entirely",
    ).toContain("CMSSY_ORG_SLUG");
  });

  it("waits out a short 429 instead of failing the run (CMS-2078)", async () => {
    const { deps, calls, cwd } = makeDeps({
      throttle: { answers: 1, retryAfter: "0" },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const code = await runTypes({}, deps);

    expect(code).toBe(0);
    expect(calls).toHaveLength(3);
    expect(existsSync(join(cwd, "cmssy/models.ts"))).toBe(true);
    expect(warn.mock.calls.map(String).join("\n")).toContain(
      "cmssy types got 429",
    );
    warn.mockRestore();
  });

  it("gives up on a 429 that asks for longer than a build would wait, and names the status", async () => {
    const { deps, lines, calls } = makeDeps({
      throttle: { answers: 99, retryAfter: "3600" },
    });

    const code = await runTypes({}, deps);

    expect(code).not.toBe(0);
    expect(calls).toHaveLength(1);
    expect(lines.join("\n")).toContain("the delivery API answered 429");
  });

  it("does not write models through an operations alias after a collision", async () => {
    const { deps, cwd } = makeDeps();
    mkdirSync(join(cwd, "cmssy"), { recursive: true });
    const output = join(cwd, "cmssy/operations.graphql");
    const previous = "query PublicPages { __typename }";
    writeFileSync(output, previous);
    writeFileSync(join(cwd, "other.graphql"), previous);
    linkSync(output, join(cwd, "cmssy/models.ts"));
    expect(await runTypes({}, deps)).toBe(1);
    expect(readFileSync(output, "utf8")).toBe(previous);
  });

  it("refreshes model links unrelated to the operations file", async () => {
    const { cwd, deps } = makeDeps();
    mkdirSync(join(cwd, "cmssy"), { recursive: true });
    const shared = join(cwd, "shared.ts");
    writeFileSync(shared, "// old".repeat(4096));
    linkSync(shared, join(cwd, "cmssy/models.ts"));
    expect(await runTypes({}, deps)).toBe(0);
    const generated = readFileSync(shared, "utf8");
    expect(generated).toContain("Product");
    expect(generated).not.toContain("// old");
  });

  it("creates missing parents for the destination of a model symlink", async () => {
    const { cwd, deps } = makeDeps();
    symlinkSync("shared/generated/models.ts", join(cwd, "models.ts"));
    expect(await runTypes({ out: "models.ts" }, deps)).toBe(0);
    expect(readFileSync(join(cwd, "shared/generated/models.ts"), "utf8")).toContain("Product");
  });

  it("refuses a model link redirected during the fetch", async () => {
    const { cwd, deps } = makeDeps({
      definitions: () => {
        symlinkSync("keep.ts", join(cwd, "models.ts"));
        return { data: { public: { model: { definitions: MODELS } } } };
      },
    });
    writeFileSync(join(cwd, "keep.ts"), "// keep");
    expect(await runTypes({ out: "models.ts" }, deps)).toBe(1);
    expect(readFileSync(join(cwd, "keep.ts"), "utf8")).toBe("// keep");
  });

  it("refuses shared outputs before either file is created", async () => {
    const { cwd, deps } = makeDeps();
    expect(await runTypes({ operationsOut: "cmssy/models.ts" }, deps)).toBe(1);
    expect(existsSync(join(cwd, "cmssy/models.ts"))).toBe(false);
  });

  it("resolves dangling document links before generating models", async () => {
    const { cwd, deps } = makeDeps();
    mkdirSync(join(cwd, "cmssy"), { recursive: true });
    symlinkSync("models.ts", join(cwd, "cmssy/operations.graphql"));
    writeFileSync(join(cwd, "other.graphql"), "query PublicSiteConfig { __typename }");
    expect(await runTypes({}, deps)).toBe(1);
    expect(existsSync(join(cwd, "cmssy/models.ts"))).toBe(false);
  });

  it("still generates independent models after a document collision", async () => {
    const { cwd, deps } = makeDeps();
    writeFileSync(join(cwd, "other.graphql"), "query PublicSiteConfig { __typename }");
    expect(await runTypes({}, deps)).toBe(1);
    expect(readFileSync(join(cwd, "cmssy/models.ts"), "utf8")).toContain("Product");
  });

  it("writes the generated types and reports what it found", async () => {
    const { deps, lines, cwd } = makeDeps();
    const code = await runTypes({}, deps);

    expect(code).toBe(0);
    const written = readFileSync(join(cwd, "cmssy/models.ts"), "utf8");
    expect(written).toContain("export interface ProductData");
    expect(written).toContain("title: CmssyLocalized;");
    expect(written).toContain("/** Tytuł */");
    expect(lines.join("\n")).toContain("1 model, 2 fields");
  });

  it("reads the workspace off the org-scoped public path", async () => {
    const { deps, calls } = makeDeps();
    await runTypes({}, deps);

    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toBe("https://api.cmssy.io/public/acme/shop/graphql");
    expect(calls[1]?.body.variables).toEqual({
      workspaceId: "ws_1",
      limit: 4,
      offset: 0,
    });
  });

  it("reads the models a page at a time until a page comes back short", async () => {
    const all = Array.from({ length: 9 }, (_, i) => ({
      ...PRODUCT,
      slug: `model-${i}`,
      name: `Model${i}`,
    }));
    const { deps, calls, cwd } = makeDeps({
      definitions: (variables: Record<string, unknown>) => {
        const offset = variables.offset as number;
        const limit = variables.limit as number;
        return {
          data: {
            public: {
              model: { definitions: all.slice(offset, offset + limit) },
            },
          },
        };
      },
    });

    expect(await runTypes({}, deps)).toBe(0);

    expect(
      calls.slice(1).map((call) => call.body.variables.offset),
      "every model with its options in one request costs more than the delivery ceiling allows",
    ).toEqual([0, 4, 8]);
    const written = readFileSync(join(cwd, "cmssy/models.ts"), "utf8");
    for (let i = 0; i < 9; i++) {
      expect(written).toContain(`export interface Model${i}Data`);
    }
  });

  it("writes an absolute --out where it says, not under the app", async () => {
    const { deps, lines, cwd } = makeDeps();
    const target = join(mkdtempSync(join(tmpdir(), "cmssy-out-")), "models.ts");

    await runTypes({ out: target }, deps);

    expect(readFileSync(target, "utf8")).toContain("ProductData");
    expect(existsSync(join(cwd, target))).toBe(false);
    expect(lines.join("\n")).toContain(target);
  });

  it("honours --out", async () => {
    const { deps, cwd } = makeDeps();
    await runTypes({ out: "types/models.ts" }, deps);
    expect(readFileSync(join(cwd, "types/models.ts"), "utf8")).toContain(
      "ProductData",
    );
  });

  it("takes the slugs from an env file when the process has none", async () => {
    const { deps, calls, cwd } = makeDeps({ env: {} });
    writeFileSync(
      join(cwd, ".env.local"),
      "CMSSY_ORG_SLUG=from-file\nCMSSY_WORKSPACE_SLUG=site\n",
    );
    const code = await runTypes({}, deps);
    expect(code).toBe(0);
    expect(calls[0]?.url).toContain("/public/from-file/site/graphql");
  });

  it("does not rewrite an identical file", async () => {
    const { deps, lines } = makeDeps();
    await runTypes({}, deps);
    await runTypes({}, deps);
    expect(lines.join("\n")).toContain("is up to date");
  });

  it("fails with a hint when the workspace is unknown", async () => {
    const { deps, lines } = makeDeps({ env: {} });
    const code = await runTypes({}, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("CMSSY_ORG_SLUG is not set");
    expect(lines.join("\n")).toContain("cmssy link");
  });

  it("reports a delivery API error instead of writing a broken file", async () => {
    const { deps, lines } = makeDeps({
      definitions: { errors: [{ message: "boom" }] },
    });
    const code = await runTypes({}, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("boom");
  });

  describe("--check", () => {
    it("passes when the file matches the workspace", async () => {
      const { deps, lines } = makeDeps();
      await runTypes({}, deps);

      const code = await runTypes({ check: true }, deps);

      expect(code).toBe(0);
      expect(lines.join("\n")).toContain("is up to date");
    });

    it("fails, names the drift and writes nothing when a model changed", async () => {
      const { deps, cwd } = makeDeps();
      await runTypes({}, deps);
      const before = readFileSync(join(cwd, "cmssy/models.ts"), "utf8");

      const drifted = makeDeps({
        definitions: {
          data: {
            public: {
              model: {
                definitions: [
                  {
                    ...PRODUCT,
                    fields: [
                      ...PRODUCT.fields,
                      { key: "sku", type: "text", required: true },
                    ],
                  },
                  { slug: "review", fields: [{ key: "body", type: "text" }] },
                ],
              },
            },
          },
        },
      });
      drifted.deps.cwd = cwd;

      const code = await runTypes({ check: true }, drifted.deps);

      expect(code).toBe(1);
      const output = drifted.lines.join("\n");
      expect(output).toContain("out of date");
      expect(output).toContain("+ models: Review");
      expect(output).toMatch(/^ {2}\+ fields: sku, body$/m);
      expect(output).toContain("run `cmssy types`");
      expect(readFileSync(join(cwd, "cmssy/models.ts"), "utf8")).toBe(before);
    });

    it("blames only the workspace, never the preamble, when the CLI's own header changed", async () => {
      const { deps, cwd } = makeDeps();
      await runTypes({}, deps);
      const outPath = join(cwd, "cmssy/models.ts");
      const current = readFileSync(outPath, "utf8");
      const preamble = current.slice(
        current.indexOf("import type {"),
        current.search(/\n\/\*\*\n \* [A-Z]/),
      );
      expect(preamble).toContain("@cmssy/core");
      expect(preamble).not.toContain("export interface ProductData");
      writeFileSync(outPath, current.replace(preamble, OLD_PREAMBLE));

      const checked = makeDeps();
      checked.deps.cwd = cwd;
      const code = await runTypes({ check: true }, checked.deps);

      expect(code).toBe(1);
      const output = checked.lines.join("\n");
      expect(output).toContain("out of date");
      expect(output).not.toMatch(/^\s*[+-] fields:/m);
      expect(output).not.toMatch(/^\s*[+-] models:/m);
      expect(output).toContain("the generated output differs");
    });

    it("fails when the file was never generated", async () => {
      const { deps, lines } = makeDeps();

      const code = await runTypes({ check: true }, deps);

      expect(code).toBe(1);
      expect(lines.join("\n")).toContain("is missing");
    });
  });

  describe("the installed @cmssy/core", () => {
    const ALL_SHAPES = [
      "CmssyLocalizedValue",
      "ResolvedMedia",
      "FileFieldValue",
      "CmssyModelRecord",
    ];

    const installCore = (
      root: string,
      version: string,
      exported: string[],
      options: { types?: string | null; declarations?: string } = {},
    ) => {
      const pkg = join(root, "node_modules/@cmssy/core");
      mkdirSync(join(pkg, "dist"), { recursive: true });
      const manifest: Record<string, string> = { name: "@cmssy/core", version };
      if (options.types !== null)
        manifest.types = options.types ?? "./dist/index.d.ts";
      writeFileSync(join(pkg, "package.json"), JSON.stringify(manifest));
      writeFileSync(
        join(pkg, "dist/index.d.ts"),
        options.declarations ??
          `export { ${exported.join(", ")} } from '@cmssy/types';\n`,
      );
    };

    it("is named in the warning when it predates the shapes the preamble imports", async () => {
      const { deps, lines, cwd } = makeDeps();
      installCore(cwd, "16.6.0", [
        "CmssyLocalizedValue",
        "CmssyModelRecord",
        "ResolvedMediaValue",
      ]);

      const code = await runTypes({}, deps);

      expect(code).toBe(0);
      const output = lines.join("\n");
      expect(output).toContain("@cmssy/core 16.6.0 does not export");
      expect(output).toContain("ResolvedMedia");
      expect(output).toContain("FileFieldValue");
      expect(output).not.toContain("CmssyLocalizedValue does not");
      const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
      expect(output).toContain(`upgrade @cmssy/core to ${pkg.version} or newer`);
    });

    it("draws no warning when it exports every shape", async () => {
      const { deps, lines, cwd } = makeDeps();
      installCore(cwd, "16.12.0", [
        "CmssyLocalizedValue",
        "ResolvedMedia",
        "FileFieldValue",
        "CmssyModelRecord",
      ]);

      const code = await runTypes({}, deps);

      expect(code).toBe(0);
      expect(lines.join("\n")).not.toContain("does not export");
    });

    it("names it under --check too, which is the run CI makes", async () => {
      const { deps, lines, cwd } = makeDeps();
      installCore(cwd, "16.6.0", ["CmssyLocalizedValue", "CmssyModelRecord"]);

      const code = await runTypes({ check: true }, deps);

      expect(code).toBe(1);
      const output = lines.join("\n");
      expect(output).toContain("@cmssy/core 16.6.0 does not export");
      expect(output).toContain("is missing");
    });

    it("names it when the generated file is already up to date", async () => {
      const first = makeDeps();
      await runTypes({}, first.deps);
      installCore(first.cwd, "16.6.0", [
        "CmssyLocalizedValue",
        "CmssyModelRecord",
      ]);

      const again = makeDeps();
      again.deps.cwd = first.cwd;
      const code = await runTypes({}, again.deps);

      expect(code).toBe(0);
      const output = again.lines.join("\n");
      expect(output).toContain("is up to date");
      expect(output).toContain("@cmssy/core 16.6.0 does not export");
    });

    it("finds a core hoisted to a parent node_modules", async () => {
      const { deps, lines, cwd } = makeDeps();
      const app = join(cwd, "apps/web");
      mkdirSync(app, { recursive: true });
      deps.cwd = app;
      installCore(cwd, "16.6.0", ["CmssyLocalizedValue", "CmssyModelRecord"]);

      const code = await runTypes({}, deps);

      expect(code).toBe(0);
      expect(lines.join("\n")).toContain("@cmssy/core 16.6.0 does not export");
    });

    it("reads the declarations even when the manifest has no types entry", async () => {
      const { deps, lines, cwd } = makeDeps();
      installCore(cwd, "16.6.0", ["CmssyLocalizedValue", "CmssyModelRecord"], {
        types: null,
      });

      const code = await runTypes({}, deps);

      expect(code).toBe(0);
      expect(lines.join("\n")).toContain("@cmssy/core 16.6.0 does not export");
    });

    it("does not count a name the declarations only import or mention", async () => {
      const { deps, lines, cwd } = makeDeps();
      installCore(cwd, "16.6.0", [], {
        declarations: [
          "import { ResolvedMedia, CmssyModelRecord } from '@cmssy/types';",
          "/** FileFieldValue is what a file field holds. */",
          "// CmssyLocalizedValue is a locale map.",
          "export declare function mediaUrl(value: ResolvedMedia): string;",
          "",
        ].join("\n"),
      });

      const code = await runTypes({}, deps);

      expect(code).toBe(0);
      const output = lines.join("\n");
      expect(output).toContain("@cmssy/core 16.6.0 does not export");
      for (const name of ALL_SHAPES) expect(output).toContain(name);
    });

    it("reads the exported name, not the local one, through an alias", async () => {
      const { deps, lines, cwd } = makeDeps();
      installCore(cwd, "16.12.0", [], {
        declarations: [
          "export { a as CmssyLocalizedValue, b as ResolvedMedia } from './chunk.js';",
          "export { c as FileFieldValue, d as CmssyModelRecord } from './chunk.js';",
          "",
        ].join("\n"),
      });

      const code = await runTypes({}, deps);

      expect(code).toBe(0);
      expect(lines.join("\n")).not.toContain("does not export");
    });

    it("accepts shapes the declarations declare rather than re-export", async () => {
      const { deps, lines, cwd } = makeDeps();
      installCore(cwd, "16.12.0", [], {
        declarations: [
          "export declare type CmssyLocalizedValue = Record<string, string> | string | null;",
          "export interface ResolvedMedia { id: string }",
          "export declare type FileFieldValue = string;",
          "export interface CmssyModelRecord { id: string }",
          "",
        ].join("\n"),
      });

      const code = await runTypes({}, deps);

      expect(code).toBe(0);
      expect(lines.join("\n")).not.toContain("does not export");
    });

    it("does not accept an export that only appears inside a comment", async () => {
      const { deps, lines, cwd } = makeDeps();
      installCore(cwd, "16.12.0", [], {
        declarations: [
          "/**",
          " * Removed in 17. It used to be:",
          " * export { CmssyLocalizedValue, ResolvedMedia } from '@cmssy/types';",
          " * export { FileFieldValue, CmssyModelRecord } from '@cmssy/types';",
          " */",
          "export declare function mediaUrl(value: unknown): string;",
          "",
        ].join("\n"),
      });

      const code = await runTypes({}, deps);

      expect(code).toBe(0);
      const output = lines.join("\n");
      expect(output).toContain("@cmssy/core 16.12.0 does not export");
      for (const name of ALL_SHAPES) expect(output).toContain(name);
    });

    it("stays quiet when the declarations file is unreadable", async () => {
      const { deps, lines, cwd } = makeDeps();
      installCore(cwd, "16.6.0", [], { types: "./dist/gone.d.ts" });

      const code = await runTypes({}, deps);

      expect(code).toBe(0);
      expect(lines.join("\n")).not.toContain("does not export");
    });

    it("stays quiet when the package is not installed at all", async () => {
      const { deps, lines } = makeDeps();

      const code = await runTypes({}, deps);

      expect(code).toBe(0);
      expect(lines.join("\n")).not.toContain("does not export");
    });
  });

  it("flags stale types after the last visible model is removed", async () => {
    const models = [...MODELS];
    const { deps, cwd } = makeDeps({
      definitions: { data: { public: { model: { definitions: models } } } },
    });
    const output = join(cwd, "cmssy/models.ts");
    expect(await runTypes({ noOperations: true }, deps)).toBe(0);
    const before = readFileSync(output, "utf8");
    models.length = 0;
    expect(await runTypes({ check: true, noOperations: true }, deps)).toBe(1);
    expect(readFileSync(output, "utf8")).toBe(before);
    expect(await runTypes({ noOperations: true }, deps)).toBe(0);
    expect(readFileSync(output, "utf8")).toContain("export type Models = Record<never, never>;");
    expect(await runTypes({ check: true, noOperations: true }, deps)).toBe(0);
  });

  it("says so when the workspace has no models yet", async () => {
    const { deps, lines } = makeDeps({
      definitions: { data: { public: { model: { definitions: [] } } } },
    });
    const code = await runTypes({}, deps);
    expect(code).toBe(0);
    expect(lines.join("\n")).toContain("no models yet");
  });
});
