import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { runLink, type LinkDeps } from "../link";

interface RecordedCall {
  url: string;
  headers: Record<string, string>;
  query: string;
  variables: Record<string, unknown>;
}

const workspaces = [
  { id: "w1", slug: "shop", name: "Shop", organizationSlug: "acme" },
  { id: "w2", slug: "blog", name: "Blog", organizationSlug: "acme" },
];

function adminFetch(overrides: Partial<Record<string, unknown>> = {}): {
  fetch: typeof globalThis.fetch;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const fetch = (async (url: unknown, init?: RequestInit) => {
    if (new URL(String(url)).pathname.endsWith("/api/draft")) {
      return new Response(null, {
        status: (overrides.draftRouteStatus as number | undefined) ?? 401,
      });
    }
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      query: string;
      variables: Record<string, unknown>;
    };
    calls.push({
      url: String(url),
      headers: Object.fromEntries(
        Object.entries((init?.headers ?? {}) as Record<string, string>),
      ),
      query: body.query,
      variables: body.variables,
    });
    if (body.query.includes("CliWorkspacesMine")) {
      return Response.json(
        overrides.mine ?? { data: { workspace: { mine: workspaces } } },
      );
    }
    if (body.query.includes("CliDraftSecret")) {
      return Response.json(
        overrides.draftSecret ?? {
          data: { workspace: { draftSecret: "s3cret" } },
        },
      );
    }
    if (body.query.includes("CliSetPreviewUrl")) {
      return Response.json(
        overrides.setPreviewUrl ?? {
          data: {
            siteConfig: { update: { previewUrl: "http://localhost:3000" } },
          },
        },
      );
    }
    if (body.query.includes("CliWebhooks")) {
      if (overrides.webhooks instanceof Error) throw overrides.webhooks;
      return Response.json(
        overrides.webhooks ?? { data: { webhook: { list: [] } } },
      );
    }
    if (body.query.includes("CliCreateWebhook")) {
      return Response.json(
        overrides.createWebhook ?? {
          data: { webhook: { create: { secret: "new-signing-secret" } } },
        },
      );
    }
    if (body.query.includes("CliBlockManifestHash")) {
      return Response.json({
        data: {
          blockManifest: {
            get:
              overrides.storedManifestHash === undefined
                ? null
                : { hash: overrides.storedManifestHash },
          },
        },
      });
    }
    if (body.query.includes("CliSaveBlockManifest")) {
      return Response.json(
        overrides.saveManifest ?? {
          data: {
            blockManifest: {
              save: { hash: "abc", updatedAt: "2026-09-08T00:00:00.000Z" },
            },
          },
        },
      );
    }
    if (body.query.includes("PreflightSiteConfig")) {
      return Response.json(
        overrides.siteConfig ?? {
          data: {
            public: { siteConfig: { previewUrl: "http://localhost:3000" } },
          },
        },
      );
    }
    return Response.json(
      overrides.draftSecretValid ?? {
        data: { public: { draftSecretValid: true } },
      },
    );
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

function makeDeps(
  fetch: typeof globalThis.fetch,
  overrides: Partial<LinkDeps> = {},
): { deps: LinkDeps; lines: string[]; cwd: string } {
  const cwd = mkdtempSync(join(tmpdir(), "cmssy-link-"));
  const lines: string[] = [];
  const deps: LinkDeps = {
    cwd,
    env: {},
    log: (line) => lines.push(line),
    fetch,
    isTty: false,
    ask: () => Promise.resolve(""),
    ...overrides,
  };
  return { deps, lines, cwd };
}

describe("runLink", () => {
  it("fails with a fix when no token is given", async () => {
    const { fetch, calls } = adminFetch();
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({}, deps);
    expect(code).toBe(1);
    expect(calls).toHaveLength(0);
    expect(lines.join("\n")).toContain("--token");
  });

  it("sends the Bearer token and scopes the secret read to the selected workspace", async () => {
    const { fetch, calls } = adminFetch();
    const { deps } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(0);
    const mine = calls.find((call) => call.query.includes("CliWorkspacesMine"));
    expect(mine?.url).toBe("https://api.cmssy.io/graphql");
    expect(mine?.headers.authorization).toBe("Bearer cs_test");
    expect(mine?.headers["x-workspace-id"]).toBeUndefined();
    const secret = calls.find((call) => call.query.includes("CliDraftSecret"));
    expect(secret?.headers["x-workspace-id"]).toBe("w1");
  });

  it("picks the workspace by org/slug and writes a merged .env.local", async () => {
    const { fetch } = adminFetch();
    const { deps, cwd } = makeDeps(fetch);
    writeFileSync(
      join(cwd, ".env.local"),
      "# keep me\nDATABASE_URL=postgres://x\nCMSSY_ORG_SLUG=stale\n",
    );
    const code = await runLink(
      { token: "cs_test", workspace: "acme/blog" },
      deps,
    );
    expect(code).toBe(0);
    const written = readFileSync(join(cwd, ".env.local"), "utf8");
    expect(written).toContain("# keep me");
    expect(written).toContain("DATABASE_URL=postgres://x");
    expect(written).toContain("CMSSY_ORG_SLUG=acme");
    expect(written).not.toContain("stale");
    expect(written).toContain("CMSSY_WORKSPACE_SLUG=blog");
    expect(written).toContain("CMSSY_DRAFT_SECRET=s3cret");
  });

  it("reads the token from .env.local via CMSSY_API_TOKEN", async () => {
    const { fetch, calls } = adminFetch();
    const { deps, cwd } = makeDeps(fetch);
    writeFileSync(join(cwd, ".env.local"), "CMSSY_API_TOKEN=cs_from_env\n");
    const code = await runLink({ workspace: "shop" }, deps);
    expect(code).toBe(0);
    expect(calls[0]?.headers.authorization).toBe("Bearer cs_from_env");
  });

  it("fails with the workspace list when several exist and there is no terminal", async () => {
    const { fetch } = adminFetch();
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test" }, deps);
    expect(code).toBe(1);
    const output = lines.join("\n");
    expect(output).toContain("--workspace");
    expect(output).toContain("acme/shop");
    expect(output).toContain("acme/blog");
  });

  it("prompts for the workspace on a terminal and never offers localhost as preview URL", async () => {
    const { fetch, calls } = adminFetch();
    const answers = ["2"];
    const { deps, lines } = makeDeps(fetch, {
      isTty: true,
      ask: () => Promise.resolve(answers.shift() ?? ""),
    });
    const code = await runLink({ token: "cs_test" }, deps);
    expect(code).toBe(0);
    expect(lines.join("\n")).toContain("Blog (acme/blog)");
    expect(calls.some((call) => call.query.includes("CliSetPreviewUrl"))).toBe(
      false,
    );
    expect(lines.join("\n")).toContain("dev-mode switch");
  });

  it("sets the preview URL from the flag without prompting", async () => {
    const { fetch, calls } = adminFetch();
    const { deps } = makeDeps(fetch);
    const code = await runLink(
      {
        token: "cs_test",
        workspace: "shop",
        previewUrl: "https://shop.example.com/some/path",
      },
      deps,
    );
    expect(code).toBe(0);
    const update = calls.find((call) =>
      call.query.includes("CliSetPreviewUrl"),
    );
    expect(update?.variables).toEqual({
      input: { previewUrl: "https://shop.example.com" },
    });
  });

  it("keeps linking on a localhost preview URL, leaves the shared URL alone and points at the editor dev mode", async () => {
    const { fetch, calls } = adminFetch();
    const { deps, lines, cwd } = makeDeps(fetch);
    const code = await runLink(
      {
        token: "cs_test",
        workspace: "shop",
        previewUrl: "http://localhost:3000",
      },
      deps,
    );
    expect(code).toBe(0);
    expect(calls.some((call) => call.query.includes("CliSetPreviewUrl"))).toBe(
      false,
    );
    expect(readFileSync(join(cwd, ".env.local"), "utf8")).toContain(
      "CMSSY_WORKSPACE_SLUG=shop",
    );
    const output = lines.join("\n");
    expect(output).toContain("DEPLOYED site");
    expect(output).toContain("left unchanged");
    expect(output).toContain("enter http://localhost:3000 there");
  });

  it("treats 127.0.0.1 as localhost too", async () => {
    const { fetch, calls } = adminFetch();
    const { deps } = makeDeps(fetch);
    const code = await runLink(
      { token: "cs_test", workspace: "shop", previewUrl: "http://127.0.0.1:4321" },
      deps,
    );
    expect(code).toBe(0);
    expect(calls.some((call) => call.query.includes("CliSetPreviewUrl"))).toBe(
      false,
    );
  });

  it("pushes the block manifest to the linked workspace when the app has a blocks module", async () => {
    const { fetch, calls } = adminFetch();
    const { deps, lines, cwd } = makeDeps(fetch, {
      load: async (_cwd, entry) => {
        if (entry === "cmssy/blocks.ts") {
          return {
            blocks: [
              { type: "hero", props: { title: { type: "text" } } },
              { type: "cta", props: {} },
            ],
          };
        }
        if (entry === "cmssy.config.ts") {
          return { cmssy: { org: "acme", workspaceSlug: "shop" } };
        }
        throw new Error(`unexpected module ${entry}`);
      },
    });
    mkdirSync(join(cwd, "cmssy"));
    writeFileSync(join(cwd, "cmssy/blocks.ts"), "export const blocks = [];\n");
    writeFileSync(join(cwd, "cmssy.config.ts"), "export const cmssy = {};\n");

    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(0);
    const save = calls.find((call) =>
      call.query.includes("CliSaveBlockManifest"),
    );
    expect(save?.headers["x-workspace-id"]).toBe("w1");
    expect(save?.headers.authorization).toBe("Bearer cs_test");
    expect(
      (save?.variables.blocks as Array<{ type: string }>).map((b) => b.type),
    ).toEqual(["cta", "hero"]);
    expect(
      save?.variables.onlyIfAbsent,
      "a manifest created between the probe and the save must not be replaced",
    ).toBe(true);
    const envIndex = calls.indexOf(
      calls.find((call) => call.query.includes("CliDraftSecret"))!,
    );
    expect(calls.indexOf(save!)).toBeGreaterThan(envIndex);
    expect(lines.join("\n")).toContain(
      "pushed the block manifest from cmssy/blocks.ts (2 blocks)",
    );
  });

  it("reports the installed SDK only when link creates the first active manifest", async () => {
    const hash = "b".repeat(64);
    const { fetch, calls } = adminFetch({
      saveManifest: { data: { blockManifest: { save: { hash, updatedAt: "now" } } } },
    });
    const { deps, cwd } = makeDeps(fetch, {
      load: async () => ({ blocks: [{ type: "hero", props: {} }] }),
    });
    mkdirSync(join(cwd, "cmssy"));
    writeFileSync(join(cwd, "cmssy/blocks.ts"), "");
    writeFileSync(join(cwd, "cmssy.config.ts"), "");
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ dependencies: { "@cmssy/core": "20.x", astro: "7.x" } }));
    const dir = join(cwd, "node_modules/@cmssy/core");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "20.0.1" }));
    expect(await runLink({ token: "cs_test", workspace: "shop", integration: "marketing" }, deps)).toBe(0);
    const report = calls.find(call => call.query.includes("reportIntegration("));
    expect(report?.variables).toEqual({ manifestHash: hash, key: "marketing", sdkVersion: "20.0.1", framework: "astro" });
    expect(report?.headers["x-workspace-id"]).toBe("w1");
  });

  it("leaves a manifest the workspace already has alone", async () => {
    const { fetch, calls } = adminFetch({ storedManifestHash: "live" });
    const { deps, lines, cwd } = makeDeps(fetch, {
      load: async () => ({ blocks: [{ type: "hero", props: {} }] }),
    });
    mkdirSync(join(cwd, "cmssy"));
    writeFileSync(join(cwd, "cmssy/blocks.ts"), "");
    writeFileSync(join(cwd, "cmssy.config.ts"), "");

    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);

    expect(code).toBe(0);
    const probe = calls.find((call) =>
      call.query.includes("CliBlockManifestHash"),
    );
    expect(probe?.headers["x-workspace-id"]).toBe("w1");
    expect(
      calls.some((call) => call.query.includes("CliSaveBlockManifest")),
      "a local checkout may register a subset of the deployed blocks; replacing the manifest from it breaks media on the live site",
    ).toBe(false);
    expect(lines.join("\n")).toContain("block manifest left unchanged");
    expect(lines.join("\n")).toContain("cmssy sync-manifest");
  });

  it("leaves a manifest another writer created after the probe alone", async () => {
    const { fetch } = adminFetch({
      saveManifest: {
        errors: [
          {
            message: "The block manifest changed since it was read",
            extensions: { code: "CONFLICT" },
          },
        ],
      },
    });
    const { deps, lines, cwd } = makeDeps(fetch, {
      load: async () => ({ blocks: [{ type: "hero", props: {} }] }),
    });
    mkdirSync(join(cwd, "cmssy"));
    writeFileSync(join(cwd, "cmssy/blocks.ts"), "");
    writeFileSync(join(cwd, "cmssy.config.ts"), "");

    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);

    expect(code).toBe(0);
    const output = lines.join("\n");
    expect(output).toContain("block manifest left unchanged");
    expect(output).not.toContain("block manifest not pushed");
  });

  it("skips the manifest push silently when the app has no blocks module", async () => {
    const { fetch, calls } = adminFetch();
    const { deps, lines } = makeDeps(fetch, {
      load: async () => {
        throw new Error("must not load anything");
      },
    });
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(0);
    expect(
      calls.some((call) => call.query.includes("CliSaveBlockManifest")),
    ).toBe(false);
    expect(lines.join("\n")).not.toContain("block manifest");
  });

  it("reports a manifest that cannot be collected without failing the link", async () => {
    const { fetch, calls } = adminFetch();
    const { deps, lines, cwd } = makeDeps(fetch, {
      load: async () => ({ blocks: [] }),
    });
    mkdirSync(join(cwd, "cmssy"));
    writeFileSync(join(cwd, "cmssy/blocks.ts"), "export const blocks = [];\n");
    writeFileSync(join(cwd, "cmssy.config.ts"), "export const cmssy = {};\n");
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(0);
    expect(
      calls.some((call) => call.query.includes("CliSaveBlockManifest")),
    ).toBe(false);
    const output = lines.join("\n");
    expect(output).toContain("block manifest not pushed");
    expect(output).toContain("empty `blocks` array");
    expect(output).toContain("cmssy add block");
  });

  it("exposes the linked slugs to the loaded config before pushing the manifest", async () => {
    const { fetch } = adminFetch();
    const seen: Record<string, string | undefined> = {};
    const { deps, cwd } = makeDeps(fetch, {
      load: async (_cwd, entry) => {
        if (entry === "cmssy.config.ts") {
          seen.org = deps.env.CMSSY_ORG_SLUG;
          seen.workspace = deps.env.CMSSY_WORKSPACE_SLUG;
          seen.secret = deps.env.CMSSY_DRAFT_SECRET;
        }
        return { blocks: [{ type: "hero", props: {} }] };
      },
    });
    mkdirSync(join(cwd, "cmssy"));
    writeFileSync(join(cwd, "cmssy/blocks.ts"), "");
    writeFileSync(join(cwd, "cmssy.config.ts"), "");
    expect(await runLink({ token: "cs_test", workspace: "shop" }, deps)).toBe(0);
    expect(seen).toEqual({ org: "acme", workspace: "shop", secret: "s3cret" });
  });

  it("leaves the preview URL unchanged when there is no flag and no terminal", async () => {
    const { fetch, calls } = adminFetch();
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(0);
    expect(calls.some((call) => call.query.includes("CliSetPreviewUrl"))).toBe(
      false,
    );
    expect(lines.join("\n")).toContain("preview URL left unchanged");
  });

  it("prints the permission fix when the draft secret read is forbidden", async () => {
    const { fetch } = adminFetch({
      draftSecret: {
        errors: [{ message: "Forbidden", extensions: { code: "FORBIDDEN" } }],
      },
    });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("PAGES_EDIT");
  });

  it("names the site settings permission when the preview URL is forbidden", async () => {
    const { fetch } = adminFetch({
      setPreviewUrl: {
        errors: [
          {
            message: "Missing permission: site_config:edit",
            extensions: { code: "FORBIDDEN" },
          },
        ],
      },
    });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink(
      {
        token: "cs_test",
        workspace: "shop",
        previewUrl: "https://shop.example.com",
      },
      deps,
    );
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("SITE_CONFIG_EDIT");
    expect(lines.join("\n")).not.toContain("PAGES_EDIT");
  });

  it("names the token's permissions, not the user's role, when a read-only token is refused", async () => {
    const { fetch } = adminFetch({
      draftSecret: {
        errors: [
          {
            message: "Permission outside API token preset",
            extensions: { code: "FORBIDDEN" },
          },
        ],
      },
    });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("Full access");
    expect(lines.join("\n")).not.toContain("PAGES_EDIT");
  });

  it("refuses a bare slug two organizations share and names both", async () => {
    const { fetch, calls } = adminFetch({
      mine: {
        data: {
          workspace: {
            mine: [
              ...workspaces,
              { id: "w3", slug: "blog", name: "Blog", organizationSlug: "beta" },
            ],
          },
        },
      },
    });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "blog" }, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("acme/blog, beta/blog");
    expect(
      calls.filter((call) => call.variables.workspaceId !== undefined),
      "linking must not read a secret from whichever workspace came first",
    ).toEqual([]);
  });

  it("links the org-scoped name when two organizations share the slug", async () => {
    const { fetch } = adminFetch({
      mine: {
        data: {
          workspace: {
            mine: [
              ...workspaces,
              { id: "w3", slug: "blog", name: "Blog", organizationSlug: "beta" },
            ],
          },
        },
      },
    });
    const { deps, cwd } = makeDeps(fetch);
    const code = await runLink(
      { token: "cs_test", workspace: "beta/blog" },
      deps,
    );
    expect(code).toBe(0);
    expect(readFileSync(join(cwd, ".env.local"), "utf8")).toContain(
      "CMSSY_ORG_SLUG=beta",
    );
  });

  it("rejects an unknown --workspace with the available slugs", async () => {
    const { fetch } = adminFetch();
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "nope" }, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("acme/shop, acme/blog");
  });

  it("fails on an invalid token without a stacktrace", async () => {
    const { fetch } = adminFetch({
      mine: {
        errors: [
          {
            message: "Unauthenticated",
            extensions: { code: "UNAUTHENTICATED" },
          },
        ],
      },
    });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_bad", workspace: "shop" }, deps);
    expect(code).toBe(1);
    const output = lines.join("\n");
    expect(output).toContain("rejected the token");
    expect(output).not.toContain("at ");
  });

  it("treats prod's bare 'Not authorized' message as a bad token", async () => {
    const { fetch } = adminFetch({
      mine: { errors: [{ message: "Not authorized" }] },
    });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_bad", workspace: "shop" }, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("rejected the token");
  });

  it("runs the preflight and prints the editor deep link on success", async () => {
    const { fetch } = adminFetch({
      draftSecretValid: {
        errors: [{ message: 'Cannot query field "draftSecretValid"' }],
      },
    });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(0);
    const output = lines.join("\n");
    expect(output).toContain("✓ workspace acme/shop is reachable");
    expect(output).toContain("? this cmssy platform does not support");
    expect(output).toContain(
      "https://www.cmssy.io/dashboard/organizations/acme/workspaces/shop/editor",
    );
  });

  it("prints the draft preview URL when the workspace reports a preview URL", async () => {
    const { fetch } = adminFetch();
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(0);
    const output = lines.join("\n");
    expect(output).toContain("Preview drafts without the editor");
    expect(output).toContain(
      "http://localhost:3000/api/draft?secret=s3cret&redirect=%2F",
    );
    expect(output).toContain(
      "exit draft mode: http://localhost:3000/api/draft?disable=1",
    );
  });

  it("confirms the /api/draft route is mounted when it answers 401", async () => {
    const { fetch } = adminFetch({ draftRouteStatus: 401 });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(0);
    expect(lines.join("\n")).toContain(
      "the /api/draft route is mounted at http://localhost:3000",
    );
  });

  it("fails with the fix snippet when the /api/draft route 404s", async () => {
    const { fetch } = adminFetch({ draftRouteStatus: 404 });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(1);
    const output = lines.join("\n");
    expect(output).toContain("the /api/draft route is not mounted");
    expect(output).toContain("app/api/draft/route.ts");
    expect(output).toContain("createDraftRoute(cmssy)");
    expect(output).not.toContain("Preview drafts without the editor");
  });

  it("flags a misconfigured /api/draft route when it 500s", async () => {
    const { fetch } = adminFetch({ draftRouteStatus: 500 });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain(
      "the /api/draft route is mounted but misconfigured",
    );
  });

  it("points the 404 fix at src/app when the project uses the src directory", async () => {
    const { fetch } = adminFetch({ draftRouteStatus: 404 });
    const { deps, lines, cwd } = makeDeps(fetch);
    mkdirSync(join(cwd, "src", "app"), { recursive: true });
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("src/app/api/draft/route.ts");
  });

  it("fails when the workspace preview URL is not a valid URL", async () => {
    const { fetch } = adminFetch({
      siteConfig: {
        data: { public: { siteConfig: { previewUrl: "not-a-url" } } },
      },
    });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("is not a valid URL");
  });

  it("skips the draft preview URL when the draft secret check fails", async () => {
    const { fetch } = adminFetch({
      draftSecretValid: {
        data: { public: { draftSecretValid: false } },
      },
    });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(1);
    expect(lines.join("\n")).not.toContain("Preview drafts without the editor");
  });

  it("skips the draft preview URL when the workspace has no preview URL", async () => {
    const { fetch } = adminFetch({
      siteConfig: {
        data: { public: { siteConfig: { previewUrl: null } } },
      },
    });
    const { deps, lines } = makeDeps(fetch);
    const code = await runLink({ token: "cs_test", workspace: "shop" }, deps);
    expect(code).toBe(0);
    expect(lines.join("\n")).not.toContain("Preview drafts without the editor");
  });
});

