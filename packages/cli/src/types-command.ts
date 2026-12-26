import { Kind, parse } from "graphql";
import { randomUUID } from "node:crypto";
import {
  chmodSync, closeSync, constants, existsSync, fstatSync, ftruncateSync, openSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync,
  realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, relative, sep, resolve as resolvePath } from "node:path";

import { DEFAULT_CMSSY_API_URL, createRetryingFetch } from "@cmssy/core";

import { CliError, fetchPageTypes, PROPERTY_FIELD_SELECTION } from "./admin-client";
import { installedPackage } from "./framework";
import { cliTag, cliVersion } from "./init";
import { loadEnvFiles } from "./env-load";
import {
  generateModelTypes,
  preambleImports,
  typesCommand,
  type ModelDefinition,
} from "./model-types";
import {
  DEFAULT_OPERATIONS_OUT,
  deliveryOperations,
  generateOperationsFile,
  operationNames,
} from "./operations-file";

const DEFAULT_OUT = "cmssy/models.ts";

export const SITE_CONFIG_QUERY = `query CliSiteConfig($workspaceSlug: String!) {
  public { siteConfig(workspaceSlug: $workspaceSlug) { workspaceId defaultLanguage } }
}`;

const DEFINITIONS_PAGE = 4;

export const LEGACY_DEFINITIONS_QUERY = `query CliModelDefinitions($workspaceId: String!, $limit: Int!, $offset: Int!) {
  public {
    model {
      definitions(workspaceId: $workspaceId, limit: $limit, offset: $offset) {
        slug
        name
        description
        displayField
        productRoles { price }
        fields { ${PROPERTY_FIELD_SELECTION} }
      }
    }
  }
}`;

const CAPABILITIES = "filterable sortable";
export const DEFINITIONS_QUERY = LEGACY_DEFINITIONS_QUERY.replace(
  PROPERTY_FIELD_SELECTION, `${PROPERTY_FIELD_SELECTION} ${CAPABILITIES}`,
);

function olderSchema(error: unknown): boolean {
  if (!(error instanceof CliError) || !error.fix) return false;
  if (error.message !== "the delivery API rejected the query" &&
      error.message !== "the delivery API answered 400") return false;
  return error.fix.split("; ").every(message =>
    /^Cannot query field "(?:filterable|sortable)" on type "/.test(message),
  );
}

export interface TypesOptions {
  out?: string;
  org?: string;
  workspace?: string;
  check?: boolean;
  includePages?: boolean;
  token?: string;
  operationsOut?: string;
  noOperations?: boolean;
  noRegister?: boolean;
}

export interface TypesDeps {
  cwd: string;
  env: Record<string, string | undefined>;
  log: (line: string) => void;
  fetch: typeof globalThis.fetch;
}

interface GraphqlResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

function publicEndpoint(
  env: Record<string, string | undefined>,
  org: string,
  workspace: string,
): string {
  const apiUrl = env.CMSSY_API_URL?.trim() || DEFAULT_CMSSY_API_URL;
  const base = apiUrl.replace(/\/graphql\/?$/, "").replace(/\/+$/, "");
  return `${base}/public/${org}/${workspace}/graphql`;
}

async function refusalReason(response: Response): Promise<string | undefined> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return undefined;
  }
  const errors =
    body === null ? undefined : (body as GraphqlResponse<unknown>).errors;
  if (!Array.isArray(errors)) return undefined;
  const said = errors
    .map((error) => error?.message)
    .filter((message) => typeof message === "string" && message.length > 0);
  return said.length > 0 ? said.join("; ") : undefined;
}

async function request<T>(
  deps: TypesDeps,
  endpoint: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const doFetch = createRetryingFetch("build", deps.fetch, "cmssy types");
  let response: Response;
  try {
    response = await doFetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
  } catch (error) {
    throw new CliError(
      `could not reach ${endpoint}`,
      error instanceof Error ? error.message : String(error),
    );
  }
  if (!response.ok) {
    throw new CliError(
      `the delivery API answered ${response.status}`,
      (await refusalReason(response)) ??
        "check CMSSY_ORG_SLUG and CMSSY_WORKSPACE_SLUG - they form the delivery path",
    );
  }
  const body = (await response.json()) as GraphqlResponse<T>;
  if (body.errors?.length) {
    throw new CliError(
      "the delivery API rejected the query",
      body.errors.map((error) => error.message).join("; "),
    );
  }
  if (!body.data) throw new CliError("the delivery API returned no data");
  return body.data;
}

