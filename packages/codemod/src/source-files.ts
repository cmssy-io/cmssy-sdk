import { readdir } from "node:fs/promises";
import { join } from "node:path";

const SKIP = new Set(["node_modules", "dist", "build", "out", "coverage"]);
const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];

const V20_EXTENSIONS = [...EXTENSIONS, ".mts", ".cts", ".cjs"];

function skipDirectory(name: string): boolean {
  return name.startsWith(".") || SKIP.has(name);
}

export async function sourceFiles(
  dir: string,
  version: string,
): Promise<string[]> {
  const extensions = version === "v20" ? V20_EXTENSIONS : EXTENSIONS;
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return skipDirectory(entry.name) ? [] : sourceFiles(path, version);
      }
      return entry.isFile() &&
        extensions.some((ext) => entry.name.endsWith(ext))
        ? [path]
        : [];
    }),
  );
  return files.flat();
}
