import { describe, it, expect, expectTypeOf, vi } from "vitest";
import type { ResolvedMedia } from "@cmssy/types";
import {
  defineBlock,
  buildBlockMap,
  blocksToSchemas,
  blocksToMeta,
  type BlockProps,
} from "../registry";
import { fields } from "@cmssy/core";
import { PROTOCOL_VERSION, isProtocolCompatible } from "@cmssy/core";

const Dummy = () => null;

describe("defineBlock showWhen targets", () => {
  function warningsOf(define: () => unknown): string[] {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      define();
      return warn.mock.calls.map((call) => String(call[0]));
    } finally {
      warn.mockRestore();
    }
  }

  it("stays quiet for conditions on siblings", () => {
    expect(
      warningsOf(() =>
        defineBlock({
          type: "feature",
          props: {
            layout: fields.select({ options: ["wide", "narrow"] }),
            note: fields.text({ showWhen: { field: "layout", equals: "wide" } }),
            image: fields.object({
              itemSchema: {
                src: fields.media(),
                size: fields.select({
                  options: ["sm", "lg"],
                  showWhen: { field: "src", notEmpty: true },
                }),
              },
            }),
          },
          component: Dummy,
        }),
      ),
    ).toEqual([]);
  });

  it("warns, without throwing, on a field that does not exist, naming the block, field and key", () => {
    expect(
      warningsOf(() =>
        defineBlock({
          type: "feature",
          props: {
            caption: fields.text({
              showWhen: { field: "imgae", notEmpty: true },
            }),
          },
          component: Dummy,
        }),
      ),
    ).toEqual([
      'cmssy: block "feature" field "caption" has showWhen on "imgae", which is not a field next to it',
    ]);
  });

  it("warns on a condition that reaches out of its object to a parent's field", () => {
    expect(
      warningsOf(() =>
        defineBlock({
          type: "feature",
          props: {
            layout: fields.select({ options: ["wide"] }),
            image: fields.object({
              itemSchema: {
                size: fields.text({
                  showWhen: { field: "layout", equals: "wide" },
                }),
              },
            }),
          },
          component: Dummy,
        }),
      ),
    ).toEqual([
      'cmssy: block "feature" field "image.size" has showWhen on "layout", which is not a field next to it',
    ]);
  });

  it("warns on a condition inside a repeater row on a key that is not in the row", () => {
    expect(
      warningsOf(() =>
        defineBlock({
          type: "cards",
          props: {
            items: fields.repeater({
              itemSchema: {
                title: fields.text(),
                badge: fields.text({
                  showWhen: { field: "titel", notEmpty: true },
                }),
              },
            }),
          },
          component: Dummy,
        }),
      ),
    ).toEqual([
      'cmssy: block "cards" field "items.badge" has showWhen on "titel", which is not a field next to it',
    ]);
  });

  it("warns on a field that shows on itself", () => {
    expect(
      warningsOf(() =>
        defineBlock({
          type: "loop",
          props: {
            note: fields.text({ showWhen: { field: "note", notEmpty: true } }),
          },
          component: Dummy,
        }),
      ),
    ).toEqual([
      'cmssy: block "loop" field "note" has showWhen on "note", which is not a field next to it',
    ]);
  });

  it("warns on a sibling on another tab, which the editor never reads the condition from", () => {
    expect(
      warningsOf(() =>
        defineBlock({
          type: "feature",
          props: {
            fullWidth: fields.boolean({ tab: "style" }),
            caption: fields.text({
              showWhen: { field: "fullWidth", equals: true },
            }),
          },
          component: Dummy,
        }),
      ),
    ).toEqual([
      'cmssy: block "feature" field "caption" has showWhen on "fullWidth", which is on the style tab, not the content tab',
    ]);
  });
});

describe("defineBlock", () => {
  it("returns the definition unchanged", () => {
    const props = { heading: fields.text({ required: true }) };
    const Typed = ({ content }: BlockProps<typeof props>) => content.heading;

    const block = defineBlock({
      type: "typed",
      label: "Typed",
      props,
      component: Typed,
    });

    expect(block.type).toBe("typed");
    expect(block.label).toBe("Typed");
    expect(block.component).toBe(Typed);
  });
});

describe("the schema types the content", () => {
  it("gives a required field a required key, and everything else an optional one", () => {
    const _props = {
      headline: fields.text({ required: true }),
      subtitle: fields.text(),
      columns: fields.number(),
      featured: fields.boolean(),
    };

    expectTypeOf<BlockProps<typeof _props>["content"]>().toEqualTypeOf<{
      headline: string;
      subtitle?: string;
      columns?: number;
      featured?: boolean;
    }>();
  });

  it("narrows a select to its own options, and a media field by `multiple`", () => {
    const _props = {
      align: fields.select({ options: ["left", "center"], required: true }),
      tags: fields.multiselect({ options: ["new", "sale"], required: true }),
      cover: fields.media({ required: true }),
      gallery: fields.media({ multiple: true, required: true }),
    };
    type Content = BlockProps<typeof _props>["content"];

    expectTypeOf<Content["align"]>().toEqualTypeOf<"left" | "center">();
    expectTypeOf<Content["tags"]>().toEqualTypeOf<("new" | "sale")[]>();
    expectTypeOf<Content["cover"]>().toEqualTypeOf<ResolvedMedia>();
    expectTypeOf<Content["gallery"]>().toEqualTypeOf<ResolvedMedia[]>();
  });

  it("gives a repeater the shape of one row", () => {
    const _props = {
      items: fields.repeater({
        required: true,
        itemSchema: {
          label: fields.text({ required: true }),
          href: fields.url(),
        },
      }),
    };
    type Content = BlockProps<typeof _props>["content"];

    expectTypeOf<Content["items"]>().toEqualTypeOf<
      { label: string; href?: string }[]
    >();
  });

  it("REJECTS a component that reads a field the schema does not declare", () => {
    const _props = { headline: fields.text({ required: true }) };

    const Renamed = ({ content }: BlockProps<typeof _props>) =>
      // @ts-expect-error - the schema says `headline`; there is no `heading`.
      content.heading;

    expect(Renamed).toBeTypeOf("function");
  });

  it("REJECTS a hand-written content type that has drifted from the schema", () => {
    const props = {
      headline: fields.text({ required: true }),
      subtitle: fields.text(),
    };
    const Drifted = ({
      content,
    }: {
      content: { heading?: string; subtitle?: string };
    }) => content.heading ?? content.subtitle;

    // @ts-expect-error - content must be derived from props, not retyped beside it.
    const block = defineBlock({ type: "drifted", props, component: Drifted });

    expect(block.type).toBe("drifted");
  });

  it("REJECTS a loader that reads a field the schema does not declare", () => {
    const props = { slug: fields.text({ required: true }) };

    defineBlock({
      type: "loaded",
      props,
      // @ts-expect-error - `category` is not in the schema.
      loader: ({ content }) => Promise.resolve(content.category),
      component: Dummy,
    });
  });
});