function exportedNames(declarations: string): Set<string> {
  const source = declarations
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ");
  const found = new Set<string>();

  for (const [, clause] of source.matchAll(
    /export\s+(?:type\s+)?\{([^}]*)\}/g,
  )) {
    for (const entry of (clause ?? "").split(",")) {
      const parts = entry.trim().split(/\s+as\s+/);
      const name = (parts[1] ?? parts[0] ?? "").trim();
      if (name.length > 0) found.add(name);
    }
  }

  const declared =
    /export\s+(?:declare\s+)?(?:abstract\s+)?(?:type|interface|class|const|let|var|function|enum|namespace)\s+(\w+)/g;
  for (const [, name] of source.matchAll(declared)) {
    if (name !== undefined) found.add(name);
  }

  return found;
}

function coreShapeGap(
  cwd: string,
): { version: string; missing: string[] } | null {
  const names = preambleImports();
  if (names.length === 0) return null;

  const manifest = installedPackage(cwd, "@cmssy/core");
  if (!manifest) return null;

  let declarations: string;
  try {
    declarations = readFileSync(
      resolvePath(manifest.dir, manifest.types ?? "dist/index.d.ts"),
      "utf8",
    );
  } catch {
    return null;
  }

  const exported = exportedNames(declarations);
  const missing = names.filter((name) => !exported.has(name));
  return missing.length > 0
    ? { version: manifest.version ?? "unknown", missing }
    : null;
}

function describeDrift(previous: string, next: string): string[] {
  const declared = (source: string, pattern: RegExp) =>
    new Set([...source.matchAll(pattern)].map((match) => match[1] ?? ""));

  const models = /export interface (\w+)Data/g;
  const fields = /^\s{2}(\w+)\??:/gm;
  const body = (source: string) => {
    const head = source.search(/export interface \w+Data\b/);
    if (head === -1) return "";
    const scoped = source.slice(head);
    return scoped.split("/** Every model in the")[0] ?? scoped;
  };

  const lines: string[] = [];
  const report = (label: string, before: Set<string>, after: Set<string>) => {
    const added = [...after].filter((name) => !before.has(name));
    const removed = [...before].filter((name) => !after.has(name));
    if (added.length) lines.push(`+ ${label}: ${added.join(", ")}`);
    if (removed.length) lines.push(`- ${label}: ${removed.join(", ")}`);
  };

  report(
    "models",
    declared(body(previous), models),
    declared(body(next), models),
  );
  report(
    "fields",
    declared(body(previous), fields),
    declared(body(next), fields),
  );
  return lines.length ? lines : ["the generated output differs"];
}

function resolve(
  value: string | undefined,
  fromEnv: string | undefined,
  variable: string,
): string {
  const resolved = value?.trim() || fromEnv?.trim();
  if (!resolved) {
    throw new CliError(
      `no workspace to read: ${variable} is not set`,
      "run cmssy link first, or pass --org / --workspace",
    );
  }
  return resolved;
}

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".next",
  ".git",
  ".turbo",
  ".vercel",
]);
const ANY_OPERATION_NAME =
  /^\s*(?:query|mutation|subscription)\s+([A-Za-z_]\w*)/gm;

