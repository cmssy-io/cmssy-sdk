import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn(), replace: vi.fn() };
const replaceState = vi.fn();
const hooks = vi.hoisted(() => ({
  pending: false,
  refs: [] as { current: unknown }[],
  ref: 0,
  effect: null as null | (() => void),
  effects: [] as (() => void)[],
  deps: [] as unknown[][],
}));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useCallback: <T,>(callback: T) => callback,
  useTransition: () => [hooks.pending, (run: () => void) => run()],
  useRef: <T,>(initial: T) => {
    hooks.refs[hooks.ref] ??= { current: initial };
    return hooks.refs[hooks.ref++];
  },
  useEffect: (effect: () => void, deps: unknown[] = []) => {
    hooks.deps.push(deps);
    hooks.effects.push(effect);
    hooks.effect = hooks.effects[0] ?? effect;
  },
}));
vi.mock("@cmssy/react/client", () => ({ CmssyRecordPreview: () => null }));

import { CmssyRecordPreview } from "../client";

const HERE = "https://shop.test/p/hub?cmssyPreview=1&cmssySecret=old";
const DRAFT = `${HERE}&cmssyDraft=abc&cmssyDraftToken=1.ab`;
const BARE = "https://shop.test/p/hub?cmssyPreview=1";

interface Passed {
  editorOrigin?: string;
  refresh: (url: string) => void;
  navigate: (url: string, options: { refresh: boolean; from: string }) => void;
  applied?: { id: string; digest: string | null; fields: string[] };
}

const location = { href: HERE };

function render(
  props: { editorOrigin?: string; applied?: Passed["applied"] } = {},
): Passed {
  hooks.ref = 0;
  hooks.effects = [];
  const element = CmssyRecordPreview(props) as ReactElement<Passed>;
  return element.props;
}

function passed(
  props: { editorOrigin?: string; applied?: Passed["applied"] } = {},
  href = HERE,
): Passed {
  location.href = href;
  return render(props);
}

function commit(pending: boolean, props = {}): Passed {
  hooks.pending = pending;
  const next = render(props);
  for (const effect of hooks.effects) effect();
  return next;
}

