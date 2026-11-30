import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { checkPublicDocsLine } from "./check-public-docs-line.mjs";

const pass = (body) => {
  const result = checkPublicDocsLine(body);
  assert.equal(result.ok, true, result.message);
  return result.message;
};
const fail = (body) => {
  const result = checkPublicDocsLine(body);
  assert.equal(result.ok, false, result.message);
  return result.message;
};

test("pages separated by semicolons pass", () => {
  assert.equal(
    pass("Summary\nDocs: none - tests: x\nPublic docs: /docs/api/cli; /docs/start/env"),
    "PASS: Public docs: /docs/api/cli; /docs/start/env",
  );
});

test("the docs root and an anchor pass", () => {
  pass("Public docs: /docs; /docs/api/cli#init");
});

test("none with a reason passes", () => {
  assert.equal(
    pass("Public docs: none - internal refactor"),
    "PASS: Public docs: none - internal refactor",
  );
});

test("a CRLF body passes", () => {
  pass("Docs: none - tests: x\r\nPublic docs: /docs/api/mcp\r\n");
});

test("a missing line fails", () => {
  assert.match(fail("Docs: none - tests: x"), /no 'Public docs:' line/);
  assert.match(fail(undefined), /no 'Public docs:' line/);
});

test("a line inside a code fence does not count", () => {
  assert.match(fail("```\nPublic docs: /docs/api/cli\n```"), /no 'Public docs:' line/);
  assert.match(fail("~~~md\nPublic docs: /docs/api/cli\n~~~"), /no 'Public docs:' line/);
});

test("a line after a closed fence counts", () => {
  pass("```\ncode\n```\nPublic docs: /docs/api/cli");
});

test("an indented line does not count", () => {
  assert.match(fail("  Public docs: /docs/api/cli"), /no 'Public docs:' line/);
});

test("two lines fail", () => {
  assert.match(
    fail("Public docs: /docs/api/cli\nPublic docs: none - nothing"),
    /2 'Public docs:' lines/,
  );
});

test("none without a reason fails", () => {
  assert.match(fail("Public docs: none"), /malformed/);
  assert.match(fail("Public docs: none -   "), /malformed/);
});

test("an empty value fails", () => {
  assert.match(fail("Public docs: "), /\[\]/);
  assert.match(fail("Public docs:"), /malformed/);
});

test("a page outside /docs fails and is named", () => {
  assert.match(fail("Public docs: /docs/api/cli; /blog/post"), /\[\/blog\/post\]/);
  assert.match(fail("Public docs: /docsx/api"), /\[\/docsx\/api\]/);
});

test("a title or a full URL instead of a path fails", () => {
  assert.match(fail("Public docs: CLI reference"), /\[CLI reference\]/);
  assert.match(
    fail("Public docs: https://www.cmssy.com/docs/api/cli"),
    /\[https:\/\/www\.cmssy\.com\/docs\/api\/cli\]/,
  );
});

test("a trailing separator fails", () => {
  assert.match(fail("Public docs: /docs/api/cli;"), /\[\]/);
});

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "check-public-docs-line.mjs",
);
const run = (entry, args, body) =>
  spawnSync(process.execPath, [entry, ...args], {
    env: { ...process.env, PR_BODY: body },
    encoding: "utf8",
  });

test("the CLI reads PR_BODY and exits 1 on a failure", () => {
  const result = run(script, [], "no line here");
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL: no 'Public docs:' line/);
});

test("the CLI reads PR_BODY and exits 0 on a pass", () => {
  const result = run(script, [], "Public docs: none - tooling");
  assert.equal(result.status, 0);
  assert.match(result.stdout, /PASS: Public docs: none - tooling/);
});

test("the CLI reads a body file given as an argument", () => {
  const dir = mkdtempSync(join(tmpdir(), "public-docs-line-"));
  const file = join(dir, "body.md");
  writeFileSync(file, "Public docs: /docs/api/cli");
  const result = run(script, [file], "no line here");
  assert.equal(result.status, 0);
  assert.match(result.stdout, /PASS: Public docs: \/docs\/api\/cli/);
});

test("the CLI still checks when started through a symlink", () => {
  const dir = mkdtempSync(join(tmpdir(), "public-docs-line-"));
  const link = join(dir, "check.mjs");
  symlinkSync(script, link);
  const result = run(link, [], "no line here");
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL/);
});
