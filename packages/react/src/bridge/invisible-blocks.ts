import type { InvisibleReason } from "@cmssy/core";

const TRANSPARENT = 0.01;

const VISIBLE_TEXT_FRACTION = 0.5;

const MEDIA = "img,svg,video,canvas,picture,iframe";

const UNPAINTED_TEXT = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT"]);

interface Paint {
  laidOut: boolean;
  opacity: number;
}

const NOT_LAID_OUT: Paint = { laidOut: false, opacity: 0 };

function paint(node: Element | null, switching?: ReadonlySet<Element>): Paint {
  let opacity = 1;
  let current: Element | null = node;
  while (current) {
    // During confirmation, give a switching panel its full weight as
    // visible. It may have painted between samples, even if it is already
    // fading out. An unrelated icon cannot outweigh a hidden headline.
    if (switching?.has(current)) {
      // Only the switching subtree can recover. Its ancestors still
      // constrain what can paint.
      opacity = 1;
      current = current.parentElement;
      continue;
    }
    const style = getComputedStyle(current);
    if (style.display === "none") return NOT_LAID_OUT;
    if (style.visibility === "hidden") opacity = 0;
    const own = Number.parseFloat(style.opacity);
    // A hidden panel may still occupy space to keep tabs or slides the
    // same height. ARIA alone says nothing about visual presentation.
    if (current.getAttribute("aria-hidden") === "true") {
      // Visibility is inherited. An ancestor stuck in its initial state
      // can hide a perfectly ordinary decorative SVG.
      const hiddenHere =
        style.visibility === "hidden" &&
        (!current.matches(MEDIA) ||
          ((current instanceof HTMLElement || current instanceof SVGElement) &&
            current.style.visibility === "hidden") ||
          !current.parentElement ||
          getComputedStyle(current.parentElement).visibility !== "hidden");
      if (hiddenHere || own <= TRANSPARENT) return NOT_LAID_OUT;
    }
    if (Number.isFinite(own)) opacity *= own;
    if (current === document.documentElement) break;
    current = current.parentElement;
  }
  return { laidOut: true, opacity: opacity <= TRANSPARENT ? 0 : opacity };
}

export function effectiveOpacity(node: Element | null): number {
  return paint(node).opacity;
}

function holdsText(el: Element): boolean {
  for (const node of el.childNodes) {
    if (node.nodeType === 3 && node.textContent?.trim()) return true;
  }
  return false;
}

function collectCopy(block: Element): Element[] {
  const copy: Element[] = [];
  const keep = (el: Element) => {
    if (UNPAINTED_TEXT.has(el.tagName)) return;
    if (el.closest("svg")) return;
    if (holdsText(el)) copy.push(el);
  };
  keep(block);
  for (const el of block.querySelectorAll("*")) keep(el);
  return copy;
}

function collectMedia(block: Element): Element[] {
  const media: Element[] = [];
  if (block.matches(MEDIA)) media.push(block);
  for (const el of block.querySelectorAll(MEDIA)) media.push(el);
  return media;
}

function laidOut(
  elements: Element[],
  switching?: ReadonlySet<Element>,
): Paint[] {
  return elements
    .map((el) => paint(el, switching))
    .filter((state) => state.laidOut);
}

function textArea(el: Element): number {
  let total = 0;
  for (const node of el.childNodes) {
    if (node.nodeType !== 3 || !node.textContent?.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if (typeof range.getClientRects !== "function") continue;
    for (const rect of range.getClientRects()) {
      total += Math.max(0, rect.width) * Math.max(0, rect.height);
    }
  }
  return total;
}

function visibleCopyShare(
  copy: Element[],
  switching?: ReadonlySet<Element>,
): number | null {
  const states = copy
    .map((el) => ({ el, paint: paint(el, switching) }))
    .filter((state) => state.paint.laidOut)
    .map(({ el, paint }) => ({ paint, area: textArea(el) }));
  if (states.length === 0) return null;
  const total = states.reduce((sum, state) => sum + state.area, 0);
  const weight = (state: { area: number }) => (total > 0 ? state.area : 1);
  const visible = states
    .filter((state) => state.paint.opacity > TRANSPARENT)
    .reduce((sum, state) => sum + weight(state), 0);
  return visible / (total > 0 ? total : states.length);
}

function hasArea(block: Element): boolean {
  const rect = block.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export type BlockPaint = "painted" | InvisibleReason;

export function blockPaint(
  block: Element,
  switching?: ReadonlySet<Element>,
): BlockPaint {
  if (block.childElementCount === 0 && !holdsText(block) && !hasArea(block)) {
    return paint(block, switching).laidOut ? "empty" : "painted";
  }
  const share = visibleCopyShare(collectCopy(block), switching);
  if (share !== null) {
    return share >= VISIBLE_TEXT_FRACTION ? "painted" : "transparent";
  }
  const media = laidOut(collectMedia(block), switching);
  if (media.length === 0) return "painted";
  return media.some((state) => state.opacity > TRANSPARENT)
    ? "painted"
    : "transparent";
}

function settles(animation: Animation): boolean {
  if (animation.playState !== "running") return false;
  const end = animation.effect?.getComputedTiming().endTime;
  return typeof end === "number" && Number.isFinite(end);
}

export function isAnimatingIn(block: Element): boolean {
  if (typeof block.getAnimations !== "function") return false;
  return block.getAnimations({ subtree: true }).some(settles);
}
