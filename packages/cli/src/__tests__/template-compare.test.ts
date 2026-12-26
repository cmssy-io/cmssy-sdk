import { describe, expect, it } from "vitest";

import {
  compareFiles,
  detectTemplate,
  fileHistories,
  type Tree,
  type Version,
} from "../template-compare";

function tree(files: Record<string, string> = {}) {
  const tree = new Map(Object.entries(files));
  for (let i = 0; i < 10; i++) tree.set(String(i), "same");
  return tree;
}

function version(tree: Tree, index: number): Version {
  return { tree, index, hash: String(index), title: "", date: "" };
}

describe("detectTemplate", () => {
  const history = [
    tree({ a: "1" }),
    tree({ a: "1", b: "2" }),
    tree({ b: "2" }),
    tree({ b: "3" }),
  ].map(version);
  const templates = new Map([["shop", history]]);

  it.each(history)("matches untouched version $index", ({ index, tree }) => {
    expect(detectTemplate(tree, templates)).toMatchObject({
      name: "shop",
      hits: tree.size,
      start: { index },
    });
  });

  it("takes the older commit when only the edited file differs", () => {
    expect(
      detectTemplate(tree({ b: "edit" }), new Map([["shop", history.slice(2)]]))
        ?.start.index,
    ).toBe(2);
  });

  it("breaks ties by fewer unmatched files, then refuses ties across templates regardless of age", () => {
    const other = [version(tree({ b: "2", extra: "1" }), 0)];
    const candidates = new Map([...templates, ["other", other] as const]);
    expect(detectTemplate(tree({ b: "2" }), candidates)?.name).toBe("shop");
    other.push(version(tree({ b: "2" }), 5));
    expect(detectTemplate(tree({ b: "2" }), candidates)).toBeUndefined();
  });
});

const old = "a\nb\nc\nd\n";
const edit = "a\nb\nx\ny\n";
const newer = "a\nz\nc\nd\n";
const absent = undefined;
type Content = string | undefined;

function compare(
  contents: Content[],
  mine: Content,
  start = 0,
  since?: number,
) {
  const files = (value: Content) =>
    tree(value === undefined ? {} : { file: value });
  const history = contents.map((value, i) => version(files(value), i));
  const blobs = new Map<string, Buffer>();
  for (const value of [...contents, mine]) {
    if (value !== undefined) blobs.set(value, Buffer.from(value, "latin1"));
  }
  const shop = files(mine);
  const result = compareFiles(
    fileHistories(shop, history),
    { history, start: history[start]!, name: "shop", hits: 10 },
    blobs,
    since === undefined ? undefined : history[since],
  ).find(({ path }) => path === "file");
  if (!result) return;
  return [
    result.state,
    result.missing.map(({ index }) => index),
    result.closest?.index,
  ];
}

describe("file history", () => {
  const cases: [string, Content[], Content, string, number[], number?][] = [
    ["current", [old, newer], newer, "current", []],
    ["older", [old, newer, newer, edit], old, "older", [1, 3]],
    ["retired", [old, newer, absent], old, "retired", [1, 2]],
    ["exactly half retained", [old, newer], edit, "changed", [1], 0],
    ["new", [absent, old, newer], absent, "new", [1, 2]],
    ["removed", [old, newer], absent, "removed", []],
    ["edited then deleted", [old, absent], edit, "changed", [1], 0],
    ["ported alone then deleted", [absent, old, absent], old, "retired", [2]],
    [
      "ported and edited then deleted",
      [absent, old, absent],
      edit,
      "changed",
      [2],
      1,
    ],
    [
      "own file at deleted path",
      [absent, old, absent],
      "own",
      "unrecognised",
      [1, 2],
    ],
    [
      "own file at new path",
      [absent, old, newer],
      "own",
      "unrecognised",
      [1, 2],
    ],
    [
      "less than half retained",
      [old, absent],
      "a\nx\ny\nz\n",
      "unrecognised",
      [0, 1],
    ],
    ["part of later edit", [old, edit], "a\nb\nx\ndifferent", "changed", [], 1],
    ["deleted then restored", [old, absent, newer], absent, "new", [2]],
    ["content restored", [old, newer, old, edit], old, "older", [3]],
    [
      "oldest tied content, newest occurrence",
      [old, newer, old, absent],
      "d\nc\na",
      "changed",
      [3],
      2,
    ],
    [
      "counts repetitions",
      ["a\na\na\nb\n"],
      "a\nx\nx\nx\n",
      "unrecognised",
      [0],
    ],
    [
      "trailing newline adds no shared line",
      ["a\nb\nc\n"],
      "a\nx\ny\n",
      "unrecognised",
      [0],
    ],
    [
      "binary bytes",
      ["\xff\n\xff", "\xfe\n\xfe"],
      "\xfe\n\x00",
      "changed",
      [],
      1,
    ],
  ];

  it.each(cases)("%s", (_name, history, mine, state, missing, closest) => {
    expect(compare(history, mine)).toEqual([state, missing, closest]);
    for (const since of history.keys()) {
      expect(compare(history, mine, 0, since)).toEqual([
        state,
        missing.filter((index) => index > since),
        closest,
      ]);
    }
  });

  it("ignores a temporary file never taken", () => {
    expect(compare([absent, old, absent], absent)).toBeUndefined();
  });

  it("keeps edits behind the starting commit and ignores earlier absences", () => {
    expect(compare([old, newer], edit, 1)).toEqual(["changed", [1], 0]);
    expect(compare([absent, old], absent, 1)).toEqual([
      "removed",
      [],
      undefined,
    ]);
  });

  it("treats a move as retirement and addition", () => {
    const shop = tree({ from: old });
    const history = [shop, tree({ to: old })].map(version);
    const match = detectTemplate(shop, new Map([["shop", history]]))!;
    const files = compareFiles(fileHistories(shop, history), match, new Map());
    expect(files.filter((file) => file.missing.length)).toMatchObject([
      { path: "from", state: "retired", missing: [{ index: 1 }] },
      { path: "to", state: "new", missing: [{ index: 1 }] },
    ]);
  });
});
