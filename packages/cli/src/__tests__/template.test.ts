import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { runTemplate, type TemplateOptions } from "../template";

const root = mkdtempSync(join(tmpdir(), "template-test-"));
const repository = join(root, "examples");
const template = join(repository, "next-storefront");
const downloads = join(root, "downloads");
const initial = join(root, "initial");
const date = "2026-12-11";
const env = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_AUTHOR_DATE: date + "T12:00:00Z",
  GIT_COMMITTER_DATE: date + "T12:00:00Z",
  TMPDIR: downloads,
  NO_COLOR: "1",
};

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function write(folder: string, path: string, value: string) {
  writeFileSync(join(folder, path), value);
}

function commit(title: string, cwd = repository) {
  git(cwd, "add", ".");
  git(cwd, "commit", "-m", title);
  return git(cwd, "rev-parse", "HEAD");
}

const short = (hash: string) => hash.slice(0, 7);
let base: string;
let feature: string;
let other: string;
let merge: string;
let latest: string;

beforeAll(() => {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("GIT_")) vi.stubEnv(key, undefined);
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  mkdirSync(downloads);
  mkdirSync(template, { recursive: true });
  git(repository, "init", "-b", "main");
  for (let i = 0; i < 10; i++) write(template, String(i), "shared");
  write(template, "cart", "a\nb\nc\n");
  write(template, "old name", "moved");
  write(template, "removed", "stable");
  write(template, "price", "one");
  cpSync(template, initial, { recursive: true });
  const astro = join(repository, "astro-storefront");
  mkdirSync(astro);
  for (let i = 0; i < 10; i++) write(astro, String(i), "shared");
  for (let i = 0; i < 4; i++) write(astro, "astro" + i, "astro");
  base = commit("Initial shop");
  git(repository, "switch", "-c", "feature");
  write(template, "cart", "a\nb\nd\n");
  write(template, "price", "two");
  feature = commit("Inside branch");
  git(repository, "switch", "main");
  write(repository, "README", "outside");
  other = commit("Unrelated");
  git(
    repository,
    "merge",
    "--no-ff",
    "feature",
    "-m",
    "Merge pull request #1 from org/feature",
    "-m",
    "Update cart\n\nDetails",
  );
  merge = git(repository, "rev-parse", "HEAD");
  rmSync(join(template, "old name"));
  write(template, "new name", "moved");
  write(template, "price", "three");
  latest = commit("Move file");
  git(repository, "update-index", "--chmod=+x", "next-storefront/cart");
  git(repository, "commit", "-m", "Mode only");
  git(repository, "commit", "--allow-empty", "-m", "Empty");
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  expect(readdirSync(downloads)).toEqual([]);
});

function shop(source = initial) {
  const cwd = mkdtempSync(join(root, "shop-"));
  cpSync(source, cwd, { recursive: true });
  git(cwd, "init", "-b", "main");
  git(cwd, "add", ".");
  return cwd;
}

async function run(
  cwd: string,
  options: TemplateOptions = {},
  source = repository,
) {
  const lines: string[] = [];
  const code = await runTemplate(options, {
    cwd,
    repository: source,
    log: (line) => lines.push(line),
  });
  return { code, text: lines.join("\n") };
}

function failure(
  result: Awaited<ReturnType<typeof run>>,
  message: RegExp,
  fix: RegExp,
) {
  expect(result.code).toBe(1);
  const [reason, remedy, ...extra] = result.text.split("\n");
  expect(reason).toMatch(message);
  expect(remedy).toMatch(fix);
  expect(extra).toEqual([]);
}

