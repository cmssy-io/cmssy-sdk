import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, posix } from "node:path";

import { CliError } from "./admin-client";

export const BACKUP_DIR = ".cmssy-backup";

export interface CarriedLayout {
  cssImports: string[];
  metadata: string | null;
  needsMetadataType: boolean;
  skippedMetadata: boolean;
}

export interface NextRootPlan {
  routes: string[];
  moved: Array<{ from: string; to: string }>;
  layout: CarriedLayout | null;
}

function existingFile(root: string, base: string): string | undefined {
  return ["tsx", "ts", "jsx", "js"]
    .map((extension) => `${base}.${extension}`)
    .find((candidate) => existsSync(join(root, candidate)));
}

// Only carry literal objects. Bindings and imports from the old layout
// are unavailable in the generated root layouts.
function readMetadataBlock(source: string): string | null {
  const declaration = /^export const metadata\s*(?::\s*Metadata\s*)?=\s*\{/m.exec(source);
  if (!declaration) return null;
  const literal = /\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[\w$]+(?=\s*:)|(?:true|false|null)\b|-?\d+(?:\.\d+)?|[{}[\],:])/y;
  literal.lastIndex = declaration.index + declaration[0].length;
  let depth = 1;
  for (;;) {
    const token = literal.exec(source)?.[1];
    if (!token) return null;
    if (token === "{") depth++;
    if (token === "}") depth--;
    if (depth !== 0) continue;
    // A newline alone is not a boundary: the next line can access a
    // property or continue the expression. Accept only clear terminators.
    const end = /^(?:[ \t]*;|(?=\s*$|[ \t]*\r?\n\s*(?:export|import|const|let|var|function|class|type|interface)\b))/.exec(
      source.slice(literal.lastIndex),
    );
    return end ? source.slice(declaration.index, literal.lastIndex + end[0].length) : null;
  }
}

export function carryRootLayout(source: string): CarriedLayout {
  const cssImports = [
    ...source.matchAll(/^import\s+["']([^"']+\.css)["'];?\s*$/gm),
  ].map((match) => match[1] as string);
  const metadata = readMetadataBlock(source);
  return {
    cssImports,
    metadata,
    needsMetadataType: !!metadata && /^export const metadata\s*:/.test(metadata),
    skippedMetadata: !metadata && /^export const metadata\b/m.test(source),
  };
}

function rewriteImport(
  specifier: string,
  fromDir: string,
  toDir: string,
): string {
  if (!specifier.startsWith(".")) return specifier;
  const rewritten = posix.relative(toDir, posix.join(fromDir, specifier));
  return rewritten.startsWith(".") ? rewritten : `./${rewritten}`;
}

export function applyCarriedLayout(
  layoutSource: string,
  carried: CarriedLayout,
  originalDir: string,
  targetDir: string,
): string {
  const lines: string[] = [];
  if (carried.needsMetadataType) {
    lines.push('import type { Metadata } from "next";');
  }
  for (const specifier of carried.cssImports) {
    lines.push(`import "${rewriteImport(specifier, originalDir, targetDir)}";`);
  }
  if (lines.length === 0 && !carried.metadata) return layoutSource;

  const importBlock = layoutSource.match(/^(?:import[^\n]*\n)+/m);
  const cut = importBlock
    ? (importBlock.index ?? 0) + importBlock[0].length
    : 0;
  const carriedImports = lines.length > 0 ? `${lines.join("\n")}\n` : "";
  const metadata = carried.metadata ? `\n${carried.metadata}\n` : "";
  return `${layoutSource.slice(0, cut)}${carriedImports}${metadata}${layoutSource.slice(cut)}`;
}

