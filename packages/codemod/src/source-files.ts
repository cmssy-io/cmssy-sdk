import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

const SKIP = new Set(["node_modules", "dist", "build", "out", "coverage"]);
const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];

const V20_EXTENSIONS = [...EXTENSIONS, ".mts", ".cts", ".cjs"];

function skipDirectory(name: string): boolean {
  return name.startsWith(".") || SKIP.has(name);
}

async function linksToFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP")
      return false;
    throw error;
  }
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
      if (!extensions.some((ext) => entry.name.endsWith(ext))) return [];
      if (entry.isFile()) return [path];
      return entry.isSymbolicLink() && (await linksToFile(path)) ? [path] : [];
    }),
  );
  return files.flat();
}