describe("runLink publish webhook", () => {
  const origin = "https://shop.example.com";
  const url = `${origin}/api/revalidate`;
  const endpoint = {
    url,
    enabled: true,
    disabledReason: null,
    events: ["content.changed"],
  };
  const denied = { errors: [{ message: "Forbidden" }] };

  async function link({
    route = "app/api/revalidate/route.ts",
    previewUrl = origin,
    secret = false,
    list = [],
    overrides = {},
    env = {},
    prepare,
    onCreate,
  }: {
    env?: Record<string, string>;
    prepare?: (cwd: string) => void;
    onCreate?: (cwd: string) => void;
    route?: string;
    previewUrl?: string | null;
    secret?: boolean;
    list?: unknown[];
    overrides?: Record<string, unknown>;
  } = {}) {
    const { fetch, calls } = adminFetch({
      webhooks: { data: { webhook: { list } } },
      ...overrides,
    });
    const { deps, lines, cwd } = makeDeps(((url, init) => {
      if (String(init?.body).includes("CliCreateWebhook")) onCreate?.(cwd);
      return fetch(url, init);
    }) as typeof fetch);
    Object.assign(deps.env, env);
    if (route) {
      mkdirSync(dirname(join(cwd, route)), { recursive: true });
      writeFileSync(join(cwd, route), "");
    }
    const path = join(cwd, ".env.local");
    const existing = secret ? "CMSSY_WEBHOOK_SECRET=old-signing-secret\n" : "";
    writeFileSync(path, `# keep\nOTHER=value\n${existing}`);
    prepare?.(cwd);
    const code = await runLink(
      {
        token: "cs_test",
        workspace: "shop",
        previewUrl: previewUrl ?? undefined,
      },
      deps,
    );
    expect(code).toBe(0);
    const output = lines.join("\n");
    expect(output).not.toMatch(
      /new-signing-secret|old-signing-secret|private-query/,
    );
    expect(output).toContain("Edit this site visually");
    const requests = calls.filter((call) => call.query.includes("Webhook"));
    const written = statSync(path).isFile() ? readFileSync(path, "utf8") : "";
    if (secret) expect(written).toContain(existing);
    return { requests, output, written, env: deps.env };
  }

  it.each([
    "app/api/revalidate/route.ts",
    "src/app/api/revalidate/route.tsx",
    "app/api/revalidate/route.js",
    "app/api/revalidate/route.jsx",
  ])("creates and stores a signing secret for %s", async (route) => {
    const { requests, output, written, env } = await link({
      route,
      previewUrl: `${origin}/shop`,
      list: [{ ...endpoint, url: `${url}/other` }],
    });
    expect(requests).toHaveLength(2);
    expect(requests[0]?.query).toContain("CliWebhooks");
    expect(requests[1]?.query).toContain("CliCreateWebhook");
    for (const request of requests) {
      expect(request.headers["x-workspace-id"]).toBe("w1");
    }
    expect(requests[1]?.variables).toEqual({
      input: {
        url,
        events: ["content.changed"],
        description: "Publish revalidation (cmssy link)",
      },
    });
    expect(written).toContain("# keep\nOTHER=value\n");
    expect(written).toContain("CMSSY_DRAFT_SECRET=s3cret");
    expect(written).toContain("CMSSY_WEBHOOK_SECRET=new-signing-secret");
    expect(env.CMSSY_WEBHOOK_SECRET).toBe("new-signing-secret");
    expect(output).toMatch(
      /✓.*created the webhook.*CMSSY_WEBHOOK_SECRET.*\.env.local.*host and redeploy.*refused/,
    );
  });

  it.each([
    { route: "" },
    { route: "app/api/revalidate/route.mjs" },
    { previewUrl: null },
    { previewUrl: "http://localhost:3000" },
  ])("skips webhook setup for %j", async (options) => {
    const { requests, output } = await link(options);
    expect(requests).toHaveLength(0);
    expect(output).not.toMatch(/webhook/i);
  });

  it.each([
    {
      name: "disabled with a reason",
      list: [
        { ...endpoint, enabled: false, disabledReason: "timeouts", events: [] },
      ],
      secret: true,
      message:
        /\?.*disabled \(timeouts\).*enable it under Settings -> Webhooks/,
    },
    {
      name: "disabled without a reason",
      list: [{ ...endpoint, enabled: false }],
      message: /\?.*disabled - enable it under Settings -> Webhooks/,
    },
    {
      name: "missing event",
      list: [{ ...endpoint, events: ["other"] }],
      secret: true,
      message: /\?.*content.changed.*add the event under Settings -> Webhooks/,
    },
    {
      name: "matching URL with trailing slash and query",
      list: [{ ...endpoint, url: `${url}/?key=private-query` }],
      secret: true,
      message: /✓.*publish webhook.*already exists/,
    },
    {
      name: "working duplicate after disabled and missing-event endpoints",
      list: [
        { ...endpoint, enabled: false },
        { ...endpoint, events: [] },
        endpoint,
      ],
      secret: true,
      message: /✓.*publish webhook.*already exists/,
    },
    {
      name: "missing local secret",
      list: [endpoint],
      message:
        /\?.*only once.*Copy CMSSY_WEBHOOK_SECRET from your host.*rotate.*Settings -> Webhooks/,
    },
    {
      name: "secret for another origin",
      list: [{ ...endpoint, url: "https://other.example.com/api/revalidate" }],
      secret: true,
      message:
        /\?.*no webhook created.*CMSSY_WEBHOOK_SECRET belongs to another webhook.*Remove.*run cmssy link again/,
    },
    {
      name: "hidden address",
      list: [{ ...endpoint, url: null }],
      message: /\?.*cannot manage.*WEBHOOKS_MANAGE.*Settings -> Webhooks/,
    },
    {
      name: "hidden address alongside a match",
      list: [endpoint, { ...endpoint, url: null }],
      message: /\?.*cannot manage.*WEBHOOKS_MANAGE.*Settings -> Webhooks/,
    },
    {
      name: "list denied",
      overrides: { webhooks: denied },
      message: /\?.*cannot manage.*WEBHOOKS_MANAGE.*Settings -> Webhooks/,
    },
    {
      name: "network failure",
      overrides: { webhooks: new Error("offline") },
      message: /\?.*cannot reach the cmssy API.*check your network connection/,
    },
  ])("avoids creation for $name", async (options) => {
    const { requests, output } = await link(options);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.query).toContain("CliWebhooks");
    expect(output).toMatch(options.message);
  });

  it("keeps a stored secret that an empty shell variable hides", async () => {
    const { requests, output } = await link({
      secret: true,
      env: { CMSSY_WEBHOOK_SECRET: "" },
    });
    expect(requests).toHaveLength(1);
    expect(output).toMatch(/\?.*no webhook created.*Remove the variable/);
  });

  it("creates nothing when the secret is set only in the shell", async () => {
    const { requests, written } = await link({
      env: { CMSSY_WEBHOOK_SECRET: "old-signing-secret" },
    });
    expect(requests).toHaveLength(1);
    expect(written).not.toContain("CMSSY_WEBHOOK_SECRET");
  });

  it("continues when the new secret cannot be saved", async () => {
    const { output, written } = await link({
      onCreate: (cwd) => {
        rmSync(join(cwd, ".env.local"));
        mkdirSync(join(cwd, ".env.local"));
      },
    });
    expect(output).toMatch(
      /\?.*created the webhook.*could not save its signing secret.*EISDIR.*rotate the secret under Settings -> Webhooks/,
    );
    expect(written).toBe("");
  });

  it("continues when the route file cannot be read", async () => {
    const { requests, output } = await link({
      prepare: (cwd) => {
        const route = join(cwd, "app/api/revalidate/route.ts");
        rmSync(route);
        symlinkSync(route, route);
      },
    });
    expect(requests).toHaveLength(0);
    expect(output).toMatch(/\?.*could not set up the publish webhook.*ELOOP/);
  });

  it("continues after creation is denied", async () => {
    const { requests, output, written } = await link({
      overrides: { createWebhook: denied },
    });
    expect(requests[1]?.query).toContain("CliCreateWebhook");
    expect(output).toMatch(
      /\?.*cannot manage.*WEBHOOKS_MANAGE.*Settings -> Webhooks/,
    );
    expect(written).not.toContain("CMSSY_WEBHOOK_SECRET");
  });
});
