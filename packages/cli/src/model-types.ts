export type FieldText = Record<string, string>;

export interface ModelFieldOption {
  value: string;
  label?: FieldText | null;
}

export interface ModelFieldDefinition {
  key: string;
  label?: FieldText | null;
  description?: FieldText | null;
  type: string;
  required?: boolean | null;
  localized?: boolean | null;
  filterable?: boolean | null;
  sortable?: boolean | null;
  multiple?: boolean | null;
  hidden?: boolean | null;
  options?: ModelFieldOption[] | null;
  relationTo?: string | null;
  relationType?: string | null;
  fields?: ModelFieldDefinition[] | null;
  itemType?: string | null;
  itemFields?: ModelFieldDefinition[] | null;
}

export interface ModelDefinition {
  slug: string;
  name?: string | null;
  description?: string | null;
  displayField?: string | null;
  productRoles?: { price: string } | null;
  fields: ModelFieldDefinition[];
}

const TEXTUAL = new Set([
  "text",
  "textarea",
  "richText",
  "markdown",
  "link",
  "url",
  "email",
  "phone",
  "color",
  "date",
  "datetime",
  "password",
  "pageSelector",
]);

const INDENT = "  ";

function pascalCase(value: string): string {
  const parts = value.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const joined = parts
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  return /^[A-Za-z]/.test(joined) ? joined : `Model${joined}`;
}