// Let the OS resolve links before "..". For new files, pin the existing
// directory as well, even when the requested path is a dangling symlink.
function operationTarget(path: string, depth = 0, parentDirectory = false): string {
  try {
    return realpathSync.native(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const parent = dirname(path);
  if (parentDirectory && basename(path) === "." && parent !== path) {
    return operationTarget(parent, depth, true);
  }
  if (parent === path || depth > 64 || ["..", "."].includes(basename(path))) {
    throw new Error("Cannot resolve operations path");
  }
  const directory = operationTarget(parent, depth + 1, true);
  const candidate = resolvePath(directory, basename(path));
  if (!lstatSync(candidate, { throwIfNoEntry: false })?.isSymbolicLink()) {
    return candidate;
  }
  const link = readlinkSync(candidate);
  if (!parentDirectory && link.endsWith(sep)) throw new CliError("output must be a file", "check the link destination");
  return operationTarget(isAbsolute(link) ? link : directory + sep + link, depth + 1, parentDirectory);
}

function existingOperationNames(
  cwd: string,
  skipPath: string,
): Map<string, string> {
  const found = new Map<string, string>();
  const output = statSync(skipPath, { throwIfNoEntry: false });
  let entries: string[];
  try {
    entries = readdirSync(cwd, { recursive: true }) as unknown as string[];
  } catch {
    return found;
  }

  for (const entry of entries) {
    if (typeof entry !== "string" || !entry.endsWith(".graphql")) continue;
    if (entry.split(/[\\/]/).some((part) => SKIP_DIRS.has(part))) continue;
    const full = resolvePath(cwd, entry);
    if (full === skipPath) continue;
    let source: string;
    try {
      const file = statSync(full);
      if (!file.isFile()) continue;
      if (output && output.dev === file.dev && output.ino === file.ino &&
          (file.nlink === 1 || realpathSync.native(full) === skipPath)) continue;
      source = readRegularDocument(full);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EAGAIN" || code === "EWOULDBLOCK") {
        throw new CliError("GraphQL document is busy: " + entry, "retry after the writer finishes");
      }
      continue;
    }
    try {
      for (const definition of parse(source, { noLocation: true }).definitions) {
        if (definition.kind !== Kind.OPERATION_DEFINITION) continue;
        const name = definition.name?.value;
        if (name && !found.has(name)) found.set(name, entry);
      }
    } catch {
      // Retain best-effort checks for nonstandard GraphQL templates.
      for (const match of source.matchAll(ANY_OPERATION_NAME)) {
        const name = match[1];
        if (name && !found.has(name)) found.set(name, entry);
      }
    }
  }
  return found;
}

// Inspect the open descriptor, so a change between lookup and open cannot
// turn a GraphQL read into a blocking wait on a named pipe.
function readRegularDocument(path: string, label = "GraphQL document") {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if (!fstatSync(descriptor).isFile()) {
      throw new CliError("expected a regular file", "check the " + label + " path");
    }
    return readFileSync(descriptor, "utf8");
  } finally {
    closeSync(descriptor);
  }
}

function readOperations(target: string) {
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) {
    throw new CliError("operations output must be a regular file", "pass --operations-out with a file path");
  }
  try {
    return readRegularDocument(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return null;
  }
}

