import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { generateModelTypes, type ModelDefinition } from "../model-types";

const product: ModelDefinition = {
  slug: "product",
  name: "Product",
  displayField: "title",
  fields: [
    {
      key: "title",
      label: { en: "Title", pl: "Tytuł" },
      description: { en: "Shown on the card" },
      type: "text",
      required: true,
      localized: true,
    },
    { key: "slug", type: "text", required: true },
    { key: "price", type: "number", required: true },
    { key: "inStock", type: "boolean" },
    { key: "image", type: "media" },
    { key: "gallery", type: "media", multiple: true },
    { key: "manual", type: "file" },
    { key: "attachments", type: "file", multiple: true },
    {
      key: "unit",
      type: "select",
      options: [
        { value: "pcs", label: { en: "Pieces" } },
        { value: "kg", label: { en: "Kilograms" } },
      ],
    },
    {
      key: "tags",
      type: "multiselect",
      options: [
        { value: "new", label: { en: "New" } },
        { value: "sale", label: { en: "On sale" } },
      ],
    },
    {
      key: "category",
      type: "relation",
      relationTo: "model:category",
      relationType: "hasOne",
    },
    {
      key: "related",
      type: "relation",
      relationTo: "model:product",
      relationType: "hasMany",
    },
    {
      key: "specs",
      type: "object",
      fields: [
        { key: "material", type: "text" },
        { key: "weightKg", type: "number" },
      ],
    },
    {
      key: "faq",
      type: "repeater",
      itemFields: [
        { key: "question", type: "text", required: true },
        { key: "answer", type: "textarea" },
      ],
    },
    { key: "internalNote", type: "text", hidden: true },
  ],
};

function generate(models: ModelDefinition[] = [product]): string {
  return generateModelTypes(models, { workspace: "acme" });
}

