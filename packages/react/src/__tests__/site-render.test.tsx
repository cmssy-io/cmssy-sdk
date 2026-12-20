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
      content: { en: { formId: "one" } },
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
              enabledLanguages: ["en", "pl"],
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
        formId: fields.form(),
        confirm: fields.form({ tab: "advanced" }),
      },
      component: failedComponent,
    }),
    defineBlock({
      type: "normal",
      props: {},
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

  it("refreshes form references from unsaved content and advanced fields in the current locale", async () => {
    const { options } = fixture();
    const site = createSite({
      ...options,
      loaders: {
        contact: ({ context }) =>
          Object.values(context?.forms ?? {})
            .map((form) => form.name)
            .sort(),
      },
    });
    const draft = await site.load({ path: ["pl", "about"], preview: true });
    expect(draft.blockData.b1).toEqual(["Form one", "Form two"]);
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
              content: { formId: "three" },
              advanced: { confirm: "four" },
            },
          ],
        }),
      }),
    );
    expect(await response.json()).toEqual({
      data: { b1: ["Form four", "Form three"] },
      errors: {},
    });
  });

  it.each([false, true])(
    "reads workspace-scoped dev overlays without caching (draft %s)",
    async (preview) => {
      vi.stubEnv("NODE_ENV", "development");
      const { options, calls } = fixture();
      const route = await createSite({
        ...options,
        devToken: "cs_developer",
      }).resolve({ path: ["pl", "about"], preview });
      expect(route?.page.blocks[0]?.id).toBe("overlay");
      expect(route?.locale).toBe("pl");
      expect(calls.filter((call) => call.variables.devPreview)).toMatchObject([
        {
          variables: {
            slug: "/about",
            previewSecret: preview ? "local" : null,
          },
          headers: {
            authorization: "Bearer cs_developer",
            "x-workspace-id": "demo",
          },
          cache: "no-store",
        },
      ]);
      expect(
        calls.filter((c) => c.headers.authorization === "Bearer cs_developer"),
      ).toHaveLength(1);
      expect(JSON.stringify(route)).not.toContain("cs_developer");
    },
  );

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
