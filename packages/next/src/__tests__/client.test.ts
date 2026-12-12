import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn(), replace: vi.fn() };

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useCallback: <T,>(callback: T) => callback,
}));
vi.mock("@cmssy/react/client", () => ({ CmssyRecordPreview: () => null }));

import { CmssyRecordPreview } from "../client";

const HERE = "https://shop.test/p/hub?cmssyPreview=1&cmssySecret=old";

interface Passed {
  editorOrigin?: string;
  refresh: (url: string) => void;
}

function passed(editorOrigin?: string): Passed {
  vi.stubGlobal("window", { location: { href: HERE } });
  const element = CmssyRecordPreview({ editorOrigin }) as ReactElement<Passed>;
  return element.props;
}

afterEach(() => {
  vi.unstubAllGlobals();
  router.refresh.mockClear();
  router.replace.mockClear();
});

describe("@cmssy/next/client CmssyRecordPreview", () => {
  it("passes the editor origin through to the record preview", () => {
    expect(passed("https://www.cmssy.dev").editorOrigin).toBe(
      "https://www.cmssy.dev",
    );
  });

  it("refreshes the route data in place when the address stays the same", () => {
    passed().refresh(HERE);

    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("moves to the address with the new credential without scrolling", () => {
    const next = "https://shop.test/p/hub?cmssyPreview=1&cmssySecret=new";

    passed().refresh(next);

    expect(router.replace.mock.calls).toEqual([[next, { scroll: false }]]);
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

describe("@cmssy/next/client CmssyRecordPreview and an unsaved draft", () => {
  interface DraftPassed {
    navigate: (
      url: string,
      options: { refresh: boolean; from: string },
    ) => void;
    applied?: { id: string; digest: string | null; fields: string[] };
  }

  function draftPassed(applied?: DraftPassed["applied"]): DraftPassed {
    vi.stubGlobal("window", { location: { href: HERE } });
    const element = CmssyRecordPreview(
      applied ? { applied } : {},
    ) as ReactElement<DraftPassed>;
    return element.props;
  }

  const DRAFT = `${HERE}&cmssyDraft=abc&cmssyDraftToken=1.ab`;

  it("shows a draft by moving to its address in place, without scrolling or asking twice", () => {
    draftPassed().navigate(DRAFT, { refresh: false, from: HERE });

    expect(router.replace.mock.calls).toEqual([[DRAFT, { scroll: false }]]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("clears a draft it is still heading to by moving back, not by refreshing the address it is on", () => {
    draftPassed().navigate(HERE, { refresh: false, from: DRAFT });

    expect(router.replace.mock.calls).toEqual([[HERE, { scroll: false }]]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("after a save moves to the clean address and then fetches it from the server again", () => {
    vi.stubGlobal("window", { location: { href: DRAFT } });
    const element = CmssyRecordPreview({}) as ReactElement<DraftPassed>;

    element.props.navigate(HERE, { refresh: true, from: DRAFT });

    expect(router.replace.mock.calls).toEqual([[HERE, { scroll: false }]]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace.mock.invocationCallOrder[0]).toBeLessThan(
      router.refresh.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("fetches the page again when the address does not change", () => {
    draftPassed().navigate(HERE, { refresh: false, from: HERE });

    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("hands on what the server render applied", () => {
    const applied = { id: "a", digest: "d1", fields: ["title"] };

    expect(draftPassed(applied).applied).toBe(applied);
    expect(draftPassed().applied).toBeUndefined();
  });
});
