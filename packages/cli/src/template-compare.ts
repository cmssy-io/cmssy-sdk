export type Tree = Map<string, string>;

export interface Commit {
  hash: string;
  date: string;
  title: string;
  money?: string;
  index: number;
}

export interface Version extends Commit {
  tree: Tree;
}

export interface Match {
  name: string;
  history: Version[];
  start: Version;
  hits: number;
}

export function detectTemplate(shop: Tree, templates: Map<string, Version[]>) {
  let best: Match | undefined;
  let tied = false;
  for (const [name, history] of templates) {
    for (const start of history) {
      let hits = 0;
      for (const [path, blob] of start.tree) {
        if (shop.get(path) === blob) hits++;
      }
      if (
        !best ||
        hits > best.hits ||
        (hits === best.hits && start.tree.size < best.start.tree.size)
      ) {
        best = { name, history, start, hits };
        tied = false;
      } else if (
        hits === best.hits &&
        start.tree.size === best.start.tree.size &&
        name !== best.name
      ) {
        tied = true;
      }
    }
  }
  return !tied && best && best.hits >= 10 ? best : undefined;
}

interface FileHistory {
  path: string;
  mine: string | undefined;
  versions: (string | undefined)[];
}

export function fileHistories(shop: Tree, history: Version[]): FileHistory[] {
  const paths = new Set(history.flatMap(({ tree }) => [...tree.keys()]));
  return [...paths].sort().map((path) => ({
    path,
    mine: shop.get(path),
    versions: history.map(({ tree }) => tree.get(path)),
  }));
}

export function editedBlobs(files: FileHistory[]) {
  const shop = new Set<string>();
  const template = new Set<string>();
  for (const { mine, versions } of files) {
    if (mine === undefined || versions.includes(mine)) continue;
    shop.add(mine);
    for (const blob of versions) {
      if (blob !== undefined) template.add(blob);
    }
  }
  return { shop, template };
}

function countLines(content: Buffer) {
  const lines = content.toString("latin1").replace(/\n$/, "").split("\n");
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return { counts, length: lines.length };
}

function closestVersion(
  mine: Buffer,
  versions: FileHistory["versions"],
  blobs: Map<string, Buffer>,
) {
  const shop = countLines(mine);
  let shortest = Infinity;
  let closest: string | undefined;
  for (const blob of new Set(versions)) {
    if (blob === undefined) continue;
    const template = countLines(blobs.get(blob)!);
    let shared = 0;
    for (const [line, count] of template.counts) {
      shared += Math.min(count, shop.counts.get(line) ?? 0);
    }
    const distance = shop.length + template.length - 2 * shared;
    if (distance < shortest) {
      shortest = distance;
      closest = 2 * shared >= template.length ? blob : undefined;
    }
  }
  return closest;
}

type State =
  | "current"
  | "older"
  | "new"
  | "changed"
  | "unrecognised"
  | "removed"
  | "retired";

export interface Comparison {
  path: string;
  state: State;
  deleted: boolean;
  closest?: Commit;
  missing: Commit[];
}

function classify(
  { mine, versions }: FileHistory,
  start: number,
  blobs: Map<string, Buffer>,
):
  | {
      state: State;
      through: number;
    }
  | undefined {
  const latest = versions.at(-1);
  const end = versions.length - 1;
  if (mine === undefined) {
    if (latest === undefined) return;
    const absent = versions.lastIndexOf(undefined);
    return absent >= start
      ? { state: "new", through: absent }
      : { state: "removed", through: end };
  }
  if (mine === latest) return { state: "current", through: end };
  const exact = versions.lastIndexOf(mine);
  if (exact >= 0)
    return {
      state: latest === undefined ? "retired" : "older",
      through: exact,
    };
  const closest = closestVersion(blobs.get(mine)!, versions, blobs);
  return closest === undefined
    ? { state: "unrecognised", through: -1 }
    : { state: "changed", through: versions.lastIndexOf(closest) };
}

export function compareFiles(
  files: FileHistory[],
  { history, start }: Match,
  blobs: Map<string, Buffer>,
  since?: Commit,
): Comparison[] {
  const result: Comparison[] = [];
  const base = history.indexOf(start);
  for (const file of files) {
    const position = classify(file, base, blobs);
    if (!position) continue;
    const { state, through } = position;
    const { path, versions } = file;
    const missing = history.filter(
      (commit, i) =>
        i > through &&
        commit.index > (since?.index ?? -1) &&
        versions[i] !== versions[i - 1],
    );
    result.push({
      path,
      state,
      missing,
      deleted: versions.at(-1) === undefined,
      closest: state === "changed" ? history[through] : undefined,
    });
  }
  return result;
}
