// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, act, cleanup } from "@testing-library/react";
import type { InvisibleBlock } from "@cmssy/core";
import { useInvisibleBlocks } from "../bridge/use-invisible-blocks";

type Entry = {
  target: Element;
  isIntersecting: boolean;
  intersectionRatio: number;
};

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  private readonly callback: (entries: Entry[]) => void;
  readonly targets: Element[] = [];

  constructor(callback: (entries: Entry[]) => void) {
    this.callback = callback;
    FakeIntersectionObserver.instances.push(this);
  }

  observe(target: Element) {
    this.targets.push(target);
  }

  disconnect() {
    this.targets.length = 0;
  }

  enter(target: Element, intersectionRatio = 1) {
    this.callback([{ target, isIntersecting: true, intersectionRatio }]);
  }

  leave(target: Element) {
    this.callback([{ target, isIntersecting: false, intersectionRatio: 0 }]);
  }
}

const DWELL_MS = 1500;
const CONFIRM_MS = 3000;
const SETTLED_MS = DWELL_MS + CONFIRM_MS;

function animation(endTime: number, playState: AnimationPlayState = "running") {
  return {
    playState,
    effect: { getComputedTiming: () => ({ endTime }) },
  } as unknown as Animation;
}

function animate(el: Element, animations: () => Animation[]) {
  (el as Element & { getAnimations: () => Animation[] }).getAnimations =
    animations;
}

function Probe({ report }: { report: (blocks: InvisibleBlock[]) => void }) {
  useInvisibleBlocks(true, "b1:hero", report);
  return null;
}

