// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import {
  CmssyRecordPreview,
  isCmssyRecordPreview,
} from "../components/cmssy-record-preview";

function view(search: string, framed: boolean): Window {
  const self = { location: { search } } as unknown as Window;
  Object.assign(self, { parent: framed ? ({} as Window) : self });
  return self;
}

function mount(search: string, framed: boolean) {
  window.history.replaceState(null, "", `/p/hub${search}`);
  vi.spyOn(window, "parent", "get").mockReturnValue(
    framed ? ({} as Window) : window,
  );
  return render(
    <>
      <CmssyRecordPreview />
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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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
