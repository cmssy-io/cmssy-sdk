import {
  accessSync,
  constants,
  existsSync,
  unlinkSync,
  symlinkSync,
  rmdirSync,
  renameSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import { FRAMEWORKS } from "../framework";
import { cliTag, runInit, type InitDeps } from "../init";

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    accessSync: vi.fn(fs.accessSync),
    renameSync: vi.fn(fs.renameSync),
  };
});

const CLI_VERSION = (
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL("../../package.json", import.meta.url)),
      "utf8",
    ),
  ) as { version: string }
).version;

const NEXT_FILES = [
  ".env.example",
  "cmssy.config.ts",
  "proxy.ts",
  "services/pages.ts",
  "cmssy/blocks.ts",
  "cmssy/editor.tsx",
  "cmssy/editable-layout.tsx",
  "cmssy/site-providers.tsx",
  "blocks/hero/block.ts",
  "blocks/hero/Hero.tsx",
  "app/[[...path]]/layout.tsx",
  "app/[[...path]]/page.tsx",
  "app/cmssy-edit/[[...path]]/layout.tsx",
  "app/cmssy-edit/[[...path]]/page.tsx",
  "app/api/draft/route.ts",
  "app/api/revalidate/route.ts",
  "app/api/cmssy/block-data/route.ts",
];

