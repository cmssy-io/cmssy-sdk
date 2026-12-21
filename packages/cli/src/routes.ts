import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CliError } from "./admin-client";
import { formatResult } from "./format";
import {
  detectFramework,
  installedPackage,
  nextSrcPrefix,
  nextStaticExport,
  nextUsesCacheComponents,
  readPackageJson,
  type FrameworkDef,
  type PackageManifest,
} from "./framework";
import type { InitDeps } from "./init";

const ASSETS = fileURLToPath(new URL("../assets", import.meta.url));
const asset = (path: string) => readFileSync(join(ASSETS, path), "utf8");

interface RouteFile {
  target: string;
  source: string;
  existing?: string;
  generated: boolean;
}

export interface RoutePlan {
  files: RouteFile[];
  missingInputs: string[];
  notes: string[];
  managed: boolean;
}

function existing(root: string, file: string): string | undefined {
  const paths = [file];
  if (/\.tsx?$/.test(file)) {
    for (const ext of ["ts", "tsx", "js", "jsx", "mjs", "mdx"]) {
      paths.push(file.replace(/\.tsx?$/, "." + ext));
    }
  }
  return paths.find((path) =>
    lstatSync(join(root, path), { throwIfNoEntry: false })?.isFile(),
  );
}

// A Next route group contributes no segment to the URL.
function nextGroups(root: string, path: string): string[] {
  const dir = join(root, path);
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return [
    path,
    ...readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^\([^)]+\)$/.test(entry.name))
      .flatMap((entry) => nextGroups(root, path + "/" + entry.name)),
  ];
}

function nextCatchAll(root: string, groups: string[]): string | undefined {
  for (const dir of groups) {
    for (const name of readdirSync(join(root, dir))) {
      if (!/^\[\[?\.\.\.[^\]]+\]\]?$/.test(name)) continue;
      const path = existing(root, dir + "/" + name + "/page.tsx");
      if (path) return path;
    }
  }
}

function astroCatchAll(root: string, path: string): string | undefined {
  const folder = join(root, path);
  if (!lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const name of readdirSync(folder)) {
    if (/^\[\.\.\.[^\]]+\]\.(astro|mdx?|js|ts)$/.test(name))
      return path + "/" + name;
    if (/^\[\.\.\.[^\]]+\]$/.test(name)) {
      const index = path + "/" + name + "/index.astro";
      if (existing(root, index)) return index;
    }
  }
}

