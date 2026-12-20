import { useEffect, useRef } from "react";
import type { InvisibleBlock } from "@cmssy/core";
import { blockPaint, isAnimatingIn } from "./invisible-blocks";

const DWELL_MS = 1500;
const CONFIRM_MS = 3000;
const VISIBLE_FRACTION = 0.35;
const SWEEP_MS = 2000;

export function useInvisibleBlocks(
  enabled: boolean,
  blocksKey: string,
  report: (blocks: InvisibleBlock[]) => void,
): void {
  const reportRef = useRef(report);
  reportRef.current = report;

  useEffect(() => {
    if (!enabled) return;
    if (typeof document === "undefined") return;
    if (typeof IntersectionObserver === "undefined") return;

    const timers = new Map<Element, ReturnType<typeof setTimeout>>();
    const observed = new WeakSet<Element>();
    const inView = new WeakSet<Element>();
    const suspects = new WeakSet<Element>();
    const deferred = new WeakSet<Element>();
    const invisible = new Map<string, InvisibleBlock>();
    let reported = "";

    const flush = () => {
      const blocks = [...invisible.values()];
      const key = blocks
        .map((block) => `${block.blockId}:${block.blockType}:${block.reason}`)
        .sort()
        .join("|");
      if (key === reported) return;
      reported = key;
      reportRef.current(blocks);
    };

    const schedule = (el: Element, delay: number) => {
      timers.set(
        el,
        setTimeout(() => {
          timers.delete(el);
          judge(el);
        }, delay),
      );
    };

    const judge = (el: Element) => {
      const blockId = el.getAttribute("data-block-id");
      const blockType = el.getAttribute("data-block-type");
      if (!el.isConnected || !blockId || !blockType) return;
      const paint = blockPaint(el);
      if (paint === "painted") {
        deferred.delete(el);
        suspects.delete(el);
        invisible.delete(blockId);
        flush();
        return;
      }
      if (!suspects.has(el) || isAnimatingIn(el)) {
        suspects.add(el);
        schedule(el, CONFIRM_MS);
        return;
      }
      invisible.set(blockId, { blockId, blockType, reason: paint });
      flush();
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const pending = timers.get(entry.target);
          if (
            !entry.isIntersecting ||
            entry.intersectionRatio < VISIBLE_FRACTION
          ) {
            if (pending) {
              clearTimeout(pending);
              timers.delete(entry.target);
            }
            deferred.delete(entry.target);
            inView.delete(entry.target);
            suspects.delete(entry.target);
            continue;
          }
          inView.add(entry.target);
          if (pending) continue;
          schedule(entry.target, DWELL_MS);
        }
      },
      { threshold: VISIBLE_FRACTION },
    );

    // Equal-height tabs can switch without crossing an intersection
    // threshold. Recheck affected blocks without delaying pending checks.
    const visibility = new MutationObserver((changes) => {
      const changed = new Set<Element>();
      const switching = new Set<Element>();
      for (const { target, oldValue } of changes) {
        if (!(target instanceof Element)) continue;
        if (
          (oldValue === "true") ===
          (target.getAttribute("aria-hidden") === "true")
        )
          continue;
        switching.add(target);
        for (const child of target.querySelectorAll("[data-block-id]")) {
          if (inView.has(child)) changed.add(child);
        }
        for (let el: Element | null = target; el; el = el.parentElement) {
          if (inView.has(el)) changed.add(el);
        }
      }
      for (const el of changed) {
        if (timers.has(el)) {
          if (!suspects.has(el)) {
            if (deferred.has(el) && blockPaint(el) === "painted")
              deferred.delete(el);
            continue;
          }
          // A real recovery always ends the suspicion. Allow only one
          // speculative extension until a real sample paints or we leave
          // the viewport, so a repeating transition cannot starve the check.
          if (blockPaint(el) === "painted") {
            deferred.delete(el);
          } else {
            if (deferred.has(el) || blockPaint(el, switching) !== "painted")
              continue;
            deferred.add(el);
          }
          clearTimeout(timers.get(el));
        }
        suspects.delete(el);
        schedule(el, DWELL_MS);
      }
    });
    visibility.observe(document.documentElement, {
      subtree: true,
      attributeFilter: ["aria-hidden"],
      attributeOldValue: true,
    });

    const sweep = () => {
      const present = new Set<string>();
      for (const el of document.querySelectorAll("[data-block-id]")) {
        if (!observed.has(el)) {
          observed.add(el);
          observer.observe(el);
        }
        const blockId = el.getAttribute("data-block-id");
        if (!blockId) continue;
        present.add(blockId);
        const reported = invisible.get(blockId);
        // CSS can finish a fade between ARIA changes. A successful
        // sample breaks the confirmation even before the first report.
        if (reported || suspects.has(el) || deferred.has(el)) {
          const paint = blockPaint(el);
          if (paint === "painted") {
            deferred.delete(el);
            suspects.delete(el);
            invisible.delete(blockId);
          } else if (reported) {
            invisible.set(blockId, { ...reported, reason: paint });
          }
        }
      }
      for (const blockId of [...invisible.keys()]) {
        if (!present.has(blockId)) invisible.delete(blockId);
      }
      flush();
    };

    sweep();
    const interval = setInterval(sweep, SWEEP_MS);

    return () => {
      visibility.disconnect();
      observer.disconnect();
      for (const timer of timers.values()) clearTimeout(timer);
      clearInterval(interval);
    };
  }, [enabled, blocksKey]);
}