beforeEach(() => {
  vi.useFakeTimers();
  hooks.pending = false;
  hooks.refs = [];
  hooks.effect = null;
  replaceState.mockImplementation((_state: unknown, _unused: string, url: string) => {
    location.href = url;
  });
  vi.stubGlobal("window", {
    location,
    history: { replaceState },
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  router.refresh.mockClear();
  router.replace.mockClear();
  replaceState.mockReset();
});

describe("@cmssy/next/client CmssyRecordPreview", () => {
  it("passes the editor origin through to the record preview", () => {
    expect(passed({ editorOrigin: "https://www.cmssy.dev" }).editorOrigin).toBe(
      "https://www.cmssy.dev",
    );
  });

  it("fetches the route data again when the address stays the same, without touching the address", () => {
    passed().refresh(HERE);
    vi.runAllTimers();

    expect(replaceState).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("takes a new credential by rewriting the address and fetching again, never by a router navigation", () => {
    const next = "https://shop.test/p/hub?cmssyPreview=1&cmssySecret=new";

    passed().refresh(next);
    vi.runAllTimers();

    expect(replaceState.mock.calls).toEqual([[null, "", next]]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("@cmssy/next/client CmssyRecordPreview and an unsaved draft", () => {
  it("shows a draft by rewriting the address, then fetching once in a later task", () => {
    passed().navigate(DRAFT, { refresh: false, from: HERE });

    expect(replaceState.mock.calls).toEqual([[null, "", DRAFT]]);
    expect(router.refresh).not.toHaveBeenCalled();

    vi.runAllTimers();

    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("clears a draft the same way: the address without it, then one fetch", () => {
    passed({}, DRAFT).navigate(HERE, { refresh: false, from: DRAFT });
    vi.runAllTimers();

    expect(replaceState.mock.calls).toEqual([[null, "", HERE]]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("fetches once for drafts that arrive in the same task, with the last one on the address", () => {
    const { navigate } = passed();

    navigate(DRAFT, { refresh: false, from: HERE });
    navigate(`${DRAFT}2`, { refresh: false, from: DRAFT });
    vi.runAllTimers();

    expect(replaceState.mock.calls.map((call) => call[2])).toEqual([
      DRAFT,
      `${DRAFT}2`,
    ]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("holds a draft that arrives while a fetch is in flight, and shows it once that fetch settled", () => {
    const { navigate } = passed();

    navigate(DRAFT, { refresh: false, from: HERE });
    vi.runAllTimers();
    commit(true);
    navigate(`${DRAFT}2`, { refresh: false, from: DRAFT });
    navigate(`${DRAFT}3`, { refresh: false, from: DRAFT });
    vi.runAllTimers();

    expect(location.href).toBe(DRAFT);
    expect(router.refresh).toHaveBeenCalledTimes(1);

    commit(false);

    expect(location.href).toBe(`${DRAFT}3`);
    expect(router.refresh).toHaveBeenCalledTimes(1);

    vi.runAllTimers();

    expect(router.refresh).toHaveBeenCalledTimes(2);
    expect(replaceState.mock.calls.map((call) => call[2])).toEqual([
      DRAFT,
      `${DRAFT}3`,
    ]);
  });

  it("fetches again for a save that lands on the same address while a fetch is in flight", () => {
    const { refresh } = passed();

    refresh(HERE);
    vi.runAllTimers();
    commit(true);
    refresh(HERE);
    commit(false);
    vi.runAllTimers();

    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it("settles a fetch restarted over a stalled one: a later draft is shown and the address cleaned", () => {
    const { navigate } = passed();

    navigate(DRAFT, { refresh: false, from: HERE });
    vi.runAllTimers();
    commit(true);
    vi.advanceTimersByTime(11_000);
    navigate(`${DRAFT}2`, { refresh: false, from: DRAFT });
    vi.runAllTimers();
    render();
    vi.advanceTimersByTime(3_000);
    navigate(`${DRAFT}3`, { refresh: false, from: DRAFT });
    vi.runAllTimers();

    expect(router.refresh).toHaveBeenCalledTimes(2);

    commit(false);
    vi.runAllTimers();

    expect(location.href).toBe(`${DRAFT}3`);
    expect(router.refresh).toHaveBeenCalledTimes(3);

    commit(true);
    commit(false);

    expect(location.href).toBe(BARE);
  });

  it("does not wait forever for a fetch that never settles", () => {
    const { navigate } = passed();

    navigate(DRAFT, { refresh: false, from: HERE });
    vi.runAllTimers();
    commit(true);
    vi.advanceTimersByTime(10_000);
    navigate(`${DRAFT}2`, { refresh: false, from: DRAFT });
    vi.runAllTimers();

    expect(location.href).toBe(`${DRAFT}2`);
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it("hands on what the server render applied", () => {
    const applied = { id: "a", digest: "d1", fields: ["title"] };

    expect(passed({ applied }).applied).toBe(applied);
    expect(passed().applied).toBeUndefined();
  });
});

describe("@cmssy/next/client CmssyRecordPreview once a refresh settled", () => {
  it("takes the draft, its token and the preview credential off the address", () => {
    passed().navigate(DRAFT, { refresh: false, from: HERE });
    vi.runAllTimers();
    commit(true);

    expect(location.href).toBe(DRAFT);

    commit(false);

    expect(location.href).toBe(BARE);
    expect(replaceState.mock.calls.at(-1)).toEqual([null, "", BARE]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("leaves the address of a page nobody refreshed alone", () => {
    passed();
    commit(false);

    expect(replaceState).not.toHaveBeenCalled();
    expect(location.href).toBe(HERE);
  });

  it("waits for the last refresh: a draft held behind one in flight keeps its address until its own fetch settled", () => {
    const { navigate } = passed();

    navigate(DRAFT, { refresh: false, from: HERE });
    vi.runAllTimers();
    commit(true);
    navigate(`${DRAFT}2`, { refresh: false, from: DRAFT });
    commit(false);

    expect(location.href).toBe(`${DRAFT}2`);

    vi.runAllTimers();
    commit(true);
    commit(false);

    expect(location.href).toBe(BARE);
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it("does not touch the address on a render that settles nothing", () => {
    passed().navigate(DRAFT, { refresh: false, from: HERE });
    commit(false);
    vi.runAllTimers();
    commit(false);

    expect(location.href).toBe(DRAFT);
  });

  it("puts the credential it kept in memory back on the next refresh when the editor sends none", () => {
    const first = passed();
    first.navigate(DRAFT, { refresh: false, from: HERE });
    vi.runAllTimers();
    commit(true);
    const settled = commit(false);
    replaceState.mockClear();

    settled.navigate(`${BARE}&cmssyDraft=two&cmssyDraftToken=2.bb`, {
      refresh: false,
      from: BARE,
    });

    expect(replaceState.mock.calls).toEqual([
      [
        null,
        "",
        `${BARE}&cmssyDraft=two&cmssyDraftToken=2.bb&cmssySecret=old`,
      ],
    ]);
  });

  it("prefers a credential the editor sends and keeps that one", () => {
    const first = passed();
    first.refresh(`${BARE}&cmssySecret=new`);
    vi.runAllTimers();
    commit(true);
    const settled = commit(false);
    replaceState.mockClear();

    settled.refresh(BARE);

    expect(replaceState.mock.calls).toEqual([
      [null, "", `${BARE}&cmssySecret=new`],
    ]);
  });
});

describe("@cmssy/next/client CmssyRecordPreview framed outside draft mode", () => {
  const env = process.env.NODE_ENV;
  const PREVIEW = "?cmssyPreview=1&cmssySecret=old";
  const framed = (search: string, parent: unknown = {}) => {
    const view = {
      location: { href: `https://shop.test/p/hub${search}`, search },
      history: { replaceState },
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    } as Record<string, unknown>;
    view.parent = parent === "self" ? view : parent;
    vi.stubGlobal("window", view);
  };
  async function freshMount(props: Record<string, unknown>) {
    vi.resetModules();
    const fresh = await import("../client");
    hooks.ref = 0;
    hooks.refs = [];
    hooks.effects = [];
    fresh.CmssyRecordPreview(props);
    for (const effect of hooks.effects) effect();
  }
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    process.env.NODE_ENV = env;
  });

  it("says in the frame's console, in development, that the proxy did not turn draft mode on", async () => {
    framed(PREVIEW);

    await freshMount({ outsideDraftMode: true });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("createCmssyProxy");
    expect(warn.mock.calls[0]?.[0]).toContain("config.matcher");
  });

  it("stays quiet for a page that is not framed", async () => {
    framed(PREVIEW, "self");
    await freshMount({ outsideDraftMode: true });

    expect(warn).not.toHaveBeenCalled();
  });

  it("stays quiet for a framed page that is not a preview", async () => {
    framed("?cmssySecret=old");
    await freshMount({ outsideDraftMode: true });
    framed("?cmssyPreview=0&cmssySecret=old");
    await freshMount({ outsideDraftMode: true });

    expect(warn).not.toHaveBeenCalled();
  });

  it("stays quiet in draft mode", async () => {
    framed(PREVIEW);
    await freshMount({});

    expect(warn).not.toHaveBeenCalled();
  });

  it("stays quiet in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    framed(PREVIEW);
    await freshMount({ outsideDraftMode: true });

    expect(warn).not.toHaveBeenCalled();
  });

  it("does not blame the proxy for a render of the address it cleaned itself, which carries no credential", async () => {
    framed("?cmssyPreview=1");
    await freshMount({ outsideDraftMode: true });

    expect(warn).not.toHaveBeenCalled();
  });

  it("names a refresh that came back outside draft mode before it cleans that refresh's credential off the address", async () => {
    vi.resetModules();
    const fresh = await import("../client");
    const view = {
      location: { href: HERE, search: "?cmssyPreview=1&cmssySecret=old" },
      history: {
        replaceState: (_state: unknown, _unused: string, url: string) => {
          view.location.href = url;
          view.location.search = new URL(url).search;
        },
      },
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
      parent: {},
    };
    vi.stubGlobal("window", view);
    const pass = (pending: boolean, props: Record<string, unknown>) => {
      hooks.pending = pending;
      hooks.ref = 0;
      hooks.effects = [];
      const element = fresh.CmssyRecordPreview(props) as ReactElement<Passed>;
      for (const effect of hooks.effects) effect();
      return element.props;
    };
    hooks.refs = [];

    pass(false, {}).refresh(HERE);
    vi.runAllTimers();
    pass(true, {});
    pass(false, { outsideDraftMode: true });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(view.location.href).toBe(BARE);
  });

  it("names it too when the page was already outside draft mode before that refresh", async () => {
    vi.resetModules();
    const fresh = await import("../client");
    const view = {
      location: { href: BARE, search: "?cmssyPreview=1" },
      history: {
        replaceState: (_state: unknown, _unused: string, url: string) => {
          view.location.href = url;
          view.location.search = new URL(url).search;
        },
      },
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
      parent: {},
    };
    vi.stubGlobal("window", view);
    let before: unknown[] = [];
    const pass = (pending: boolean) => {
      hooks.pending = pending;
      hooks.ref = 0;
      hooks.effects = [];
      hooks.deps = [];
      const element = fresh.CmssyRecordPreview({
        outsideDraftMode: true,
      }) as ReactElement<Passed>;
      hooks.effects.forEach((effect, index) => {
        const deps = hooks.deps[index] ?? [];
        const last = (before[index] as unknown[] | undefined) ?? null;
        if (!last || deps.some((dep, at) => dep !== last[at])) effect();
      });
      before = hooks.deps;
      return element.props;
    };
    hooks.refs = [];

    pass(false).refresh(`${BARE}&cmssySecret=expired`);
    vi.runAllTimers();
    pass(true);

    expect(warn).not.toHaveBeenCalled();

    pass(false);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(view.location.href).toBe(BARE);
  });

  it("does not hand the flag on to the record preview", () => {
    framed("");
    hooks.ref = 0;
    const element = CmssyRecordPreview({
      outsideDraftMode: true,
    }) as ReactElement<Record<string, unknown>>;

    expect(element.props).not.toHaveProperty("outsideDraftMode");
  });
});
