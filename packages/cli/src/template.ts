import { resolve } from "node:path";

import { CliError } from "./admin-client";
import { formatResult } from "./format";
import {
  compareFiles,
  detectTemplate,
  editedBlobs,
  fileHistories,
  type Commit,
  type Comparison,
  type Match,
} from "./template-compare";
import { EXAMPLES_URL, STOREFRONTS, withTemplateHistory } from "./template-history";

export interface TemplateOptions {
  dir?: string;
  since?: string;
  files?: boolean;
  check?: boolean;
}

export interface TemplateDeps {
  cwd: string;
  log: (line: string) => void;
  repository?: string;
}

function invalidSince(value: string) {
  return new CliError(
    `--since must name a unique first-parent commit on main (7 to 40 hex digits), got ${value}`,
    "use a commit hash printed by cmssy template",
  );
}

function findSince(main: Commit[], value?: string) {
  if (value === undefined) return;
  const matches = main.filter(({ hash }) =>
    hash.startsWith(value.toLowerCase()),
  );
  if (matches.length !== 1) throw invalidSince(value);
  return matches[0];
}

function short(commit: Commit) {
  return commit.hash.slice(0, 7);
}

function dated(commit: Commit) {
  return `${short(commit)} (${commit.date})`;
}

function count(n: number, noun: string) {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function edited(file: Comparison) {
  return file.state === "changed" || file.state === "unrecognised";
}

function changes({ history, start }: Match, files: Comparison[]) {
  const entries: string[] = [];
  let money = 0;
  for (const commit of history) {
    const affected = files.filter(({ missing }) => missing.includes(commit));
    if (!affected.length) continue;
    const edits = affected.filter(edited).map(({ path }) => path);
    const ready = affected.length - edits.length;
    if (!ready && !commit.money && commit.index <= start.index) continue;
    const lines = [
      `${commit.date}  ${short(commit)}  ${commit.title}`,
      `  ${EXAMPLES_URL}/commit/${commit.hash}`,
    ];
    if (commit.money) {
      lines.push(`  Money: ${commit.money}`);
      money++;
    }
    if (ready)
      lines.push(
        `  ${count(ready, "file")} you can take as ${ready === 1 ? "it is" : "they are"}`,
      );
    if (edits.length)
      lines.push(
        `  ${count(edits.length, "file")} you edited: ${edits.join(", ")}`,
      );
    entries.push(lines.join("\n"));
  }
  return { entries, money };
}

function editedSummary(files: Comparison[]) {
  const waiting = files.filter(({ missing }) => missing.length).length;
  return [
    `Files you edited: ${files.length}, with missing changes in ${waiting}`,
    ...files.map(({ path, missing, closest, deleted }) => {
      const match = closest
        ? `closest to ${dated(closest)}`
        : "unlike every template version";
      const last = missing.at(-1);
      const upTo = last ? ` up to ${dated(last)}` : "";
      return `  ${path} - ${count(missing.length, "missing change")}${upTo}, ${match}${deleted ? ", deleted in the template" : ""}`;
    }),
  ].join("\n");
}

function totals(files: Comparison[]) {
  const states = [
    "current",
    "older",
    "new",
    "changed",
    "unrecognised",
    "removed",
    "retired",
  ];
  const counts = states.flatMap((state) => {
    const total = files.filter((file) => file.state === state).length;
    return total ? [`${total} ${state}`] : [];
  });
  return "Files: " + counts.join(", ");
}

function fileLists(files: Comparison[]) {
  const ready: string[] = [];
  const edits: string[] = [];
  const removed: string[] = [];
  for (const file of files) {
    if (file.state === "removed") removed.push(`  ${file.path}`);
    if (!file.missing.length) continue;
    if (edited(file)) {
      edits.push(`  ${file.path}`);
      for (const commit of file.missing)
        edits.push(`    ${short(commit)}  ${commit.title}`);
    } else {
      ready.push(
        `  ${file.path}${file.deleted ? " - deleted in the template" : ""}`,
      );
    }
  }
  const lists: string[] = [];
  if (ready.length)
    lists.push(["Files you can take as they are", ...ready].join("\n"));
  if (edits.length)
    lists.push(
      ["Missing changes of the files you edited", ...edits].join("\n"),
    );
  if (removed.length)
    lists.push(["Files this project removed", ...removed].join("\n"));
  return lists;
}

function report(
  match: Match,
  files: Comparison[],
  since: Commit | undefined,
  options: TemplateOptions,
) {
  const { name, start, hits } = match;
  const header = [
    `Template: ${name}`,
    `Starting commit: ${dated(start)}, this project still has ${hits} of its ${start.tree.size} files unchanged`,
  ];
  if (since)
    header.push(`Changes up to ${dated(since)} are treated as dealt with`);
  const missing = files.some((file) => file.missing.length);
  const { entries, money } = changes(match, files);
  const suffix = money
    ? `, ${money} of them ${money === 1 ? "fixes" : "fix"} code that handles money`
    : "";
  if (entries.length)
    header.push(
      `Template changes this project does not have: ${entries.length}${suffix}`,
    );
  const parts = [header.join("\n"), ...entries];
  if (!missing)
    parts.push(
      `This project has every template change${since ? " after " + short(since) : ""}`,
    );
  const edits = files.filter(edited);
  if (edits.length) parts.push(editedSummary(edits));
  parts.push(totals(files));
  if (options.files) parts.push(...fileLists(files));
  return { text: parts.join("\n\n"), code: options.check && missing ? 1 : 0 };
}

export async function runTemplate(
  options: TemplateOptions,
  deps: TemplateDeps,
): Promise<number> {
  try {
    if (
      options.since !== undefined &&
      !/^[a-f0-9]{7,40}$/i.test(options.since)
    ) {
      throw invalidSince(options.since);
    }
    const result = await withTemplateHistory(
      resolve(deps.cwd, options.dir ?? "."),
      deps.repository ?? EXAMPLES_URL,
      async ({ shop, main, templates, readContents }) => {
        const since = findSince(main, options.since);
        const match = detectTemplate(shop, templates);
        if (!match) {
          throw new CliError(
            "cannot recognise this folder as a copy of a storefront template",
            `pass --dir with a copy of ${STOREFRONTS.join(", ")}`,
          );
        }
        const histories = fileHistories(shop, match.history);
        const blobs = await readContents(editedBlobs(histories));
        return report(
          match,
          compareFiles(histories, match, blobs, since),
          since,
          options,
        );
      },
    );
    deps.log(result.text);
    return result.code;
  } catch (error) {
    const failure =
      error instanceof CliError
        ? error
        : new CliError(
            error instanceof Error ? error.message : String(error),
            "check access to the temporary folder",
          );
    deps.log(
      formatResult(
        { status: "fail", message: failure.message, fix: failure.fix },
        false,
      ),
    );
    return 1;
  }
}