describe("generateModelTypes", () => {
  it("names the workspace and the command in the header", () => {
    const output = generate();
    expect(output).toContain('from the "acme" workspace');
    expect(output).toContain("npx @cmssy/cli@latest types");
    expect(output).toContain("Do not edit");
  });

  it("registers nonempty models after the page contracts", () => {
    const options = { workspace: "acme", pages: [product] };
    const source = generateModelTypes([product], options);
    expect(generate()).toContain("interface CmssyRegister");
    expect(source.slice(source.indexOf("export interface PageTypes"))).toContain(
      'declare module "@cmssy/core" {\n  interface CmssyRegister {\n    models: Models;\n  }\n}\n',
    );
    expect(generateModelTypes([], options)).not.toContain("CmssyRegister");
  });

  it("records the opt-out in the header", () => {
    const source = generateModelTypes([product], { workspace: "acme", register: false });
    expect(source).not.toContain("CmssyRegister");
    expect(source.split("\n")[0]).toContain("types --no-register`");
  });

  it("gives the typed record list the cursor to its next page", () => {
    const output = generate();
    expect(output).toMatch(
      /interface CmssyRecordList<[^{]+\{[^}]*hasMore: boolean;\s+nextCursor: string \| null;\s+\}/,
    );
  });

  it("makes a required field non-optional and the rest optional", () => {
    const output = generate();
    expect(output).toContain("slug: string;");
    expect(output).toContain("inStock?: boolean;");
  });

  it("types a localized field as string-or-map", () => {
    const output = generate();
    expect(output).toContain("title: CmssyLocalized;");
    expect(output).toContain("slug: string;");
  });

  it("maps media, select and multiselect", () => {
    const output = generate();
    expect(output).toContain("image?: CmssyMedia | null;");
    expect(output).toContain("gallery?: CmssyMedia[];");
    expect(output).toContain('unit?: "pcs" | "kg";');
    expect(output).toContain('tags?: Array<"new" | "sale">;');
  });

  it("gives file its own type, so a change to media cannot reach it", () => {
    const output = generate();
    expect(output).toContain("manual?: CmssyFile;");
    expect(output).toContain("attachments?: CmssyFile[];");
    expect(output).toContain("CmssyMedia | null");
    expect(output).not.toContain("manual?: CmssyMedia");
  });

  it("imports the shared shapes instead of declaring them", () => {
    const output = generate();
    expect(output).toContain('} from "@cmssy/core";');
    for (const name of [
      "CmssyLocalizedValue as CmssyLocalized",
      "ResolvedMedia as CmssyMedia",
      "FileFieldValue as CmssyFile",
      "CmssyModelRecord as CmssyRecordOf",
    ]) {
      expect(output).toContain(name);
    }
  });

  it("declares no shape the contract package owns", () => {
    const output = generate();
    for (const declaration of [
      "export interface CmssyMedia {",
      "export type CmssyFile =",
      "export type CmssyLocalized =",
      "export interface CmssyRecordOf<",
    ]) {
      expect(output).not.toContain(declaration);
    }
  });

  it("re-exports the imported names so consumer code keeps compiling", () => {
    const output = generate();
    expect(output).toContain(
      "export type { CmssyLocalized, CmssyMedia, CmssyFile, CmssyRecordOf };",
    );
  });

  it("types a relation as the ids it stores, and says which model", () => {
    const output = generate();
    expect(output).toContain("category?: string;");
    expect(output).toContain("related?: string[];");
    expect(output).toContain("Record id(s) from `category`");
  });

  it("documents a field in the workspace's default language", () => {
    const output = generateModelTypes([product], {
      workspace: "acme",
      language: "pl",
    });
    expect(output).toContain("/** Tytuł - Shown on the card */");
  });

  it("falls back to the first language with text when the default has none", () => {
    const output = generateModelTypes([product], {
      workspace: "acme",
      language: "de",
    });
    expect(output).toContain("/** Title - Shown on the card */");
  });

  it("inlines object fields and repeater items", () => {
    const output = generate();
    expect(output).toMatch(
      /specs\?: \{\n\s+material\?: string;\n\s+weightKg\?: number;\n\s+\};/,
    );
    expect(output).toMatch(/faq\?: Array<\{\n\s+question: string;/);
  });

  it("leaves hidden fields out", () => {
    expect(generate()).not.toContain("internalNote");
  });

  it("exports the slug map and a record type per model", () => {
    const output = generate();
    expect(output).toContain(
      "export type ProductRecord = CmssyRecordOf<ProductData>;",
    );
    expect(output).toContain("product: ProductData;");
    expect(output).toContain("export type CmssyModelSlug = keyof CmssyModels;");
  });

  it("quotes a slug that is not an identifier", () => {
    const output = generate([{ slug: "blog-post", fields: [] }]);
    expect(output).toContain('"blog-post": BlogPostData;');
    expect(output).toContain("export interface BlogPostData");
  });

  it("keeps two slugs that pascal-case alike apart", () => {
    const output = generate([
      { slug: "shop-member", fields: [{ key: "a", type: "text" }] },
      { slug: "shopMember", fields: [{ key: "b", type: "text" }] },
    ]);
    const names = [...output.matchAll(/export interface (\w+)Data/g)].map(
      (match) => match[1],
    );
    expect(new Set(names).size).toBe(names.length);
  });

  it("orders models by slug, so the output does not churn", () => {
    const one = generate([
      { slug: "b", fields: [] },
      { slug: "a", fields: [] },
    ]);
    const two = generate([
      { slug: "a", fields: [] },
      { slug: "b", fields: [] },
    ]);
    expect(one).toBe(two);
  });
});

describe("generated output compiles against the real @cmssy/core", () => {
  it("emits lintable empty contracts and fields", () => {
    const models=[{slug:"empty",fields:[]}];
    const code = generate(models);
    expect(code).not.toContain(": {};");
    expect(code).toContain("relations: Record<never, never>");
    expect(generate([])).not.toMatch(/interface \w+ \{\s*\}/);
  });

  it("resolves every imported name to a type the package actually exports", () => {
    const dir = mkdtempSync(join(tmpdir(), "cmssy-model-types-"));
    const file = join(dir, "models.ts");
    const types = generateModelTypes([
      {
        ...product,
        productRoles: { price: "price" },
        fields: [
          ...product.fields,
          { key: "warehouseUnits", type: "number" },
          { key: "retired", type: "relation", relationTo: "model:former" },
        ],
      },
      { slug: "category", fields: [{ key: "rank", type: "number" }] },
      { slug: "empty", fields: [] },
      { slug: "private", fields: [{ key: "secret", type: "text", hidden: true }] },
    ], {
      workspace: "acme",
      pages: [{ slug: "case-study", fields: [
        { key: "industry", type: "text" },
        { key: "featured", type: "boolean" },
      ] }],
    });
    writeFileSync(join(dir, "empty.ts"), generate([]));
    writeFileSync(
      file,
      `${types}
import { createClient, fields, type InferBlockContent } from "@cmssy/core";
const relations = { item: fields.relation({ model: "product" }) };
declare const block: InferBlockContent<typeof relations>;
const relationTitle: string | undefined = block.item?.data.title;
import type { Models as EmptyModels } from "./empty";

const config = { org: "acme", workspaceSlug: "shop" };
const cms = createClient<Models, PageTypes>(config);
async function consumer() {
  const product = await cms.records.findOne("product", {
    filter: { unit: "kg" },
    sort: { price: "asc" },
    populate: ["category", "related"],
  });
  const title: string | undefined = product?.data.title;
  const rank: number | undefined = product?.data.category?.data.rank;
  const related: CmssyLocalized | undefined = product?.data.related?.[0]?.data.title;
  // @ts-expect-error populated records retain raw translations
  const rawAsText: string | undefined = product?.data.related?.[0]?.data.title;
  const raw = await cms.records.get("product", "id", { translations: "raw" });
  const original: CmssyLocalized | undefined = raw?.data.title;
  // @ts-expect-error a raw translation may be a map
  const asString: string | undefined = raw?.data.title;
  const local = await cms.records.findOne("product", { populate: ["related"], translations: "localized" });
  const label: string | undefined = local?.data.related?.[0]?.data.title;
  const pages = await cms.pages.list({ type: "case-study", filter: { featured: true } });
  const industry: string | undefined = pages.items[0]?.fields.industry;
  const mixed = await cms.pages.list({ parent: "/blog" });
  // @ts-expect-error a parent can include unrelated page types
  const unchecked: string | undefined = mixed.items[0]?.fields.industry;
  // @ts-expect-error page sort has exactly one field, including built-ins
  cms.pages.list({type:"case-study",sort:{industry:"desc",order:"asc"}});
  // @ts-expect-error no known models in an empty workspace
  createClient<EmptyModels>(config).records.list("foo");
  // @ts-expect-error no fields on an empty model
  (await cms.records.findOne("empty"))?.data.fake;
  // @ts-expect-error unknown filter on empty model
  cms.records.list("empty", { filter: { fake: 1 } });
  // @ts-expect-error unknown model slug
  cms.records.list("prodcut");
  // @ts-expect-error localized values cannot be sorted
  cms.records.list("product", { sort: { title: "asc" } });
  // @ts-expect-error relation target absent from delivery
  cms.records.list("product", { populate: ["retired"] });
  // @ts-expect-error invalid custom field filter
  cms.pages.list({ type: "case-study", filter: { featured: "yes" } });
}
const _empty: EmptyData = {};
const _private: PrivateData = {};
declare const row: Models["product"]["data"];
const _title: string = row.title;
const _typedProduct: Models["product"]["filter"] = { price: 5, unit: "kg", category: "a" };
const _category: Models["product"]["relations"]["category"] = "category";
const _sort: Models["category"]["sort"] = "rank";
const _productSort: Models["product"]["sort"] = "price";
const _filterPage: PageTypes["case-study"]["filter"] = { industry: "auto", featured: true };
// @ts-expect-error empty models stay strict even after population
type Unexpected = Models["empty"]["populatedData"]["fake"];
// @ts-expect-error unknown model
type BadSlug = Models["prodcut"];
// @ts-expect-error prices are numbers
const _badPrice: Models["product"]["filter"] = { price: "cheap" };
// @ts-expect-error select values form a closed union
const _badUnit: Models["product"]["filter"] = { unit: "bags" };
// @ts-expect-error stored media does not support equality filters
const _mediaFilter: Models["product"]["filter"] = { image: "id" };
// @ts-expect-error products may use a custom inventory field
const _inventory: Models["product"]["sort"] = "warehouseUnits";
// @ts-expect-error localized values cannot be sorted
const _localizedSort: Models["product"]["sort"] = "title";
// @ts-expect-error relations cannot be sorted
const _relationSort: Models["product"]["sort"] = "category";
// @ts-expect-error no known target to resolve
type Retired = Models["product"]["relations"]["retired"];
// @ts-expect-error hidden fields stay out of public data
type Private = Models["private"]["data"]["secret"];
// @ts-expect-error page-specific filter
const _badPage: PageTypes["case-study"]["filter"] = { featured: "yes" };
const _media: CmssyMedia = {
  id: "m1",
  url: null,
  visibility: "public",
  type: "video",
  duration: 12.5,
  altText: "from the reference",
  transform: { width: 800, fit: "cover", quality: 80 },
};
const _localized: CmssyLocalized = null;
const _record: ProductRecord = {
  id: "r1",
  modelId: "m",
  status: null,
  createdAt: null,
  updatedAt: null,
  data: { title: "t", slug: "s", price: 1 },
};
void _media;
void _localized;
void _record;
`,
    );

    const program = ts.createProgram([file], {
      noEmit: true,
      strict: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      baseUrl: resolve(__dirname, "../../../.."),
      paths: { "@cmssy/core": ["packages/core/dist/index.d.ts"] },
    });

    const root = resolve(__dirname, "../../../..").replace(/\\/g, "/");
    const messages = ts
      .getPreEmitDiagnostics(program)
      .filter((d) => {
        const name = d.file?.fileName;
        if (name === undefined) return true;
        return !name.includes("/node_modules/");
      })
      .map((d) => {
        const where = d.file?.fileName.replace(root, "") ?? "(program)";
        return `${where}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`;
      });

    expect(messages).toEqual([]);
  });
});

describe("generated relation types", () => {
  function compile(models: string, consumer: string, legacy = false) {
    const dir = mkdtempSync(join(tmpdir(), "cmssy-relations-"));
    const file = join(dir, "block.ts");
    const generated = join(dir, "models.ts");
    writeFileSync(generated, models);
    writeFileSync(file, consumer);
    if (legacy) {
      const core = join(dir, "node_modules/@cmssy/core");
      mkdirSync(core, { recursive: true });
      writeFileSync(join(core, "index.d.ts"), `
export type { CmssyLocalizedValue, ResolvedMedia, FileFieldValue, CmssyModelRecord } from "@cmssy/types";
`);
    }
    const program = ts.createProgram([generated, file], {
      noEmit: true,
      strict: true,
      skipLibCheck: !legacy,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      baseUrl: resolve(__dirname, "../../../.."),
      paths: {
        ...(!legacy && { "@cmssy/core": ["packages/core/src/index.ts"] }),
        "@cmssy/core/*": ["packages/core/src/*"],
        "@cmssy/react": ["packages/react/src/index.ts"],
        "@cmssy/react/*": ["packages/react/src/*"],
        "@cmssy/types": ["packages/core/node_modules/@cmssy/types"],
      },
    });
    return ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, " "));
  }

  it("adds the interface to an older core with only the preamble exports", () => {
    expect(compile(generate(), `
import type { CmssyRegister } from "@cmssy/core";
declare const title: CmssyRegister["models"]["product"]["data"]["title"];
const text: string = title;
`, true)).toEqual([]);
  });

  const checks = `
import type { CmssyModelRecord } from "@cmssy/core";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;
`;

  it.each(["core", "react"])("infers registered records through @cmssy/%s", (pkg) => {
    const source = generate([product, { slug: "category", fields: [] }]);
    const errors = compile(source, `
${checks}
import { fields, ${pkg === "react" ? "defineBlock, type BlockProps" : "type InferBlockContent"} } from "@cmssy/${pkg}";
import type { Models } from "./models";
const props = {
  all: fields.relation({ model: "product", mode: "all", required: true }),
  one: fields.relation({ model: "product", mode: "picked", required: true }),
  many: fields.relation({ model: "product", multiple: true, required: true }),
  rows: fields.repeater({ required: true, itemSchema: {
    item: fields.relation({ model: "product", required: true }),
  } }),
  group: fields.object({ required: true, itemSchema: {
    items: fields.relation({ model: "product", multiple: true, required: true }),
  } }),
};
type Content = ${pkg === "react" ? 'BlockProps<typeof props>["content"]' : "InferBlockContent<typeof props>"};
type Product = CmssyModelRecord<Models["product"]["data"]>;
type All = Assert<Equal<Content["all"], Product[]>>;
type One = Assert<Equal<Content["one"], Product | undefined>>;
type Many = Assert<Equal<Content["many"], Product[]>>;
type Row = Assert<Equal<Content["rows"][number]["item"], Product | undefined>>;
type Group = Assert<Equal<Content["group"]["items"], Product[]>>;
type Data = Content["all"][number]["data"];
type Title = Assert<Equal<Data["title"], string>>;
type Price = Assert<Equal<Data["price"], number>>;
type Stock = Assert<Equal<Pick<Data, "inStock">, { inStock?: boolean }>>;
${pkg === "react" ? `
defineBlock({
  type: "products",
  props,
  loader: ({ content }) => {
    type Loaded = Assert<Equal<typeof content.all, Product[]>>;
    return content.all.map(item => item.data.title);
  },
  component: (_props: BlockProps<typeof props>) => null,
});
` : ""}
fields.relation({ model: "unknown-slug" });
declare const content: Content;
content.all[0].data.missing;
`);
    expect(errors).toEqual([
      expect.stringContaining('"unknown-slug"'),
      expect.stringContaining("Property 'missing' does not exist"),
    ]);
  });

  it("keeps arbitrary slugs and unknown data without registration", () => {
    const source = generateModelTypes([product], { workspace: "acme", register: false });
    expect(compile(source, `
${checks}
import { fields, type InferBlockContent } from "@cmssy/core";
import { fields as reactFields, type BlockProps } from "@cmssy/react";
const props = {
  one: fields.relation({ model: "anything" }),
  many: reactFields.relation({ model: "anything-else", multiple: true, required: true }),
};
type RecordValue = CmssyModelRecord<Record<string, unknown>>;
type One = Assert<Equal<InferBlockContent<typeof props>["one"], RecordValue | undefined>>;
type Many = Assert<Equal<BlockProps<typeof props>["content"]["many"], RecordValue[]>>;
`)).toEqual([]);
  });
});