// A completed first write becomes visible in one step on volumes with
// hard links. Else reserve an empty file exclusively and rename over it.
// An empty file is valid input on retry, even after an interrupted run.
async function installNewDocument(temporary: string, target: string, source: string) {
  try {
    try {
      linkSync(temporary, target);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!code || !["EPERM", "EOPNOTSUPP", "ENOTSUP", "ENOSYS", "EISDIR"].includes(code)) {
        throw error;
      }
    }
    writeFileSync(target, "", { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    // The competing writer owns the path, even while it looks empty.
    // Accept only an identical completed document. Never replace theirs.
    for (let attempt = 0; ; attempt++) {
      const current = readOperations(target);
      if (current === source) return;
      if (current !== "" || attempt >= 10) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  const current = readOperations(target);
  if (current === source) return;
  if (current !== "") throw new Error("operations changed during generation");
  renameSync(temporary, target);
}

function rejectSharedOutput(target: string, requested: string) {
  try {
    const models = operationTarget(requested);
    const a = statSync(target, { throwIfNoEntry: false });
    const b = statSync(models, { throwIfNoEntry: false });
    // The volume decides whether different spellings alias. Recheck
    // after creation when the filesystem can supply both identities.
    const shared = target === models || (a && b && a.dev === b.dev && a.ino === b.ino);
    if (shared) throw new CliError("models and operations share a file", "choose separate outputs");
  } catch (error) {
    // An unusable parent cannot alias operations. Zero models need no file.
    if ((error as NodeJS.ErrnoException).code !== "ENOTDIR") throw error;
  }
}

function modelTarget(path: string) {
  try {
    return operationTarget(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOTDIR") throw error;
    return path;
  }
}

function writeModels(path: string, requested: string, source: string, operations?: string) {
  // Check the opened file before truncating it. Another process can create
  // a hard link between the initial check and the models response.
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const file = fstatSync(fd);
    const current = statSync(requested, { throwIfNoEntry: false });
    if (!current || file.dev !== current.dev || file.ino !== current.ino) {
      throw new CliError("models output changed during generation", "retry with a stable output path");
    }
    const document = operations && statSync(operations, { throwIfNoEntry: false });
    if (!file.isFile() || (document && file.dev === document.dev && file.ino === document.ino)) {
      throw new CliError("models output is not an independent file", "choose a separate --out");
    }
    ftruncateSync(fd);
    writeFileSync(fd, source);
  } finally {
    closeSync(fd);
  }
}

async function syncOperations(options: TypesOptions, deps: TypesDeps, outPath: string): Promise<number> {
  const inside = relative(deps.cwd, outPath);
  const shown = inside && !inside.startsWith("..") ? inside : outPath;
  const target = operationTarget(outPath);
  rejectSharedOutput(target, resolvePath(deps.cwd, options.out?.trim() || DEFAULT_OUT));
  const previous = readOperations(target);
  const operations = deliveryOperations(previous);
  const source = generateOperationsFile(operations);
  let existing: Map<string, string>;
  try {
    existing = existingOperationNames(deps.cwd, target);
  } catch (error) {
    // Incomplete collision checks block operations only. The models output
    // remains independent, just as when two operation names collide.
    if (!(error instanceof CliError)) throw error;
    deps.log(`cmssy: ${error.message}`);
    if (error.fix) deps.log(`  ${error.fix}`);
    return 1;
  }
  const clashes = operationNames(operations)
    .map((name) => ({ name, file: existing.get(name) }))
    .filter((clash): clash is { name: string; file: string } => !!clash.file);
  if (clashes.length > 0) {
    deps.log(
      `cmssy: ${shown} would collide with operations this app already declares`,
    );
    for (const clash of clashes) {
      deps.log(`  ${clash.name} - already in ${clash.file}`);
    }
    deps.log(
      "  delete those documents to use the vendored ones, or pass --no-operations to keep yours",
    );
    return 1;
  }

  if (previous === source) return 0;

  if (options.check) {
    deps.log(
      previous === null
        ? `cmssy: ${shown} is missing - run \`cmssy types\` and commit it`
        : `cmssy: ${shown} is out of date with this CLI's delivery operations`,
    );
    deps.log("  run `cmssy types` and commit the result");
    return 1;
  }

  try {
    mkdirSync(dirname(target), { recursive: true });
    // Another generator must see the previous document or the complete new
    // one. A truncated file would look like a project without PublicPages.
    const mode = previous === null ? undefined : statSync(target).mode & 0o777;
    const temporary = target + "." + randomUUID() + ".tmp";
    try {
      writeFileSync(temporary, source, { flag: "wx", mode });
      if (mode !== undefined) chmodSync(temporary, mode);
      if (previous === null) {
        await installNewDocument(temporary, target, source);
      } else {
        const current = readOperations(target);
        if (current !== source) {
          if (current !== previous) throw new Error("operations changed during generation");
          renameSync(temporary, target);
        }
      }
    } finally {
      rmSync(temporary, { force: true });
    }
  } catch (error) {
    throw new CliError(
      `could not write ${shown}: ${(error as Error).message}`,
      "check the path is writable, or pass --operations-out",
    );
  }
  const names = operationNames(operations);
  deps.log(`cmssy: wrote ${shown} - ${names.length} operations`);
  deps.log(`  ${names.join(", ")}`);
  return 0;
}

async function readDefinitions(
  deps: TypesDeps,
  endpoint: string,
  workspaceId: string,
): Promise<ModelDefinition[]> {
  const models: ModelDefinition[] = [];
  let query = DEFINITIONS_QUERY;
  for (let offset = 0; ; offset += DEFINITIONS_PAGE) {
    const read = () => request<{
      public: { model: { definitions: ModelDefinition[] } };
    }>(deps, endpoint, query, { workspaceId, limit: DEFINITIONS_PAGE, offset });
    const result = await read().catch((error: unknown) => {
      if (offset !== 0 || !olderSchema(error)) throw error;
      deps.log("cmssy: older delivery schema - using conservative filter and sort types");
      query = LEGACY_DEFINITIONS_QUERY;
      return read();
    });
    const page = result.public.model.definitions;
    models.push(...page);
    if (page.length < DEFINITIONS_PAGE) return models;
  }
}

export async function runTypes(
  options: TypesOptions,
  deps: TypesDeps,
): Promise<number> {
  try {
    loadEnvFiles(deps.cwd, deps.env);
    const token = options.token?.trim() || deps.env.CMSSY_API_TOKEN?.trim();
    if (options.includePages && !token) {
      throw new CliError(
        "--include-pages needs a token with PAGE_TYPES_VIEW",
        "set CMSSY_API_TOKEN or pass --token",
      );
    }
    const operations = resolvePath(deps.cwd, options.operationsOut?.trim() || DEFAULT_OPERATIONS_OUT);
    const operationsStatus = options.noOperations ? 0 : await syncOperations(options, deps, operations);
    const requested = resolvePath(deps.cwd, options.out?.trim() || DEFAULT_OUT);
    const outPath = modelTarget(requested);
    if (!options.noOperations) rejectSharedOutput(operationTarget(operations), requested);
    const org = resolve(options.org, deps.env.CMSSY_ORG_SLUG, "CMSSY_ORG_SLUG");
    const workspace = resolve(
      options.workspace,
      deps.env.CMSSY_WORKSPACE_SLUG,
      "CMSSY_WORKSPACE_SLUG",
    );
    const endpoint = publicEndpoint(deps.env, org, workspace);

    const site = await request<{
      public: {
        siteConfig: { workspaceId: string; defaultLanguage: string } | null;
      };
    }>(deps, endpoint, SITE_CONFIG_QUERY, { workspaceSlug: workspace });
    const workspaceId = site.public.siteConfig?.workspaceId;
    if (!workspaceId) {
      throw new CliError(
        `workspace "${org}/${workspace}" was not found`,
        "check the slugs under Settings → Headless",
      );
    }

    const models = await readDefinitions(deps, endpoint, workspaceId);

    const pages = options.includePages && token
      ? await fetchPageTypes({
          token,
          workspaceId,
          apiUrl: deps.env.CMSSY_API_URL,
          fetch: deps.fetch,
        })
      : undefined;

    if (models.length === 0 && !pages && !existsSync(outPath)) {
      deps.log(
        `cmssy: the "${workspace}" workspace has no models yet - nothing to generate`,
      );
      return operationsStatus;
    }

    if (modelTarget(requested) !== outPath) {
      throw new CliError("models output changed during generation", "retry with a stable output path");
    }
    const inside = relative(deps.cwd, requested);
    const shown = inside && !inside.startsWith("..") ? inside : requested;
    const register = !options.noRegister;
    const command = typesCommand({ pages, register });
    const source = generateModelTypes(models, {
      workspace,
      command: `npx @cmssy/cli@${cliTag()} ${command}`,
      pages,
      register,
      language: site.public.siteConfig?.defaultLanguage,
    });

    const gap = coreShapeGap(deps.cwd);
    if (gap) {
      deps.log(
        `cmssy: the installed @cmssy/core ${gap.version} does not export ${gap.missing.join(", ")}`,
      );
      deps.log(
        `  ${shown} imports those shapes - upgrade @cmssy/core to ${cliVersion()} or newer`,
      );
    }

    let previous: string | null = null;
    for (let attempt = 0; ; attempt++) {
      try {
        previous = readRegularDocument(outPath, "model");
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || (!options.check && code === "EACCES")) break;
        if (code !== "EAGAIN" && code !== "EWOULDBLOCK") throw error;
        if (attempt >= 40) throw new CliError("models output is busy", "retry after the writer finishes");
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    }
    if (modelTarget(requested) !== outPath) {
      throw new CliError("models output changed during generation", "retry with a stable output path");
    }
    if (previous === source) {
      deps.log(`cmssy: ${shown} is up to date`);
      return operationsStatus;
    }

    if (options.check) {
      deps.log(
        previous === null
          ? `cmssy: ${shown} is missing - run \`cmssy ${command}\` and commit it`
          : `cmssy: ${shown} is out of date with the "${workspace}" workspace`,
      );
      if (previous !== null) {
        for (const line of describeDrift(previous, source))
          deps.log(`  ${line}`);
      }
      deps.log(`  run \`cmssy ${command}\` and commit the result`);
      return 1;
    }

    mkdirSync(dirname(outPath), { recursive: true });
    writeModels(outPath, requested, source, options.noOperations ? undefined : operations);

    const fieldCount = models.reduce(
      (total, model) => total + model.fields.length,
      0,
    );
    deps.log(
      `cmssy: wrote ${shown} - ${models.length} model${
        models.length === 1 ? "" : "s"
      }, ${fieldCount} field${fieldCount === 1 ? "" : "s"}${pages ? `, ${pages.length} page types` : ""}`,
    );
    deps.log(`  ${models.map((model) => model.slug).join(", ")}`);
    return operationsStatus;
  } catch (error) {
    if (error instanceof CliError) {
      deps.log(`cmssy: ${error.message}`);
      if (error.fix) deps.log(`  ${error.fix}`);
      return 1;
    }
    throw error;
  }
}
