import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ASSETS = fileURLToPath(new URL("../../assets/init", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function relative(file: string): string {
  return file.slice(ASSETS.length + 1);
}

function framework(file: string): string {
  return relative(file).split("/")[0] ?? "";
}

const sources = walk(ASSETS).filter((file) => /\.(tsx?|astro)$/.test(file));

function renderersOf(marker: string): string[] {
  return sources.filter((file) => readFileSync(file, "utf8").includes(marker));
}

function expectBothHalves(renderers: string[], component: string) {
  for (const file of renderers) {
    const elements =
      readFileSync(file, "utf8").match(
        new RegExp(`<${component}\\b[\\s\\S]*?/>`, "g"),
      ) ?? [];

    it(`${relative(file)} renders at least one block`, () => {
      expect(elements.length).toBeGreaterThan(0);
    });

    for (const [index, element] of elements.entries()) {
      it(`${relative(file)} block ${index} receives its loader result`, () => {
        expect(element).toMatch(/\bblockData=\{/);
      });

      it(`${relative(file)} block ${index} receives its resolved content`, () => {
        expect(element).toMatch(/\bblockContent=\{/);
      });
    }
  }
}

function expectResolvedFirst(renderers: string[], resolver: string) {
  const resolvers = new Set(renderersOf(resolver).map(framework));

  for (const name of new Set(renderers.map(framework))) {
    it(`${name} calls ${resolver}`, () => {
      expect(resolvers).toContain(name);
    });
  }
}

const pageBlockRenderers = renderersOf("<CmssyBlocks");
const layoutBlockRenderers = renderersOf("<CmssyLayoutRegion");

describe("scaffolded page blocks receive both halves of the resolution", () => {
  it("finds the render sites", () => {
    expect(pageBlockRenderers.map(relative).sort()).toEqual([
      "astro/src/components/Blocks.tsx",
      "remix/app/routes/page.tsx",
    ]);
  });

  expectBothHalves(pageBlockRenderers, "CmssyBlocks");
});

describe("every scaffold that renders page blocks resolves them first", () => {
  expectResolvedFirst(pageBlockRenderers, "resolveEditorBlockData");
});

describe("scaffolded layout blocks receive both halves of the resolution", () => {
  it("finds the render sites", () => {
    expect(layoutBlockRenderers.map(relative).sort()).toEqual([
      "astro/src/cmssy/layout-slot.tsx",
      "remix/app/cmssy/layout-slot.tsx",
    ]);
  });

  expectBothHalves(layoutBlockRenderers, "CmssyLayoutRegion");
});

describe("scaffolded layout slots receive the routed page (CMS-1708)", () => {
  const sites = [
    "astro/src/pages/[...path].astro",
    "astro/src/pages/cmssy-edit/[...path].astro",
    "remix/app/routes/page.tsx",
  ];
  for (const site of sites) {
    it(`${site} passes page={pageContext} to every layout slot`, () => {
      const source = readFileSync(join(ASSETS, site), "utf8");
      const slots = source.match(/<LayoutSlot\b[\s\S]*?\/>/g) ?? [];
      expect(slots.length).toBeGreaterThan(0);
      for (const slot of slots) expect(slot).toContain("page={pageContext}");
    });
  }
  for (const file of layoutBlockRenderers) {
    it(`${relative(file)} builds the block context from the page it was given`, () => {
      const source = readFileSync(file, "utf8");
      expect(source).toMatch(/<CmssyLayoutRegion[\s\S]*?page=\{page\}/);
      expect(source).toMatch(/<(CmssyLazyLayout|CmssyEditableLayout)\b[\s\S]*?page=\{page\}/);
    });
  }
});

describe("every scaffold that renders layout blocks resolves them first", () => {
  expectResolvedFirst(layoutBlockRenderers, "resolveEditorLayoutBlockData");
});

describe("every scaffold mounts the editor's block data route (CMS-2349)", () => {
  const routes = [
    ["next/app/api/cmssy/block-data/route.ts", "createCmssyBlockDataRoute", "@cmssy/next/server", "const POST"],
    ["astro/src/pages/api/cmssy/block-data.ts", "createCmssyBlockDataEndpoint", "@cmssy/astro", "const POST"],
    ["remix/app/routes/block-data.ts", "createCmssyBlockDataAction", "@cmssy/remix", "const action"],
  ] as const;
  for (const [file, helper, pkg, exported] of routes) {
    it(`${file} exports ${exported} = ${helper}(cmssy, blocks)`, () => {
      const source = readFileSync(join(ASSETS, file), "utf8");
      expect(source).toContain(`import { ${helper} } from "${pkg}";`);
      expect(source).toContain(`export ${exported} = ${helper}(cmssy, blocks);`);
    });
  }

  it("remix routes.ts mounts the action at /api/cmssy/block-data", () => {
    const source = readFileSync(join(ASSETS, "remix/app/routes.ts"), "utf8");
    expect(source).toContain(
      'route("api/cmssy/block-data", "routes/block-data.ts")',
    );
  });
});

describe("scaffolded editors start with their page blocks' loader data (CMS-2349)", () => {
  const editors = [
    ["astro/src/pages/cmssy-edit/[...path].astro", "CmssyEditor"],
    ["remix/app/routes/page.tsx", "CmssyEditor"],
  ] as const;
  for (const [file, component] of editors) {
    it(`${file} hands data and resolvedContent to the editor`, () => {
      const source = readFileSync(join(ASSETS, file), "utf8");
      const element = source.match(
        new RegExp(`<${component}\\b[\\s\\S]*?/>`),
      )?.[0];
      expect(element).toMatch(/\bdata=\{/);
      expect(element).toMatch(/\bresolvedContent=\{/);
      const call = source.match(/resolveEditorBlockData\(\{[\s\S]*?\}\)/)?.[0];
      expect(call).toMatch(/isPreview: (\w+\.)?isEdit\b/);
      expect(call).toMatch(
        /previewSecret: (\w+\.)?isEdit \? cmssy\.draftSecret : undefined/,
      );
      expect(call).not.toMatch(/isPreview: true/);
    });
  }
});
