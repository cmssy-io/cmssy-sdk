import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sourceFiles } from "../source-files";
import { describe, expect, it } from "vitest";

import { transform } from "../v20";

describe("v20 import migration", () => {
  it("skips dangling links, cycles and linked directories with source extensions", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cmssy-stale-"));
    try {
      const file = join(dir, "entry.mts");
      await writeFile(file, 'import { typedOperation } from "@cmssy/react"');
      const loop = join(dir, "loop.ts");
      await symlink(loop, loop, "file");
      await symlink(join(dir, "gone"), join(dir, "gone.cts"), "file");
      await symlink(dir, join(dir, "folder.ts"), "dir");
      expect(await sourceFiles(dir, "v20")).toEqual([file]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("includes a symlink to a shared source file in earlier migrations and v20", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cmssy-links-"));
    try {
      const app = join(dir, "app");
      const source = join(dir, "shared.tsx");
      const link = join(app, "slot.tsx");
      await mkdir(app);
      await writeFile(source, '<CmssyLayoutSlot position="header" />');
      await symlink(source, link, "file");
      expect(await sourceFiles(app, "v15")).toEqual([link]);
      expect(await sourceFiles(app, "v20")).toEqual([link]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("discovers module extensions in application sources, excluding generated output", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cmssy-v20-"));
    try {
      const expected = ["a.mts", "b.cts", "c.cjs", "d.mjs", "e.tsx"].map(
        (name) => join(dir, "services", name),
      );
      await mkdir(join(dir, "services"));
      await mkdir(join(dir, "dist"));
      for (const path of [...expected, join(dir, "dist", "c.mts")]) {
        await writeFile(path, 'import { typedOperation } from "@cmssy/react"');
      }
      expect((await sourceFiles(dir, "v20")).sort()).toEqual(expected);
      expect((await sourceFiles(dir, "v15")).sort()).toEqual(expected.slice(3));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("moves only delivery names and preserves aliases and individual type modifiers", () => {
    const source = [
      '"use client";',
      "import {",
      "  createCmssyClient as make, type BlockDefinition,",
      "  type typedOperation as Doc, defineBlock, graphqlRequest,",
      '} from "@cmssy/react";',
      "export const cms = make(config);",
    ].join("\n");
    const result = transform(source);
    expect(result.code).toBe(
      [
        '"use client";',
        'import { type BlockDefinition, defineBlock } from "@cmssy/react";',
        'import { createCmssyClient as make, type typedOperation as Doc, graphqlRequest } from "@cmssy/core";',
        "export const cms = make(config);",
      ].join("\n"),
    );
    expect(result.notes).toBeUndefined();
    expect(transform(result.code)).toEqual({
      code: result.code,
      changed: false,
    });
  });

  it("preserves type-only declarations, re-export aliases and quote style", () => {
    const source = [
      "import type { createCmssyClient as Make, BlockProps } from '@cmssy/react'",
      "export { graphqlRequest as run } from '@cmssy/react'; // facade",
      'import { typedOperation } from "@cmssy/react";',
    ].join("\r\n");
    expect(transform(source).code).toBe(
      [
        "import type { BlockProps } from '@cmssy/react'",
        "import type { createCmssyClient as Make } from '@cmssy/core'",
        "export { graphqlRequest as run } from '@cmssy/core'; // facade",
        'import { typedOperation } from "@cmssy/core";',
      ].join("\r\n"),
    );
  });

  it("reports namespace imports, export stars and dynamic or CommonJS uses without rewriting them", () => {
    const source = [
      "import * as SDK from '@cmssy/react';",
      "export * from '@cmssy/react';",
      "const cms = require('@cmssy/react');",
      "const runtime = await import('@cmssy/react');",
    ].join("\n");
    const result = transform(source);
    expect(result.changed).toBe(false);
    expect(result.code).toBe(source);
    expect(result.notes).toHaveLength(4);
    expect(result.notes?.[0]).toContain("namespace");
    expect(result.notes?.[0]).toContain("@cmssy/core");
  });

  it("leaves unrelated names, client entry, comments and literal examples untouched", () => {
    const source = [
      "import { defineBlock as typedOperation } from '@cmssy/react';",
      "import { graphqlRequest } from '@cmssy/react/client';",
      "// import { createCmssyClient } from '@cmssy/react';",
      "const example = `import { typedOperation } from '@cmssy/react';`;",
    ].join("\n");
    expect(transform(source)).toEqual({ code: source, changed: false });
  });

  it("retains mixed declarations with inline comments for review instead of dropping comments", () => {
    const source =
      "import { createCmssyClient, /* view */ defineBlock } from '@cmssy/react';";
    const result = transform(source);
    expect(result.code).toBe(source);
    expect(result.notes?.[0]).toContain("comment");
  });
});