export function planRoutes(
  root: string,
  pkg: PackageManifest,
  framework: FrameworkDef,
): RoutePlan {
  const files: RouteFile[] = [];
  const notes: string[] = [];
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const adapter = framework.name;
  const prefix =
    adapter === "next"
      ? nextSrcPrefix(root)
      : adapter === "astro"
        ? "src/"
        : "app/";
  const standard = (adapter === "remix" ? "" : prefix) + "cmssy.config.ts";
  const colocated = prefix + "cmssy/config.ts";
  const config = existing(root, standard)
    ? standard
    : existing(root, colocated)
      ? colocated
      : standard;
  const registry = prefix + "cmssy/blocks.ts";
  const server = prefix + "cmssy/site.server.ts";
  const serverFile = existing(root, server);
  const serverAsset = asset("routes/" + adapter + "/site.server.ts");
  const missingInputs = [config, registry].filter(
    (path) => !existing(root, path),
  );
  function add(target: string, source: string, alternative?: string) {
    if (config === colocated) {
      const path = posix.relative(posix.dirname(target), config.slice(0, -3));
      const specifier = path.startsWith(".") ? path : "./" + path;
      source = source.replaceAll(
        /from "(?:\.\.?\/)+cmssy\.config"/g,
        'from "' + specifier + '"',
      );
    }
    const current = existing(root, target) ?? alternative;
    const generated =
      current === target && readFileSync(join(root, target), "utf8") === source;
    files.push({ target, source, existing: current, generated });
    return !current || generated;
  }

  if (adapter === "next") {
    const app = prefix + "app";
    if (nextStaticExport(root)) {
      throw new CliError(
        "Next.js static export cannot run server routes",
        "keep static pages or switch to a server deployment before adding preview",
      );
    }
    const groups = nextGroups(root, app);
    if (!groups.length) {
      throw new CliError(
        "cmssy routes needs a Next.js App Router directory",
        "create app or src/app first",
      );
    }
    const nextVersion =
      installedPackage(root, "next")?.version ?? deps.next ?? "";
    const middleware = /^[~^]?15\./.test(nextVersion);
    const proxy = asset("init/next/proxy.ts").replace(
      '"@/cmssy.config"',
      '"./cmssy.config"',
    );
    add(
      prefix + (middleware ? "middleware.ts" : "proxy.ts"),
      middleware ? proxy.replace("const proxy =", "const middleware =") : proxy,
      existing(root, prefix + (middleware ? "proxy.ts" : "middleware.ts")),
    );
    const cache = nextUsesCacheComponents(root);
    const sharedLayout = existing(root, app + "/layout.tsx");
    for (const edit of [false, true]) {
      const base = edit ? app + "/cmssy-edit" : app;
      const dirs = edit
        ? groups.flatMap((group) => nextGroups(root, group + "/cmssy-edit"))
        : groups;
      const home = dirs.some((dir) => existing(root, dir + "/page.tsx"));
      const path = base + (home ? "/[...path]" : "/[[...path]]");
      const relative = edit ? "../../../" : "../../";
      const module =
        'import { site } from "' + relative + 'cmssy/site.server";\n\n';
      const metadata = edit
        ? ""
        : "export const generateMetadata = site.generateMetadata;\n";
      const page = edit ? "EditPage" : "Page";
      const params =
        cache && !sharedLayout
          ? `export function generateStaticParams() {\n  return [{ path: ${home ? '["index"]' : "[]"} }];\n}\n\n`
          : "";
      const body = cache
        ? `import { Suspense } from "react";\n${module}${metadata}${params}export default function Page(props: Parameters<typeof site.${page}>[0]) {
  return (
    <Suspense fallback={null}>
      <site.${page} {...props} />
    </Suspense>
  );
}
`
        : module + metadata + "export default site." + page + ";\n";
      const localized = edit
        ? []
        : dirs.flatMap((dir) =>
            ["[locale]", "[lang]", "[language]"].flatMap((segment) =>
              nextGroups(root, dir + "/" + segment),
            ),
          );
      const usesSite = add(
        path + "/page.tsx",
        body,
        nextCatchAll(root, [...dirs, ...localized]),
      );
      if (!sharedLayout && usesSite) {
        const layout = asset(
          "init/" +
            (cache ? "next-cache-components" : "next") +
            "/app/[[...path]]/layout.tsx",
        );
        add(path + "/layout.tsx", layout.replaceAll("@/", relative));
        const providers = prefix + "cmssy/site-providers.tsx";
        if (!files.some((f) => f.target === providers))
          add(providers, asset("init/next/cmssy/site-providers.tsx"));
      }
    }
    for (const endpoint of ["draft", "revalidate", "cmssy/block-data"]) {
      const target = "/api/" + endpoint + "/route.ts";
      const source =
        endpoint === "cmssy/block-data"
          ? 'import { site } from "../../../../cmssy/site.server";\n\nexport const POST = site.blockData;\n'
          : asset("init/next/app" + target).replace("@/", "../../../");
      add(
        app + target,
        source,
        groups.map((dir) => existing(root, dir + target)).find(Boolean),
      );
    }
  } else if (adapter === "astro") {
    add(
      "src/middleware.ts",
      asset("init/astro/src/middleware.ts"),
      existing(root, "src/middleware/index.ts"),
    );
    add(
      "src/pages/[...path].astro",
      asset("routes/astro/page.astro"),
      astroCatchAll(root, "src/pages"),
    );
    const edit = astroCatchAll(root, "src/pages/cmssy-edit");
    if (
      add(
        "src/pages/cmssy-edit/[...path].astro",
        asset("routes/astro/edit.astro"),
        edit,
      )
    ) {
      add("src/cmssy/SiteEditor.tsx", asset("routes/astro/SiteEditor.tsx"));
    }
    add(
      "src/pages/api/cmssy/block-data.ts",
      'import { site } from "../../../cmssy/site.server";\n\nexport const prerender = false;\nexport const POST = site.blockData;\n',
      existing(root, "src/pages/api/cmssy/block-data/index.ts"),
    );
    notes.push(
      "Astro preview and block data require React integration and a server adapter. Static pages keep priority.",
    );
  } else {
    if (!deps["@react-router/dev"] && !existing(root, "app/routes.ts")) {
      throw new CliError(
        "cmssy routes needs React Router framework mode",
        "use @react-router/dev and react-router 7 or later",
      );
    }
    add("app/routes/page.tsx", asset("routes/remix/page.tsx"));
    add(
      "app/routes/block-data.ts",
      'import { site } from "../cmssy/site.server";\n\nexport const action = site.blockData;\n',
    );
    const table = asset("init/remix/app/routes.ts");
    add("app/routes.ts", table);
    const current = existing(root, "app/routes.ts");
    if (current && readFileSync(join(root, current), "utf8") !== table) {
      notes.push(
        "Check these mounts in " +
          current +
          " and keep your custom routes:\n" +
          table,
      );
    }
  }

  const consumers = files.filter((file) =>
    file.source.includes("cmssy/site.server"),
  );
  const needsServer = consumers.some(
    (file) => !file.existing || file.generated,
  );
  if (serverFile || needsServer) {
    const usesTemplate = add(server, serverAsset);
    if (adapter === "next" && usesTemplate) {
      for (const name of ["editor", "editable-layout"]) {
        add(
          prefix + "cmssy/" + name + ".tsx",
          asset("init/next/cmssy/" + name + ".tsx"),
        );
      }
    }
  }
  return {
    files,
    missingInputs,
    notes,
    managed:
      consumers.some((file) => file.generated) ||
      files.some((file) => file.target === server && file.generated),
  };
}

