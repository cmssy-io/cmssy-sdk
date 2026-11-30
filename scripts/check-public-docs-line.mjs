import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PREFIX = "Public docs:";
const NONE = /^Public docs: none - .*\S/;
const PAGE = /^\/docs(\/[A-Za-z0-9._~#/-]*)?$/;
const FORMAT =
  "expected 'Public docs: /docs/<page>; /docs/<page>' or 'Public docs: none - <reason>'";

export function checkPublicDocsLine(body) {
  const lines = [];
  let fenced = false;
  for (const line of String(body ?? "").replace(/\r/g, "").split("\n")) {
    if (/^[ \t]*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (!fenced && line.startsWith(PREFIX)) lines.push(line);
  }
  if (lines.length === 0) {
    return {
      ok: false,
      message:
        "FAIL: no 'Public docs:' line in the PR description (CLAUDE.md, Public docs)",
    };
  }
  if (lines.length > 1) {
    return {
      ok: false,
      message: `FAIL: ${lines.length} 'Public docs:' lines, exactly one allowed`,
    };
  }
  const [line] = lines;
  if (NONE.test(line)) return { ok: true, message: `PASS: ${line}` };
  const pages = line.startsWith(`${PREFIX} `)
    ? line.slice(PREFIX.length + 1).split(";").map((page) => page.trim())
    : [line];
  const bad = pages.filter((page) => !PAGE.test(page));
  if (bad.length > 0) {
    return {
      ok: false,
      message: [
        `FAIL: malformed: ${line}`,
        `  ${FORMAT}`,
        ...bad.map((page) => `  [${page}]`),
      ].join("\n"),
    };
  }
  return { ok: true, message: `PASS: ${line}` };
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(realpathSync(entry)).href) {
  const file = process.argv[2];
  const body = file ? readFileSync(file, "utf8") : process.env.PR_BODY;
  const result = checkPublicDocsLine(body);
  console.log(result.message);
  process.exitCode = result.ok ? 0 : 1;
}