it("reports first-parent changes in order, preserves the index and cleans the clone", async () => {
  const cwd = shop();
  write(cwd, "cart", "a\nb\ncustom\nc\n");
  rmSync(join(cwd, "removed"));
  git(cwd, "add", ".");
  const before = git(cwd, "status", "--porcelain");
  const result = await run(cwd, { files: true });
  expect(result).toEqual({
    code: 0,
    text: `Template: next-storefront
Starting commit: ${short(base)} (${date}), this project still has 12 of its 14 files unchanged
Template changes this project does not have: 2

${date}  ${short(merge)}  Update cart
  https://github.com/cmssy-io/examples/commit/${merge}
  1 file you can take as it is
  1 file you edited: cart

${date}  ${short(latest)}  Move file
  https://github.com/cmssy-io/examples/commit/${latest}
  3 files you can take as they are

Files you edited: 1, with missing changes in 1
  cart - 1 missing change up to ${short(merge)} (${date}), closest to ${short(base)} (${date})

Files: 10 current, 1 older, 1 new, 1 changed, 1 removed, 1 retired

Files you can take as they are
  new name
  old name - deleted in the template
  price

Missing changes of the files you edited
  cart
    ${short(merge)}  Update cart

Files this project removed
  removed`,
  });
  expect(git(cwd, "status", "--porcelain")).toBe(before);
  const checked = await run(cwd, { check: true, files: true, since: latest });
  expect(checked).toEqual({
    code: 0,
    text: `Template: next-storefront
Starting commit: ${short(base)} (${date}), this project still has 12 of its 14 files unchanged
Changes up to ${short(latest)} (${date}) are treated as dealt with

This project has every template change after ${short(latest)}

Files you edited: 1, with missing changes in 0
  cart - 0 missing changes, closest to ${short(base)} (${date})

Files: 10 current, 1 older, 1 new, 1 changed, 1 removed, 1 retired

Files this project removed
  removed`,
  });
});

it("marks only missing money fixes from the changelog at the tip of main", async () => {
  const source = join(root, "marked");
  cpSync(repository, source, { recursive: true });
  const storefront = join(source, "next-storefront");
  write(storefront, "currency", "NOK");
  const currency = commit("Use workspace currency (#155)", source);
  write(storefront, "logo", "logo");
  const logo = commit("Add logo (#156)", source);
  write(
    source,
    "CHANGELOG.md",
    `# Changes
- **Money** [#1](https://github.com/cmssy-io/examples/pull/1)
  [#155](https://github.com/cmssy-io/examples/pull/155)
  Prices used EUR whatever the workspace
  currency was.
- [#156](https://github.com/cmssy-io/examples/pull/156) New logo.
`,
  );
  commit("Document fixes", source);

  const cwd = shop();
  const { text } = await run(cwd, {}, source);
  const note = "  Money: Prices used EUR whatever the workspace currency was.";
  expect(text).toContain(
    "Template changes this project does not have: 4, 2 of them fix code that handles money\n",
  );
  expect(text).toContain(`/commit/${merge}\n${note}\n`);
  expect(text).toContain(`/commit/${currency}\n${note}\n`);
  expect(text).toContain(`/commit/${logo}\n  1 file you can take as it is`);

  write(cwd, "currency", "NOK");
  git(cwd, "add", "currency");
  const updated = await run(cwd, {}, source);
  expect(updated.text).toContain(
    "Template changes this project does not have: 3, 1 of them fixes code that handles money\n",
  );
  expect(updated.text).not.toContain(currency);
  expect(updated.text).toContain(`/commit/${merge}\n${note}\n`);

  const edited = shop(storefront);
  write(edited, "cart", "a\nb\nc\ncustom");
  git(edited, "add", ".");
  expect((await run(edited, {}, source)).text).toContain(
    `Template changes this project does not have: 1, 1 of them fixes code that handles money

${date}  ${short(merge)}  Update cart
  https://github.com/cmssy-io/examples/commit/${merge}
${note}
  1 file you edited: cart`,
  );
});

it("checks changes counted only for an edited file behind the starting commit", async () => {
  const cwd = shop(template);
  write(cwd, "cart", "a\nb\nc\ncustom");
  git(cwd, "add", ".");
  const header = `Template: next-storefront
Starting commit: ${short(latest)} (${date}), this project still has 13 of its 14 files unchanged`;
  expect(await run(cwd, { check: true })).toEqual({
    code: 1,
    text: `${header}

Files you edited: 1, with missing changes in 1
  cart - 1 missing change up to ${short(merge)} (${date}), closest to ${short(base)} (${date})

Files: 13 current, 1 changed`,
  });
  const cleared = await run(cwd, { check: true, since: short(merge) });
  expect(cleared.code).toBe(0);
  expect(cleared.text).toContain("cart - 0 missing changes");
});

