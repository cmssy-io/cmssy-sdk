import { describe, it, expect, vi } from "vitest";
import {
  isOriginAllowed,
  parseEditorMessage,
  parseRecordDraftMessage,
  parseRecordSavedMessage,
  postRecordDraftApplied,
  postRecordPreviewReady,
  postRecordRefreshing,
  postToEditor,
  recordPreviewTargets,
} from "../bridge/messages";
import { PROTOCOL_VERSION } from "../bridge/protocol";

const ORIGIN = "https://editor.cmssy.io";

describe("isOriginAllowed", () => {
  it("matches an origin against any entry in the allow-list", () => {
    const allowed = ["https://cmssy.io", "https://www.cmssy.io"];
    expect(isOriginAllowed("https://www.cmssy.io", allowed)).toBe(true);
    expect(isOriginAllowed("https://evil.com", allowed)).toBe(false);
  });

  it("treats a whitespace-padded wildcard as allow-all", () => {
    expect(isOriginAllowed("https://anything.dev", " * ")).toBe(true);
  });
});

describe("parseEditorMessage", () => {
  it("rejects an otherwise-valid message from the wrong origin", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:select",
          blockId: "b",
          protocolVersion: PROTOCOL_VERSION,
        },
        "https://evil.com",
        ORIGIN,
      ),
    ).toBeNull();
  });

  it("normalizes the expected origin (path/trailing slash) before comparing", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:select",
          blockId: "b",
          protocolVersion: PROTOCOL_VERSION,
        },
        ORIGIN,
        `${ORIGIN}/editor/`,
      ),
    ).toEqual({
      type: "cmssy:select",
      blockId: "b",
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it("accepts a select message with the matching protocol version", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:select",
          blockId: "b",
          protocolVersion: PROTOCOL_VERSION,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toEqual({
      type: "cmssy:select",
      blockId: "b",
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it("rejects a select with a wrong protocol version", () => {
    expect(
      parseEditorMessage(
        { type: "cmssy:select", blockId: "b", protocolVersion: 999 },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
  });

  it("accepts a patch with the matching protocol version", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:patch",
          blockId: "b",
          content: { x: 1 },
          protocolVersion: PROTOCOL_VERSION,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toEqual({
      type: "cmssy:patch",
      blockId: "b",
      content: { x: 1 },
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it("rejects a patch with a wrong protocol version", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:patch",
          blockId: "b",
          content: {},
          protocolVersion: 999,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
  });

  it("rejects malformed or unknown messages", () => {
    expect(
      parseEditorMessage({ type: "cmssy:patch", blockId: "b" }, ORIGIN, ORIGIN),
    ).toBeNull();
    expect(parseEditorMessage("nope", ORIGIN, ORIGIN)).toBeNull();
    expect(parseEditorMessage({ type: "other" }, ORIGIN, ORIGIN)).toBeNull();
  });

  it("honors a wildcard expected origin", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:select",
          blockId: "b",
          protocolVersion: PROTOCOL_VERSION,
        },
        "https://any.com",
        "*",
      ),
    ).toEqual({
      type: "cmssy:select",
      blockId: "b",
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it("accepts a cmssy:insert message", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:insert",
          blockId: "new-1",
          blockType: "hero",
          content: { heading: "x" },
          index: 2,
          protocolVersion: PROTOCOL_VERSION,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toEqual({
      type: "cmssy:insert",
      blockId: "new-1",
      blockType: "hero",
      content: { heading: "x" },
      index: 2,
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it("rejects a cmssy:insert message with a non-numeric index", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:insert",
          blockId: "new-1",
          blockType: "hero",
          content: {},
          index: "2",
          protocolVersion: PROTOCOL_VERSION,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
  });

  it("accepts a cmssy:reorder message with a string-id array", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:reorder",
          blockIds: ["b2", "b1"],
          protocolVersion: PROTOCOL_VERSION,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toEqual({
      type: "cmssy:reorder",
      blockIds: ["b2", "b1"],
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it("rejects a cmssy:reorder message whose blockIds contains a non-string", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:reorder",
          blockIds: ["b1", 2],
          protocolVersion: PROTOCOL_VERSION,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
  });

  it("accepts a cmssy:remove message", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:remove",
          blockId: "b2",
          protocolVersion: PROTOCOL_VERSION,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toEqual({
      type: "cmssy:remove",
      blockId: "b2",
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it("rejects a cmssy:remove message without a string blockId", () => {
    expect(
      parseEditorMessage(
        { type: "cmssy:remove", protocolVersion: PROTOCOL_VERSION },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
  });

  it("accepts a cmssy:drag-over message", () => {
    expect(
      parseEditorMessage(
        { type: "cmssy:drag-over", y: 120, protocolVersion: PROTOCOL_VERSION },
        ORIGIN,
        ORIGIN,
      ),
    ).toEqual({
      type: "cmssy:drag-over",
      y: 120,
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it("rejects a cmssy:drag-over without a numeric y", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:drag-over",
          y: "120",
          protocolVersion: PROTOCOL_VERSION,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
  });

  it("accepts a cmssy:drag-end message", () => {
    expect(
      parseEditorMessage(
        { type: "cmssy:drag-end", protocolVersion: PROTOCOL_VERSION },
        ORIGIN,
        ORIGIN,
      ),
    ).toEqual({ type: "cmssy:drag-end", protocolVersion: PROTOCOL_VERSION });
  });

  it("accepts a cmssy:viewport message", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:viewport",
          protocolVersion: PROTOCOL_VERSION,
          width: 390,
          height: 844,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toEqual({
      type: "cmssy:viewport",
      protocolVersion: PROTOCOL_VERSION,
      width: 390,
      height: 844,
    });
  });

  it.each([
    ["not a number", "390", 844],
    ["NaN", Number.NaN, 844],
    ["Infinity", Number.POSITIVE_INFINITY, 844],
    ["negative", -1, 844],
    ["a bad height", 390, Number.NaN],
  ])("rejects a cmssy:viewport size that is %s", (_case, width, height) => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:viewport",
          protocolVersion: PROTOCOL_VERSION,
          width,
          height,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
  });

  it("accepts a collapsed preview reported as zero", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:viewport",
          protocolVersion: PROTOCOL_VERSION,
          width: 0,
          height: 0,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toEqual({
      type: "cmssy:viewport",
      protocolVersion: PROTOCOL_VERSION,
      width: 0,
      height: 0,
    });
  });

  it("rejects a cmssy:viewport message from another protocol version", () => {
    expect(
      parseEditorMessage(
        {
          type: "cmssy:viewport",
          protocolVersion: PROTOCOL_VERSION + 1,
          width: 390,
          height: 844,
        },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
  });
});

describe("postToEditor", () => {
  it("posts the message to the target with the editor origin", () => {
    const target = { postMessage: vi.fn() };
    const message = {
      type: "cmssy:ready" as const,
      protocolVersion: PROTOCOL_VERSION,
      blocks: [],
      schemas: {},
    };
    postToEditor(target, ORIGIN, message);
    expect(target.postMessage).toHaveBeenCalledWith(message, ORIGIN);
  });

  it("normalizes the editor origin before posting", () => {
    const target = { postMessage: vi.fn() };
    postToEditor(target, `${ORIGIN}/editor/`, {
      type: "cmssy:ready",
      protocolVersion: PROTOCOL_VERSION,
      blocks: [],
      schemas: {},
    });
    expect(target.postMessage).toHaveBeenCalledWith(expect.anything(), ORIGIN);
  });
});

describe("parseRecordSavedMessage", () => {
  const saved = {
    type: "cmssy:record-saved",
    protocolVersion: PROTOCOL_VERSION,
  };

  it("accepts a save announcement from the editor, with or without a new credential", () => {
    expect(parseRecordSavedMessage(saved, ORIGIN, [ORIGIN])).toEqual(saved);
    expect(
      parseRecordSavedMessage({ ...saved, credential: "tok" }, ORIGIN, ORIGIN),
    ).toEqual({ ...saved, credential: "tok" });
  });

  it("drops a credential that is not a non-empty string", () => {
    expect(
      parseRecordSavedMessage({ ...saved, credential: "" }, ORIGIN, ORIGIN),
    ).toEqual(saved);
    expect(
      parseRecordSavedMessage({ ...saved, credential: 7 }, ORIGIN, ORIGIN),
    ).toEqual(saved);
  });

  it("refuses another origin, another message, another protocol version and a non-object", () => {
    expect(
      parseRecordSavedMessage(saved, "https://evil.com", ORIGIN),
    ).toBeNull();
    expect(
      parseRecordSavedMessage(
        { ...saved, type: "cmssy:parent-ready" },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
    expect(
      parseRecordSavedMessage(
        { ...saved, protocolVersion: PROTOCOL_VERSION + 1 },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
    expect(
      parseRecordSavedMessage("cmssy:record-saved", ORIGIN, ORIGIN),
    ).toBeNull();
  });
});

describe("recordPreviewTargets", () => {
  const allowed = ["https://cmssy.io", "https://www.cmssy.io/"];

  it("posts to the editor it already heard from", () => {
    expect(recordPreviewTargets(allowed, "https://www.cmssy.io")).toEqual([
      "https://www.cmssy.io",
    ]);
  });

  it("never trusts a remembered origin that is not an allowed editor", () => {
    expect(recordPreviewTargets(allowed, "https://evil.com")).toEqual([
      "https://cmssy.io",
      "https://www.cmssy.io",
    ]);
  });

  it("posts to every allowed editor when it knows none, each once", () => {
    expect(
      recordPreviewTargets(["https://cmssy.io", "https://cmssy.io/x"], null),
    ).toEqual(["https://cmssy.io"]);
  });

  it("posts to the allowed editor the page was opened from", () => {
    vi.stubGlobal("document", { referrer: "https://www.cmssy.io/dashboard" });

    expect(recordPreviewTargets(allowed, null)).toEqual([
      "https://www.cmssy.io",
    ]);
    expect(recordPreviewTargets(allowed, "https://cmssy.io")).toEqual([
      "https://cmssy.io",
    ]);
    vi.unstubAllGlobals();
  });

  it("drops an entry that is not an origin", () => {
    expect(
      recordPreviewTargets(["", "cmssy.io", "https://cmssy.io"], null),
    ).toEqual(["https://cmssy.io"]);
    expect(recordPreviewTargets([""], null)).toEqual([]);
  });

  it("needs no URL.canParse, which older browsers lack", () => {
    vi.spyOn(URL, "canParse").mockImplementation(() => {
      throw new TypeError("URL.canParse is not a function");
    });

    expect(recordPreviewTargets(["https://cmssy.io", "nope"], null)).toEqual([
      "https://cmssy.io",
    ]);
    vi.restoreAllMocks();
  });

  it("keeps a development wildcard as the only target", () => {
    expect(
      recordPreviewTargets(["https://cmssy.io", "*"], "https://a.dev"),
    ).toEqual(["*"]);
  });
});

describe("postRecordPreviewReady", () => {
  it("announces the frame and what it can do to each target origin", () => {
    const target = { postMessage: vi.fn() };

    postRecordPreviewReady(target, ["https://a.io", "https://b.io"], ["x"]);

    const message = {
      type: "cmssy:record-preview-ready",
      protocolVersion: PROTOCOL_VERSION,
      capabilities: ["x"],
    };
    expect(target.postMessage.mock.calls).toEqual([
      [message, "https://a.io"],
      [message, "https://b.io"],
    ]);
  });
});

describe("postRecordRefreshing", () => {
  it("tells the one editor that announced the save that the frame is refreshing", () => {
    const target = { postMessage: vi.fn() };

    postRecordRefreshing(target, "https://www.cmssy.io/dashboard");

    expect(target.postMessage.mock.calls).toEqual([
      [
        {
          type: "cmssy:record-refreshing",
          protocolVersion: PROTOCOL_VERSION,
        },
        "https://www.cmssy.io",
      ],
    ]);
  });
});

describe("parseRecordDraftMessage", () => {
  const clear = {
    type: "cmssy:record-draft",
    protocolVersion: PROTOCOL_VERSION,
  };
  const set = { ...clear, draft: "payload", token: "1.ab" };

  it("accepts a draft with its token, with or without a new credential", () => {
    expect(parseRecordDraftMessage(set, ORIGIN, [ORIGIN])).toEqual(set);
    expect(
      parseRecordDraftMessage({ ...set, credential: "tok" }, ORIGIN, ORIGIN),
    ).toEqual({ ...set, credential: "tok" });
  });

  it("reads a message without a draft as a clear and drops a stray token", () => {
    expect(parseRecordDraftMessage(clear, ORIGIN, ORIGIN)).toEqual(clear);
    expect(
      parseRecordDraftMessage({ ...clear, token: "1.ab" }, ORIGIN, ORIGIN),
    ).toEqual(clear);
    expect(
      parseRecordDraftMessage({ ...clear, credential: "tok" }, ORIGIN, ORIGIN),
    ).toEqual({ ...clear, credential: "tok" });
  });

  it("refuses a draft that is not text or comes without a token", () => {
    expect(
      parseRecordDraftMessage({ ...set, draft: 7 }, ORIGIN, ORIGIN),
    ).toBeNull();
    expect(
      parseRecordDraftMessage({ ...set, draft: "" }, ORIGIN, ORIGIN),
    ).toBeNull();
    expect(
      parseRecordDraftMessage({ ...clear, draft: "payload" }, ORIGIN, ORIGIN),
    ).toBeNull();
    expect(
      parseRecordDraftMessage({ ...set, token: "" }, ORIGIN, ORIGIN),
    ).toBeNull();
  });

  it("drops a credential that is not a non-empty string", () => {
    expect(
      parseRecordDraftMessage({ ...set, credential: 7 }, ORIGIN, ORIGIN),
    ).toEqual(set);
  });

  it("refuses another origin, another message, another protocol version and a non-object", () => {
    expect(parseRecordDraftMessage(set, "https://evil.com", ORIGIN)).toBeNull();
    expect(
      parseRecordDraftMessage(
        { ...set, type: "cmssy:record-saved" },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
    expect(
      parseRecordDraftMessage(
        { ...set, protocolVersion: PROTOCOL_VERSION + 1 },
        ORIGIN,
        ORIGIN,
      ),
    ).toBeNull();
    expect(
      parseRecordDraftMessage("cmssy:record-draft", ORIGIN, ORIGIN),
    ).toBeNull();
  });
});

describe("postRecordDraftApplied", () => {
  it("tells one editor which payload the render used and which fields it laid over", () => {
    const target = { postMessage: vi.fn() };

    postRecordDraftApplied(target, "https://www.cmssy.io/dashboard", {
      digest: "abc",
      fields: ["title"],
    });
    postRecordDraftApplied(target, "https://www.cmssy.io", {
      digest: null,
      fields: [],
    });

    expect(target.postMessage.mock.calls).toEqual([
      [
        {
          type: "cmssy:record-draft-applied",
          protocolVersion: PROTOCOL_VERSION,
          digest: "abc",
          fields: ["title"],
        },
        "https://www.cmssy.io",
      ],
      [
        {
          type: "cmssy:record-draft-applied",
          protocolVersion: PROTOCOL_VERSION,
          digest: null,
          fields: [],
        },
        "https://www.cmssy.io",
      ],
    ]);
  });
});

describe("postRecordDraftApplied and the reason a draft was refused", () => {
  it("carries the reason when there is one and leaves the field out otherwise", () => {
    const target = { postMessage: vi.fn() };

    postRecordDraftApplied(target, "https://www.cmssy.io", {
      digest: null,
      fields: [],
      reason: "token-expired",
    });
    postRecordDraftApplied(target, "https://www.cmssy.io", {
      digest: "abc",
      fields: ["title"],
      reason: "",
    });

    expect(target.postMessage.mock.calls.map(([message]) => message)).toEqual([
      {
        type: "cmssy:record-draft-applied",
        protocolVersion: PROTOCOL_VERSION,
        digest: null,
        fields: [],
        reason: "token-expired",
      },
      {
        type: "cmssy:record-draft-applied",
        protocolVersion: PROTOCOL_VERSION,
        digest: "abc",
        fields: ["title"],
      },
    ]);
  });
});

describe("the record preview contract", () => {
  it("adds the draft messages without a protocol version change", () => {
    expect(PROTOCOL_VERSION).toBe(3);
  });
});
