// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { PROTOCOL_VERSION } from "@cmssy/core";
import {
  CmssyRecordPreview,
  type CmssyRecordPreviewProps,
  isCmssyRecordPreview,
  recordDraftUrl,
  reloadSavedPreview,
  savedPreviewUrl,
} from "../components/cmssy-record-preview";

const RETURN_KEY = "cmssy:record-preview-return";
const EDITOR = "https://www.cmssy.io";
const editor = { postMessage: vi.fn() };

function view(search: string, framed: boolean): Window {
  const self = { location: { search } } as unknown as Window;
  Object.assign(self, { parent: framed ? ({} as Window) : self });
  return self;
}

function mount(
  search: string,
  framed: boolean,
  editorOrigin?: string | string[],
  refresh?: (url: string) => void,
) {
  window.history.replaceState(null, "", `/p/hub${search}`);
  vi.spyOn(window, "parent", "get").mockReturnValue(
    framed ? (editor as unknown as Window) : window,
  );
  return render(
    <>
      <CmssyRecordPreview editorOrigin={editorOrigin} refresh={refresh} />
      <a href="#other">
        <span>Other</span>
      </a>
      <button type="button">Plain</button>
      <form action="/search">
        <button type="submit">Search</button>
      </form>
    </>,
  );
}

const clicked = (element: Element, type = "click") => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  return event;
};

function tell(data: unknown, origin: string, source: unknown = editor) {
  const event = new MessageEvent("message", { data, origin });
  Object.defineProperty(event, "source", { value: source });
  window.dispatchEvent(event);
}

const saved = {
  type: "cmssy:record-saved",
  protocolVersion: PROTOCOL_VERSION,
};
const refreshing = {
  type: "cmssy:record-refreshing",
  protocolVersion: PROTOCOL_VERSION,
};
const ready = {
  type: "cmssy:record-preview-ready",
  protocolVersion: PROTOCOL_VERSION,
  capabilities: ["edit-token", "record-refresh"],
};

function kept(): unknown {
  return JSON.parse(window.sessionStorage.getItem(RETURN_KEY) ?? "null");
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  editor.postMessage.mockClear();
  window.sessionStorage.clear();
});

describe("isCmssyRecordPreview", () => {
  it("is on only for a framed page that carries the preview flag", () => {
    expect(isCmssyRecordPreview(view("?cmssyPreview=1", true))).toBe(true);
    expect(isCmssyRecordPreview(view("?cmssyPreview=1", false))).toBe(false);
    expect(isCmssyRecordPreview(view("?ref=a", true))).toBe(false);
    expect(isCmssyRecordPreview(view("?cmssyPreview=0", true))).toBe(false);
  });
});

describe("CmssyRecordPreview", () => {
  it("stops a link inside the editor frame, also from a child of the link", () => {
    const { getByText } = mount("?cmssyPreview=1&cmssySecret=x", true);

    expect(clicked(getByText("Other")).defaultPrevented).toBe(true);
    expect(clicked(getByText("Other"), "auxclick").defaultPrevented).toBe(true);
  });

  it("stops a form from leaving the page", () => {
    const { container } = mount("?cmssyPreview=1", true);
    const event = new Event("submit", { bubbles: true, cancelable: true });

    container.querySelector("form")?.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves a plain button alone", () => {
    const { getByText } = mount("?cmssyPreview=1", true);

    expect(clicked(getByText("Plain")).defaultPrevented).toBe(false);
  });

  it("does nothing for a visitor who opened the same address outside the editor", () => {
    const { getByText } = mount("?cmssyPreview=1", false);

    expect(clicked(getByText("Other")).defaultPrevented).toBe(false);
  });

  it("does nothing on a framed page without the preview flag", () => {
    const { getByText } = mount("", true);

    expect(clicked(getByText("Other")).defaultPrevented).toBe(false);
  });

  it("lets links work again once it unmounts", () => {
    const { getByText, rerender } = mount("?cmssyPreview=1", true);
    rerender(
      <a href="#other">
        <span>Other</span>
      </a>,
    );

    expect(clicked(getByText("Other")).defaultPrevented).toBe(false);
  });
});