function propertyKey(key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

function stringUnion(options: ModelFieldOption[]): string {
  return options.map((option) => JSON.stringify(option.value)).join(" | ");
}

function textIn(
  text: FieldText | null | undefined,
  language: string | undefined,
): string | null {
  if (!text) return null;
  if (language && text[language]?.trim()) return text[language];
  return Object.values(text).find((entry) => entry.trim()) ?? null;
}

function scalarType(field: ModelFieldDefinition): string {
  if (TEXTUAL.has(field.type)) {
    return field.localized ? "CmssyLocalized" : "string";
  }
  switch (field.type) {
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "media":
      return field.multiple ? "CmssyMedia[]" : "CmssyMedia | null";
    case "file":
      return field.multiple ? "CmssyFile[]" : "CmssyFile";
    case "select":
    case "radio":
      return field.options?.length ? stringUnion(field.options) : "string";
    case "multiselect":
      return field.options?.length
        ? `Array<${stringUnion(field.options)}>`
        : "string[]";
    case "relation":
      return field.relationType === "hasMany" || field.multiple
        ? "string[]"
        : "string";
    case "json":
    case "table":
    case "form":
      return "unknown";
    default:
      return "unknown";
  }
}

function fieldType(
  field: ModelFieldDefinition,
  depth: number,
  language: string | undefined,
): string {
  if (field.type === "object") {
    return field.fields?.length
      ? objectType(field.fields, depth, language)
      : "Record<string, unknown>";
  }
  if (field.type === "repeater" || field.type === "list") {
    if (field.itemFields?.length) {
      return `Array<${objectType(field.itemFields, depth, language)}>`;
    }
    if (field.itemType) {
      const item = scalarType({ key: field.key, type: field.itemType });
      return `${item.includes(" ") ? `Array<${item}>` : `${item}[]`}`;
    }
    return "unknown[]";
  }
  return scalarType(field);
}

function docComment(
  field: ModelFieldDefinition,
  pad: string,
  language: string | undefined,
): string[] {
  const parts: string[] = [];
  const label = textIn(field.label, language);
  const description = textIn(field.description, language);
  if (label && label !== field.key) parts.push(label);
  if (description) parts.push(description);
  if (field.type === "relation" && field.relationTo) {
    parts.push(
      `Record id(s) from \`${field.relationTo.replace(/^model:/, "")}\`.`,
    );
  }
  if (!parts.length) return [];
  return [`${pad}/** ${parts.join(" - ")} */`];
}

function members(
  fields: ModelFieldDefinition[],
  depth: number,
  language: string | undefined,
): string[] {
  const pad = INDENT.repeat(depth + 1);
  const lines: string[] = [];
  for (const field of fields) {
    if (field.hidden) continue;
    lines.push(...docComment(field, pad, language));
    const optional = field.required ? "" : "?";
    lines.push(
      `${pad}${propertyKey(field.key)}${optional}: ${fieldType(field, depth + 1, language)};`,
    );
  }
  return lines;
}

function objectType(
  fields: ModelFieldDefinition[],
  depth: number,
  language: string | undefined,
): string {
  const body = members(fields, depth, language);
  if (!body.length) {
    return depth === 0 ? "{ [key: string]: unknown }" : "Record<string, unknown>";
  }
  return ["{", ...body, `${INDENT.repeat(depth)}}`].join("\n");
}

const PRIVATE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const COMPARABLE = new Set(["number", "boolean", "select", "radio"]);
const PUBLIC_COLLECTIONS = new Set(["pages", "media_assets", "forms"]);

// Model values are already localized by delivery. Page custom fields still
// arrive as language maps. Admin page schemas can also include private fields.
function deliveryFields(
  fields: ModelFieldDefinition[],
  page: boolean,
  slugs: ReadonlySet<string>,
): ModelFieldDefinition[] {
  return fields.flatMap((field) => {
    if (field.hidden || field.type === "password" || PRIVATE_KEYS.has(field.key)) return [];
    const relation = field.type === "relation" || (field.type === "list" && field.itemType === "relation");
    if (relation) {
      const target = field.relationTo ?? "";
      if (target.startsWith("model:")) {
        if (!slugs.has(target.slice(6))) return [];
      } else if (page && !PUBLIC_COLLECTIONS.has(target)) {
        return [];
      }
    }
    return [{
      ...field,
      localized: page && field.localized,
      fields: field.fields && deliveryFields(field.fields, page, slugs),
      itemFields: field.itemFields && deliveryFields(field.itemFields, page, slugs),
    }];
  });
}

function contract(
  model: ModelDefinition,
  page: boolean,
  slugs: ReadonlySet<string>,
  language: string | undefined,
): string {
  const slug = JSON.stringify(model.slug);
  const fields = deliveryFields(model.fields, page, slugs);
  const filters = page ? [] : ["status?: string;"];
  const sorts = new Set(page ? ["order", "publishedAt"] : ["createdAt", "updatedAt", "status"]);
  const relations: string[] = [];
  const localized = new Set(model.fields.filter(field => field.localized).map(field => field.key));
  for (const field of fields) {
    const key = propertyKey(field.key);
    if (!page && field.key === "status") continue;
    const relation = field.type === "relation" || field.itemType === "relation";
    const target = relation && field.relationTo?.startsWith("model:")
      ? field.relationTo.slice(6) : undefined;
    if (target && !page) relations.push(`${key}: ${JSON.stringify(target)};`);

    // Older servers omit field flags and inventory roles. Keep the conservative
    // v20.0 rules only for those fields, independently of relation population.
    const ambiguous = field.type === "number" && model.productRoles && field.key !== model.productRoles.price;
    const scalar = (TEXTUAL.has(field.type) || COMPARABLE.has(field.type)) &&
      !ambiguous && !(page && field.localized);
    if (field.filterable ?? (target || scalar)) {
      filters.push(`${key}?: ${relation ? "string" : scalarType(field)};`);
    }
    if (field.sortable ?? (scalar && !localized.has(field.key))) sorts.add(field.key);
  }

  return [
    `  ${propertyKey(model.slug)}: {`,
    `    data: ${fields.length ? objectType(fields, 2, language) : "Record<never, never>"};`,
    ...(!page ? [`    populatedData: Pick<CmssyModels[${slug}], keyof Models[${slug}]["data"]>;`] : []),
    `    filter: ${filters.length ? `{ ${filters.join(" ")} }` : "Record<string, never>"};`,
    `    sort: ${[...sorts].map((key) => JSON.stringify(key)).join(" | ")};`,
    `    relations: ${relations.length ? `{ ${relations.join(" ")} }` : "Record<never, never>"};`,
    "  };",
  ].join("\n");
}

const PREAMBLE = `import type {
  CmssyLocalizedValue as CmssyLocalized,
  ResolvedMedia as CmssyMedia,
  FileFieldValue as CmssyFile,
  CmssyModelRecord as CmssyRecordOf,
} from "@cmssy/core";

export type { CmssyLocalized, CmssyMedia, CmssyFile, CmssyRecordOf };`;

export function preambleImports(): string[] {
  const clause = /import type \{([^}]*)\} from "@cmssy\/core";/.exec(PREAMBLE);
  if (!clause?.[1]) return [];
  return clause[1]
    .split(",")
    .map(
      (entry) =>
        entry
          .trim()
          .split(/\s+as\s+/)[0]
          ?.trim() ?? "",
    )
    .filter((name) => name.length > 0);
}