function makeApp(pkg: Record<string, unknown>): {
  deps: InitDeps;
  lines: string[];
  cwd: string;
} {
  const cwd = mkdtempSync(join(tmpdir(), "cmssy-init-"));
  writeFileSync(join(cwd, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  const lines: string[] = [];
  return { deps: { cwd, log: (line) => lines.push(line) }, lines, cwd };
}

function readPkg(cwd: string): {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
} {
  return JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
}

describe("runInit", () => {
  it("keeps prerelease CLI users on next", () => {
    expect(cliTag("20.0.0-beta.3")).toBe("next");
    expect(cliTag("20.0.0")).toBe("latest");
  });

  it("fails with a per-framework hint when no framework is detected", () => {
    const { deps, lines } = makeApp({ dependencies: { express: "^4.0.0" } });
    const code = runInit({}, deps);
    expect(code).toBe(1);
    const output = lines.join("\n");
    expect(output).toContain("no supported framework");
    expect(output).toContain("npx create-next-app@latest");
    expect(output).toContain("npm create astro@latest");
    expect(output).toContain("npx create-react-router@latest");
  });

  it("fails when the target has no package.json", () => {
    const cwd = mkdtempSync(join(tmpdir(), "cmssy-init-"));
    const lines: string[] = [];
    const code = runInit({}, { cwd, log: (line) => lines.push(line) });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("no package.json");
  });

  it("fails when --dir points nowhere", () => {
    const { deps, lines } = makeApp({ dependencies: { next: "^16.0.0" } });
    const code = runInit({ dir: "does-not-exist" }, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("does not exist");
  });

  it("writes the full next wiring on a fresh app", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0", react: "^19.0.0" },
    });
    const code = runInit({}, deps);
    expect(code).toBe(0);
    for (const file of NEXT_FILES) {
      expect(existsSync(join(cwd, file)), file).toBe(true);
    }
    const output = lines.join("\n");
    expect(output).toContain("detected Next.js");
    expect(output).toContain(`${NEXT_FILES.length} files written, 0 skipped.`);
    expect(output).toContain(`npx @cmssy/cli@${CLI_VERSION.includes("-") ? "next" : "latest"} link`);
  });

  it("says what every file it writes is for, and what not to break", () => {
    const { deps, lines } = makeApp({
      dependencies: { next: "^16.0.0", react: "^19.0.0" },
    });
    expect(runInit({}, deps)).toBe(0);

    const output = lines.join("\n");
    const next = FRAMEWORKS.find((framework) => framework.name === "next")!;
    for (const { purpose } of next.files) {
      expect(output, purpose).toContain(purpose);
    }
    for (const warning of next.warnings) {
      expect(output, warning).toContain(warning);
    }
    expect(output).toContain("What not to break:");
    expect(output).toContain("docs/wiring.md");
  });

  it("renders the shared providers in every root layout it writes", () => {
    const { deps, cwd } = makeApp({
      dependencies: { next: "^16.0.0", react: "^19.0.0" },
    });
    expect(runInit({}, deps)).toBe(0);

    const layouts = NEXT_FILES.filter((file) => file.endsWith("/layout.tsx"));
    expect(layouts.length).toBeGreaterThan(1);
    for (const layout of layouts) {
      const source = readFileSync(join(cwd, layout), "utf8");
      expect(source, layout).toContain(
        '\nimport { SiteProviders } from "@/cmssy/site-providers";',
      );
      expect(source, layout).toContain("<SiteProviders>{children}</SiteProviders>");
    }
  });

  it("carries a purpose for every scaffolded file of every framework", () => {
    for (const framework of FRAMEWORKS) {
      for (const file of framework.files) {
        expect(
          file.purpose.length,
          `${framework.name} ${file.path}`,
        ).toBeGreaterThan(20);
      }
      expect(framework.warnings.length, framework.name).toBeGreaterThan(0);
    }
  });

  it("places the next wiring under src/ when the app uses a src directory", () => {
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "src", "app"), { recursive: true });
    const code = runInit({}, deps);
    expect(code).toBe(0);
    expect(existsSync(join(cwd, "src/cmssy.config.ts"))).toBe(true);
    expect(existsSync(join(cwd, "src/proxy.ts"))).toBe(true);
    expect(existsSync(join(cwd, "src/app/[[...path]]/page.tsx"))).toBe(true);
    expect(existsSync(join(cwd, ".env.example"))).toBe(true);
    expect(existsSync(join(cwd, "cmssy.config.ts"))).toBe(false);
  });

  it("skips every existing file on a second run", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0" },
    });
    expect(runInit({}, deps)).toBe(0);
    writeFileSync(join(cwd, "cmssy.config.ts"), "my own config\n");
    lines.length = 0;
    expect(runInit({}, deps)).toBe(0);
    const output = lines.join("\n");
    expect(output).toContain("cmssy.config.ts exists, skipped");
    expect(output).toContain(`0 files written, ${NEXT_FILES.length} skipped.`);
    expect(readFileSync(join(cwd, "cmssy.config.ts"), "utf8")).toBe(
      "my own config\n",
    );
  });

  it("overwrites with --force", () => {
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    expect(runInit({}, deps)).toBe(0);
    writeFileSync(join(cwd, "cmssy.config.ts"), "my own config\n");
    expect(runInit({ force: true }, deps)).toBe(0);
    expect(readFileSync(join(cwd, "cmssy.config.ts"), "utf8")).toContain(
      "defineCmssyConfig",
    );
  });

  it("aligns a missing adapter with an existing React SDK pin", () => {
    const { deps, cwd } = makeApp({
      dependencies: { next: "^16.0.0", "@cmssy/react": "20.0.0-beta.3" },
    });
    expect(runInit({}, deps)).toBe(0);
    expect(readPkg(cwd).dependencies?.["@cmssy/next"]).toBe("20.0.0-beta.3");
    expect(readPkg(cwd).dependencies?.["@cmssy/core"]).toBe("20.0.0-beta.3");
  });

  it("uses the same cursor template with old, overridden and current Core", () => {
    for (const core of [undefined, "~19.1.1", "19.44.0", "19.45.1", "^19.46.0"]) {
      const { deps, cwd } = makeApp({
        dependencies: { next: "^16.0.0", ...(core && { "@cmssy/core": core }) },
      });
      expect(runInit({}, deps)).toBe(0);
      if (core) expect(readPkg(cwd).dependencies?.["@cmssy/core"]).toBe(core);
      const pages = readFileSync(join(cwd, "services/pages.ts"), "utf8");
      expect(pages).toContain("listPage(workspaceSlug:");
      expect(pages).not.toContain("list(workspaceSlug:");
      expect(pages).not.toContain("fetchAllCmssyPageSummaries");
      expect(pages).not.toContain("typedOperation");
    }
  });

  it("follows the cursor and fails on a lost batch but accepts an empty site", async () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      id: String(i), slug: "/docs/" + i, publishedAt: i === 3 ? null : "2026-12-01",
    }));
    const response = (rows: typeof items, nextCursor: string | null) => ({
      public: { page: { listPage: { items: rows, hasMore: !!nextCursor, nextCursor } } },
    });
    const query = vi.fn()
      .mockResolvedValueOnce(response(items, "more"))
      .mockResolvedValueOnce(response([{ id: "last", slug: "/last", publishedAt: "2026-12-01" }], null))
      .mockResolvedValueOnce(response(items, "more"))
      .mockResolvedValueOnce(response([], null))
      .mockResolvedValueOnce(response([], null))
      .mockResolvedValueOnce(response(items, "more"))
      .mockResolvedValueOnce(response(items, "more"));
    vi.doMock("@/cmssy.config", () => ({ cmssy: { workspaceSlug: "blog" } }));
    vi.doMock("@cmssy/core", () => ({
      createCmssyClient: () => ({ query }),
      typedOperation: (document: string) => document,
    }));
    try {
      const template = "../../assets/init/next/services/pages.ts";
      const { publishedPaths } = await import(template);
      const paths = await publishedPaths();
      expect(paths).toHaveLength(100);
      expect(paths.at(-1)).toEqual({ path: ["last"] });
      expect(query).toHaveBeenNthCalledWith(
        2, expect.stringContaining("limit: 100"),
        { workspaceSlug: "blog", after: "more" }, { public: true, retry: "build" },
      );
      await expect(publishedPaths()).rejects.toThrow(/missing/i);
      await expect(publishedPaths()).resolves.toEqual([]);
      await expect(publishedPaths()).rejects.toThrow(/cursor/i);
    } finally {
      vi.doUnmock("@cmssy/core");
      vi.doUnmock("@/cmssy.config");
      vi.resetModules();
    }
  });

  it("adds the missing cmssy deps pinned to the CLI version, idempotently", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0", "@cmssy/react": "^1.0.0" },
    });
    expect(runInit({}, deps)).toBe(0);
    const pkg = readPkg(cwd);
    expect(pkg.dependencies?.["@cmssy/next"]).toBe(`^${CLI_VERSION}`);
    expect(pkg.dependencies?.["@cmssy/react"]).toBe("^1.0.0");
    expect(lines.join("\n")).toContain(`added @cmssy/next@^${CLI_VERSION}`);
    lines.length = 0;
    expect(runInit({}, deps)).toBe(0);
    expect(readPkg(cwd)).toEqual(pkg);
    expect(lines.join("\n")).not.toContain("added @cmssy/next");
  });

  it("suggests the lockfile's package manager for the install step", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0" },
    });
    writeFileSync(join(cwd, "pnpm-lock.yaml"), "");
    expect(runInit({}, deps)).toBe(0);
    expect(lines.join("\n")).toContain("pnpm install");
  });

  it.each([false, true])("requires --move-root to relocate custom Next files (force=%s)", (force) => {
    const { cwd, deps, lines } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "app"));
    const custom = "export default function Home() { return <h1>My site</h1> }";
    writeFileSync(join(cwd, "app/page.tsx"), custom);
    expect(runInit({ force }, deps)).toBe(1);
    expect(lines.join("\n")).toContain("--move-root");
    expect(readFileSync(join(cwd, "app/page.tsx"), "utf8")).toBe(custom);
    expect(existsSync(join(cwd, ".cmssy-backup"))).toBe(false);
    expect(existsSync(join(cwd, "cmssy.config.ts"))).toBe(false);
  });

  it.each([
    { extra: "", force: false },
    { extra: "<Pricing />", force: true },
  ])("requires consent even with starter text and logo (force=$force)", ({ extra, force }) => {
    const { cwd, deps, lines } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "app"));
    const page = `export default function Home() { return <main><img src="/next.svg" />To get started, edit the page.tsx file.${extra}</main> }`;
    const layout = [
      'export const metadata = { title: "Create Next App", description: "Generated by create next app" };',
      'export default function RootLayout({ children }) { return <html><body>{children}</body></html> }',
    ].join("\n");
    writeFileSync(join(cwd, "app/page.tsx"), page);
    writeFileSync(join(cwd, "app/layout.tsx"), layout);

    expect(runInit({ force }, deps)).toBe(1);
    expect(lines.join("\n")).toContain("--move-root");
    expect(readFileSync(join(cwd, "app/page.tsx"), "utf8")).toBe(page);
    expect(readFileSync(join(cwd, "app/layout.tsx"), "utf8")).toBe(layout);
    expect(existsSync(join(cwd, ".cmssy-backup"))).toBe(false);
    expect(existsSync(join(cwd, "cmssy.config.ts"))).toBe(false);

    expect(runInit({ moveRoot: true }, deps)).toBe(0);
    expect(runInit({}, deps)).toBe(0);
    expect(readFileSync(join(cwd, ".cmssy-backup/app/page.tsx"), "utf8")).toBe(page);
    expect(readFileSync(join(cwd, ".cmssy-backup/app/layout.tsx"), "utf8")).toBe(layout);
  });

  it.each([false, true])("protects every original if the last backup exists (force=%s)", (force) => {
    const { deps, cwd, lines } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "app"));
    mkdirSync(join(cwd, ".cmssy-backup/app"), { recursive: true });
    writeFileSync(join(cwd, "app/page.tsx"), "current page");
    writeFileSync(join(cwd, "app/layout.tsx"), "current layout");
    writeFileSync(join(cwd, ".cmssy-backup/app/layout.tsx"), "first layout");

    expect(runInit({ force }, deps)).toBe(1);
    expect(lines.join("\n")).toContain(".cmssy-backup/app/layout.tsx");
    expect(readFileSync(join(cwd, ".cmssy-backup/app/layout.tsx"), "utf8")).toBe("first layout");
    expect(readFileSync(join(cwd, "app/layout.tsx"), "utf8")).toBe("current layout");
    expect(readFileSync(join(cwd, "app/page.tsx"), "utf8")).toBe("current page");
    expect(existsSync(join(cwd, ".cmssy-backup/app/page.tsx"))).toBe(false);
    expect(existsSync(join(cwd, "cmssy.config.ts"))).toBe(false);
  });

  it.each([
    "app/[[...path]]/page.tsx",
    "app/[[...path]]/layout.tsx",
    "app/cmssy-edit/[[...path]]/page.tsx",
    "app/cmssy-edit/[[...path]]/layout.tsx",
  ])("leaves the root intact when init would skip %s", (file) => {
    const { deps, cwd, lines } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, file, ".."), { recursive: true });
    writeFileSync(join(cwd, file), "existing route");
    writeFileSync(join(cwd, "app/page.tsx"), "custom page");
    writeFileSync(join(cwd, "app/layout.tsx"), "custom layout");

    expect(runInit({}, deps)).toBe(1);
    expect(lines.join("\n")).toContain(file);
    expect(readFileSync(join(cwd, "app/page.tsx"), "utf8")).toBe("custom page");
    expect(readFileSync(join(cwd, "app/layout.tsx"), "utf8")).toBe("custom layout");
    expect(readFileSync(join(cwd, file), "utf8")).toBe("existing route");
    expect(existsSync(join(cwd, ".cmssy-backup"))).toBe(false);
  });

  it("rejects a directory at a route target before moving originals even with --force", () => {
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "app/[[...path]]/page.tsx"), { recursive: true });
    writeFileSync(join(cwd, "app/page.tsx"), "current page");

    expect(runInit({ force: true }, deps)).toBe(1);
    expect(readFileSync(join(cwd, "app/page.tsx"), "utf8")).toBe("current page");
    expect(existsSync(join(cwd, ".cmssy-backup"))).toBe(false);
  });

  it("keeps both roots when writing an unrelated scaffold file fails", () => {
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "app"));
    writeFileSync(join(cwd, "app/page.tsx"), "current page");
    writeFileSync(join(cwd, "app/layout.tsx"), "current layout");
    writeFileSync(join(cwd, "services"), "a file");

    expect(runInit({moveRoot:true}, deps)).toBe(1);
    expect(readFileSync(join(cwd, "app/page.tsx"), "utf8")).toBe("current page");
    expect(readFileSync(join(cwd, "app/layout.tsx"), "utf8")).toBe("current layout");
    expect(existsSync(join(cwd, ".cmssy-backup"))).toBe(false);
  });

  it("leaves roots intact if another backup appears during scaffolding", () => {
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "app"));
    writeFileSync(join(cwd, "app/page.tsx"), "current page");
    writeFileSync(join(cwd, "app/layout.tsx"), "current layout");
    const backup = join(cwd, ".cmssy-backup/app");
    deps.log = (line) => {
      if (!line.includes("wrote services/pages.ts")) return;
      mkdirSync(backup, { recursive: true });
      writeFileSync(join(backup, "layout.tsx"), "other backup");
    };

    expect(runInit({ force: true, moveRoot:true }, deps)).toBe(1);
    expect(readFileSync(join(cwd, "app/page.tsx"), "utf8")).toBe("current page");
    expect(readFileSync(join(cwd, "app/layout.tsx"), "utf8")).toBe("current layout");
    expect(readFileSync(join(backup, "layout.tsx"), "utf8")).toBe("other backup");
    expect(existsSync(join(backup, "page.tsx"))).toBe(false);
  });

  it("refuses a root directory without touching nested routes", () => {
    const {cwd,deps}=makeApp({dependencies:{next:"^16.0.0"}});
    mkdirSync(join(cwd,"app/page.tsx"),{recursive:true});
    const route=join(cwd,"app/page.tsx/page.tsx");
    writeFileSync(route,"nested");
    expect(runInit({moveRoot:true},deps)).toBe(1);
    expect(readFileSync(route,"utf8")).toBe("nested");
    expect(existsSync(join(cwd,"app/[[...path]]/page.tsx"))).toBe(false);
  });

  it("checks ESLint before writing catch-alls", () => {
    const {cwd,deps}=makeApp({dependencies:{next:"^16.0.0"}});
    mkdirSync(join(cwd,"app"));
    writeFileSync(join(cwd,"app/page.tsx"),"custom");
    mkdirSync(join(cwd,"eslint.config.mjs"));
    expect(runInit({moveRoot:true},deps)).toBe(1);
    expect(existsSync(join(cwd,"app/[[...path]]/page.tsx"))).toBe(false);
    rmdirSync(join(cwd,"eslint.config.mjs"));
    expect(runInit({moveRoot:true},deps)).toBe(0);
  });

  it.each(["directory", "symlink to a directory"])(
    "rejects a scaffold %s before writing files or relocating roots",
    (kind) => {
      const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
      mkdirSync(join(cwd, "app"));
      writeFileSync(join(cwd, "app/page.tsx"), "current");
      const target = join(cwd, "cmssy.config.ts");
      if (kind === "directory") mkdirSync(target);
      else symlinkSync("app", target);
      expect(runInit({ moveRoot:true }, deps)).toBe(1);
      expect(readFileSync(join(cwd, "app/page.tsx"), "utf8")).toBe("current");
      expect(existsSync(join(cwd, ".env.example"))).toBe(false);
      expect(existsSync(join(cwd, ".cmssy-backup"))).toBe(false);
    },
  );

  it("rejects dangling ESLint destinations before writing routes and supports retry", () => {
    const { cwd, deps } = makeApp({
      dependencies: { next: "^16.0.0" },
      devDependencies: { eslint: "^9" },
    });
    const target = join(cwd, "eslint.config.mjs");
    symlinkSync("missing/config.mjs", target);
    mkdirSync(join(cwd, "app"));
    writeFileSync(join(cwd, "app/page.tsx"), "current");
    expect(runInit({ moveRoot: true }, deps)).toBe(1);
    expect(existsSync(join(cwd, "app/[[...path]]/page.tsx"))).toBe(false);
    expect(readFileSync(join(cwd, "app/page.tsx"), "utf8")).toBe("current");
    unlinkSync(target);
    expect(runInit({ moveRoot: true }, deps)).toBe(0);
    expect(readFileSync(target, "utf8")).toContain("@cmssy/eslint-plugin");
  });

  it("checks writability only for the selected ESLint config that needs patching", async () => {
    const fs = await vi.importActual<typeof import("node:fs")>("node:fs");
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    const target = join(cwd, "eslint.config.js");
    const original = "export default [];\n";
    writeFileSync(target, original);
    mkdirSync(join(cwd, "eslint.config.mjs"));
    vi.mocked(accessSync).mockImplementation((path, mode) => {
      if (path === target && ((mode ?? 0) & constants.W_OK) !== 0)
        throw new Error("read-only");
      fs.accessSync(path, mode);
    });
    try {
      expect(runInit({}, deps)).toBe(1);
      expect(readFileSync(target, "utf8")).toBe(original);
      expect(existsSync(join(cwd, "app/[[...path]]/page.tsx"))).toBe(false);
      writeFileSync(target, 'import cmssy from "@cmssy/eslint-plugin";\n');
      expect(runInit({}, deps)).toBe(0);
    } finally {
      vi.mocked(accessSync).mockReset().mockImplementation(fs.accessSync);
    }
  });

  it.each(["create", "patch"])(
    "does not %s ESLint config when scaffolding fails",
    (action) => {
      const { deps, cwd } = makeApp({
        dependencies: { next: "^16.0.0" },
        devDependencies: { eslint: "^9" },
      });
      const target = join(cwd, "eslint.config.mjs");
      const original = "export default [];\n";
      if (action === "patch") writeFileSync(target, original);
      deps.log = (line) => {
        if (line.includes("wrote .env.example"))
          writeFileSync(join(cwd, "services"), "blocked");
      };
      expect(runInit({}, deps)).toBe(1);
      if (action === "patch")
        expect(readFileSync(target, "utf8")).toBe(original);
      else expect(existsSync(target)).toBe(false);
      expect(
        readPkg(cwd).devDependencies?.["@cmssy/eslint-plugin"],
      ).toBeUndefined();
    },
  );

  it("skips symlinked scaffold files without writing through them", () => {
    const {cwd,deps}=makeApp({dependencies:{astro:"^5.0.0"}});
    writeFileSync(join(cwd,"shared"),"shared");
    symlinkSync("shared",join(cwd,".env.example"));
    expect(runInit({moveRoot:true},deps)).toBe(0);
    expect(readFileSync(join(cwd,".env.example"),"utf8")).toBe("shared");
  });

  it("rejects late scaffold conflicts before writing routes and can retry", () => {
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "app/api"), {recursive:true});
    writeFileSync(join(cwd, "app/page.tsx"), "current");
    writeFileSync(join(cwd, "app/api/draft"), "obstruction");
    expect(runInit({moveRoot:true}, deps)).toBe(1);
    expect(existsSync(join(cwd, "app/[[...path]]/page.tsx"))).toBe(false);
    unlinkSync(join(cwd, "app/api/draft"));
    expect(runInit({moveRoot:true}, deps)).toBe(0);
    expect(readFileSync(join(cwd, ".cmssy-backup/app/page.tsx"),"utf8")).toBe("current");
  });

  it("does not overwrite a concurrent backup during rename", async () => {
    const fs = await vi.importActual<typeof import("node:fs")>("node:fs");
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    const page = join(cwd, "app/page.tsx");
    const backup = join(cwd, ".cmssy-backup/app/page.tsx");
    mkdirSync(join(cwd, "app"));
    writeFileSync(page, "my page");
    vi.mocked(renameSync).mockImplementationOnce((from, to) => {
      mkdirSync(join(cwd, ".cmssy-backup/app"), {recursive:true});
      writeFileSync(backup, "other page");
      fs.renameSync(from, to);
    });
    try {
      expect(runInit({moveRoot:true}, deps)).toBe(1);
      expect(readFileSync(backup, "utf8")).toBe("other page");
      expect(readFileSync(page, "utf8")).toBe("my page");
    } finally {
      vi.mocked(renameSync).mockReset().mockImplementation(fs.renameSync);
    }
  });

  it("keeps literal metadata followed by comments without semicolons", () => {
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "app"));
    writeFileSync(join(cwd, "app/layout.tsx"), "export const metadata = { title: 'Shop' }\n// intro\n/* root */ export default function Root() {}");
    expect(runInit({moveRoot:true}, deps)).toBe(0);
    expect(readFileSync(join(cwd, "app/[[...path]]/layout.tsx"),"utf8")).toContain("title: 'Shop'");
  });

  it("preserves an editor's atomic save during root relocation", async () => {
    const fs = await vi.importActual<typeof import("node:fs")>("node:fs");
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    const layout = join(cwd, "app/layout.tsx");
    const edit = join(cwd, "app/edited.tsx");
    mkdirSync(join(cwd, "app"));
    writeFileSync(layout, "old layout");
    writeFileSync(edit, "new layout");
    // Interleave the editor's save just before the original is removed.
    vi.mocked(renameSync).mockImplementationOnce((from, to) => {
      fs.renameSync(edit, layout);
      fs.renameSync(from, to);
    });
    try {
      expect(runInit({moveRoot:true}, deps)).toBe(0);
      expect(readFileSync(join(cwd, ".cmssy-backup/app/layout.tsx"), "utf8")).toBe("new layout");
      expect(existsSync(layout)).toBe(false);
    } finally {
      vi.mocked(renameSync).mockReset().mockImplementation(fs.renameSync);
    }
  });

  it.each([
    "{ title: site.name };",
    "{ default: { title: 'Shop' } }\n  .default;",
    "{ title: 'Shop' }\n  && site.metadata;",
  ])("keeps dynamic metadata in the backup and carries only CSS (%s)", (expression) => {
    const { deps, cwd, lines } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "app"));
    const source = [
      'import "./globals.css";',
      'import { site } from "./config";',
      `export const metadata = ${expression}`,
    ].join("\n");
    writeFileSync(join(cwd, "app/layout.tsx"), source);

    expect(runInit({moveRoot:true}, deps)).toBe(0);
    for (const dir of ["app", "app/cmssy-edit"]) {
      const layout = readFileSync(join(cwd, dir, "[[...path]]/layout.tsx"), "utf8");
      expect(layout).toContain("globals.css");
      expect(layout).not.toContain("export const metadata");
    }
    expect(lines.join("\n")).toContain("metadata was skipped");
    expect(readFileSync(join(cwd, ".cmssy-backup/app/layout.tsx"), "utf8")).toBe(source);
  });

  it("moves a conflicting app/page.tsx aside so the cmssy catch-all serves /", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0" },
    });
    mkdirSync(join(cwd, "app"));
    writeFileSync(join(cwd, "app/page.tsx"), "export default () => null;\n");
    expect(runInit({ moveRoot: true }, deps)).toBe(0);
    expect(existsSync(join(cwd, "app/page.tsx"))).toBe(false);
    expect(readFileSync(join(cwd, ".cmssy-backup/app/page.tsx"), "utf8")).toBe(
      "export default () => null;\n",
    );
    expect(lines.join("\n")).toContain(
      "moved app/page.tsx to .cmssy-backup/app/page.tsx",
    );
  });

  it("moves a root layout scaffolded without typescript and writes both cmssy root layouts", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0" },
    });
    mkdirSync(join(cwd, "app"));
    writeFileSync(join(cwd, "app/layout.js"), "export default () => null;\n");
    expect(runInit({ moveRoot: true }, deps)).toBe(0);
    expect(existsSync(join(cwd, "app/layout.js"))).toBe(false);
    expect(existsSync(join(cwd, ".cmssy-backup/app/layout.js"))).toBe(true);
    expect(existsSync(join(cwd, "app/[[...path]]/layout.tsx"))).toBe(true);
    expect(existsSync(join(cwd, "app/cmssy-edit/[[...path]]/layout.tsx"))).toBe(
      true,
    );
    const output = lines.join("\n");
    expect(output).toContain("moved app/layout.js to .cmssy-backup/app/layout.js");
    expect(output).toContain("nothing to carry into both");
    expect(output).not.toContain("outranks");
  });

  it("carries the global CSS import and metadata of a create-next-app layout into BOTH cmssy root layouts", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0" },
    });
    mkdirSync(join(cwd, "app"));
    writeFileSync(join(cwd, "app/globals.css"), "body { margin: 0 }\n");
    writeFileSync(
      join(cwd, "app/layout.tsx"),
      [
        'import type { Metadata } from "next";',
        'import { Geist } from "next/font/google";',
        'import "./globals.css";',
        "",
        'const geist = Geist({ subsets: ["latin"] });',
        "",
        "export const metadata: Metadata = {",
        '  title: "Create Next App",',
        "  openGraph: { images: [{ url: \"/og.png\" }] },",
        '  description: "Generated by create next app; edit me",',
        "};",
        "",
        "export default function RootLayout({ children }: { children: React.ReactNode }) {",
        '  return <html lang="en"><body className={geist.className}>{children}</body></html>;',
        "}",
        "",
      ].join("\n"),
    );
    writeFileSync(join(cwd, "app/page.tsx"), "export default () => null;\n");

    expect(runInit({ moveRoot: true }, deps)).toBe(0);

    const site = readFileSync(join(cwd, "app/[[...path]]/layout.tsx"), "utf8");
    const edit = readFileSync(
      join(cwd, "app/cmssy-edit/[[...path]]/layout.tsx"),
      "utf8",
    );
    expect(site).toContain('import "../globals.css";');
    expect(edit).toContain('import "../../globals.css";');
    for (const layout of [site, edit]) {
      expect(layout).toContain('import type { Metadata } from "next";');
      expect(layout).toContain("export const metadata: Metadata = {");
      expect(layout).toContain('title: "Create Next App"');
      expect(layout).toContain('openGraph: { images: [{ url: "/og.png" }] }');
      expect(layout).toContain(
        'description: "Generated by create next app; edit me",\n};',
      );
      expect(layout).not.toContain("Geist");
      expect(layout.indexOf("export const metadata")).toBeLessThan(
        layout.indexOf("export default async function"),
      );
      expect(layout).toContain("resolveCmssyLocale(cmssy, path)");
    }
    expect(existsSync(join(cwd, "app/globals.css"))).toBe(true);
    expect(existsSync(join(cwd, ".cmssy-backup/app/layout.tsx"))).toBe(true);
    expect(existsSync(join(cwd, ".cmssy-backup/app/page.tsx"))).toBe(true);
    const output = lines.join("\n");
    expect(output).toContain(
      "carried 1 global CSS import and the metadata export into both app/[[...path]]/layout.tsx and app/cmssy-edit/[[...path]]/layout.tsx",
    );
    expect(output).toContain("fonts, providers");
  });

  it("carries a src/ layout's CSS with paths relative to the src/ layouts", () => {
    const { deps, cwd } = makeApp({ dependencies: { next: "^16.0.0" } });
    mkdirSync(join(cwd, "src/app"), { recursive: true });
    writeFileSync(join(cwd, "src/app/globals.css"), "");
    writeFileSync(
      join(cwd, "src/app/layout.tsx"),
      'import "./globals.css";\nimport "@/styles/theme.css";\nexport default () => null;\n',
    );
    expect(runInit({ moveRoot: true }, deps)).toBe(0);
    expect(existsSync(join(cwd, ".cmssy-backup/src/app/layout.tsx"))).toBe(true);
    const site = readFileSync(
      join(cwd, "src/app/[[...path]]/layout.tsx"),
      "utf8",
    );
    const edit = readFileSync(
      join(cwd, "src/app/cmssy-edit/[[...path]]/layout.tsx"),
      "utf8",
    );
    expect(site).toContain('import "../globals.css";');
    expect(site).toContain('import "@/styles/theme.css";');
    expect(edit).toContain('import "../../globals.css";');
    expect(edit).toContain('import "@/styles/theme.css";');
    expect(site).not.toContain("Metadata");
  });

  it("says what a skipped cmssy root layout was for", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0" },
    });
    mkdirSync(join(cwd, "app/[[...path]]"), { recursive: true });
    writeFileSync(join(cwd, "app/[[...path]]/layout.tsx"), "mine\n");
    expect(runInit({}, deps)).toBe(0);
    expect(lines.join("\n")).toContain(
      "app/[[...path]]/layout.tsx already existed - set <html lang=",
    );
  });

  it("wires the cmssy lint rules into the app's own eslint config", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0" },
      devDependencies: { eslint: "^9.0.0" },
    });
    writeFileSync(
      join(cwd, "eslint.config.mjs"),
      'const eslintConfig = [];\n\nexport default eslintConfig;\n',
    );

    expect(runInit({}, deps)).toBe(0);

    const config = readFileSync(join(cwd, "eslint.config.mjs"), "utf8");
    expect(config).toContain('import cmssy from "@cmssy/eslint-plugin";');
    expect(config).toContain("...cmssy.configs.recommended");
    expect(readPkg(cwd).devDependencies?.["@cmssy/eslint-plugin"]).toBe(
      `^${CLI_VERSION}`,
    );
    const output = lines.join("\n");
    expect(output).toContain(
      "wired @cmssy/eslint-plugin into eslint.config.mjs",
    );
    expect(output).toContain("/cmssy-edit route never gets");
  });

  it("writes an eslint config when the app lints but has none, and counts it", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0" },
      devDependencies: { eslint: "^9.0.0" },
    });

    expect(runInit({}, deps)).toBe(0);

    expect(readFileSync(join(cwd, "eslint.config.mjs"), "utf8")).toContain(
      "cmssy.configs.standalone",
    );
    expect(lines.join("\n")).toContain(
      `${NEXT_FILES.length + 1} files written, 0 skipped.`,
    );
  });

  it("adds no plugin and writes no config to an app with no eslint", () => {
    const { deps, cwd, lines } = makeApp({ dependencies: { next: "^16.0.0" } });

    expect(runInit({}, deps)).toBe(0);

    expect(existsSync(join(cwd, "eslint.config.mjs"))).toBe(false);
    expect(readPkg(cwd).devDependencies?.["@cmssy/eslint-plugin"]).toBeUndefined();
    const output = lines.join("\n");
    expect(output).toContain("this app has no eslint");
    expect(output).toContain("export default [...cmssy.configs.standalone];");
    expect(output).toContain("install eslint and rerun");
  });

  it("never overwrites the app's eslint config, not even with --force", () => {
    const { deps, cwd } = makeApp({
      dependencies: { next: "^16.0.0" },
      devDependencies: { eslint: "^9.0.0" },
    });
    writeFileSync(join(cwd, "eslint.config.mjs"), "export default [mine];\n");

    expect(runInit({ force: true }, deps)).toBe(0);

    const config = readFileSync(join(cwd, "eslint.config.mjs"), "utf8");
    expect(config).toContain("mine");
    expect(config).toContain("cmssy.configs.recommended");
  });

  it("wires eslint once, however many times it runs", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0" },
      devDependencies: { eslint: "^9.0.0" },
    });
    expect(runInit({}, deps)).toBe(0);
    const first = readFileSync(join(cwd, "eslint.config.mjs"), "utf8");
    const pkg = readPkg(cwd);

    lines.length = 0;
    expect(runInit({}, deps)).toBe(0);

    expect(readFileSync(join(cwd, "eslint.config.mjs"), "utf8")).toBe(first);
    expect(readPkg(cwd)).toEqual(pkg);
    expect(lines.join("\n")).not.toContain("@cmssy/eslint-plugin");
  });

  it("adds the plugin the snippet needs when it cannot edit a legacy config", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.0.0" },
      devDependencies: { eslint: "^8.0.0" },
    });
    writeFileSync(join(cwd, ".eslintrc.json"), "{}\n");

    expect(runInit({}, deps)).toBe(0);

    expect(existsSync(join(cwd, "eslint.config.mjs"))).toBe(false);
    expect(readFileSync(join(cwd, ".eslintrc.json"), "utf8")).toBe("{}\n");
    expect(readPkg(cwd).devDependencies?.["@cmssy/eslint-plugin"]).toBe(
      `^${CLI_VERSION}`,
    );
    expect(lines.join("\n")).toContain("legacy eslintrc format");
  });

  it("wires the lint rules on every framework, not just next", () => {
    for (const dependencies of [
      { astro: "^5.0.0" },
      { "react-router": "^7.5.0" },
    ]) {
      const { deps, cwd } = makeApp({
        dependencies,
        devDependencies: { eslint: "^9.0.0" },
      });
      expect(runInit({}, deps)).toBe(0);
      expect(
        readPkg(cwd).devDependencies?.["@cmssy/eslint-plugin"],
        Object.keys(dependencies)[0],
      ).toBe(`^${CLI_VERSION}`);
      expect(existsSync(join(cwd, "eslint.config.mjs"))).toBe(true);
    }
  });

  it("writes the astro wiring and points at astro add", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { astro: "^5.0.0" },
    });
    expect(runInit({}, deps)).toBe(0);
    for (const file of [
      ".env.example",
      "src/cmssy.config.ts",
      "src/middleware.ts",
      "src/cmssy/blocks.ts",
      "src/cmssy/editor.tsx",
      "src/cmssy/layout-slot.tsx",
      "src/cmssy/hero.tsx",
      "src/components/Blocks.tsx",
      "src/pages/[...path].astro",
      "src/pages/cmssy-edit/[...path].astro",
      "src/pages/api/cmssy/block-data.ts",
    ]) {
      expect(existsSync(join(cwd, file)), file).toBe(true);
    }
    const pkg = readPkg(cwd);
    expect(pkg.dependencies?.["@cmssy/astro"]).toBe(`^${CLI_VERSION}`);
    expect(pkg.dependencies?.["@cmssy/core"]).toBe(`^${CLI_VERSION}`);
    expect(lines.join("\n")).toContain("npx astro add react node");
  });

  it("writes the request-time catch-all when next.config enables cacheComponents", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.4.0", react: "^19.0.0" },
    });
    writeFileSync(
      join(cwd, "next.config.ts"),
      "const nextConfig = {\n  cacheComponents: true,\n};\nexport default nextConfig;\n",
    );
    expect(runInit({}, deps)).toBe(0);
    for (const file of NEXT_FILES) {
      expect(existsSync(join(cwd, file)), file).toBe(true);
    }
    for (const file of [
      "app/[[...path]]/layout.tsx",
      "app/[[...path]]/page.tsx",
      "app/cmssy-edit/[[...path]]/layout.tsx",
      "app/cmssy-edit/[[...path]]/page.tsx",
    ]) {
      const source = readFileSync(join(cwd, file), "utf8");
      expect(source, file).not.toMatch(
        /export const (revalidate|dynamicParams|dynamic|fetchCache)\b/,
      );
      expect(source, file).toContain("await connection();");
      expect(source, file).not.toMatch(/export const (instant|unstable_instant)\b/);
      if (file.endsWith("/layout.tsx")) {
        expect(source, file).toContain("<Suspense");
      } else {
        expect(source, file).toContain("generateStaticParams");
        expect(source, file).toContain("return [{ path: [] }]");
      }
    }
    const output = lines.join("\n");
    expect(output).toContain("next.config enables cacheComponents");
    expect(output).toContain("the public catch-all for cacheComponents");
  });

  it("keeps the ISR catch-all when cacheComponents is off", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.4.0", react: "^19.0.0" },
    });
    writeFileSync(
      join(cwd, "next.config.mjs"),
      "export default { cacheComponents: false };\n",
    );
    expect(runInit({}, deps)).toBe(0);
    const page = readFileSync(join(cwd, "app/[[...path]]/page.tsx"), "utf8");
    expect(page).toContain("export const revalidate = 3600;");
    expect(page).not.toContain("connection");
    expect(lines.join("\n")).not.toContain("cacheComponents");
  });

  it("warns instead of claiming the request-time catch-all when it skipped an existing one", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.4.0", react: "^19.0.0" },
    });
    expect(runInit({}, deps)).toBe(0);
    writeFileSync(
      join(cwd, "next.config.ts"),
      "export default { cacheComponents: true };\n",
    );
    lines.length = 0;
    expect(runInit({}, deps)).toBe(0);
    const output = lines.join("\n");
    expect(output).not.toContain("wrote the request-time catch-all");
    expect(output).toContain("app/[[...path]]/page.tsx already existed");
    expect(
      readFileSync(join(cwd, "app/[[...path]]/page.tsx"), "utf8"),
    ).toContain("export const revalidate = 3600;");
  });

  it.each([
    ["a commented-out flag", "export default {\n  // cacheComponents: true,\n};\n", false, false],
    ["a quoted key", 'export default { "cacheComponents": true };\n', true, false],
    ["a computed value", "export default { cacheComponents: process.env.CC === '1' };\n", false, true],
  ])("reads cacheComponents from %s", (_, config, variant, unsure) => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { next: "^16.4.0", react: "^19.0.0" },
    });
    writeFileSync(join(cwd, "next.config.mjs"), config);
    expect(runInit({}, deps)).toBe(0);
    const page = readFileSync(join(cwd, "app/[[...path]]/page.tsx"), "utf8");
    expect(page.includes("await connection();")).toBe(variant);
    expect(lines.join("\n").includes("not as a literal true or false")).toBe(
      unsure,
    );
  });

  it("adds @types/node to an astro app, whose config reads process.env", () => {
    const { deps, cwd } = makeApp({ dependencies: { astro: "^7.0.0" } });
    expect(runInit({}, deps)).toBe(0);
    expect(readPkg(cwd).devDependencies?.["@types/node"]).toBe("^22.0.0");
  });

  it("leaves an app's own @types/node alone", () => {
    const { deps, cwd } = makeApp({
      dependencies: { astro: "^7.0.0" },
      devDependencies: { "@types/node": "^24.0.0" },
    });
    expect(runInit({}, deps)).toBe(0);
    expect(readPkg(cwd).devDependencies?.["@types/node"]).toBe("^24.0.0");
  });

  it("names react router without a major it may not be on", () => {
    const { deps, lines } = makeApp({
      dependencies: { "react-router": "^8.5.0" },
    });
    expect(runInit({}, deps)).toBe(0);
    const detected = lines.find((line) => line.includes("detected"));
    expect(detected).toContain("detected React Router / Remix");
    expect(detected).not.toMatch(/React Router \d/);
  });

  it("detects react-router from devDependencies and warns about an existing routes.ts", () => {
    const { deps, cwd, lines } = makeApp({
      dependencies: { "react-router": "^7.5.0" },
      devDependencies: { "@react-router/dev": "^7.5.0" },
    });
    mkdirSync(join(cwd, "app"));
    writeFileSync(join(cwd, "app/routes.ts"), "export default [];\n");
    expect(runInit({}, deps)).toBe(0);
    for (const file of [
      ".env.example",
      "cmssy.config.ts",
      "app/cmssy/blocks.ts",
      "app/cmssy/editor.tsx",
      "app/cmssy/layout-slot.tsx",
      "app/cmssy/hero.tsx",
      "app/routes/page.tsx",
      "app/routes/block-data.ts",
    ]) {
      expect(existsSync(join(cwd, file)), file).toBe(true);
    }
    const output = lines.join("\n");
    expect(output).toContain("detected React Router");
    expect(output).toContain("app/routes.ts exists, skipped");
    expect(output).toContain("app/routes.ts already existed");
    expect(output).toContain("routes/block-data.ts (at api/cmssy/block-data)");
    expect(readFileSync(join(cwd, "app/routes.ts"), "utf8")).toBe(
      "export default [];\n",
    );
    expect(readPkg(cwd).dependencies?.["@cmssy/remix"]).toBe(`^${CLI_VERSION}`);
  });
});

