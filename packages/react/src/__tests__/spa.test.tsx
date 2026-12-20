// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { fields } from "@cmssy/core";
import type { CmssyRouteData } from "../components/load-cmssy-route";
import { CmssyRoute, type CmssyRouteProps } from "../spa";
import { defineBlock, type BlockProps } from "../registry";

const loadCmssyRoute = vi.hoisted(() => vi.fn());
vi.mock("../components/load-cmssy-route", async (importActual) => {
  const actual =
    await importActual<typeof import("../components/load-cmssy-route")>();
  return { ...actual, loadCmssyRoute };
});

const heroProps = { heading: fields.text() };
const Hero = ({ content }: BlockProps<typeof heroProps>) => (
  <h1>{content.heading ?? ""}</h1>
);
const blocks = [
  defineBlock({
    type: "hero",
    label: "Hero",
    component: Hero,
    props: heroProps,
  }),
];

const CONFIG = {
  apiUrl: "https://api.cmssy.io/graphql",
  org: "acme",
  workspaceSlug: "shop",
};

const ROUTE = {
  page: {
    id: "p1",
    slug: "/",
    pageType: null,
    blocks: [{ id: "b1", type: "hero", content: { en: { heading: "Hi" } } }],
  },
  layouts: [
    {
      region: "header",
      blocks: [
        {
          id: "h1",
          type: "hero",
          order: 0,
          isActive: true,
          content: { en: { heading: "Top" } },
        },
      ],
    },
  ],
  pageContext: { slug: "/", path: [] },
  locale: "en",
  defaultLocale: "en",
  enabledLocales: ["en"],
  path: [],
  blockData: {},
  blockContent: {},
  layoutData: {},
  regions: ["header"],
} satisfies CmssyRouteData;

function route(overrides: Partial<CmssyRouteData> = {}) {
  return { ...ROUTE, ...overrides };
}

function renderRoute(props: Partial<CmssyRouteProps> = {}) {
  return render(
    <CmssyRoute
      config={CONFIG}
      blocks={blocks}
      fallback={<p>loading</p>}
      notFound={<p>not found</p>}
      renderError={(error) => <p>failed: {error.message}</p>}
      {...props}
    >
      {({ Region, Blocks }) => (
        <>
          <Region id="header" />
          <main>
            <Blocks />
          </main>
        </>
      )}
    </CmssyRoute>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CmssyRoute (CMS-1874)", () => {
  it("shows the fallback while the route is still loading", () => {
    loadCmssyRoute.mockReturnValue(new Promise(() => {}));
    renderRoute();

    expect(screen.getByText("loading")).toBeDefined();
    expect(screen.queryByText("Hi")).toBeNull();
  });

  it("passes the resolved preview to the page and layout renderers", async () => {
    loadCmssyRoute.mockResolvedValue(route({ isPreview: true }));
    renderRoute({
      previewSecret: "override",
      blocks: [defineBlock({
        type: "hero",
        props: heroProps,
        component: ({ context, content }: BlockProps<typeof heroProps>) => (
          <span>{context?.isPreview ? "draft" : "live"} {content.heading}</span>
        ),
      })],
    });
    expect((await screen.findByText("draft Hi")).textContent).toBe("draft Hi");
    expect(screen.getByText("draft Top").textContent).toBe("draft Top");
  });

  it("renders the region and the page once the route answers", async () => {
    loadCmssyRoute.mockResolvedValue(route());
    renderRoute();

    await waitFor(() => expect(screen.getByText("Hi")).toBeDefined());
    expect(screen.getByText("Top")).toBeDefined();
    expect(screen.queryByText("loading")).toBeNull();
  });

  it("keeps the newest route when an older load lands after it", async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    loadCmssyRoute.mockImplementation(
      () => new Promise((resolve) => resolvers.push(resolve)),
    );
    const { rerender } = renderRoute({ path: "/first" });
    await waitFor(() => expect(resolvers).toHaveLength(1));

    rerender(
      <CmssyRoute config={CONFIG} blocks={blocks} path="/second">
        {({ Blocks }) => <Blocks />}
      </CmssyRoute>,
    );
    await waitFor(() => expect(resolvers).toHaveLength(2));

    resolvers[1]!(
      route({
        page: {
          id: "p2",
          slug: "/second",
          blocks: [
            { id: "b2", type: "hero", content: { en: { heading: "Second" } } },
          ],
        },
      }),
    );
    resolvers[0]!(
      route({
        page: {
          id: "p1",
          slug: "/first",
          blocks: [
            { id: "b1", type: "hero", content: { en: { heading: "First" } } },
          ],
        },
      }),
    );

    await waitFor(() => expect(screen.getByText("Second")).toBeDefined());
    expect(screen.queryByText("First")).toBeNull();
  });

  it("loads again when the language changes on the same path", async () => {
    loadCmssyRoute.mockResolvedValue(route());
    const { rerender } = renderRoute({ path: "/", locale: "en" });
    await waitFor(() => expect(loadCmssyRoute).toHaveBeenCalledTimes(1));

    rerender(
      <CmssyRoute config={CONFIG} blocks={blocks} path="/" locale="no">
        {({ Blocks }) => <Blocks />}
      </CmssyRoute>,
    );

    await waitFor(() => expect(loadCmssyRoute).toHaveBeenCalledTimes(2));
    expect(loadCmssyRoute.mock.calls[1]?.[1]?.locale).toBe("no");
  });

  it("stops showing a failure once it starts loading again", async () => {
    loadCmssyRoute.mockRejectedValue(new Error("offline"));
    const { rerender } = renderRoute({ path: "/first" });
    await waitFor(() =>
      expect(screen.getByText(/failed: offline/)).toBeDefined(),
    );

    loadCmssyRoute.mockReturnValue(new Promise(() => {}));
    rerender(
      <CmssyRoute
        config={CONFIG}
        blocks={blocks}
        path="/second"
        fallback={<p>loading</p>}
        renderError={(error) => <p>failed: {error.message}</p>}
      >
        {({ Blocks }) => <Blocks />}
      </CmssyRoute>,
    );

    await waitFor(() => expect(screen.getByText("loading")).toBeDefined());
    expect(screen.queryByText(/failed: offline/)).toBeNull();
  });

  it("renders the not-found slot when the workspace has no such page", async () => {
    loadCmssyRoute.mockResolvedValue(route({ page: null }));
    renderRoute();

    await waitFor(() => expect(screen.getByText("not found")).toBeDefined());
  });

  it("hands a failed load to the caller instead of throwing", async () => {
    loadCmssyRoute.mockRejectedValue(new Error("offline"));
    renderRoute();

    await waitFor(() =>
      expect(screen.getByText(/failed: offline/)).toBeDefined(),
    );
  });

  it("asks for the path it was given, and reloads when the path changes", async () => {
    loadCmssyRoute.mockResolvedValue(route());
    const { rerender } = renderRoute({ path: "/pricing" });

    await waitFor(() => expect(loadCmssyRoute).toHaveBeenCalled());
    expect(loadCmssyRoute.mock.calls[0]?.[1]?.path).toStrictEqual(["pricing"]);

    rerender(
      <CmssyRoute config={CONFIG} blocks={blocks} path="/about">
        {({ Blocks }) => <Blocks />}
      </CmssyRoute>,
    );

    await waitFor(() => expect(loadCmssyRoute).toHaveBeenCalledTimes(2));
    expect(loadCmssyRoute.mock.calls[1]?.[1]?.path).toStrictEqual(["about"]);
  });
});