function blockMarkup(style: string) {
  const host = document.createElement("div");
  host.setAttribute("data-block-id", "b1");
  host.setAttribute("data-block-type", "hero");
  host.innerHTML = `<div style="${style}"><h1>Real tool</h1></div>`;
  document.body.appendChild(host);
  return host;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeIntersectionObserver.instances.length = 0;
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useInvisibleBlocks", () => {
  it("reports a block that has been in view and still paints nothing", () => {
    const block = blockMarkup("opacity:0");
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(block));
    act(() => vi.advanceTimersByTime(SETTLED_MS));

    expect(report).toHaveBeenCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);
  });

  it("reports a block that rendered nothing at all", () => {
    const host = document.createElement("div");
    host.setAttribute("data-block-id", "b1");
    host.setAttribute("data-block-type", "product-grid");
    document.body.appendChild(host);
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(host));
    act(() => vi.advanceTimersByTime(SETTLED_MS));

    expect(
      report,
      "a block whose component returned null is the case the editor most needs to name",
    ).toHaveBeenCalledWith([
      { blockId: "b1", blockType: "product-grid", reason: "empty" },
    ]);
  });

  it("re-reports an empty block as transparent once it renders unpainted copy", () => {
    const host = document.createElement("div");
    host.setAttribute("data-block-id", "b1");
    host.setAttribute("data-block-type", "hero");
    document.body.appendChild(host);
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(host));
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    host.innerHTML = `<div style="opacity:0"><h1>Real tool</h1></div>`;
    act(() => vi.advanceTimersByTime(2000));

    expect(report).toHaveBeenLastCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);
  });

  it("says nothing about a block that never came into view", () => {
    blockMarkup("opacity:0");
    const report = vi.fn();
    render(<Probe report={report} />);

    act(() => vi.advanceTimersByTime(DWELL_MS * 4));

    expect(report).not.toHaveBeenCalled();
  });

  it("holds its judgement while the block is still animating in", () => {
    const block = blockMarkup("opacity:0");
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(block));
    act(() => vi.advanceTimersByTime(DWELL_MS - 100));
    block.querySelector<HTMLElement>("div")!.style.opacity = "1";
    act(() => vi.advanceTimersByTime(200));

    expect(report).not.toHaveBeenCalled();
  });

  it("does not report a block whose entry animation finishes after the first look", () => {
    const block = blockMarkup("opacity:0");
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(block));
    act(() => vi.advanceTimersByTime(DWELL_MS + 1000));
    expect(report).not.toHaveBeenCalled();

    block.querySelector<HTMLElement>("div")!.style.opacity = "1";
    act(() => vi.advanceTimersByTime(CONFIRM_MS * 3));

    expect(report).not.toHaveBeenCalled();
  });

  it("waits out a running entry animation, then reports the block if it stays hidden", () => {
    const block = blockMarkup("opacity:0");
    let running = [animation(8000)];
    animate(block, () => running);
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(block));
    act(() => vi.advanceTimersByTime(SETTLED_MS + CONFIRM_MS * 2));
    expect(report).not.toHaveBeenCalled();

    running = [];
    act(() => vi.advanceTimersByTime(CONFIRM_MS));

    expect(report).toHaveBeenCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);
  });

  it("does not let an endless decorative animation hide an entry animation that never ran", () => {
    const block = blockMarkup("opacity:0");
    animate(block, () => [animation(Number.POSITIVE_INFINITY)]);
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(block));
    act(() => vi.advanceTimersByTime(SETTLED_MS));

    expect(report).toHaveBeenCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);
  });

  it("starts the confirmation over when the block leaves the viewport in between", () => {
    const block = blockMarkup("opacity:0");
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(block));
    act(() => vi.advanceTimersByTime(DWELL_MS + 1000));
    act(() => observer.leave(block));
    act(() => observer.enter(block));
    act(() => vi.advanceTimersByTime(DWELL_MS));
    expect(report).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(CONFIRM_MS));
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("does not confirm a stale suspect after its panel deactivates and reopens", async () => {
    const block = blockMarkup("opacity:0");
    const panel = block.querySelector("div")!;
    panel.setAttribute("role", "tabpanel");
    const report = vi.fn();
    render(<Probe report={report} />);
    act(() => FakeIntersectionObserver.instances[0]!.enter(block));
    act(() => vi.advanceTimersByTime(2000));
    await act(async () => {
      panel.setAttribute("aria-hidden", "true");
    });
    act(() => vi.advanceTimersByTime(2400));
    await act(async () => {
      panel.removeAttribute("aria-hidden");
    });
    act(() => vi.advanceTimersByTime(300));
    panel.style.opacity = "1";
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    expect(report).not.toHaveBeenCalled();
  });

  it("lets a reactivated panel settle when ARIA changes before the fade ends", async () => {
    const block = blockMarkup("opacity:0");
    const panel = document.createElement("div");
    panel.setAttribute("role", "tabpanel");
    block.firstElementChild!.before(panel);
    panel.appendChild(block.lastElementChild!);
    const report = vi.fn();
    render(<Probe report={report} />);
    act(() => FakeIntersectionObserver.instances[0]!.enter(block));
    act(() => vi.advanceTimersByTime(2000));
    panel.style.opacity = "0.95";
    await act(async () => {
      panel.setAttribute("aria-hidden", "true");
    });
    act(() => vi.advanceTimersByTime(50));
    panel.style.opacity = "0";
    act(() => vi.advanceTimersByTime(2350));
    panel.style.opacity = "1";
    await act(async () => {
      panel.removeAttribute("aria-hidden");
    });
    act(() => vi.advanceTimersByTime(300));
    panel.querySelector("div")!.style.opacity = "1";
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    expect(report).not.toHaveBeenCalled();
  });

  it.each([0, 100, 2100])(
    "drops confirmation when a panel outweighs the hidden caption after %d ms",
    async (delay) => {
      const block = blockMarkup("opacity:0");
      const panel = document.createElement("section");
      panel.innerHTML = "<p>Example</p><p>Code</p>";
      panel.setAttribute("aria-hidden", "true");
      panel.style.opacity = "0";
      block.appendChild(panel);
      const report = vi.fn();
      render(<Probe report={report} />);
      act(() => FakeIntersectionObserver.instances[0]!.enter(block));
      act(() => vi.advanceTimersByTime(2000));
      await act(async () => {
        if (!delay) panel.style.opacity = "1";
        panel.removeAttribute("aria-hidden");
      });
      act(() => vi.advanceTimersByTime(delay));
      panel.style.opacity = "1";
      act(() => vi.advanceTimersByTime(2400 - delay));
      await act(async () => {
        panel.style.opacity = "0";
        panel.setAttribute("aria-hidden", "true");
      });
      act(() => vi.advanceTimersByTime(300));
      await act(async () => {
        panel.style.opacity = "1";
        panel.removeAttribute("aria-hidden");
      });
      act(() => vi.advanceTimersByTime(SETTLED_MS));
      expect(report).not.toHaveBeenCalled();
    },
  );

  it("excludes the outgoing panel when assessing a switch between samples", async () => {
    const block = blockMarkup("");
    block.innerHTML = `
      <small style="opacity:0">Caption</small>
      <section aria-hidden="true" style="opacity:0"><p>A</p><p>A</p></section>
      <div style="opacity:0">
        <section style="opacity:0"><p>B</p><p>B</p><p>B</p><p>B</p></section>
      </div>`;
    const [a, b] = Array.from(block.querySelectorAll("section"));
    const report = vi.fn();
    render(<Probe report={report} />);
    act(() => FakeIntersectionObserver.instances[0]!.enter(block));
    act(() => vi.advanceTimersByTime(2100));
    await act(async () => {
      a!.removeAttribute("aria-hidden");
      b!.setAttribute("aria-hidden", "true");
    });
    act(() => vi.advanceTimersByTime(200));
    a!.style.opacity = "1";
    act(() => vi.advanceTimersByTime(1600));
    await act(async () => {
      a!.style.opacity = "0";
      a!.setAttribute("aria-hidden", "true");
      b!.removeAttribute("aria-hidden");
    });
    act(() => vi.advanceTimersByTime(800));
    b!.parentElement!.style.opacity = "1";
    b!.style.opacity = "1";
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    expect(report).not.toHaveBeenCalled();
  });

  it.each([1, 0.8])(
    "keeps the deadline on an ARIA-only change below a transparent wrapper at %d opacity",
    async (opacity) => {
      const block = blockMarkup("");
      block.innerHTML =
        "<h2>Title</h2><div style='opacity:0'><article><p>One</p><p>Two</p></article></div>";
      block.querySelector("article")!.style.opacity = String(opacity);
      const report = vi.fn();
      render(<Probe report={report} />);
      act(() => FakeIntersectionObserver.instances[0]!.enter(block));
      act(() => vi.advanceTimersByTime(2000));
      await act(async () => {
        block.querySelector("article")!.setAttribute("aria-hidden", "true");
      });
      act(() => vi.advanceTimersByTime(SETTLED_MS - 2000));
      expect(report).toHaveBeenLastCalledWith([
        { blockId: "b1", blockType: "hero", reason: "transparent" },
      ]);
    },
  );

  it("waits for the incoming slide to leave display none", async () => {
    const block = blockMarkup("");
    block.innerHTML =
      '<img style="opacity:0"><img style="display:none" aria-hidden="true">';
    const incoming = block.querySelectorAll("img")[1]!;
    const report = vi.fn();
    render(<Probe report={report} />);
    act(() => FakeIntersectionObserver.instances[0]!.enter(block));
    act(() => vi.advanceTimersByTime(4400));
    await act(async () => {
      incoming.removeAttribute("aria-hidden");
    });
    act(() => vi.advanceTimersByTime(300));
    incoming.style.display = "block";
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    expect(report).not.toHaveBeenCalled();
  });

  it("keeps the original deadline when the gallery itself stays transparent", async () => {
    const block = blockMarkup("");
    block.style.opacity = "0";
    block.innerHTML = '<img aria-hidden="true"><img>';
    const report = vi.fn();
    render(<Probe report={report} />);
    act(() => FakeIntersectionObserver.instances[0]!.enter(block));
    act(() => vi.advanceTimersByTime(2000));
    await act(async () => {
      block.firstElementChild!.setAttribute("aria-hidden", "false");
    });
    act(() => vi.advanceTimersByTime(SETTLED_MS - 2000));
    expect(report).toHaveBeenLastCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);
  });

  it("renews the allowance when a sweep sees actual recovery during dwell", async () => {
    const block = blockMarkup("opacity:0");
    const panel = document.createElement("section");
    panel.innerHTML = "<p>Example</p><p>Code</p>";
    panel.setAttribute("aria-hidden", "true");
    panel.style.opacity = "0";
    block.appendChild(panel);
    const report = vi.fn();
    render(<Probe report={report} />);
    act(() => FakeIntersectionObserver.instances[0]!.enter(block));
    act(() => vi.advanceTimersByTime(1800));
    await act(async () => {
      panel.removeAttribute("aria-hidden");
    });
    act(() => vi.advanceTimersByTime(100));
    panel.style.opacity = "1";
    act(() => vi.advanceTimersByTime(900));
    panel.style.opacity = "0";
    await act(async () => {
      panel.setAttribute("aria-hidden", "true");
    });
    act(() => vi.advanceTimersByTime(3400));
    await act(async () => {
      panel.removeAttribute("aria-hidden");
    });
    act(() => vi.advanceTimersByTime(300));
    panel.style.opacity = "1";
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    expect(report).not.toHaveBeenCalled();
  });

  it("bounds speculative delays from repeatedly opening hidden tooltips", async () => {
    const block = blockMarkup("opacity:0");
    block.firstElementChild!.innerHTML = "<p>A</p><p>B</p><p>C</p>";
    const tip = document.createElement("span");
    tip.textContent = "Tip";
    tip.style.display = "none";
    tip.setAttribute("aria-hidden", "true");
    block.appendChild(tip);
    const report = vi.fn();
    render(<Probe report={report} />);
    act(() => FakeIntersectionObserver.instances[0]!.enter(block));
    for (let i = 0; i < 4; i++) {
      act(() => vi.advanceTimersByTime(2700));
      await act(async () => {
        tip.removeAttribute("aria-hidden");
      });
      tip.style.display = "block";
      act(() => vi.advanceTimersByTime(300));
      tip.style.display = "none";
      await act(async () => {
        tip.setAttribute("aria-hidden", "true");
      });
    }
    expect(report).toHaveBeenLastCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);
  });

  it("does not postpone diagnosis while decorative ARIA changes repeat", async () => {
    const block = blockMarkup("opacity:0");
    const icon = document.createElement("i");
    block.appendChild(icon);
    const report = vi.fn();
    render(<Probe report={report} />);
    act(() => FakeIntersectionObserver.instances[0]!.enter(block));
    for (let n = 0; n < 5; n++) {
      act(() => vi.advanceTimersByTime(1000));
      await act(async () => {
        icon.setAttribute("aria-hidden", String(n % 2 === 0));
      });
    }
    expect(report).toHaveBeenLastCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);
  });

  it("rechecks an in-view block inside a reactivated ancestor panel", async () => {
    const block = blockMarkup("");
    const panel = document.createElement("div");
    panel.style.opacity = "0";
    panel.setAttribute("aria-hidden", "true");
    document.body.appendChild(panel);
    panel.appendChild(block);
    const report = vi.fn();
    render(<Probe report={report} />);
    act(() => FakeIntersectionObserver.instances[0]!.enter(block));
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    expect(report).not.toHaveBeenCalled();
    await act(async () => {
      panel.removeAttribute("aria-hidden");
    });
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    expect(report).toHaveBeenLastCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);
  });

  it("rechecks a reactivated panel without a viewport change", async () => {
    const block = blockMarkup("visibility:hidden");
    const panel = block.querySelector("div")!;
    panel.setAttribute("role", "tabpanel");
    const report = vi.fn();
    render(<Probe report={report} />);
    act(() => FakeIntersectionObserver.instances[0]!.enter(block));
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    expect(report).toHaveBeenLastCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);

    await act(async () => {
      panel.setAttribute("aria-hidden", "true");
    });
    act(() => vi.advanceTimersByTime(2000));
    expect(report).toHaveBeenLastCalledWith([]);

    await act(async () => {
      panel.setAttribute("aria-hidden", "false");
    });
    act(() => vi.advanceTimersByTime(SETTLED_MS - 1));
    expect(report).toHaveBeenLastCalledWith([]);
    act(() => vi.advanceTimersByTime(1));
    expect(report).toHaveBeenLastCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);

    act(() => FakeIntersectionObserver.instances[0]!.leave(block));
    await act(async () => {
      panel.setAttribute("aria-hidden", "true");
    });
    act(() => vi.advanceTimersByTime(2000));
    await act(async () => {
      panel.setAttribute("aria-hidden", "false");
    });
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    expect(report).toHaveBeenLastCalledWith([]);
  });

  it("withdraws a report once the block paints", () => {
    const block = blockMarkup("opacity:0");
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(block));
    act(() => vi.advanceTimersByTime(SETTLED_MS));
    expect(report).toHaveBeenLastCalledWith([
      { blockId: "b1", blockType: "hero", reason: "transparent" },
    ]);

    block.querySelector<HTMLElement>("div")!.style.opacity = "1";
    act(() => vi.advanceTimersByTime(2000));

    expect(report).toHaveBeenLastCalledWith([]);
  });

  it("drops the timer when the block slips below the dwell fraction while still touching the viewport", () => {
    const block = blockMarkup("opacity:0");
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(block, 0.9));
    act(() => vi.advanceTimersByTime(DWELL_MS - 100));
    act(() => observer.enter(block, 0.1));
    act(() => vi.advanceTimersByTime(DWELL_MS));

    expect(report).not.toHaveBeenCalled();
  });

  it("drops the timer when the block leaves the viewport before it settles", () => {
    const block = blockMarkup("opacity:0");
    const report = vi.fn();
    render(<Probe report={report} />);

    const observer = FakeIntersectionObserver.instances[0]!;
    act(() => observer.enter(block));
    act(() => vi.advanceTimersByTime(DWELL_MS - 100));
    act(() => observer.leave(block));
    act(() => vi.advanceTimersByTime(DWELL_MS));

    expect(report).not.toHaveBeenCalled();
  });
});
