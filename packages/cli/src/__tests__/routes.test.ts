import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { runRoutes } from "../routes";

function app(adapter: "next" | "astro" | "remix") {
  const cwd = mkdtempSync(join(tmpdir(), "cmssy-routes-"));
  const lines: string[] = [];
  const deps = { cwd, log: (line: string) => lines.push(line) };
  function add(path: string, value: string) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), value);
  }
  const framework = adapter === "remix" ? "react-router" : adapter;
  add(
    "package.json",
    JSON.stringify({
      dependencies: {
        [framework]: "*",
        ["@cmssy/" + adapter]: "20.0.1",
        "@cmssy/core": "20.0.1",
        "@cmssy/react": "20.0.1",
      },
      devDependencies: adapter === "remix" ? { "@react-router/dev": "*" } : {},
    }),
  );
  const base = adapter === "remix" ? "app/" : "src/";
  if (adapter === "next")
    add("src/app/layout.tsx", "export default CustomLayout;");
  add(
    (adapter === "remix" ? "" : base) + "cmssy.config.ts",
    "export const cmssy = getConfig();",
  );
  add(base + "cmssy/blocks.ts", "export const blocks = myBlocks;");
  const read = (file: string) => readFileSync(join(cwd, file), "utf8");
  const present = (file: string) => existsSync(join(cwd, file));
  return { deps, lines, add, read, present };
}

