import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const { version } = JSON.parse(
  readFileSync(resolve(repoRoot, "packages/core/package.json"), "utf8"),
) as { version: string };
const major = version.split(".")[0];

function markdownFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory())
      return name === "migrations" ? [] : markdownFiles(full);
    return full.endsWith(".md") ? [full] : [];
  });
}

const guides = [
  resolve(repoRoot, "README.md"),
  ...readdirSync(resolve(repoRoot, "packages"))
    .map((name) => resolve(repoRoot, "packages", name, "README.md"))
    .filter((file) => existsSync(file)),
  ...markdownFiles(resolve(repoRoot, "docs")),
];

const PIN = /@cmssy\/[a-z-]+@(\d+)\.\d+\.\d+/g;

const pins = guides.flatMap((file) =>
  [...readFileSync(file, "utf8").matchAll(PIN)]
    .filter(([, pinnedMajor]) => pinnedMajor === major)
    .map(([pin]) => `${relative(repoRoot, file)}: ${pin}`),
);

describe("version pins in the guides", () => {
  it("finds the commands that pin a version", () => {
    expect(pins.length).toBeGreaterThan(10);
  });

  it.skipIf(version.includes("-"))(
    "pins the stable version this repository publishes",
    () => {
      expect(pins.filter((pin) => !pin.endsWith(`@${version}`))).toEqual([]);
    },
  );
});
