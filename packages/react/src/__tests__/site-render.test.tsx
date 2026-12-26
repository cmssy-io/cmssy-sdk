import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CMSSY_EDIT_TOKEN_HEADER,
  fields,
  mintCmssyEditToken,
  type FetchLike,
} from "@cmssy/core";
import { createSite, defineBlock } from "../index";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function fixture() {
  const calls: {
    variables: Record<string, unknown>;
    headers: Record<string, string>;
    cache?: string;
  }[] = [];
  const fetch: FetchLike = async (_url, init) => {
    const { variables } = JSON.parse(init.body);
    calls.push({
      variables,
      headers: init.headers,
      cache: (init as RequestInit).cache,
    });
    const contact = {
      id: "b1",
      type: "contact",
      content: {
        en: { ui: { formId: "one" } },
        "es-419": { ui: { formId: "spanish" } },
      },
      advanced: { confirm: "two" },
      order: 1,
      isActive: true,
    };
    const published = [contact, { id: "ok", type: "normal", content: {} }];
    const get = {
      id: "p",
      slug: "/about",
      publishedBlocks: published,
      blocks: variables.devPreview
        ? [{ id: "overlay", type: "normal", content: {} }]
        : published,
      devPreviewApplied: !!variables.devPreview,
    };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          public: {
            siteConfig: {
              workspaceId: "demo",
              defaultLanguage: "en",
              enabledLanguages: ["en", "pl", "es-419"],
            },
            page: {
              get,
              layouts: [
                { region: "header", blocks: [{ ...contact, id: "top" }] },
              ],
            },
            form: {
              get: { id: variables.formId, name: "Form " + variables.formId },
            },
          },
        },
      }),
    };
  };
  const failedComponent = vi.fn(() => <div>missing data</div>);
  const blocks = [
    defineBlock({
      type: "contact",
      props: {
        ui: fields.object({ itemSchema: { formId: fields.form() } }),
        confirm: fields.form({ tab: "advanced" }),
      },
      component: failedComponent,
    }),
    defineBlock({
      type: "normal",
      props: {
        formId: fields.form(),
        confirm: fields.form({ tab: "advanced" }),
      },
      component: () => <div>healthy</div>,
    }),
  ];
  return {
    options: {
      org: "acme",
      workspaceSlug: "marketing",
      draftSecret: "local",
      blocks,
      fetch,
    },
    calls,
    failedComponent,
  };
}

