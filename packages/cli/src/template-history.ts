import { spawn } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CliError } from "./admin-client";
import type { Commit, Tree, Version } from "./template-compare";

export const EXAMPLES_URL = "https://github.com/cmssy-io/examples";
export const STOREFRONTS = [
  "next-storefront",
  "astro-storefront",
  "remix-storefront",
];

const COMMIT_FIRST = "commit the shop to git first";

type GitContext = "shop" | "clone" | "history";

function gitEnvironment(context: GitContext) {
  const env = { ...process.env };
  if (context === "clone") {
    delete env.GIT_COMMON_DIR;
    delete env.GIT_OBJECT_DIRECTORY;
    env.GIT_HTTP_LOW_SPEED_LIMIT = "1";
    env.GIT_HTTP_LOW_SPEED_TIME = "30";
  }
  if (context === "history") {
    for (const key of Object.keys(env)) {
      if (key.startsWith("GIT_")) delete env[key];
    }
    env.GIT_CONFIG_NOSYSTEM = "1";
    env.GIT_CONFIG_GLOBAL = "/dev/null";
  }
  delete env.GIT_ASKPASS;
  delete env.SSH_ASKPASS;
  return { ...env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" };
}

function gitError(context: GitContext, stderr: string) {
  const lines = stderr.trim().split("\n");
  const cause = lines.find((line) => line.startsWith("fatal:")) ?? lines.at(-1);
  if (context === "clone") {
    return new CliError(
      `cannot download template history - ${cause}`,
      `check your connection to ${EXAMPLES_URL}`,
    );
  }
  if (context === "shop" && stderr.includes("not a git repository")) {
    return new CliError("this folder is not in a git repository", COMMIT_FIRST);
  }
  return new CliError(
    `git failed - ${cause}`,
    "check repository access and run git status",
  );
}

async function git(
  cwd: string,
  args: string[],
  signal: AbortSignal,
  context: GitContext,
  input = "",
): Promise<Buffer> {
  signal.throwIfAborted();
  const child = spawn("git", args, {
    cwd,
    env: gitEnvironment(context),
    detached: process.platform !== "win32",
  });
  const output: Buffer[] = [];
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => output.push(chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr += chunk;
  });
  child.stdin.on("error", () => {});
  child.stdin.end(input);

  function stop() {
    if (process.platform === "win32") child.kill();
    else if (
      child.pid &&
      child.exitCode === null &&
      child.signalCode === null
    ) {
      process.kill(-child.pid, "SIGTERM");
    }
  }
  signal.addEventListener("abort", stop);
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once("close", resolve);
      child.once("error", (error) =>
        reject(
          new CliError(
            error.message,
            "install git and make sure it is on PATH",
          ),
        ),
      );
    });
    signal.throwIfAborted();
    if (code !== 0) throw gitError(context, stderr);
    return Buffer.concat(output);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

async function readIndex(cwd: string, signal: AbortSignal): Promise<Tree> {
  const folder = await stat(cwd).catch(() => undefined);
  if (!folder?.isDirectory()) {
    throw new CliError(
      `cannot open folder ${cwd}`,
      "pass --dir with an existing shop folder",
    );
  }
  const output = await git(cwd, ["ls-files", "--stage", "-z"], signal, "shop");
  if (!output.length)
    throw new CliError("git tracks no files in this folder", COMMIT_FIRST);
  const tree: Tree = new Map();
  for (const entry of output.toString().slice(0, -1).split("\0")) {
    const tab = entry.indexOf("\t");
    const [, hash, stage] = entry.slice(0, tab).split(" ");
    if (stage !== "0")
      throw new CliError(
        "the git index has conflicts",
        "finish the merge first",
      );
    tree.set(entry.slice(tab + 1), hash!);
  }
  return tree;
}

function moneyFixes(changelog: string) {
  const fixes = new Map<string, string>();
  const lines = changelog.split(/\r?\n/);
  const marker = "- **Money** ";
  const link =
    /^\[#(\d+)\]\(https:\/\/github\.com\/cmssy-io\/examples\/pull\/\1\)(?: |$)/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.startsWith(marker)) continue;
    const pulls: string[] = [];
    let text = line.slice(marker.length);
    for (let match = link.exec(text); match; match = link.exec(text)) {
      pulls.push(match[1]!);
      text = text.slice(match[0].length);
    }
    while (lines[i + 1]?.startsWith("  ") && lines[i + 1]!.trim())
      text += " " + lines[++i]!.trim();
    for (const pull of pulls) fixes.set(pull, text.trim());
  }
  return fixes;
}

