import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { API_TOKEN_HEADER_NAME } from "@cmssy/core";
import { describe, expect, it } from "vitest";

import { runDoctor } from "../doctor";
import { cliVersion } from "../init";

function app() {
  const cwd = mkdtempSync(join(tmpdir(), "cmssy-doctor-"));
  const lines: string[] = [];
  const operations: string[] = [];
  const env = {
    CMSSY_ORG_SLUG: "org",
    CMSSY_WORKSPACE_SLUG: "shop",
    CMSSY_DRAFT_SECRET: "",
    CMSSY_API_URL: "https://local.example/graphql",
  };
  writeFileSync(join(cwd, "package.json"), JSON.stringify({
    dependencies: { "@cmssy/core": cliVersion(), "@cmssy/react": cliVersion() },
  }));
  function install(name: string, version: string) {
    const dir = join(cwd, "node_modules/@cmssy", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ version }));
  }
  install("core", cliVersion());
  install("react", cliVersion());

  const deps = {
    cwd,
    env,
    log: (line: string) => lines.push(line),
    fetch: async (url: string | URL | Request, init?: RequestInit) => {
      expect(url).toBe("https://local.example/public/org/shop/graphql");
      const { query } = JSON.parse(String(init?.body));
      operations.push(query);
      if (query.includes("draftSecretValid")) {
        return Response.json({ data: { public: { draftSecretValid: false } } });
      }
      return Response.json({ data: { public: { siteConfig: {} } } });
    },
  };
  return { deps, install, lines, operations };
}

describe("doctor", () => {
  it("verifies the live delivery path without requiring preview credentials or writing files", async () => {
    const { deps, operations, lines } = app();
    const path = join(deps.cwd, "package.json");
    const previous = readFileSync(path, "utf8");
    expect(await runDoctor(deps)).toBe(0);
    expect(operations).toHaveLength(1);
    expect(operations[0]).toContain("siteConfig");
    expect(lines.join("\n")).toContain("org/shop is reachable");
    expect(readFileSync(path, "utf8")).toBe(previous);
  });

  it("uses the configured delivery token for workspace and preview checks when anonymous reads are throttled", async () => {
    const { deps, lines } = app();
    writeFileSync(join(deps.cwd, ".env.local"), "CMSSY_API_TOKEN=cs_doctor_fixture\n");
    deps.env.CMSSY_DRAFT_SECRET = "preview";
    const requests: string[] = [];
    deps.fetch = async (url, init) => {
      requests.push(String(url));
      const token = new Headers(init?.headers).get(API_TOKEN_HEADER_NAME);
      if (token !== "cs_doctor_fixture") return new Response(null, { status: 429 });
      const { query } = JSON.parse(String(init?.body));
      const result = query.includes("draftSecretValid")
        ? { draftSecretValid: true }
        : { siteConfig: {} };
      return Response.json({ data: { public: result } });
    };

    expect(await runDoctor(deps)).toBe(0);
    expect(requests).toEqual([
      "https://local.example/public/org/shop/graphql",
      "https://local.example/public/org/shop/graphql",
    ]);
    expect(lines.join("\n")).not.toContain("cs_doctor_fixture");
  });

  it("reports skewed installed SDK versions", async () => {
    const { deps, install, lines } = app();
    install("react", "10.0.0");
    expect(await runDoctor(deps)).toBe(1);
    expect(lines.join("\n")).toContain("@cmssy/react@10.0.0");
  });

  it("fails when a configured preview secret does not match", async () => {
    const { deps, lines, operations } = app();
    deps.env.CMSSY_DRAFT_SECRET = "test-preview-value";
    expect(await runDoctor(deps)).toBe(1);
    expect(operations).toHaveLength(2);
    expect(lines.join("\n")).toContain("does not match");
    expect(lines.join("\n")).not.toContain("test-preview-value");
  });

  it("refuses a bare workspace slug before sending any request", async () => {
    const { deps, operations, lines } = app();
    deps.env.CMSSY_ORG_SLUG = "";
    expect(await runDoctor(deps)).toBe(1);
    expect(operations).toEqual([]);
    expect(lines.join("\n")).toContain("CMSSY_ORG_SLUG");
  });
});