describe("site rendering", () => {
  it("loads the regional form once for both the page and header", async () => {
    const { options, calls } = fixture();
    const route = await createSite(options).resolve({ path: ["es-419", "about"] });
    expect(route?.locale).toBe("es-419");
    expect(calls.map((call) => call.variables.formId).filter(Boolean).sort())
      .toEqual(["spanish", "two"]);
  });

  it("suppresses failed page and layout blocks without serializing the exception in published data", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { options, failedComponent } = fixture();
    const site = createSite({
      ...options,
      loaders: {
        contact: () => {
          throw new Error("private diagnostic");
        },
      },
    });
    const route = await site.resolve({ path: ["about"] });
    if (!route) throw new Error("Missing route");
    const html = renderToStaticMarkup(
      <>
        <route.Content />
        <route.Region name="header" />
      </>,
    );
    expect(html).toContain("healthy");
    expect(failedComponent).not.toHaveBeenCalled();
    expect(JSON.stringify(route)).not.toContain("private diagnostic");
    const preview = await site.load({ path: ["about"], preview: true });
    expect(JSON.stringify(preview.blockData.b1)).toContain(
      "private diagnostic",
    );
  });

  it("resolves folded two-letter keys and neighboring forms without changing loader content", async () => {
    const { options } = fixture();
    const site = createSite({
      ...options,
      loaders: {
        normal: ({ context, content }) => ({
          forms: Object.values(context?.forms ?? {})
            .map((form) => form.name)
            .sort(),
          ui: content.ui,
        }),
      },
    });
    const draft = await site.load({ path: ["pl", "about"], preview: true });
    expect(draft.blockData.ok).toMatchObject({
      forms: ["Form one", "Form two"],
    });
    const token = await mintCmssyEditToken("local", { page: "/about" });
    const response = await site.blockData(
      new Request("https://site.test/api/cmssy/block-data", {
        method: "POST",
        headers: { [CMSSY_EDIT_TOKEN_HEADER]: token },
        body: JSON.stringify({
          page: { slug: "/about" },
          locale: "pl",
          defaultLocale: "en",
          blocks: [
            {
              id: "b1",
              type: "contact",
              content: { ui: { formId: "three" } },
              advanced: { confirm: "four" },
            },
            { id: "ok", type: "normal", content: { ui: { text: "Hello" } } },
          ],
        }),
      }),
    );
    expect(await response.json()).toEqual({
      data: {
        ok: { forms: ["Form four", "Form three"], ui: { text: "Hello" } },
      },
      errors: {},
    });
  });

  it.each(["relations", "loader"])(
    "stops cancelled refreshes during %s",
    async (step) => {
      const { options } = fixture();
      const controller = new AbortController();
      const loader = vi.fn(async () => {
        if (step === "loader") controller.abort();
        return "late";
      });
      let resolved = false;
      const site = createSite({
        ...options,
        blocks: [
          defineBlock({
            type: "feature",
            props: {
              pick: fields.relation({ model: "product", multiple: true }),
            },
            component: () => null,
          }),
        ],
        loaders: { feature: loader },
        fetch: async (url, init) => {
          if (JSON.parse(init.body).query.includes("recordsByIds")) {
            resolved = true;
            if (step === "relations") controller.abort();
            init.signal?.throwIfAborted();
            return {
              ok: true,
              status: 200,
              json: async () => ({
                data: { public: { model: { recordsByIds: [] } } },
              }),
            };
          }
          return options.fetch(url, init);
        },
      });
      const token = await mintCmssyEditToken("local", { page: "/about" });
      const refresh = site.blockData(
        new Request("https://site.test/api/cmssy/block-data", {
          method: "POST",
          signal: controller.signal,
          headers: { [CMSSY_EDIT_TOKEN_HEADER]: token },
          body: JSON.stringify({
            page: { slug: "/about" },
            locale: "en",
            defaultLocale: "en",
            blocks: [
              { id: "b1", type: "feature", content: { pick: ["record"] } },
            ],
          }),
        }),
      );
      await expect(refresh).rejects.toMatchObject({ name: "AbortError" });
      expect(resolved).toBe(true);
      expect(loader).toHaveBeenCalledTimes(step === "loader" ? 1 : 0);
    },
  );

  it("stops a superseded editor refresh during the first batch of forms", async () => {
    const { options } = fixture();
    const controller = new AbortController();
    const loader = vi.fn(() => ({}));
    let reads = 0;
    let cancelled = false;
    const site = createSite({
      ...options,
      loaders: { normal: loader },
      fetch: async (url, init) => {
        if (JSON.parse(init.body).variables.formId) {
          reads++;
          controller.abort();
          cancelled = init.signal?.aborted === true;
        }
        return options.fetch(url, init);
      },
    });
    const token = await mintCmssyEditToken("local", { page: "/about" });
    const promise = site.blockData(
      new Request("https://site.test/api/cmssy/block-data", {
        method: "POST",
        signal: controller.signal,
        headers: { [CMSSY_EDIT_TOKEN_HEADER]: token },
        body: JSON.stringify({
          page: { slug: "/about" },
          locale: "en",
          defaultLocale: "en",
          blocks: [{ id: "b1", type: "normal", content: {} }],
          formIds: Array.from({ length: 52 }, (_, i) => "input" + i),
        }),
      }),
    );
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(cancelled).toBe(true);
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThanOrEqual(8);
    expect(loader).not.toHaveBeenCalled();
  });

  it("refreshes one loader with 52 neighboring forms", async () => {
    const { options } = fixture();
    const site = createSite({
      ...options,
      loaders: {
        normal: ({ context }) => Object.keys(context?.forms ?? {}).sort(),
      },
    });
    const formIds = Array.from({ length: 52 }, (_, i) => "contact" + i);
    const token = await mintCmssyEditToken("local", { page: "/about" });
    const response = await site.blockData(
      new Request("https://site.test/api/cmssy/block-data", {
        method: "POST",
        headers: { [CMSSY_EDIT_TOKEN_HEADER]: token },
        body: JSON.stringify({
          page: { slug: "/about" },
          locale: "en",
          defaultLocale: "en",
          blocks: [{ id: "b1", type: "normal", content: {} }],
          formIds,
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { b1: formIds.sort() },
      errors: {},
    });
  });

  it("merges folded es-419 form fields and shared references with one read per form", async () => {
    const { options, calls } = fixture();
    const site = createSite({
      ...options,
      loaders: {
        normal: ({ context }) => Object.keys(context?.forms ?? {}).sort(),
      },
    });
    const token = await mintCmssyEditToken("local", { page: "/about" });
    const response = await site.blockData(
      new Request("https://site.test/api/cmssy/block-data", {
        method: "POST",
        headers: { [CMSSY_EDIT_TOKEN_HEADER]: token },
        body: JSON.stringify({
          page: { slug: "/about" },
          locale: "es-419",
          defaultLocale: "en",
          blocks: [
            {
              id: "b1",
              type: "normal",
              content: { formId: "one" },
              advanced: { confirm: "shared" },
            },
          ],
          formIds: ["shared", "other", "shared"],
        }),
      }),
    );
    expect(await response.json()).toEqual({
      data: { b1: ["one", "other", "shared"] },
      errors: {},
    });
    expect(
      calls
        .map((c) => c.variables.formId)
        .filter(Boolean)
        .sort(),
    ).toEqual(["one", "other", "shared"]);
  });

  it.each([false, true])(
    "reads dev overlays without caching or a workspace header (draft %s)",
    async (preview) => {
      vi.stubEnv("NODE_ENV", "development");
      const { options, calls } = fixture();
      const route = await createSite({
        ...options,
        devToken: "cs_developer",
      }).resolve({ path: ["pl", "about"], preview });
      expect(route?.page.blocks[0]?.id).toBe("overlay");
      expect(route?.locale).toBe("pl");
      const overlays = calls.filter((call) => call.variables.devPreview);
      expect(overlays).toMatchObject([
        {
          variables: {
            slug: "/about",
            previewSecret: preview ? "local" : null,
          },
          headers: { authorization: "Bearer cs_developer" },
          cache: "no-store",
        },
      ]);
      expect(overlays[0]?.headers).not.toHaveProperty("x-workspace-id");
      expect(
        calls.filter((c) => c.headers.authorization === "Bearer cs_developer"),
      ).toHaveLength(1);
      expect(JSON.stringify(route)).not.toContain("cs_developer");
    },
  );

  it("returns the route overlay to page loaders and independent reads", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const { options } = fixture();
    const site = createSite({
      ...options,
      devToken: "cs_developer",
      loaders: {
        normal: async ({ cms }) =>
          (await cms.pages.get("/about"))?.blocks[0]?.id,
      },
    });
    const data = await site.load({ path: ["about"] });
    expect(data.page?.blocks[0]?.id).toBe("overlay");
    expect(data.blockData.overlay).toBe("overlay");
    const cms = await site.forRequest({ path: ["about"] });
    expect((await cms.pages.get("/about"))?.blocks[0]?.id).toBe("overlay");
  });

  it("never activates a configured developer token in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { options, calls } = fixture();
    const route = await createSite({
      ...options,
      devToken: "cs_developer",
    }).resolve({ path: ["about"] });
    expect(route?.page.blocks[0]?.id).toBe("b1");
    expect(JSON.stringify(calls)).not.toContain("cs_developer");
  });
});