function readHistory(log: string, fixes: Map<string, string>) {
  const main: Commit[] = [];
  const templates = new Map<string, Version[]>(
    STOREFRONTS.map((name) => [name, []]),
  );
  const fields = log.slice(0, -1).split("\0");
  let i = 0;
  while (i < fields.length) {
    const hash = fields[i++]!;
    const date = fields[i++]!;
    const subject = fields[i++]!;
    const body = fields[i++]!.trim();
    const title =
      /^Merge pull request #\d+/.test(subject) && body
        ? body.split("\n")[0]!
        : subject;
    const pull =
      /^Merge pull request #(\d+) from /.exec(subject)?.[1] ??
      /\(#(\d+)\)$/.exec(subject)?.[1];
    const money = pull && fixes.get(pull);
    const commit = { hash, date, title, money, index: main.length };
    main.push(commit);
    while (fields[i]?.trimStart().startsWith(":")) {
      const [, , before, after, status] = fields[i++]!.trimStart().split(" ");
      const path = fields[i++]!;
      const slash = path.indexOf("/");
      if (slash < 0 || before === after) continue;
      const history = templates.get(path.slice(0, slash));
      if (!history) continue;
      let version = history.at(-1);
      if (version?.index !== commit.index) {
        version = { ...commit, tree: new Map(version?.tree) };
        history.push(version);
      }
      const relative = path.slice(slash + 1);
      if (status === "D") version.tree.delete(relative);
      else version.tree.set(relative, after!);
    }
  }
  return { main, templates };
}

async function readBlobs(
  cwd: string,
  hashes: Set<string>,
  signal: AbortSignal,
  context: GitContext,
) {
  const blobs = new Map<string, Buffer>();
  if (!hashes.size) return blobs;
  const data = await git(
    cwd,
    ["cat-file", "--batch"],
    signal,
    context,
    [...hashes].join("\n") + "\n",
  );
  let offset = 0;
  for (const hash of hashes) {
    const end = data.indexOf(10, offset);
    const [, type, size] = data.toString("ascii", offset, end).split(" ");
    if (type !== "blob") {
      throw new CliError(
        `cannot read git blob ${hash}`,
        "check that the repository has all file contents",
      );
    }
    const next = end + 1 + Number(size);
    blobs.set(hash, data.subarray(end + 1, next));
    offset = next + 1;
  }
  return blobs;
}

async function download(
  folder: string,
  repository: string,
  signal: AbortSignal,
) {
  const clone = join(folder, "examples");
  await git(
    folder,
    [
      "-c",
      "credential.helper=",
      "-c",
      "core.askPass=",
      "clone",
      "--bare",
      "--single-branch",
      "--branch",
      "main",
      "--",
      repository,
      clone,
    ],
    signal,
    "clone",
  );
  const log = await git(
    clone,
    [
      "log",
      "--first-parent",
      "--diff-merges=first-parent",
      "--reverse",
      "--root",
      "--raw",
      "--no-abbrev",
      "--no-renames",
      "-z",
      "--format=%H%x00%cs%x00%s%x00%b",
      "main",
    ],
    signal,
    "history",
  );
  const file = await git(
    clone,
    ["ls-tree", "--name-only", "main", "--", "CHANGELOG.md"],
    signal,
    "history",
  );
  const changelog = file.length
    ? await git(
        clone,
        ["cat-file", "blob", "main:CHANGELOG.md"],
        signal,
        "history",
      )
    : "";
  const fixes = moneyFixes(changelog.toString());
  return { clone, ...readHistory(log.toString(), fixes) };
}

interface History {
  shop: Tree;
  main: Commit[];
  templates: Map<string, Version[]>;
  readContents: (hashes: {
    shop: Set<string>;
    template: Set<string>;
  }) => Promise<Map<string, Buffer>>;
}

export async function withTemplateHistory<T>(
  cwd: string,
  repository: string,
  compare: (history: History) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () =>
    controller.abort(
      new CliError(
        "template comparison interrupted",
        "run cmssy template again",
      ),
    );
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  let folder: string | undefined;
  try {
    const shop = await readIndex(cwd, signal);
    folder = await mkdtemp(join(tmpdir(), "cmssy-template-"));
    const { clone, templates, main } = await download(
      folder,
      repository,
      signal,
    );
    return await compare({
      shop,
      templates,
      main,
      async readContents(hashes) {
        const mine = await readBlobs(cwd, hashes.shop, signal, "shop");
        const theirs = await readBlobs(
          clone,
          hashes.template,
          signal,
          "history",
        );
        return new Map([...mine, ...theirs]);
      },
    });
  } finally {
    try {
      if (folder) await rm(folder, { recursive: true, force: true });
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
    }
  }
}