describe("init templates", () => {
  const assets = fileURLToPath(new URL("../../assets/init/", import.meta.url));
  const read = (path: string) => readFileSync(join(assets, path), "utf8");

  function declaredProps(slot: string): string[] {
    const body = /export interface LayoutSlotProps \{([\s\S]*?)\n\}/.exec(
      slot,
    )?.[1];
    return [...(body ?? "").matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]!);
  }

  function usedProps(page: string): string[] {
    return [...page.matchAll(/<LayoutSlot\b([\s\S]*?)\/>/g)].flatMap(
      ([, attributes]) =>
        [...attributes!.matchAll(/(?:^|\s)(\w+)=/g)].map((m) => m[1]!),
    );
  }

  it.each([
    {
      slot: "astro/src/cmssy/layout-slot.tsx",
      pages: [
        "astro/src/pages/[...path].astro",
        "astro/src/pages/cmssy-edit/[...path].astro",
      ],
    },
    {
      slot: "remix/app/cmssy/layout-slot.tsx",
      pages: ["remix/app/routes/page.tsx"],
    },
  ])("$slot gets only the props it declares", ({ slot, pages }) => {
    const declared = declaredProps(read(slot));
    expect(declared).toContain("region");
    for (const page of pages) {
      const used = usedProps(read(page));
      expect(used, page).toContain("region");
      expect(used.filter((prop) => !declared.includes(prop)), page).toEqual(
        [],
      );
    }
  });

  it("resolves editor layout data by region on the astro page", () => {
    const page = read("astro/src/pages/[...path].astro");
    const calls = [
      ...page.matchAll(/resolveEditorLayoutBlockData\(\{([^}]*)\}\)/g),
    ].map(([, args]) => args);
    expect(calls).toHaveLength(2);
    for (const args of calls) expect(args).toMatch(/\bregion: "/);
  });

  it("loads .env.local where cmssy link writes it, in astro dev only", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cmssy-astro-env-"));
    writeFileSync(join(dir, ".env.local"), "CMSSY_ORG_SLUG=from-env-local\n");
    const config = join(dir, "cmssy.config.ts");
    writeFileSync(config, read("astro/src/cmssy.config.ts"));
    vi.doMock("@cmssy/astro", () => ({
      defineCmssyConfig: (value: unknown) => value,
      defineCmssyLayout: (value: unknown) => value,
    }));
    const cwd = process.cwd();
    const previous = process.env.CMSSY_ORG_SLUG;
    delete process.env.CMSSY_ORG_SLUG;
    process.chdir(dir);
    try {
      vi.stubEnv("DEV", true);
      const dev = (await import(`${config}?dev`)) as {
        cmssy: { org?: string };
      };
      expect(dev.cmssy.org).toBe("from-env-local");

      delete process.env.CMSSY_ORG_SLUG;
      vi.stubEnv("DEV", false);
      const prod = (await import(`${config}?prod`)) as {
        cmssy: { org?: string };
      };
      expect(prod.cmssy.org).toBeUndefined();
    } finally {
      process.chdir(cwd);
      vi.unstubAllEnvs();
      vi.doUnmock("@cmssy/astro");
      if (previous === undefined) delete process.env.CMSSY_ORG_SLUG;
      else process.env.CMSSY_ORG_SLUG = previous;
    }
  });

  it("answers a missing react router page with a 404, not a soft 200", () => {
    const page = read("remix/app/routes/page.tsx");
    expect(page).toMatch(/import \{ data \} from "react-router"/);
    expect(page).toMatch(
      /!route\.page && !route\.isEdit && !route\.diagnostics/,
    );
    expect(page).toMatch(/notFound \? \{ status: 404 \} : undefined/);
  });

  it("loads the react router editor bridge only through a dynamic import", () => {
    const sources = [
      "remix/app/routes/page.tsx",
      "remix/app/cmssy/layout-slot.tsx",
    ].map(read);
    for (const source of sources) {
      expect(source).not.toMatch(/^import [^;]*["'](\.\.\/cmssy)?\.?\/editor["']/m);
      expect(source).not.toMatch(/@cmssy\/react\/client/);
      expect(source).not.toMatch(/import\(["']\.\/blocks["']\)/);
      expect(source).toMatch(/lazy\(\(\) =>\s*import\(["'](\.\.\/cmssy)?\.?\/editor["']\)/);
    }
  });

  it("types the astro editor's props instead of spreading never", () => {
    const editor = read("astro/src/cmssy/editor.tsx");
    expect(editor).not.toContain("as never");
    expect(editor).toContain('Omit<CmssyLazyEditorProps, "load">');
  });

  it("keeps node built-ins out of the astro config, which the middleware bundles", () => {
    expect(read("astro/src/cmssy.config.ts")).not.toMatch(/from "node:/);
  });

});