function checkWritable(root: string, target: string) {
  const file = join(root, target);
  for (let path = file; path !== root; path = dirname(path)) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat && (path === file || !stat.isDirectory())) {
      throw new CliError(
        "cannot create " + target + " through " + path,
        "move the conflicting path before retrying",
      );
    }
  }
}

export function runRoutes(
  options: { dir?: string; dryRun?: boolean },
  deps: InitDeps,
): number {
  const root = resolve(deps.cwd, options.dir ?? ".");
  const { log } = deps;
  try {
    const pkg = readPackageJson(root);
    const framework = detectFramework(pkg);
    const plan = planRoutes(root, pkg, framework);
    const missing = framework.dependencies.filter(
      (name) => !pkg.dependencies?.[name] && !pkg.devDependencies?.[name],
    );
    if (missing.length) {
      throw new CliError(
        "missing SDK packages: " + missing.join(", "),
        "install matching v20 packages first",
      );
    }
    for (const name of framework.dependencies) {
      const version =
        installedPackage(root, name)?.version ??
        pkg.dependencies?.[name] ??
        pkg.devDependencies?.[name];
      const major = version?.match(/^[~^]?(\d+)\./)?.[1];
      if (major && Number(major) < 20) {
        throw new CliError(
          "createSite requires SDK v20",
          "run cmssy doctor --offline before upgrading",
        );
      }
    }
    if (plan.missingInputs.length) {
      throw new CliError(
        "missing " + plan.missingInputs.join(", "),
        "provide named exports cmssy and blocks, or run cmssy init for a full scaffold",
      );
    }
    for (const file of plan.files)
      if (!file.existing) checkWritable(root, file.target);
    for (const file of plan.files) {
      if (file.existing) {
        log("kept " + file.existing);
        continue;
      }
      if (!options.dryRun) {
        const path = join(root, file.target);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, file.source, { flag: "wx" });
      }
      log((options.dryRun ? "would write " : "wrote ") + file.target);
    }
    for (const note of plan.notes)
      log(formatResult({ status: "unknown", message: note }));
    return 0;
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    log(
      formatResult({ status: "fail", message: error.message, fix: error.fix }),
    );
    return 1;
  }
}