describe("CmssyRecordPreview and the editor", () => {
  it("announces itself to every default editor origin when it knows none", () => {
    mount("?cmssyPreview=1", true);

    expect(editor.postMessage.mock.calls).toEqual([
      [ready, "https://cmssy.io"],
      [ready, "https://www.cmssy.io"],
    ]);
  });

  it("announces itself only to the editor origin it was given", () => {
    mount("?cmssyPreview=1", true, "https://www.cmssy.dev");

    expect(editor.postMessage.mock.calls).toEqual([
      [ready, "https://www.cmssy.dev"],
    ]);
  });

  it("says nothing outside the editor frame or without the preview flag", () => {
    mount("?cmssyPreview=1", false);
    mount("", true);

    expect(editor.postMessage).not.toHaveBeenCalled();
  });

  it("remembers where it was and which editor asked when a save is announced", () => {
    mount("?cmssyPreview=1", true);
    Object.assign(window, { scrollX: 3, scrollY: 640 });

    tell(saved, EDITOR);

    expect(kept()).toEqual({ path: "/p/hub", x: 3, y: 640, editor: EDITOR });
  });

  it("tells the editor that announced the save, and only that one, that it is refreshing", () => {
    mount("?cmssyPreview=1", true);
    editor.postMessage.mockClear();

    tell(saved, EDITOR);

    expect(editor.postMessage.mock.calls).toEqual([[refreshing, EDITOR]]);
  });

  it("ignores a save announced by another origin, another window or another message", () => {
    mount("?cmssyPreview=1", true);
    editor.postMessage.mockClear();

    tell(saved, "https://evil.com");
    tell(saved, EDITOR, {});
    tell({ ...saved, type: "cmssy:parent-ready" }, EDITOR);

    expect(kept()).toBeNull();
    expect(editor.postMessage).not.toHaveBeenCalled();
  });

  it("hands the address to show to the site's own refresh and does not reload", () => {
    const refresh = vi.fn();
    mount("?cmssyPreview=1&cmssySecret=old", true, undefined, refresh);
    editor.postMessage.mockClear();

    tell(saved, EDITOR);
    tell({ ...saved, credential: "new" }, EDITOR);

    const page = `${window.location.origin}/p/hub`;
    expect(refresh.mock.calls).toEqual([
      [`${page}?cmssyPreview=1&cmssySecret=old`],
      [`${page}?cmssyPreview=1&cmssySecret=new`],
    ]);
    expect(kept()).toBeNull();
    expect(editor.postMessage.mock.calls).toEqual([
      [refreshing, EDITOR],
      [refreshing, EDITOR],
    ]);
  });

  it("listens to the editor origin it is given later, and no longer to the old one", () => {
    const refresh = vi.fn();
    const { rerender } = mount("?cmssyPreview=1", true, EDITOR, refresh);
    rerender(
      <CmssyRecordPreview
        editorOrigin="https://www.cmssy.dev"
        refresh={refresh}
      />,
    );

    tell(saved, EDITOR);
    expect(refresh).not.toHaveBeenCalled();
    tell(saved, "https://www.cmssy.dev");

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("puts the scroll position back again once a page that was still loading has loaded", () => {
    window.sessionStorage.setItem(
      RETURN_KEY,
      JSON.stringify({ path: "/p/hub", x: 0, y: 640, editor: EDITOR }),
    );
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(document, "readyState", "get").mockReturnValue("loading");

    mount("?cmssyPreview=1", true);
    window.dispatchEvent(new Event("load"));
    window.dispatchEvent(new Event("load"));

    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it("does not scroll a page it was removed from before it loaded", () => {
    window.sessionStorage.setItem(
      RETURN_KEY,
      JSON.stringify({ path: "/p/hub", x: 0, y: 640, editor: EDITOR }),
    );
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(document, "readyState", "get").mockReturnValue("loading");

    const { unmount } = mount("?cmssyPreview=1", true);
    unmount();
    window.dispatchEvent(new Event("load"));

    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("does not wait for a load that already happened", () => {
    window.sessionStorage.setItem(
      RETURN_KEY,
      JSON.stringify({ path: "/p/hub", x: 0, y: 640, editor: EDITOR }),
    );
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});

    mount("?cmssyPreview=1", true);
    window.dispatchEvent(new Event("load"));

    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("reloads with the credential the editor sent", () => {
    mount("?cmssyPreview=1&cmssySecret=old", true);
    const replace = vi.fn();
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      href: "https://shop.test/p/hub?cmssyPreview=1&cmssySecret=old",
      pathname: "/p/hub",
      search: "?cmssyPreview=1&cmssySecret=old",
      replace,
      reload,
    } as unknown as Location);

    tell({ ...saved, credential: "new" }, EDITOR);

    expect(replace).toHaveBeenCalledWith(
      "https://shop.test/p/hub?cmssyPreview=1&cmssySecret=new",
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it("uses the refresh it was last given without announcing itself again", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = mount("?cmssyPreview=1", true, undefined, first);
    rerender(<CmssyRecordPreview refresh={second} />);
    editor.postMessage.mockClear();

    tell(saved, EDITOR);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(editor.postMessage.mock.calls).toEqual([[refreshing, EDITOR]]);
  });

  it("ignores a save announced to a page a visitor opened outside the editor", () => {
    mount("?cmssyPreview=1", false);

    tell(saved, EDITOR, window);

    expect(kept()).toBeNull();
  });

  it("stops listening once it unmounts", () => {
    const { unmount } = mount("?cmssyPreview=1", true);
    unmount();

    tell(saved, EDITOR);

    expect(kept()).toBeNull();
  });

  it("comes back at the same scroll position and answers the editor that asked", () => {
    window.sessionStorage.setItem(
      RETURN_KEY,
      JSON.stringify({ path: "/p/hub", x: 0, y: 640, editor: EDITOR }),
    );
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});

    mount("?cmssyPreview=1", true);

    expect(scrollTo).toHaveBeenCalledWith(0, 640);
    expect(editor.postMessage.mock.calls).toEqual([[ready, EDITOR]]);
    expect(kept()).toBeNull();
  });

  it("does not scroll a different record's page, or on a stored value it cannot read", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    window.sessionStorage.setItem(
      RETURN_KEY,
      JSON.stringify({ path: "/p/other", x: 0, y: 640, editor: EDITOR }),
    );
    mount("?cmssyPreview=1", true);
    cleanup();
    window.sessionStorage.setItem(RETURN_KEY, "{not json");
    mount("?cmssyPreview=1", true);
    cleanup();
    window.sessionStorage.setItem(
      RETURN_KEY,
      JSON.stringify({ path: "/p/hub" }),
    );
    mount("?cmssyPreview=1", true);

    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe("CmssyRecordPreview and an unsaved draft", () => {
  const draftReady = {
    ...ready,
    capabilities: ["edit-token", "record-refresh", "record-draft"],
  };
  const draft = {
    type: "cmssy:record-draft",
    protocolVersion: PROTOCOL_VERSION,
  };
  const page = () => `${window.location.origin}/p/hub`;
  const acked = (digest: string | null, fields: string[]) => ({
    type: "cmssy:record-draft-applied",
    protocolVersion: PROTOCOL_VERSION,
    digest,
    fields,
  });

  function mountWith(
    search: string,
    props: CmssyRecordPreviewProps,
    framed = true,
  ) {
    window.history.replaceState(null, "", `/p/hub${search}`);
    vi.spyOn(window, "parent", "get").mockReturnValue(
      framed ? (editor as unknown as Window) : window,
    );
    return render(<CmssyRecordPreview {...props} />);
  }

  const none = { id: "r0", digest: null, fields: [] };

  function follow() {
    return vi.fn((url: string) => {
      window.history.replaceState(null, "", url);
    });
  }

  it("announces that it shows a draft only when it can navigate in place and is told what each render applied", () => {
    mountWith("?cmssyPreview=1", {
      editorOrigin: EDITOR,
      navigate: vi.fn(),
      applied: none,
    });
    cleanup();
    mountWith("?cmssyPreview=1", { editorOrigin: EDITOR, navigate: vi.fn() });
    cleanup();
    mountWith("?cmssyPreview=1", { editorOrigin: EDITOR, refresh: vi.fn() });
    cleanup();
    mountWith("?cmssyPreview=1", { editorOrigin: EDITOR, applied: none });

    expect(editor.postMessage.mock.calls).toEqual([
      [draftReady, EDITOR],
      [acked(null, []), EDITOR],
      [ready, EDITOR],
      [ready, EDITOR],
      [ready, EDITOR],
      [acked(null, []), EDITOR],
    ]);
  });

  it("ignores a draft, and refreshes after a save as it always did, on a page that is not told what a render applied", () => {
    const navigate = vi.fn();
    const refresh = vi.fn();
    mountWith(
      "?cmssyPreview=1&cmssySecret=old&cmssyDraft=one&cmssyDraftToken=1.aa",
      { navigate, refresh },
    );
    editor.postMessage.mockClear();

    tell({ ...draft, draft: "two", token: "2.bb" }, EDITOR);
    tell(draft, EDITOR);
    expect(editor.postMessage).not.toHaveBeenCalled();
    tell(saved, EDITOR);

    expect(navigate).not.toHaveBeenCalled();
    expect(refresh.mock.calls).toEqual([
      [
        `${page()}?cmssyPreview=1&cmssySecret=old&cmssyDraft=one&cmssyDraftToken=1.aa`,
      ],
    ]);
    expect(editor.postMessage.mock.calls).toEqual([[refreshing, EDITOR]]);
  });

  it("puts the draft and its token on the address and navigates in place, never reloading", () => {
    const navigate = follow();
    const refresh = vi.fn();
    mountWith("?cmssyPreview=1&cmssySecret=old", {
      navigate,
      refresh,
      applied: none,
    });
    editor.postMessage.mockClear();

    tell({ ...draft, draft: "one", token: "1.aa" }, EDITOR);
    tell({ ...draft, draft: "two", token: "2.bb" }, EDITOR);
    tell(draft, EDITOR);

    const base = `${page()}?cmssyPreview=1&cmssySecret=old`;
    const one = `${base}&cmssyDraft=one&cmssyDraftToken=1.aa`;
    const two = `${base}&cmssyDraft=two&cmssyDraftToken=2.bb`;
    expect(navigate.mock.calls).toEqual([
      [one, { refresh: false, from: base }],
      [two, { refresh: false, from: one }],
      [base, { refresh: false, from: two }],
    ]);
    expect(refresh).not.toHaveBeenCalled();
    expect(kept()).toBeNull();
    expect(editor.postMessage).not.toHaveBeenCalled();
  });

  it("swaps the credential the editor sends along with a draft or a clear", () => {
    const navigate = follow();
    mountWith("?cmssyPreview=1&cmssySecret=old", { navigate, applied: none });

    tell({ ...draft, draft: "one", token: "1.aa", credential: "new" }, EDITOR);
    tell({ ...draft, credential: "newer" }, EDITOR);

    const one = `${page()}?cmssyPreview=1&cmssySecret=new&cmssyDraft=one&cmssyDraftToken=1.aa`;
    expect(navigate.mock.calls).toEqual([
      [
        one,
        { refresh: false, from: `${page()}?cmssyPreview=1&cmssySecret=old` },
      ],
      [
        `${page()}?cmssyPreview=1&cmssySecret=newer`,
        { refresh: false, from: one },
      ],
    ]);
  });

  it("ignores a draft when the site cannot navigate in place", () => {
    const refresh = vi.fn();
    mountWith("?cmssyPreview=1", { refresh });
    editor.postMessage.mockClear();

    tell({ ...draft, draft: "one", token: "1.aa" }, EDITOR);

    expect(refresh).not.toHaveBeenCalled();
    expect(kept()).toBeNull();
    expect(window.location.search).toBe("?cmssyPreview=1");
    expect(editor.postMessage).not.toHaveBeenCalled();
  });

  it("ignores a draft from another origin, another window, or one it cannot read", () => {
    const navigate = vi.fn();
    mountWith("?cmssyPreview=1", { navigate, applied: none });

    tell({ ...draft, draft: "one", token: "1.aa" }, "https://evil.com");
    tell({ ...draft, draft: "one", token: "1.aa" }, EDITOR, {});
    tell({ ...draft, draft: "one" }, EDITOR);

    expect(navigate).not.toHaveBeenCalled();
  });

  it("ignores a draft sent to a page a visitor opened outside the editor", () => {
    const navigate = vi.fn();
    mountWith("?cmssyPreview=1", { navigate, applied: none }, false);

    tell({ ...draft, draft: "one", token: "1.aa" }, EDITOR, window);

    expect(navigate).not.toHaveBeenCalled();
  });

  it("after a save drops the draft from the address and asks for fresh data", () => {
    const navigate = follow();
    const refresh = vi.fn();
    mountWith(
      "?cmssyPreview=1&cmssySecret=old&cmssyDraft=one&cmssyDraftToken=1.aa",
      { navigate, refresh, applied: none },
    );
    editor.postMessage.mockClear();

    tell({ ...saved, credential: "new" }, EDITOR);

    expect(navigate.mock.calls).toEqual([
      [
        `${page()}?cmssyPreview=1&cmssySecret=new`,
        {
          refresh: true,
          from: `${page()}?cmssyPreview=1&cmssySecret=old&cmssyDraft=one&cmssyDraftToken=1.aa`,
        },
      ],
    ]);
    expect(refresh).not.toHaveBeenCalled();
    expect(kept()).toBeNull();
    expect(editor.postMessage.mock.calls).toEqual([[refreshing, EDITOR]]);
  });

  it("clears a draft whose navigation has not reached the address yet", () => {
    const navigate = vi.fn();
    mountWith("?cmssyPreview=1&cmssySecret=old", { navigate, applied: none });
    const base = `${page()}?cmssyPreview=1&cmssySecret=old`;
    const one = `${base}&cmssyDraft=one&cmssyDraftToken=1.aa`;

    tell({ ...draft, draft: "one", token: "1.aa" }, EDITOR);
    tell(draft, EDITOR);

    expect(window.location.href).toBe(base);
    expect(navigate.mock.calls).toEqual([
      [one, { refresh: false, from: base }],
      [base, { refresh: false, from: one }],
    ]);
  });

  it("after a save drops a draft whose navigation has not reached the address yet", () => {
    const navigate = vi.fn();
    const refresh = vi.fn();
    mountWith("?cmssyPreview=1&cmssySecret=old", {
      navigate,
      refresh,
      applied: none,
    });
    const base = `${page()}?cmssyPreview=1&cmssySecret=old`;
    const one = `${base}&cmssyDraft=one&cmssyDraftToken=1.aa`;

    tell({ ...draft, draft: "one", token: "1.aa" }, EDITOR);
    tell(saved, EDITOR);

    expect(navigate.mock.calls).toEqual([
      [one, { refresh: false, from: base }],
      [base, { refresh: true, from: one }],
    ]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("forgets a navigation it asked for once the address has moved on", () => {
    const navigate = vi.fn();
    mountWith("?cmssyPreview=1", { navigate, applied: none });
    const base = `${page()}?cmssyPreview=1`;

    tell({ ...draft, draft: "one", token: "1.aa" }, EDITOR);
    window.history.replaceState(null, "", "/p/hub?cmssyPreview=1&ref=a");
    tell({ ...draft, draft: "two", token: "2.bb" }, EDITOR);

    expect(navigate.mock.calls[1]).toEqual([
      `${base}&ref=a&cmssyDraft=two&cmssyDraftToken=2.bb`,
      { refresh: false, from: `${base}&ref=a` },
    ]);
  });

  it("after a save with no draft on the address refreshes as it always did", () => {
    const navigate = vi.fn();
    const refresh = vi.fn();
    mountWith("?cmssyPreview=1&cmssySecret=old", {
      navigate,
      refresh,
      applied: none,
    });

    tell(saved, EDITOR);

    expect(refresh.mock.calls).toEqual([
      [`${page()}?cmssyPreview=1&cmssySecret=old`],
    ]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("reloads after a save when it cannot navigate, draft on the address or not", () => {
    mountWith("?cmssyPreview=1&cmssyDraft=one&cmssyDraftToken=1.aa", {});

    tell(saved, EDITOR);

    expect(kept()).toMatchObject({ path: "/p/hub", editor: EDITOR });
  });

  it("tells the editor what each server render applied, once per render", () => {
    const first = { id: "a", digest: "d1", fields: ["title"] };
    const { rerender } = mountWith("?cmssyPreview=1", {
      editorOrigin: EDITOR,
      navigate: vi.fn(),
      applied: first,
    });

    expect(editor.postMessage.mock.calls).toEqual([
      [draftReady, EDITOR],
      [acked("d1", ["title"]), EDITOR],
    ]);
    editor.postMessage.mockClear();

    rerender(
      <CmssyRecordPreview
        editorOrigin={EDITOR}
        navigate={vi.fn()}
        applied={{ ...first }}
      />,
    );
    expect(editor.postMessage).not.toHaveBeenCalled();

    rerender(
      <CmssyRecordPreview
        editorOrigin={EDITOR}
        navigate={vi.fn()}
        applied={{ ...first, id: "b" }}
      />,
    );
    rerender(
      <CmssyRecordPreview
        editorOrigin={EDITOR}
        navigate={vi.fn()}
        applied={{ id: "c", digest: null, fields: [] }}
      />,
    );

    expect(editor.postMessage.mock.calls).toEqual([
      [acked("d1", ["title"]), EDITOR],
      [acked(null, []), EDITOR],
    ]);
  });

  it("answers the editor that last spoke, and every allowed one before any did", () => {
    const { rerender } = mountWith("?cmssyPreview=1", {
      navigate: vi.fn(),
      applied: { id: "a", digest: null, fields: [] },
    });

    expect(editor.postMessage.mock.calls.slice(2)).toEqual([
      [acked(null, []), "https://cmssy.io"],
      [acked(null, []), "https://www.cmssy.io"],
    ]);
    editor.postMessage.mockClear();

    tell({ ...draft, draft: "one", token: "1.aa" }, EDITOR);
    rerender(
      <CmssyRecordPreview
        navigate={vi.fn()}
        applied={{ id: "b", digest: "d1", fields: ["title"] }}
      />,
    );

    expect(editor.postMessage.mock.calls).toEqual([
      [acked("d1", ["title"]), EDITOR],
    ]);
  });

  it("passes on why the render refused a draft, and names no reason when it had none", () => {
    mountWith("?cmssyPreview=1", {
      editorOrigin: EDITOR,
      navigate: vi.fn(),
      applied: { id: "a", digest: null, fields: [], reason: "token-expired" },
    });
    cleanup();
    mountWith("?cmssyPreview=1", {
      editorOrigin: EDITOR,
      navigate: vi.fn(),
      applied: { id: "b", digest: "d1", fields: ["title"] },
    });

    expect(editor.postMessage.mock.calls).toEqual([
      [draftReady, EDITOR],
      [{ ...acked(null, []), reason: "token-expired" }, EDITOR],
      [draftReady, EDITOR],
      [acked("d1", ["title"]), EDITOR],
    ]);
  });

  it("reports nothing applied on a page that was given no applied set", () => {
    mountWith("?cmssyPreview=1", { editorOrigin: EDITOR, navigate: vi.fn() });

    expect(editor.postMessage.mock.calls).toEqual([[ready, EDITOR]]);
  });

  it("reports nothing outside the editor frame", () => {
    const self = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    mountWith(
      "?cmssyPreview=1",
      { applied: { id: "a", digest: "d1", fields: ["title"] } },
      false,
    );

    expect(editor.postMessage).not.toHaveBeenCalled();
    expect(self).not.toHaveBeenCalled();
  });
});

describe("recordDraftUrl", () => {
  it("replaces a draft already on the address and keeps every other parameter", () => {
    expect(
      recordDraftUrl(
        "https://shop.test/p/hub?a=1&cmssyDraft=old&cmssyDraftToken=0.aa&cmssyPreview=1",
        { draft: "new", token: "1.bb" },
      ),
    ).toBe(
      "https://shop.test/p/hub?a=1&cmssyDraft=new&cmssyDraftToken=1.bb&cmssyPreview=1",
    );
    expect(
      recordDraftUrl(
        "https://shop.test/p/hub?a=1&cmssyDraft=old&cmssyDraftToken=0.aa&cmssyPreview=1",
        null,
      ),
    ).toBe("https://shop.test/p/hub?a=1&cmssyPreview=1");
  });
});

describe("reloadSavedPreview", () => {
  function frame(href: string) {
    const stored = new Map<string, string>();
    const location = {
      href,
      pathname: new URL(href).pathname,
      reload: vi.fn(),
      replace: vi.fn(),
    };
    const view = {
      location,
      scrollX: 0,
      scrollY: 120,
      sessionStorage: {
        setItem: (key: string, value: string) => stored.set(key, value),
      },
    } as unknown as Window;
    return { view, location, stored };
  }

  it("reloads the page it is on when the editor sends no new credential", () => {
    const { view, location, stored } = frame(
      "https://shop.test/p/hub?cmssyPreview=1&cmssySecret=old",
    );

    reloadSavedPreview(view, EDITOR);

    expect(location.reload).toHaveBeenCalledTimes(1);
    expect(location.replace).not.toHaveBeenCalled();
    expect(JSON.parse(stored.get(RETURN_KEY) ?? "null")).toEqual({
      path: "/p/hub",
      x: 0,
      y: 120,
      editor: EDITOR,
    });
  });

  it("loads the same page with the new credential when the editor sends one", () => {
    const { view, location } = frame(
      "https://shop.test/p/hub?cmssyPreview=1&cmssySecret=old",
    );

    reloadSavedPreview(view, EDITOR, "new");

    expect(location.replace).toHaveBeenCalledWith(
      "https://shop.test/p/hub?cmssyPreview=1&cmssySecret=new",
    );
    expect(location.reload).not.toHaveBeenCalled();
  });

  it("still reloads when the frame may not store anything", () => {
    const { view, location } = frame("https://shop.test/p/hub?cmssyPreview=1");
    Object.assign(view, {
      sessionStorage: {
        setItem: () => {
          throw new Error("denied");
        },
      },
    });

    reloadSavedPreview(view, EDITOR);

    expect(location.reload).toHaveBeenCalledTimes(1);
  });
});

describe("savedPreviewUrl", () => {
  it("swaps only the credential and keeps every other parameter", () => {
    expect(
      savedPreviewUrl(
        "https://shop.test/p/hub?a=1&cmssySecret=old&cmssyPreview=1",
        "new",
      ),
    ).toBe("https://shop.test/p/hub?a=1&cmssySecret=new&cmssyPreview=1");
    expect(savedPreviewUrl("https://shop.test/p/hub?a=1")).toBe(
      "https://shop.test/p/hub?a=1",
    );
  });
});