describe("buildBlockMap", () => {
  it("maps type → component", () => {
    const hero = defineBlock({ type: "hero", component: Dummy, props: {} });
    const footer = defineBlock({ type: "footer", component: Dummy, props: {} });
    const map = buildBlockMap([hero, footer]);
    expect(map.hero).toBe(Dummy);
    expect(map.footer).toBe(Dummy);
  });

  it("is null-prototype so a CMS type like __proto__/toString can't resolve to a prototype member", () => {
    const map = buildBlockMap([
      defineBlock({ type: "hero", component: Dummy, props: {} }),
    ]);
    expect(Object.getPrototypeOf(map)).toBeNull();
    expect(map["toString"]).toBeUndefined();
    expect(map["__proto__"]).toBeUndefined();
  });
});

describe("blocksToSchemas", () => {
  it("derives a schema per block and defaults a field label to its key", () => {
    const schemas = blocksToSchemas([
      defineBlock({
        type: "editorial-intro",
        component: Dummy,
        props: {
          kicker: fields.text({ defaultValue: "Our services" }),
          body: fields.richText({ label: "Body" }),
        },
      }),
    ]);
    expect(schemas["editorial-intro"]!.kicker?.type).toBe("text");
    expect(schemas["editorial-intro"]!.kicker?.defaultValue).toBe(
      "Our services",
    );
    expect(schemas["editorial-intro"]!.kicker?.label).toBe("kicker");
    expect(schemas["editorial-intro"]!.body?.label).toBe("Body");
  });

  it("is null-prototype", () => {
    const schemas = blocksToSchemas([
      defineBlock({ type: "hero", component: Dummy, props: {} }),
    ]);
    expect(Object.getPrototypeOf(schemas)).toBeNull();
  });
});

describe("blocksToMeta", () => {
  it("derives label/category/icon/layoutRegions and applies the default category", () => {
    const meta = blocksToMeta(
      [
        defineBlock({
          type: "site-header",
          label: "Site Header",
          icon: "layout-panel-top",
          layoutRegions: ["header"],
          component: Dummy,
          props: {},
        }),
        defineBlock({
          type: "hero",
          label: "Hero",
          component: Dummy,
          props: {},
        }),
      ],
      { category: "kancelaria" },
    );
    expect(meta["site-header"]).toEqual({
      label: "Site Header",
      category: "kancelaria",
      icon: "layout-panel-top",
      layoutRegions: ["header"],
    });
    expect(meta.hero).toEqual({ label: "Hero", category: "kancelaria" });
  });

  it("lets a block override the default category and defaults the label to the type", () => {
    const meta = blocksToMeta(
      [
        defineBlock({
          type: "special",
          category: "custom",
          component: Dummy,
          props: {},
        }),
      ],
      { category: "kancelaria" },
    );
    expect(meta.special).toEqual({ label: "special", category: "custom" });
  });

  it("emits description when the block defines it", () => {
    const meta = blocksToMeta([
      defineBlock({
        type: "hero",
        label: "Hero",
        description: "Full-width banner; first block on a page.",
        component: Dummy,
        props: {},
      }),
    ]);
    expect(meta.hero).toEqual({
      label: "Hero",
      description: "Full-width banner; first block on a page.",
    });
  });

  it("is null-prototype", () => {
    const meta = blocksToMeta([
      defineBlock({ type: "hero", component: Dummy, props: {} }),
    ]);
    expect(Object.getPrototypeOf(meta)).toBeNull();
  });
});

describe("protocol", () => {
  it("is version 3 and compatibility-checked", () => {
    expect(PROTOCOL_VERSION).toBe(3);
    expect(isProtocolCompatible(3)).toBe(true);
    expect(isProtocolCompatible(2)).toBe(false);
  });
});

describe("the manifest serializers are @cmssy/core's, not a copy", () => {
  it("re-exports the very same functions the CLI serializes with", async () => {
    const core = await import("@cmssy/core");
    const registry = await import("../registry");

    expect(registry.blocksToSchemas).toBe(core.blocksToSchemas);
    expect(registry.blocksToMeta).toBe(core.blocksToMeta);
    expect(registry.layoutRegionsToBridge).toBe(core.layoutRegionsToBridge);
    expect(registry.propsToSchema).toBe(core.propsToSchema);
  });
});