describe("routes", () => {
  it("keeps a locale-prefixed catch-all instead of introducing a second root", () => {
    const { deps, add, read, present } = app("next");
    const page = "src/app/(public)/[locale]/[[...path]]/page.tsx";
    add(page, "export default LocalizedPage;");
    expect(runRoutes({}, deps)).toBe(0);
    expect(read(page)).toBe("export default LocalizedPage;");
    expect(present("src/app/[[...path]]/page.tsx")).toBe(false);
    expect(present("src/app/[...path]/page.tsx")).toBe(false);
    expect(present("src/app/cmssy-edit/[[...path]]/page.tsx")).toBe(true);
  });

  it.each(["next", "astro", "remix"] as const)(
    "uses a colocated config for %s routes",
    (adapter) => {
      const { deps, add, read } = app(adapter);
      const base = adapter === "remix" ? "app/" : "src/";
      unlinkSync(
        join(
          deps.cwd,
          adapter === "remix" ? "cmssy.config.ts" : base + "cmssy.config.ts",
        ),
      );
      add(base + "cmssy/config.ts", "export const cmssy = getConfig();");
      expect(runRoutes({}, deps)).toBe(0);
      expect(read(base + "cmssy/site.server.ts")).toContain('from "./config"');
      if (adapter === "next") {
        expect(read("src/proxy.ts")).toContain('from "./cmssy/config"');
        expect(read("src/app/api/draft/route.ts")).toContain(
          'from "../../../cmssy/config"',
        );
      }
      if (adapter === "astro")
        expect(read("src/middleware.ts")).toContain('from "./cmssy/config"');
      expect(runRoutes({}, deps)).toBe(0);
    },
  );

  it("plans without writing, retains an existing Next homepage and never duplicates generated routes", () => {
    const { deps, lines, add, read, present } = app("next");
    add("src/app/page.tsx", "export default Store;");
    const before = readdirSync(deps.cwd, { recursive: true });
    expect(runRoutes({ dryRun: true }, deps)).toBe(0);
    expect(lines.join("\n")).toContain(
      "would write src/app/[...path]/page.tsx",
    );
    expect(readdirSync(deps.cwd, { recursive: true })).toEqual(before);
    expect(runRoutes({}, deps)).toBe(0);
    expect(read("src/cmssy/site.server.ts")).toContain("createSite(");
    expect(read("src/cmssy/site.server.ts")).toContain("cache:");
    expect(read("src/app/[...path]/page.tsx")).toContain("site.Page");
    expect(read("src/app/cmssy-edit/[[...path]]/page.tsx")).toContain(
      "site.EditPage",
    );
    expect(read("src/app/api/cmssy/block-data/route.ts")).toContain(
      "site.blockData",
    );
    expect(read("src/app/api/draft/route.ts")).toContain(
      "createDraftRoute(cmssy)",
    );
    expect(read("src/app/api/revalidate/route.ts")).toContain(
      "CMSSY_WEBHOOK_SECRET",
    );
    expect(read("src/proxy.ts")).toContain("createCmssyProxy(cmssy)");
    expect(present("src/app/[[...path]]/page.tsx")).toBe(false);
    expect(present("src/app/[...path]/layout.tsx")).toBe(false);
    expect(read("src/app/page.tsx")).toBe("export default Store;");
    expect(read("src/app/layout.tsx")).toBe("export default CustomLayout;");
    expect(read("src/cmssy.config.ts")).toBe(
      "export const cmssy = getConfig();",
    );
    expect(read("src/cmssy/blocks.ts")).toBe("export const blocks = myBlocks;");
    add("src/app/api/draft/route.ts", "custom draft");
    lines.length = 0;
    expect(runRoutes({}, deps)).toBe(0);
    expect(lines.join("\n")).toContain("kept src/app/api/draft/route.ts");
    expect(lines.join("\n")).not.toContain("wrote ");
    expect(read("src/app/api/draft/route.ts")).toBe("custom draft");
  });

  it("rejects older SDK installations before writing routes that require createSite", () => {
    const { deps, add, lines, present } = app("next");
    add(
      "node_modules/@cmssy/next/package.json",
      JSON.stringify({ version: "19.46.3" }),
    );
    expect(runRoutes({}, deps)).toBe(1);
    expect(lines.join("\n")).toContain("v20");
    expect(present("src/cmssy/site.server.ts")).toBe(false);
  });

  it("uses a cache-compatible Suspense boundary under a custom root", () => {
    const { deps, add, read } = app("next");
    add("next.config.ts", "export default { cacheComponents: true };");
    expect(runRoutes({}, deps)).toBe(0);
    for (const dir of ["src/app", "src/app/cmssy-edit"]) {
      const page = read(dir + "/[[...path]]/page.tsx");
      expect(page).toContain("<Suspense");
      expect(page).not.toMatch(/export const (instant|unstable_instant)\b/);
    }
  });

  it("supplies root params and suspends the request-time layout when no shared layout exists", () => {
    const { deps, add, read } = app("next");
    unlinkSync(join(deps.cwd, "src/app/layout.tsx"));
    add("next.config.ts", "export default { cacheComponents: true };");
    expect(runRoutes({}, deps)).toBe(0);
    for (const dir of ["src/app", "src/app/cmssy-edit"]) {
      const page = read(dir + "/[[...path]]/page.tsx");
      expect(page).toContain("generateStaticParams");
      expect(read(dir + "/[[...path]]/layout.tsx")).toContain("<Suspense");
    }
  });

  it("restores deleted dependencies of generated routes without rewiring custom routes", () => {
    const { deps, read } = app("next");
    expect(runRoutes({}, deps)).toBe(0);
    unlinkSync(join(deps.cwd, "src/cmssy/editor.tsx"));
    expect(runRoutes({}, deps)).toBe(0);
    expect(read("src/cmssy/editor.tsx")).toContain("CmssyLazyEditor");
  });

  it("recognizes route groups, custom slugs, JS handlers and existing middleware", () => {
    const { deps, add, read, present } = app("next");
    add("src/app/(store)/[[...slug]]/page.jsx", "custom page");
    add("src/app/api/cmssy/block-data/route.js", "custom endpoint");
    add("src/middleware.ts", "custom proxy");
    add("src/cmssy/site.server.ts", "export const site = mySite;");
    expect(runRoutes({}, deps)).toBe(0);
    expect(present("src/app/[[...path]]/page.tsx")).toBe(false);
    expect(present("src/app/api/cmssy/block-data/route.ts")).toBe(false);
    expect(present("src/proxy.ts")).toBe(false);
    expect(read("src/app/(store)/[[...slug]]/page.jsx")).toBe("custom page");
    expect(read("src/cmssy/site.server.ts")).toBe(
      "export const site = mySite;",
    );
    expect(read("src/app/cmssy-edit/[[...path]]/page.tsx")).toContain(
      "site.EditPage",
    );
  });

  it("preflights late collisions and refuses to write through symlinked directories", () => {
    const { deps, present } = app("next");
    const elsewhere = mkdtempSync(join(tmpdir(), "cmssy-other-"));
    symlinkSync(elsewhere, join(deps.cwd, "src/app/api"));
    expect(runRoutes({}, deps)).toBe(1);
    expect(readdirSync(elsewhere)).toEqual([]);
    expect(present("src/cmssy/site.server.ts")).toBe(false);
    expect(present("src/proxy.ts")).toBe(false);
  });

  it("leaves static Next exports untouched", () => {
    const { deps, lines, add, present } = app("next");
    add("next.config.ts", 'export default { output: "export" };');
    expect(runRoutes({}, deps)).toBe(1);
    expect(lines.join("\n")).toContain("static export");
    expect(present("src/cmssy/site.server.ts")).toBe(false);
  });

  it("wires Astro request handlers and an editable island without changing static pages", () => {
    const { deps, add, read, present } = app("astro");
    add("src/pages/index.astro", "<h1>Home</h1>");
    expect(runRoutes({}, deps)).toBe(0);
    expect(read("src/pages/index.astro")).toBe("<h1>Home</h1>");
    expect(read("src/cmssy/site.server.ts")).toContain("@cmssy/astro");
    expect(read("src/pages/[...path].astro")).toContain("site.resolve(Astro)");
    expect(read("src/pages/cmssy-edit/[...path].astro")).toContain(
      "client:load",
    );
    expect(read("src/pages/cmssy-edit/[...path].astro")).toContain(
      "prerender = false",
    );
    expect(read("src/pages/api/cmssy/block-data.ts")).toContain(
      "site.blockData",
    );
    expect(read("src/middleware.ts")).toContain("cmssyMiddleware(cmssy)");
    expect(present("src/pages/api/revalidate.ts")).toBe(false);
  });

  it("keeps a custom React Router table and reports how to mount the generated modules", () => {
    const { deps, lines, add, read } = app("remix");
    add("app/routes.ts", "export default customRoutes");
    expect(runRoutes({}, deps)).toBe(0);
    expect(read("app/routes.ts")).toBe("export default customRoutes");
    expect(lines.join("\n")).toContain(
      'route("api/cmssy/block-data", "routes/block-data.ts")',
    );
    expect(read("app/cmssy/site.server.ts")).toContain("@cmssy/remix");
    expect(read("app/routes/block-data.ts")).toContain("site.blockData");
    const page = read("app/routes/page.tsx");
    expect(page).toContain("site.loader");
    expect(page).toContain("site.headers");
    expect(page).toContain("createSitePage({ blocks })");
  });
});
