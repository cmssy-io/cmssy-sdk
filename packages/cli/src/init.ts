import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { PreflightResult } from "@cmssy/core/preflight";

import { CliError } from "./admin-client";
import {
  ESLINT_CONFIG_FILE,
  ESLINT_PLUGIN,
  ESLINT_PURPOSE,
  wireEslintConfig,
} from "./eslint-config";
import { formatResult } from "./format";
import {
  detectFramework,
  nextSrcPrefix,
  nextCacheComponents,
  nextUsesCacheComponents,
  readPackageJson,
  type FrameworkDef,
  type PackageManifest,
} from "./framework";
import {
  describeRelocation,
  patchCmssyLayout,
  relocateNextRootFiles,
  planNextRootFiles,
  type NextRootPlan,
} from "./next-root";

const ASSETS_DIR = fileURLToPath(new URL("../assets/init", import.meta.url));
const CLI_PACKAGE_JSON = fileURLToPath(
  new URL("../package.json", import.meta.url),
);

export interface InitOptions {
  dir?: string;
  force?: boolean;
  moveRoot?: boolean;
}

export interface InitDeps {
  cwd: string;
  log: (line: string) => void;
}

interface InitFile {
  asset: string;
  target: string;
  purpose: string;
}

const CACHE_COMPONENTS_ASSETS = "next-cache-components";

function frameworkFiles(framework: FrameworkDef, root: string): InitFile[] {
  const isNext = framework.name === "next";
  const srcPrefix = isNext ? nextSrcPrefix(root) : "";
  const cacheComponents = isNext && nextUsesCacheComponents(root);
  const assetOf = (path: string) =>
    cacheComponents &&
    existsSync(join(ASSETS_DIR, CACHE_COMPONENTS_ASSETS, path))
      ? join(CACHE_COMPONENTS_ASSETS, path)
      : join(framework.name, path);
  const files = [
    {
      asset: join(framework.name, "env.example"),
      target: ".env.example",
      purpose:
        "the variables the config reads - copy it to .env.local and fill them in",
    },
    ...framework.files.map(({ path, purpose, cacheComponentsPurpose }) => ({
      asset: assetOf(path),
      target: isNext ? `${srcPrefix}${path}` : path,
      purpose: (cacheComponents && cacheComponentsPurpose) || purpose,
    })),
  ];
  return files;
}

export function cliVersion(): string {
  const pkg = JSON.parse(readFileSync(CLI_PACKAGE_JSON, "utf8")) as {
    version: string;
  };
  return pkg.version;
}

export function cliTag(version = cliVersion()): "next" | "latest" {
  return version.includes("-") ? "next" : "latest";
}

function sortedEntries(
  entries: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)),
  );
}

function addDependencies(
  root: string,
  pkg: PackageManifest,
  framework: FrameworkDef,
  development: string[],
): string[] {
  const present = { ...pkg.dependencies, ...pkg.devDependencies };
  const absent = (name: string) => present[name] === undefined;
  const range = `^${cliVersion()}`;
  // An exact React SDK pin cannot satisfy a newer adapter's peer range.
  // All adapters ship in lockstep. Keep missing runtime packages on that pin.
  const react = present["@cmssy/react"];
  const runtime = react && /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(react) ? react : range;
  const missing: Record<string, string> = Object.fromEntries(
    framework.dependencies.filter(absent).map((name) => [name, runtime]),
  );
  const missingDev: Record<string, string> = Object.fromEntries([
    ...development.filter(absent).map((name) => [name, range]),
    ...Object.entries(framework.devDependencies ?? {}).filter(([name]) =>
      absent(name),
    ),
  ]);
  if (
    Object.keys(missing).length === 0 &&
    Object.keys(missingDev).length === 0
  ) {
    return [];
  }

  if (Object.keys(missing).length > 0) {
    pkg.dependencies = sortedEntries({ ...pkg.dependencies, ...missing });
  }
  if (Object.keys(missingDev).length > 0) {
    pkg.devDependencies = sortedEntries({
      ...pkg.devDependencies,
      ...missingDev,
    });
  }
  writeFileSync(
    join(root, "package.json"),
    `${JSON.stringify(pkg, null, 2)}\n`,
  );
  return Object.entries({ ...missing, ...missingDev }).map(
    ([name, version]) => `${name}@${version}`,
  );
}