it("lists a later change that touches only edited files", async () => {
  const cwd = shop();
  write(cwd, "cart", "a\nb\nc\ncustom\n");
  write(cwd, "price", "one\ncustom");
  git(cwd, "add", ".");
  expect((await run(cwd)).text).toContain(`${date}  ${short(merge)}  Update cart
  https://github.com/cmssy-io/examples/commit/${merge}
  2 files you edited: cart, price

`);
});

it("leaves the starting commit out when only an edited file misses it", async () => {
  const cwd = shop();
  write(cwd, "cart", "a\nb\nc\ncustom\n");
  write(cwd, "price", "two");
  git(cwd, "add", ".");
  const { text } = await run(cwd);
  expect(text).toContain(`Starting commit: ${short(merge)}`);
  expect(text.match(/commit\/[a-f0-9]+/g)).toEqual([`commit/${latest}`]);
  expect(text).toContain(
    `cart - 1 missing change up to ${short(merge)} (${date}), closest to ${short(base)} (${date})`,
  );
});

it("accepts an unrelated main commit and filters inclusively by main order", async () => {
  const cwd = shop();
  const afterOther = await run(cwd, {
    since: short(other).toUpperCase(),
    check: true,
  });
  expect(afterOther.code).toBe(1);
  expect(afterOther.text).toContain(`Changes up to ${short(other)} (${date})`);
  expect(afterOther.text.match(/commit\/[a-f0-9]+/g)).toEqual([
    `commit/${merge}`,
    `commit/${latest}`,
  ]);
  const afterMerge = await run(cwd, { since: merge, check: true });
  expect(afterMerge.code).toBe(1);
  expect(afterMerge.text.match(/commit\/[a-f0-9]+/g)).toEqual([
    `commit/${latest}`,
  ]);
});

it("compares only the staged files in --dir or the current subfolder", async () => {
  const cwd = shop();
  const web = join(cwd, "web");
  cpSync(template, web, { recursive: true });
  git(cwd, "add", ".");
  write(web, "price", "one");
  const clean = await run(cwd, { dir: "web", check: true, files: true });
  expect(clean).toEqual({
    code: 0,
    text: `Template: next-storefront
Starting commit: ${short(latest)} (${date}), this project still has 14 of its 14 files unchanged

This project has every template change

Files: 14 current`,
  });
  git(web, "add", ".");
  write(web, "price", "three");
  const staged = await run(web, { check: true });
  expect(staged.code).toBe(1);
  expect(staged.text.match(/commit\/[a-f0-9]+/g)).toEqual([
    `commit/${merge}`,
    `commit/${latest}`,
  ]);
  expect(staged.text).toContain("Files: 13 current, 1 older");
});

it("rejects both a tie and a unique nine-file match", async () => {
  const cwd = shop();
  git(cwd, "rm", "-f", "cart", "price", "removed", "old name");
  const fix =
    /fix: .*--dir.*next-storefront.*astro-storefront.*remix-storefront/;
  failure(await run(cwd), /cannot recognise/, fix);
  git(cwd, "rm", "-f", "0", "1");
  write(cwd, "cart", "a\nb\nc\n");
  git(cwd, "add", "cart");
  failure(await run(cwd), /cannot recognise/, fix);
});

it("distinguishes missing folders, non-repositories and empty indexes", async () => {
  failure(
    await run(root, { dir: "missing" }),
    /cannot open folder/,
    /fix: .*--dir/,
  );
  failure(await run(root), /not in a git repository/, /fix: commit/);
  const empty = mkdtempSync(join(root, "empty-"));
  git(empty, "init");
  failure(await run(empty), /tracks no files/, /fix: commit/);
});

it("rejects invalid hashes before downloading and excludes branch commits", async () => {
  const cwd = shop();
  for (const since of ["HEAD", "123456", "f".repeat(41), "abcdefg"]) {
    failure(
      await run(cwd, { since }, join(root, "missing")),
      /--since/,
      /fix: .*hash printed/,
    );
  }
  for (const since of [feature, "0".repeat(40)]) {
    failure(await run(cwd, { since }), /--since/, /fix: .*hash printed/);
  }
});

it("reports clone errors and removes the failed download", async () => {
  failure(
    await run(shop(), {}, join(root, "missing")),
    /cannot download.*missing/,
    /fix: .*connection/,
  );
});