export function planNextRootFiles(
  root: string,
  prefix: string,
  force = false,
): NextRootPlan {
  const moved: NextRootPlan["moved"] = [];
  const routes: string[] = [];
  let layout: CarriedLayout | null = null;
  for (const base of ["page", "layout"]) {
    const from = existingFile(root, `${prefix}app/${base}`);
    if (!from) continue;
    const to = posix.join(BACKUP_DIR, from);
    if (lstatSync(join(root, to), { throwIfNoEntry: false })) {
      throw new CliError(
        `${to} already exists`,
        "move the previous backup to a safe location before retrying",
      );
    }
    if (base === "layout") {
      layout = carryRootLayout(readFileSync(join(root, from), "utf8"));
    }
    moved.push({ from, to });
  }
  if (!moved.length) return { moved, layout, routes };

  for (const dir of ["app/[[...path]]", "app/cmssy-edit/[[...path]]"]) {
    for (const file of ["page.tsx", "layout.tsx"]) {
      const target = `${prefix}${dir}/${file}`;
      routes.push(target);
      const stat = lstatSync(join(root, target), { throwIfNoEntry: false });
      if (stat && (!force || !stat.isFile())) {
        throw new CliError(
          `cannot move Next.js root files while ${target} is in the way`,
          "reconcile the existing routes before retrying",
        );
      }
    }
  }

  return { moved, layout, routes };
}

export function relocateNextRootFiles(
  root: string,
  plan: NextRootPlan,
  written: string[],
): void {
  if (plan.routes.some((route) => !written.includes(route))) {
    throw new CliError(
      "a required Next.js route was skipped",
      "reconcile the existing routes before retrying",
    );
  }
  // Reserve every destination exclusively before moving the first original.
  // renameSync preserves even an editor's last-moment atomic replacement.
  const reservations = new Map<string, () => boolean>();
  try {
    for (const { to } of plan.moved) {
      const file = join(root, to);
      mkdirSync(dirname(file), { recursive: true });
      const fd = openSync(file, "wx");
      try {
        const { dev, ino } = fstatSync(fd);
        reservations.set(file, () => {
          const stat = lstatSync(file, { throwIfNoEntry: false });
          return stat?.dev === dev && stat.ino === ino && stat.size === 0;
        });
      } finally {
        closeSync(fd);
      }
    }
    for (const { from, to } of plan.moved) {
      const file = join(root, to);
      if (!reservations.get(file)?.()) {
        throw new CliError(`${to} changed during init`, "check the backup before retrying");
      }
      renameSync(join(root, from), file);
      reservations.delete(file);
    }
  } finally {
    for (const [file, isReserved] of reservations) {
      if (isReserved()) unlinkSync(file);
    }
  }
}

export function patchCmssyLayout(
  root: string,
  target: string,
  carried: CarriedLayout,
  originalLayoutDir: string,
): boolean {
  const path = join(root, target);
  const source = readFileSync(path, "utf8");
  const patched = applyCarriedLayout(
    source,
    carried,
    originalLayoutDir,
    posix.dirname(target),
  );
  if (patched === source) return false;
  writeFileSync(path, patched);
  return true;
}

export function describeRelocation(
  relocated: NextRootPlan,
  prefix: string,
): string[] {
  const lines = relocated.moved.map(
    ({ from, to }) =>
      `moved ${from} to ${to} - the cmssy catch-all now serves /`,
  );
  const { layout } = relocated;
  if (!layout) return lines;
  if (layout.skippedMetadata) {
    lines.push(
      "metadata was skipped because it could not be copied as a literal. Port it to both root layouts.",
    );
  }
  const css = layout.cssImports.length;
  const carried = [
    css > 0 ? `${css} global CSS import${css === 1 ? "" : "s"}` : null,
    layout.metadata ? "the metadata export" : null,
  ].filter((part): part is string => part !== null);
  const verb =
    carried.length > 0
      ? `carried ${carried.join(" and ")} into`
      : "nothing to carry into";
  lines.push(
    `${verb} both ${prefix}app/[[...path]]/layout.tsx and ${prefix}app/cmssy-edit/[[...path]]/layout.tsx - fonts, providers or anything else the old layout did are yours to port to BOTH`,
  );
  return lines;
}
