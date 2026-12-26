import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const { version } = JSON.parse(
  readFileSync(resolve(repoRoot, "packages/core/package.json"), "utf8"),
) as { version: string };

const GONE_IN: Record<number, RegExp[]> = {
  21: [
    /\$workspaceId\b/,
    /\bresolveWorkspaceId\b/,
    /\bcachedWorkspaceId\b/,
    /\bbeginWorkspaceIdLookup\b/,
    /\bwarnWorkspaceIdDeclared\b/,
  ],
};

interface Source {
  file: string;
  text: string;
}

function majorOf(value: string): number {
  return Number(value.split(".")[0]);
}

function leftovers(value: string, sources: Source[]): string[] {
  const major = majorOf(value);
  return sources.flatMap(({ file, text }) => [
    ...(
      text.match(
        /\/\*\*(?:(?!\*\/)[\s\S])*@deprecated(?:(?!\*\/)[\s\S])*\*\//g,
      ) ?? []
    )
      .map((comment) => /Removed in v(\d+)\./.exec(comment)?.[1])
      .flatMap((named) => {
        if (named === undefined)
          return [`${file}: @deprecated names no "Removed in vN."`];
        return Number(named) <= major
          ? [`${file}: @deprecated, due out in v${named}`]
          : [];
      }),
    ...Object.entries(GONE_IN)
      .filter(([due]) => Number(due) <= major)
      .flatMap(([due, patterns]) =>
        patterns
          .filter((pattern) => pattern.test(text))
          .map((pattern) => `${file}: ${pattern.source}, due out in v${due}`),
      ),
  ]);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory())
      return name === "__tests__" ? [] : sourceFiles(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

const sources = readdirSync(resolve(repoRoot, "packages"))
  .filter((name) => name !== "codemod")
  .flatMap((name) => sourceFiles(resolve(repoRoot, "packages", name, "src")))
  .map((file) => ({
    file: relative(repoRoot, file),
    text: readFileSync(file, "utf8"),
  }));

describe("what a major promised to remove", () => {
  it("is gone from the version this repository publishes", () => {
    expect(
      leftovers(version, sources),
      `v${majorOf(version)} may not ship with these - see "Release a new major" in docs/releasing.md`,
    ).toEqual([]);
  });

  it.runIf(majorOf(version) < 21)(
    "holds v21 until the workspace id lookup is gone",
    () => {
      const held = leftovers("21.0.0-beta.1", sources).join("\n");
      for (const { source } of GONE_IN[21]!) expect(held).toContain(source);
      expect(held).toContain("@deprecated, due out in v21");
    },
  );

  it("refuses a deprecation that names no major", () => {
    const file = "a.ts";
    const at = (text: string, value = "20.9.0") =>
      leftovers(value, [{ file, text }]);
    expect(at("/** @deprecated Use b. */")).toHaveLength(1);
    expect(
      at("/**\n * Old.\n * @deprecated Use b. Removed in v21.\n */"),
    ).toEqual([]);
    expect(
      at("/** @deprecated Use b. Removed in v21. */", "21.0.0"),
    ).toHaveLength(1);
    expect(at("/** @deprecated Use b. Removed in v22. */", "21.0.0")).toEqual(
      [],
    );
    expect(at("/** Current. */\nconst a = 1;", "21.0.0")).toEqual([]);
  });
});
