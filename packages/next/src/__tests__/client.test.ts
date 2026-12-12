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