export interface GenerateOptions {
  workspace: string;
  command?: string;
  register?: boolean;
  pages?: ModelDefinition[];
  /** Language the doc comments are written in; the workspace's default. */
  language?: string;
}

export function typesCommand({ pages, register }: Pick<GenerateOptions, "pages" | "register">): string {
  return `types${pages ? " --include-pages" : ""}${register === false ? " --no-register" : ""}`;
}

export function generateModelTypes(
  models: ModelDefinition[],
  options: GenerateOptions,
): string {
  const command = options.command ?? `npx @cmssy/cli@latest ${typesCommand(options)}`;
  const sorted = [...models].sort((a, b) => a.slug.localeCompare(b.slug));

  const used = new Map<string, string>();
  const typeNames = new Map<string, string>();
  for (const model of sorted) {
    let name = pascalCase(model.slug);
    if (used.has(name)) name = `${name}_${used.size}`;
    used.set(name, model.slug);
    typeNames.set(model.slug, name);
  }

  const blocks: string[] = [
    `// Generated by \`${command}\` from the "${options.workspace}" workspace.`,
    "// Do not edit: change the model in the CMS and run the command again.",
    "",
    PREAMBLE,
  ];

  for (const model of sorted) {
    const name = typeNames.get(model.slug) ?? pascalCase(model.slug);
    const title = model.name ?? model.slug;
    const doc = [`/**`, ` * ${title}`];
    if (model.description) doc.push(` *`, ` * ${model.description}`);
    doc.push(` *`, ` * Model slug: \`${model.slug}\``);
    if (model.displayField)
      doc.push(` * Display field: \`${model.displayField}\``);
    doc.push(` */`);

    blocks.push(
      "",
      doc.join("\n"),
      `export interface ${name}Data ${objectType(model.fields, 0, options.language)}`,
      "",
      `export type ${name}Record = CmssyRecordOf<${name}Data>;`,
    );
  }

  const mapEntries = sorted.map((model) => {
    const name = typeNames.get(model.slug) ?? pascalCase(model.slug);
    return `${INDENT}${propertyKey(model.slug)}: ${name}Data;`;
  });

  blocks.push(
    "",
    "/** Every model in the workspace, by slug. */",
    mapEntries.length ? ["export interface CmssyModels {", ...mapEntries, "}"].join("\n") : "export type CmssyModels = Record<never, never>;",
    "",
    "export type CmssyModelSlug = keyof CmssyModels;",
    "",
    "/** The typed record list `public.model.records` returns for a model. */",
    "export interface CmssyRecordList<Slug extends CmssyModelSlug> {",
    `${INDENT}items: Array<CmssyRecordOf<CmssyModels[Slug]>>;`,
    `${INDENT}total: number;`,
    `${INDENT}hasMore: boolean;`,
    `${INDENT}nextCursor: string | null;`,
    "}",
    "",
  );

  const slugs = new Set(sorted.map((model) => model.slug));
  blocks.push(
    "/** Pass to createClient<Models>() for typed delivery reads. */",
    ...(sorted.length ? ["export interface Models {",
    ...sorted.map((model) => contract(model, false, slugs, options.language)),
    "}"] : ["export type Models = Record<never, never>;"]),
    "",
  );
  if (options.pages) {
    const pages = [...options.pages].sort((a, b) => a.slug.localeCompare(b.slug));
    blocks.push(
      ...(pages.length ? ["export interface PageTypes {",
      ...pages.map((page) => contract(page, true, slugs, options.language)),
      "}"] : ["export type PageTypes = Record<never, never>;"]),
      "",
    );
  }
  if (sorted.length && options.register !== false) {
    blocks.push(
      "/** Types the records of `fields.relation` in your blocks. */",
      'declare module "@cmssy/core" {',
      "  interface CmssyRegister {",
      "    models: Models;",
      "  }",
      "}",
      "",
    );
  }
  return blocks.join("\n");
}