it("stops git and removes the download when interrupted", async () => {
  const listeners = process.listenerCount("SIGINT");
  const running = run(shop());
  await vi.waitFor(() => expect(readdirSync(downloads)).toHaveLength(1), {
    interval: 1,
  });
  process.emit("SIGINT");
  failure(await running, /interrupted/, /fix: run cmssy template again/);
  expect(process.listenerCount("SIGINT")).toBe(listeners);
});

it("reports missing git", async () => {
  const path = process.env.PATH;
  vi.stubEnv("PATH", downloads);
  try {
    failure(await run(root), /git.*ENOENT/, /fix: install git/);
  } finally {
    vi.stubEnv("PATH", path);
  }
});

it.each(["--help", "--chek"])("dispatches template %s", async (flag) => {
  const out = vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { argv, exitCode } = process;
  try {
    process.argv = ["node", "cmssy", "template", flag];
    process.exitCode = 0;
    vi.resetModules();
    await import("../index");
    if (flag === "--help") {
      expect(process.exitCode).toBe(0);
      expect(out).toHaveBeenCalledWith(
        expect.stringContaining(
          "cmssy template [--dir <path>] [--since <commit>] [--files] [--check]",
        ),
      );
    } else {
      expect(process.exitCode).toBe(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining("--chek"));
    }
  } finally {
    process.argv = argv;
    process.exitCode = exitCode;
  }
});

it("reports an unfinished merge before cloning", async () => {
  const cwd = shop();
  const hash = git(cwd, "rev-parse", ":cart");
  execFileSync("git", ["update-index", "--index-info"], {
    cwd,
    input: `0 ${"0".repeat(40)}\tcart\n100644 ${hash} 2\tcart\n`,
  });
  failure(
    await run(cwd, {}, join(root, "missing")),
    /conflicts/,
    /fix: finish the merge/,
  );
});

it("quotes git when the shop configuration is invalid", async () => {
  const cwd = shop();
  write(cwd, ".git/config", "[broken");
  failure(await run(cwd), /git failed.*bad config line/, /fix: .*git status/);
});

it("keeps the downloaded history apart from the shop when a git hook runs it", async () => {
  const cwd = shop();
  const gitFolder = join(cwd, ".git");
  const hook = {
    GIT_DIR: gitFolder,
    GIT_WORK_TREE: cwd,
    GIT_INDEX_FILE: join(gitFolder, "index"),
    GIT_COMMON_DIR: gitFolder,
    GIT_OBJECT_DIRECTORY: join(gitFolder, "objects"),
  };
  const before = readdirSync(gitFolder, { recursive: true });
  for (const [key, value] of Object.entries(hook)) vi.stubEnv(key, value);
  try {
    const result = await run(cwd, { check: true }, `file://${repository}`);
    expect(result.code).toBe(1);
    expect(result.text.match(/commit\/[a-f0-9]+/g)).toEqual([
      `commit/${merge}`,
      `commit/${latest}`,
    ]);
    expect(readdirSync(gitFolder, { recursive: true })).toEqual(before);
  } finally {
    for (const key of Object.keys(hook)) vi.stubEnv(key, undefined);
  }
});

it("names an unrecognised deleted file and lists its entire history", async () => {
  const cwd = shop(template);
  write(cwd, "old name", "custom");
  git(cwd, "add", ".");
  const result = await run(cwd, { check: true, files: true });
  expect(result.code).toBe(1);
  expect(result.text).toContain(
    `old name - 2 missing changes up to ${short(latest)} (${date}), unlike every template version, deleted in the template`,
  );
  expect(
    result.text.split("Missing changes of the files you edited\n")[1],
  ).toBe(
    `  old name\n    ${short(base)}  Initial shop\n    ${short(latest)}  Move file`,
  );
});

it("still names a staged edit closest to the newest version with no missing changes", async () => {
  const cwd = shop(template);
  write(cwd, "cart", "a\nb\nd\ncustom");
  git(cwd, "add", ".");
  expect(await run(cwd, { check: true, files: true })).toEqual({
    code: 0,
    text: `Template: next-storefront
Starting commit: ${short(latest)} (${date}), this project still has 13 of its 14 files unchanged

This project has every template change

Files you edited: 1, with missing changes in 0
  cart - 0 missing changes, closest to ${short(latest)} (${date})

Files: 13 current, 1 changed`,
  });
});