function detectInstallCommand(root: string): string {
  if (
    existsSync(join(root, "pnpm-lock.yaml")) ||
    existsSync(join(root, "pnpm-workspace.yaml"))
  ) {
    return "pnpm install";
  }
  if (existsSync(join(root, "yarn.lock"))) return "yarn";
  if (
    existsSync(join(root, "bun.lock")) ||
    existsSync(join(root, "bun.lockb"))
  ) {
    return "bun install";
  }
  return "npm install";
}

function frameworkNotes(
  framework: FrameworkDef,
  root: string,
  written: string[],
  skipped: string[],
): PreflightResult[] {
  const notes: PreflightResult[] = [];
  if (framework.name === "next") {
    const prefix = nextSrcPrefix(root);
    const catchAll = `${prefix}app/[[...path]]/page.tsx`;
    const cacheComponents = nextCacheComponents(root);
    if (cacheComponents === "on" && written.includes(catchAll)) {
      notes.push({
        status: "unknown",
        message: `next.config enables cacheComponents - wrote the request-time catch-all: pages render per request with delivery fetches cached for an hour, and an unknown path answers 200 with noindex because Next sends the shell before the page decides. For ISR and a real 404: set cacheComponents: false, delete ${prefix}app/[[...path]]/page.tsx, layout.tsx and the two under ${prefix}app/cmssy-edit/[[...path]], then rerun cmssy init`,
      });
    }
    if (cacheComponents === "on" && skipped.includes(catchAll)) {
      notes.push({
        status: "unknown",
        message: `next.config enables cacheComponents but ${catchAll} already existed - if it exports revalidate or dynamicParams every route answers 500. Delete ${prefix}app/[[...path]]/page.tsx, layout.tsx and the two under ${prefix}app/cmssy-edit/[[...path]], then rerun cmssy init`,
      });
    }
    if (cacheComponents === "unknown") {
      notes.push({
        status: "unknown",
        message:
          "next.config mentions cacheComponents but not as a literal true or false - wrote the ISR catch-all, which Next rejects with cacheComponents on (every route 500). If it is on, delete the four catch-all files and rerun cmssy init with cacheComponents: true written literally",
      });
    }
    for (const layout of ["app/[[...path]]", "app/cmssy-edit/[[...path]]"]) {
      if (skipped.includes(`${prefix}${layout}/layout.tsx`)) {
        notes.push({
          status: "unknown",
          message: `${prefix}${layout}/layout.tsx already existed - set <html lang={await resolveCmssyLocale(cmssy, path)}> there yourself (import from @cmssy/core), or the site declares one language while rendering another`,
        });
      }
    }
  }
  if (framework.name === "astro") {
    notes.push({
      status: "unknown",
      message:
        "the cmssy wiring needs the React integration and a server adapter - run: npx astro add react node",
    });
    if (existsSync(join(root, "src/pages/index.astro"))) {
      notes.push({
        status: "unknown",
        message:
          "src/pages/index.astro shadows the cmssy catch-all for / - delete it and the cmssy page serves /",
      });
    }
  }
  if (framework.name === "remix" && skipped.includes("app/routes.ts")) {
    notes.push({
      status: "unknown",
      message:
        "app/routes.ts already existed - mount routes/page.tsx (index + splat) and routes/block-data.ts (at api/cmssy/block-data) there yourself, or rerun with --force",
    });
  }
  if (framework.name === "remix" && skipped.includes("app/root.tsx")) {
    notes.push({
      status: "unknown",
      message:
        "app/root.tsx already existed - set <html lang={useCmssyLocale()}> in its Layout yourself (import from @cmssy/remix), or the site declares one language while rendering another",
    });
  }
  return notes;
}

function skipExisting(target: string, force?: boolean): boolean {
  if (force || !lstatSync(target, { throwIfNoEntry: false })) return false;
  // A skipped link is safe only when it already supplies a usable file.
  if (statSync(target, { throwIfNoEntry: false })?.isFile()) return true;
  throw new CliError(
    `${target} is not a regular file`,
    "move the conflicting path before retrying",
  );
}

