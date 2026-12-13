import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn(), replace: vi.fn() };
const replaceState = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useCallback: <T,>(callback: T) => callback,
}));
vi.mock("@cmssy/react/client", () => ({ CmssyRecordPreview: () => null }));

import { CmssyRecordPreview } from "../client";

const HERE = "https://shop.test/p/hub?cmssyPreview=1&cmssySecret=old";
const DRAFT = `${HERE}&cmssyDraft=abc&cmssyDraftToken=1.ab`;

interface Passed {
  editorOrigin?: string;
  refresh: (url: string) => void;
  navigate: (url: string, options: { refresh: boolean; from: string }) => void;
  applied?: { id: string; digest: string | null; fields: string[] };
}

function passed(
  props: { editorOrigin?: string; applied?: Passed["applied"] } = {},
  href = HERE,
): Passed {
  vi.stubGlobal("window", {
    location: { href },
    history: { replaceState },
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
  });
  const element = CmssyRecordPreview(props) as ReactElement<Passed>;
  return element.props;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  router.refresh.mockClear();
  router.replace.mockClear();
  replaceState.mockClear();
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

  it("fetches once per draft when several arrive in a row", () => {
    const { navigate } = passed();

    navigate(DRAFT, { refresh: false, from: HERE });
    navigate(`${DRAFT}2`, { refresh: false, from: DRAFT });
    vi.runAllTimers();

    expect(replaceState.mock.calls.map((call) => call[2])).toEqual([
      DRAFT,
      `${DRAFT}2`,
    ]);
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it("hands on what the server render applied", () => {
    const applied = { id: "a", digest: "d1", fields: ["title"] };

    expect(passed({ applied }).applied).toBe(applied);
    expect(passed().applied).toBeUndefined();
  });
});
