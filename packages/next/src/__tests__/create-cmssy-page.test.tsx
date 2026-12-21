import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CmssyServerPage,
  defineBlock,
  type CmssyFormDefinition,
  type CmssyPageData,
} from "@cmssy/react";
import { CmssyLocaleProvider } from "@cmssy/react/internal";

function unwrap(element: { type: unknown; props: { children: unknown } }) {
  expect(element.type).toBe(CmssyLocaleProvider);
  return element.props.children as {
    type: unknown;
    props: Record<string, unknown>;
  };
}

let draftEnabled = false;

vi.mock("next/headers", () => ({
  draftMode: vi.fn(async () => ({ isEnabled: draftEnabled })),
  headers: vi.fn(async () => new Headers({ host: "localhost:3000" })),
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

const fetchPage = vi.hoisted(() => vi.fn());
const resolveSiteLocales = vi.hoisted(() => vi.fn());
const resolveWorkspaceId = vi.hoisted(() => vi.fn());
const resolveForms = vi.hoisted(() => vi.fn());
const createCmssyClient = vi.hoisted(() =>
  vi.fn((_config: unknown) => ({ resolveWorkspaceId })),
);
vi.mock("@cmssy/core", async (importActual) => {
  const actual = await importActual<typeof import("@cmssy/core")>();
  return {
    ...actual,
    createCmssyClient,
  };
});
vi.mock("@cmssy/core/internal", async (importActual) => {
  const actual = await importActual<typeof import("@cmssy/core/internal")>();
  return {
    ...actual,
    fetchPage,
    resolveSiteLocales,
    resolveForms,
  };
});

import {
  CMSSY_EDIT_URL_TOKEN_PAGE,
  defineCmssyLayout,
  mintCmssyEditToken,
  verifyCmssyEditToken,
} from "@cmssy/core";
import { createCmssyPage, createCmssyEditPage } from "../create-cmssy-page";

const CONFIG = {
  apiUrl: "https://api.cmssy.io/graphql",
  org: "acme",
  workspaceSlug: "pilot",
  draftSecret: "draft-secret-1234",
  editorOrigin: "https://app.cmssy.io",
};

const PAGE = {
  id: "page-1",
  slug: "/about",
  pageType: null,
  blocks: [{ id: "b1", type: "editorial-intro", content: {} }],
} satisfies CmssyPageData;

const FORMS = {
  contact: {
    id: "f1",
    name: "Contact form",
    slug: "contact",
    description: null,
    fields: [
      {
        id: "fld1",
        name: "reason",
        fieldType: "select",
        label: { en: "Reason" },
        placeholder: { en: "Pick one" },
        helpText: {},
        defaultValue: null,
        options: [
          { value: "quote", label: { en: "Quote" }, disabled: false },
          { value: "other", label: { en: "Other" }, disabled: true },
        ],
        validation: {
          required: true,
          minLength: null,
          maxLength: null,
          minValue: null,
          maxValue: null,
          pattern: null,
          customMessage: null,
        },
        width: "full",
        order: 0,
        showWhen: null,
        requiredWhen: null,
      },
    ],
    settings: {
      actionType: "contact",
      submitButtonLabel: { en: "Send" },
      successMessage: { en: "Thanks" },
      errorMessage: { en: "Something went wrong" },
      redirectUrl: null,
      requireLogin: false,
    },
  },
} satisfies Record<string, CmssyFormDefinition>;

const BLOCKS = [
  defineBlock({
    type: "editorial-intro",
    label: "Editorial",
    component: () => null,
    props: {},
  }),
];

const Editor = () => null;

function params(path?: string[]) {
  return Promise.resolve({ path });
}

function searchParams(sp: Record<string, string | string[]> = {}) {
  return Promise.resolve(sp);
}

describe("createCmssyPage", () => {
  beforeEach(() => {
    vi.stubEnv("CMSSY_EDITOR_ORIGIN", "");
    vi.stubEnv("NODE_ENV", "production");
    draftEnabled = false;
    fetchPage.mockReset();
    resolveSiteLocales.mockReset();
    resolveSiteLocales.mockResolvedValue({
      defaultLocale: "en",
      locales: ["en"],
    });
    resolveWorkspaceId.mockReset();
    resolveWorkspaceId.mockResolvedValue("ws_123");
    resolveForms.mockReset();
    resolveForms.mockResolvedValue({});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("strips a non-default locale prefix from the workspace site config", async () => {
    resolveSiteLocales.mockResolvedValue({
      defaultLocale: "pl",
      locales: ["pl", "en"],
    });
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    const element = unwrap(await Page({ params: params(["en", "about"]) }));
    expect(element.type).toBe(CmssyServerPage);
    expect(element.props.locale).toBe("en");
    expect(element.props.defaultLocale).toBe("pl");
    expect(element.props.enabledLocales).toEqual(["pl", "en"]);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: "interactive",
    });
  });

  it("renders the default locale at the root path", async () => {
    resolveSiteLocales.mockResolvedValue({
      defaultLocale: "pl",
      locales: ["pl", "en"],
    });
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    const element = unwrap(await Page({ params: params(["about"]) }));
    expect(element.props.locale).toBe("pl");
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: "interactive",
    });
  });

  it("hands the resolved forms to the server page with every member intact", async () => {
    resolveForms.mockResolvedValue(FORMS);
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    const element = unwrap(await Page({ params: params(["about"]) }));
    expect(element.props.forms).toEqual(FORMS);
  });

  it("renders the RSC server page with the passed blocks for published content", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    const element = unwrap(await Page({ params: params(["about"]) }));
    expect(element.type).toBe(CmssyServerPage);
    expect(element.props.blocks).toBe(BLOCKS);
    expect(fetchPage).toHaveBeenCalledWith(
      {
        apiUrl: CONFIG.apiUrl,
        org: CONFIG.org,
        workspaceSlug: CONFIG.workspaceSlug,
      },
      ["about"],
      { previewSecret: undefined, retry: "interactive" },
    );
  });

  it("carries the server apiToken to the page read and the client (CMS-2272)", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage({ ...CONFIG, apiToken: "cs_server" }, BLOCKS);
    await Page({ params: params(["about"]) });
    expect(fetchPage).toHaveBeenCalledWith(
      expect.objectContaining({ apiToken: "cs_server" }),
      ["about"],
      expect.anything(),
    );
    expect(createCmssyClient).toHaveBeenCalledWith(
      expect.objectContaining({ apiToken: "cs_server" }),
    );
  });

  it("renders draft CONTENT without the editor in draft-mode preview (CMS-948)", async () => {
    draftEnabled = true;
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(await Page({ params: params([]) }));
    expect(element.type).toBe(CmssyServerPage);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), [], {
      previewSecret: CONFIG.draftSecret,
      retry: "interactive",
    });
  });

  it("renders the consumer editor for a verified editor request", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params([]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    );
    expect(element.type).toBe(Editor);
    expect(element.props.page).toBe(PAGE);
    expect(element.props.edit).toStrictEqual({
      editorOrigin: "https://app.cmssy.io",
      acceptsEditToken: true,
      acceptsDraftToken: true,
      blockDataToken: expect.any(String),
    });
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), [], {
      previewSecret: CONFIG.draftSecret,
      retry: "interactive",
    });
  });

  it("hands the declared layout regions to the editor bridge", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const layout = defineCmssyLayout({
      regions: [{ id: "header" }, { id: "sidebar_left", label: "Aside" }],
    });
    const Page = createCmssyEditPage({ ...CONFIG, layout }, BLOCKS, {
      editor: Editor,
    });
    const element = unwrap(
      await Page({
        params: params([]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    );
    expect(element.props.edit).toStrictEqual({
      editorOrigin: "https://app.cmssy.io",
      acceptsEditToken: true,
      acceptsDraftToken: true,
      layoutRegions: [{ id: "header" }, { id: "sidebar_left", label: "Aside" }],
      blockDataToken: expect.any(String),
    });
  });

  it("mints an edit token the block data route will accept for this page", async () => {
    fetchPage.mockResolvedValue({ ...PAGE, slug: "/shop" });
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params([]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    );

    const { blockDataToken: token } = element.props.edit as {
      blockDataToken: string;
    };
    await expect(
      verifyCmssyEditToken(token, CONFIG.draftSecret, { page: "/shop" }),
    ).resolves.toBe(true);
    await expect(
      verifyCmssyEditToken(token, CONFIG.draftSecret, { page: "/pricing" }),
      "a token good for every page is a token worth stealing",
    ).resolves.toBe(false);
  });

  it("throws for a verified editor request when no editor is provided", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage(CONFIG, BLOCKS);
    await expect(
      Page({
        params: params([]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    ).rejects.toThrow(/edit\/dev mode requires options\.editor/);
  });

  it("does not throw in draft-mode preview without an editor", async () => {
    draftEnabled = true;
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    const element = unwrap(await Page({ params: params([]) }));
    expect(element.type).toBe(CmssyServerPage);
  });

  it("enters edit mode via cmssyEdit + matching cmssySecret without draft mode", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params(["about"]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    );
    expect(element.type).toBe(Editor);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: CONFIG.draftSecret,
      retry: "interactive",
    });
  });

  it("enters edit mode via cmssyEdit + an edit token in cmssySecret (CMS-2348)", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const token = await mintCmssyEditToken(CONFIG.draftSecret, {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
    });
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params(["about"]),
        searchParams: searchParams({ cmssyEdit: "1", cmssySecret: token }),
      }),
    );
    expect(element.type).toBe(Editor);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: CONFIG.draftSecret,
      retry: "interactive",
    });
  });

  it("stays published for a bare cmssyEdit=1 without cmssySecret (CMS-948)", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params(["about"]),
        searchParams: searchParams({ cmssyEdit: "1" }),
      }),
    );
    expect(element.type).toBe(CmssyServerPage);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: "interactive",
    });
  });

  it("stays published for cmssyEdit=1 with a wrong cmssySecret (CMS-948)", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params(["about"]),
        searchParams: searchParams({ cmssyEdit: "1", cmssySecret: "wrong" }),
      }),
    );
    expect(element.type).toBe(CmssyServerPage);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: "interactive",
    });
  });

  it("sends devPreview in development with a dev token (standalone dev render)", async () => {
    vi.stubEnv("NODE_ENV", "development");
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(
      { ...CONFIG, devToken: "cs_devtoken" },
      BLOCKS,
      { editor: Editor },
    );
    const element = unwrap(
      await Page({ params: params(["about"]), searchParams: searchParams({}) }),
    );
    expect(element.type).not.toBe(Editor);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: "interactive",
      devPreview: true,
      devToken: "cs_devtoken",
      workspaceId: "ws_123",
    });
  });

  it("enters the editor with a dev token and cmssyEdit, still sending devPreview", async () => {
    vi.stubEnv("NODE_ENV", "development");
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage(
      { ...CONFIG, devToken: "cs_devtoken" },
      BLOCKS,
      { editor: Editor },
    );
    const element = unwrap(
      await Page({
        params: params(["about"]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    );
    expect(element.type).toBe(Editor);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: CONFIG.draftSecret,
      retry: "interactive",
      devPreview: true,
      devToken: "cs_devtoken",
      workspaceId: "ws_123",
    });
  });

  it("does not send devPreview without a dev token", async () => {
    vi.stubEnv("NODE_ENV", "development");
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({ params: params(["about"]), searchParams: searchParams({}) }),
    );
    expect(element.type).not.toBe(Editor);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: "interactive",
      devPreview: undefined,
      devToken: undefined,
      workspaceId: undefined,
    });
  });

  it("does not send devPreview outside development even with a dev token", async () => {
    vi.stubEnv("NODE_ENV", "production");
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(
      { ...CONFIG, devToken: "cs_devtoken" },
      BLOCKS,
      { editor: Editor },
    );
    const element = unwrap(
      await Page({ params: params(["about"]), searchParams: searchParams({}) }),
    );
    expect(element.type).not.toBe(Editor);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: "interactive",
      devPreview: undefined,
      devToken: undefined,
      workspaceId: undefined,
    });
  });

  it("enters edit mode when cmssyEdit arrives as a repeated (array) param", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params(["about"]),
        searchParams: searchParams({
          cmssyEdit: ["1", "1"],
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    );
    expect(element.type).toBe(Editor);
  });

  it("stays published when cmssyEdit is absent", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params(["about"]),
        searchParams: searchParams({}),
      }),
    );
    expect(element.type).toBe(CmssyServerPage);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: "interactive",
    });
  });

  it("stays published when an array cmssyEdit contains no '1'", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params(["about"]),
        searchParams: searchParams({ cmssyEdit: ["0", "0"] }),
      }),
    );
    expect(element.type).toBe(CmssyServerPage);
  });

  it("the public route ignores even a VERIFIED cmssyEdit pair (rewrite owns the edit flow)", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params(["about"]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    );
    expect(element.type).toBe(CmssyServerPage);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: "interactive",
    });
  });

  it("the edit route 404s on a bare cmssyEdit without the secret", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    await expect(
      Page({
        params: params(["about"]),
        searchParams: searchParams({ cmssyEdit: "1" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("the edit route 404s on a wrong cmssySecret", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    await expect(
      Page({
        params: params(["about"]),
        searchParams: searchParams({ cmssyEdit: "1", cmssySecret: "wrong" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("renders diagnostics in development for a wrong cmssySecret", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body) as { query: string };
        return {
          ok: true,
          status: 200,
          json: async () =>
            body.query.includes("draftSecretValid")
              ? { data: { public: { draftSecretValid: false } } }
              : {
                  data: {
                    public: {
                      siteConfig: { previewUrl: "http://localhost:3000" },
                    },
                  },
                },
        };
      }),
    );
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    const element = (await Page({
      params: params(["about"]),
      searchParams: searchParams({ cmssyEdit: "1", cmssySecret: "wrong" }),
    })) as { props: { dangerouslySetInnerHTML: { __html: string } } };
    const html = element.props.dangerouslySetInnerHTML.__html;

    expect(html).toContain("cmssy editor diagnostics");
    expect(html).toContain("acme/pilot");
    expect(html).toContain("does not match");
    expect(html).toContain("frame-ancestors");
    expect(html).not.toContain(CONFIG.draftSecret);
    expect(fetchPage).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("renders diagnostics in development for a bare cmssyEdit without the secret", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: { public: { siteConfig: { previewUrl: null } } },
        }),
      })),
    );
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    const element = (await Page({
      params: params(["about"]),
      searchParams: searchParams({ cmssyEdit: "1" }),
    })) as { props: { dangerouslySetInnerHTML: { __html: string } } };
    const html = element.props.dangerouslySetInnerHTML.__html;

    expect(html).toContain("no cmssySecret");
    vi.unstubAllGlobals();
  });

  it("still 404s in production for a wrong cmssySecret", async () => {
    vi.stubEnv("NODE_ENV", "production");
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    await expect(
      Page({
        params: params(["about"]),
        searchParams: searchParams({ cmssyEdit: "1", cmssySecret: "wrong" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("renders the editor in development with the right secret", async () => {
    vi.stubEnv("NODE_ENV", "development");
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    const element = unwrap(
      await Page({
        params: params(["about"]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    );
    expect(element.type).toBe(Editor);
  });

  it("calls notFound when the page is missing", async () => {
    fetchPage.mockResolvedValue(null);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    await expect(Page({ params: params(["missing"]) })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("renders a nothing-published screen with an editor link in development instead of a 404", async () => {
    vi.stubEnv("NODE_ENV", "development");
    fetchPage.mockResolvedValue(null);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    const element = (await Page({ params: params(["missing", "deep"]) })) as {
      type: unknown;
      props: unknown;
    };
    expect(element.type).toBe("main");
    const markup = JSON.stringify(element.props);
    expect(markup).toContain("Nothing published yet at ");
    expect(markup).toContain("/missing/deep");
    expect(markup).toContain(
      "https://www.cmssy.io/dashboard/organizations/acme/workspaces/pilot/editor",
    );
  });

  it("shows the root path as / on the nothing-published screen", async () => {
    vi.stubEnv("NODE_ENV", "development");
    fetchPage.mockResolvedValue(null);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    const element = (await Page({ params: params([]) })) as { props: unknown };
    expect(JSON.stringify(element.props)).toContain('"/"');
  });

  it("still 404s a missing page for an active editor in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    fetchPage.mockResolvedValue(null);
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor });
    await expect(
      Page({
        params: params(["missing"]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("threads the resolved locale", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(
      { ...CONFIG, resolveLocale: () => "pl" },
      BLOCKS,
    );
    const element = unwrap(await Page({ params: params([]) }));
    expect(element.props.locale).toBe("pl");
  });

  it("still strips the language prefix off the slug when resolveLocale is set", async () => {
    resolveSiteLocales.mockResolvedValue({
      defaultLocale: "en",
      locales: ["en", "no"],
    });
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(
      { ...CONFIG, resolveLocale: () => "no" },
      BLOCKS,
    );

    const element = unwrap(await Page({ params: params(["no", "about"]) }));

    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: "interactive",
    });
    expect(element.props.locale).toBe("no");
  });

  it("edits a prefixed URL rather than 404ing on it", async () => {
    resolveSiteLocales.mockResolvedValue({
      defaultLocale: "en",
      locales: ["en", "no"],
    });
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage(
      { ...CONFIG, resolveLocale: () => "no" },
      BLOCKS,
      { editor: Editor },
    );

    await Page({
      params: params(["no", "about"]),
      searchParams: searchParams({
        cmssyEdit: "1",
        cmssySecret: CONFIG.draftSecret,
      }),
    });

    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: CONFIG.draftSecret,
      retry: "interactive",
      devPreview: undefined,
      devToken: undefined,
      workspaceId: undefined,
    });
  });

  it("leaves a slug that only looks prefixed alone", async () => {
    resolveSiteLocales.mockResolvedValue({
      defaultLocale: "en",
      locales: ["en", "no"],
    });
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(
      { ...CONFIG, resolveLocale: () => "no" },
      BLOCKS,
    );

    await Page({ params: params(["de", "about"]) });

    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["de", "about"], {
      previewSecret: undefined,
      retry: "interactive",
    });
  });

  it("rejects a wildcard editorOrigin in production when entering edit mode", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyEditPage({ ...CONFIG, editorOrigin: "*" }, BLOCKS, {
      editor: Editor,
    });
    await expect(
      Page({
        params: params(["about"]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    ).rejects.toThrow(/only allowed in development/);
  });

  it("does not require editorOrigin for a published render", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage({ ...CONFIG, editorOrigin: "" }, BLOCKS);
    const element = unwrap(await Page({ params: params(["about"]) }));
    expect(element.type).toBe(CmssyServerPage);
  });

  it("resolves the root path for the index route", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    await Page({ params: params(undefined) });
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), undefined, {
      previewSecret: undefined,
      retry: "interactive",
    });
  });

  it("passes every configured origin to the bridge so any of them can frame the editor", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const Page = createCmssyEditPage(
      {
        ...CONFIG,
        editorOrigin: ["https://app.cmssy.io", "https://staging.cmssy.io"],
      },
      BLOCKS,
      { editor: Editor },
    );
    const element = unwrap(
      await Page({
        params: params([]),
        searchParams: searchParams({
          cmssyEdit: "1",
          cmssySecret: CONFIG.draftSecret,
        }),
      }),
    );
    expect(element.props.edit).toEqual({
      editorOrigin: ["https://app.cmssy.io", "https://staging.cmssy.io"],
      acceptsEditToken: true,
      acceptsDraftToken: true,
      blockDataToken: expect.any(String),
    });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("injects workspace and omits auth (auth is app-owned)", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    const element = unwrap(await Page({ params: params(["about"]) }));
    expect(element.props.workspace).toEqual({ id: "ws_123", slug: "pilot" });
    expect(element.props.auth).toBeUndefined();
  });

  it("calls appContext per request with the page being rendered", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const appContext = vi.fn(
      ({
        page,
        locale,
        path,
      }: {
        page: { id: string };
        locale: string;
        path: string[];
      }) => ({
        pageId: page.id,
        locale,
        activePath: "/" + path.join("/"),
      }),
    );
    const Page = createCmssyPage(CONFIG, BLOCKS, { appContext });
    const element = unwrap(await Page({ params: params(["about"]) }));
    expect(appContext).toHaveBeenCalledTimes(1);
    expect(element.props.appContext).toEqual({
      pageId: PAGE.id,
      locale: "en",
      activePath: "/about",
    });
  });

  it("accepts a plain object as appContext", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS, {
      appContext: { flags: { beta: true } },
    });
    const element = unwrap(await Page({ params: params(["about"]) }));
    expect(element.props.appContext).toEqual({ flags: { beta: true } });
  });

  it("passes nothing when the app configured nothing", async () => {
    fetchPage.mockResolvedValue(PAGE);
    const Page = createCmssyPage(CONFIG, BLOCKS);
    const element = unwrap(await Page({ params: params(["about"]) }));
    expect(element.props.appContext).toBeUndefined();
  });

  it("degrades workspace to undefined on failure", async () => {
    fetchPage.mockResolvedValue(PAGE);
    resolveWorkspaceId.mockRejectedValue(new Error("ws boom"));
    const Page = createCmssyPage(CONFIG, BLOCKS);
    const element = unwrap(await Page({ params: params(["about"]) }));
    expect(element.props.auth).toBeUndefined();
    expect(element.props.workspace).toBeUndefined();
  });
});

describe("createCmssyPage sales channel (CMS-2123)", () => {
  it("hands the config's channel to the client its block loaders query through", () => {
    createCmssyClient.mockClear();

    createCmssyPage({ ...CONFIG, channel: "horeca" }, []);

    expect(createCmssyClient).toHaveBeenCalledWith({
      apiUrl: CONFIG.apiUrl,
      org: "acme",
      workspaceSlug: "pilot",
      channel: "horeca",
    });
  });
});

describe("createCmssyPage retry policy (CMS-1446)", () => {
  beforeEach(() => {
    vi.stubEnv("CMSSY_EDITOR_ORIGIN", "");
    vi.stubEnv("NODE_ENV", "production");
    draftEnabled = false;
    fetchPage.mockReset();
    fetchPage.mockResolvedValue(PAGE);
    resolveSiteLocales.mockReset();
    resolveSiteLocales.mockResolvedValue({
      defaultLocale: "en",
      locales: ["en"],
    });
    resolveWorkspaceId.mockReset();
    resolveWorkspaceId.mockResolvedValue("ws_123");
    resolveForms.mockReset();
    resolveForms.mockResolvedValue({});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("retries queries by default on every core call it makes", async () => {
    const Page = createCmssyPage(CONFIG, BLOCKS);
    await Page({ params: params(["about"]) });

    expect(resolveSiteLocales).toHaveBeenCalledWith(expect.anything(), {
      retry: "interactive",
    });
    expect(resolveWorkspaceId).toHaveBeenCalledWith({ retry: "interactive" });
    expect(fetchPage).toHaveBeenCalledWith(
      expect.anything(),
      ["about"],
      expect.objectContaining({ retry: "interactive" }),
    );
    expect(resolveForms).toHaveBeenCalledWith(
      expect.anything(),
      PAGE.blocks,
      expect.anything(),
      "en",
      "en",
      { retry: "interactive", enabledLocales: ["en"] },
    );
  });

  it("forwards the app's own retry policy unchanged", async () => {
    const retry = { maxRetries: 7, maxRetryAfterMs: 45_000 };
    const Page = createCmssyPage(CONFIG, BLOCKS, { retry });
    await Page({ params: params(["about"]) });

    expect(resolveSiteLocales).toHaveBeenCalledWith(expect.anything(), {
      retry,
    });
    expect(resolveWorkspaceId).toHaveBeenCalledWith({ retry });
    expect(fetchPage).toHaveBeenCalledWith(
      expect.anything(),
      ["about"],
      expect.objectContaining({ retry }),
    );
    expect(resolveForms).toHaveBeenCalledWith(
      expect.anything(),
      PAGE.blocks,
      expect.anything(),
      "en",
      "en",
      { retry, enabledLocales: ["en"] },
    );
  });

  it("keeps retry: false off rather than replacing it with the default", async () => {
    const Page = createCmssyPage(CONFIG, BLOCKS, { retry: false });
    await Page({ params: params(["about"]) });

    expect(resolveSiteLocales).toHaveBeenCalledWith(expect.anything(), {
      retry: false,
    });
    expect(resolveWorkspaceId).toHaveBeenCalledWith({ retry: false });
    expect(fetchPage).toHaveBeenCalledWith(
      expect.anything(),
      ["about"],
      expect.objectContaining({ retry: false }),
    );
    expect(resolveForms).toHaveBeenCalledWith(
      expect.anything(),
      PAGE.blocks,
      expect.anything(),
      "en",
      "en",
      { retry: false, enabledLocales: ["en"] },
    );
  });

  it("applies the same policy on the edit route", async () => {
    const retry = { maxRetries: 2 };
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor, retry });
    await Page({
      params: params(["about"]),
      searchParams: searchParams({
        cmssyEdit: "1",
        cmssySecret: CONFIG.draftSecret,
      }),
    });

    expect(resolveSiteLocales).toHaveBeenCalledWith(expect.anything(), {
      retry,
    });
    expect(fetchPage).toHaveBeenCalledWith(
      expect.anything(),
      ["about"],
      expect.objectContaining({ retry }),
    );
  });
});

describe("createCmssyPage data cache (CMS-952)", () => {
  const cache = { revalidate: 3600, tags: ["site"] };
  const cached = { retry: "interactive", fetch: expect.any(Function) };

  beforeEach(() => {
    vi.stubEnv("CMSSY_EDITOR_ORIGIN", "");
    vi.stubEnv("NODE_ENV", "production");
    draftEnabled = false;
    fetchPage.mockReset();
    fetchPage.mockResolvedValue(PAGE);
    resolveSiteLocales.mockReset();
    resolveSiteLocales.mockResolvedValue({
      defaultLocale: "en",
      locales: ["en"],
    });
    resolveWorkspaceId.mockReset();
    resolveWorkspaceId.mockResolvedValue("ws_123");
    resolveForms.mockReset();
    resolveForms.mockResolvedValue({});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("hands every published read a fetch that opts into the Next data cache", async () => {
    const Page = createCmssyPage(CONFIG, BLOCKS, { cache });
    await Page({ params: params(["about"]) });

    expect(resolveSiteLocales).toHaveBeenCalledWith(expect.anything(), cached);
    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      ...cached,
    });
    expect(resolveForms).toHaveBeenCalledWith(
      expect.anything(),
      PAGE.blocks,
      expect.anything(),
      "en",
      "en",
      { ...cached, enabledLocales: ["en"] },
    );
    expect(resolveWorkspaceId).toHaveBeenCalledWith(cached);

    const globalFetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", globalFetch);
    const passed = fetchPage.mock.calls[0]?.[2].fetch as (
      url: string,
      init: Record<string, unknown>,
    ) => Promise<unknown>;
    await passed("https://api.cmssy.io/graphql", {
      method: "POST",
      headers: {},
      body: "{}",
    });
    expect(globalFetch).toHaveBeenCalledWith(
      "https://api.cmssy.io/graphql",
      expect.objectContaining({
        next: { revalidate: 3600, tags: ["cmssy-content", "site"] },
      }),
    );
  });

  it("uses one fetch for the whole page, so the reads share a cache entry per query", async () => {
    const Page = createCmssyPage(CONFIG, BLOCKS, { cache });
    await Page({ params: params(["about"]) });

    const fromPage = fetchPage.mock.calls[0]?.[2].fetch;
    expect(resolveSiteLocales.mock.calls[0]?.[1].fetch).toBe(fromPage);
    expect(resolveForms.mock.calls[0]?.[5].fetch).toBe(fromPage);
    expect(resolveWorkspaceId.mock.calls[0]?.[0].fetch).toBe(fromPage);
  });

  it("keeps a draft-mode read out of the data cache - a preview must show the draft as it is now", async () => {
    draftEnabled = true;
    const Page = createCmssyPage(CONFIG, BLOCKS, { cache });
    await Page({ params: params([]) });

    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), [], {
      previewSecret: CONFIG.draftSecret,
      retry: "interactive",
    });
    expect(resolveSiteLocales).toHaveBeenCalledWith(expect.anything(), {
      retry: "interactive",
    });
    expect(resolveWorkspaceId).toHaveBeenCalledWith({ retry: "interactive" });
  });

  it("keeps the editor's read out of the data cache", async () => {
    const Page = createCmssyEditPage(CONFIG, BLOCKS, { editor: Editor, cache });
    await Page({
      params: params([]),
      searchParams: searchParams({
        cmssyEdit: "1",
        cmssySecret: CONFIG.draftSecret,
      }),
    });

    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), [], {
      previewSecret: CONFIG.draftSecret,
      retry: "interactive",
    });
  });

  it("keeps a dev preview read out of the data cache", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const Page = createCmssyPage(
      { ...CONFIG, devToken: "cs_devtoken" },
      BLOCKS,
      { cache },
    );
    await Page({ params: params(["about"]) });

    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      devPreview: true,
      devToken: "cs_devtoken",
      workspaceId: "ws_123",
      retry: "interactive",
    });
    expect(resolveWorkspaceId).toHaveBeenCalledWith({ retry: "interactive" });
  });

  it("passes no fetch at all when the page opts out of the cache", async () => {
    const Page = createCmssyPage(CONFIG, BLOCKS, { retry: false });
    await Page({ params: params(["about"]) });

    expect(fetchPage).toHaveBeenCalledWith(expect.anything(), ["about"], {
      previewSecret: undefined,
      retry: false,
    });
    expect(resolveSiteLocales).toHaveBeenCalledWith(expect.anything(), {
      retry: false,
    });
  });
});