export function runInit(options: InitOptions, deps: InitDeps): number {
  const { log } = deps;
  try {
    const root = resolve(deps.cwd, options.dir ?? ".");
    if (!existsSync(root)) {
      throw new CliError(
        `${root} does not exist`,
        "pass --dir with the app's directory, or run cmssy init inside it",
      );
    }
    const pkg = readPackageJson(root);
    const framework = detectFramework(pkg);
    log(
      formatResult({
        status: "ok",
        message: `detected ${framework.label} - wiring cmssy into ${root}`,
      }),
    );

    const plan: NextRootPlan =
      framework.name === "next"
        ? planNextRootFiles(root, nextSrcPrefix(root), options)
        : { moved: [], layout: null, routes: [] };

    const files = frameworkFiles(framework, root);
    // Check the whole scaffold before creating catch-alls. A later obstruction
    // must not turn a retry into an overwrite of the routes just generated.
    for (const relative of [
      ...files.map((file) => file.target),
      ...plan.moved.map((file) => file.to),
    ]) {
      const target = join(root, relative);
      if (skipExisting(target, options.force)) continue;
      for (let path = target; path !== root; path = dirname(path)) {
        const stat = lstatSync(path, { throwIfNoEntry: false });
        if (stat && !(path === target ? stat.isFile() : stat.isDirectory())) {
          throw new CliError(
            `cannot write ${relative} through ${path}`,
            "move the conflicting path before retrying",
          );
        }
      }
    }
    const eslintAsset = join(ASSETS_DIR, ESLINT_CONFIG_FILE);
    wireEslintConfig(root, pkg, eslintAsset, "check");
    const written: string[] = [];
    const skipped: string[] = [];
    for (const file of files) {
      const target = join(root, file.target);
      if (skipExisting(target, options.force)) {
        skipped.push(file.target);
        log(
          formatResult({
            status: "unknown",
            message: `${file.target} exists, skipped (--force overwrites)`,
          }),
        );
        continue;
      }
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(ASSETS_DIR, file.asset), target);
      written.push(file.target);
      log(formatResult({ status: "ok", message: `wrote ${file.target}` }));
      log(`    ${file.purpose}`);
      if (plan.layout && file.target.endsWith("/layout.tsx")) {
        patchCmssyLayout(
          root,
          file.target,
          plan.layout,
          `${nextSrcPrefix(root)}app`,
        );
      }
    }

    const eslint = wireEslintConfig(root, pkg, eslintAsset);
    if (eslint.written) {
      written.push(eslint.written);
      log(formatResult({ status: "ok", message: `wrote ${eslint.written}` }));
      log(`    ${ESLINT_PURPOSE}`);
    }
    if (eslint.patched) {
      log(
        formatResult({
          status: "ok",
          message: `wired ${ESLINT_PLUGIN} into ${eslint.patched}`,
        }),
      );
      log(`    ${ESLINT_PURPOSE}`);
    }

    const added = addDependencies(
      root,
      pkg,
      framework,
      eslint.dependency ? [ESLINT_PLUGIN] : [],
    );
    if (added.length > 0) {
      log(
        formatResult({
          status: "ok",
          message: `added ${added.join(", ")} to package.json`,
        }),
      );
    }

    relocateNextRootFiles(root, plan, written);
    for (const line of describeRelocation(plan, nextSrcPrefix(root))) {
      log(formatResult({ status: "ok", message: line }));
    }

    for (const note of [
      ...frameworkNotes(framework, root, written, skipped),
      ...eslint.notes,
    ]) {
      log(formatResult(note));
    }

    log("");
    log(
      `${written.length} file${written.length === 1 ? "" : "s"} written, ${skipped.length} skipped.`,
    );
    log("");
    log("What not to break:");
    for (const warning of framework.warnings) log(`  - ${warning}`);
    log("  full wiring, and what each file is doing: docs/wiring.md");
    log("");
    log("Next steps:");
    let step = 1;
    if (added.length > 0) log(`  ${step++}. ${detectInstallCommand(root)}`);
    log(`  ${step++}. npx @cmssy/cli@${cliTag()} link --token cs_...`);
    const registry = frameworkFiles(framework, root).find((file) =>
      file.target.endsWith("cmssy/blocks.ts"),
    );
    log(`  ${step}. add your blocks to ${registry?.target} and publish a page`);
    return 0;
  } catch (error) {
    if (error instanceof CliError) {
      log(
        formatResult({
          status: "fail",
          message: error.message,
          fix: error.fix,
        }),
      );
      return 1;
    }
    log(
      formatResult({
        status: "fail",
        message: error instanceof Error ? error.message : String(error),
      }),
    );
    return 1;
  }
}
