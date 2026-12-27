import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import * as index from "../index";
import * as server from "../server";
import * as middleware from "../middleware";
import * as imageLoader from "../image-loader";
import * as client from "../client";

describe("@cmssy/next public surface", () => {
  it("exports exactly these names from the root", () => {
    expect(Object.keys(index).sort()).toMatchSnapshot();
  });

  it("exports exactly these names from /server", () => {
    expect(Object.keys(server).sort()).toMatchSnapshot();
  });

  it("exports exactly these names from /middleware", () => {
    expect(Object.keys(middleware).sort()).toMatchSnapshot();
  });

  it("exports exactly these names from /client", () => {
    expect(Object.keys(client).sort()).toMatchSnapshot();
  });

  it("exports exactly these names from /image-loader", () => {
    expect(Object.keys(imageLoader).sort()).toMatchSnapshot();
  });

  it("publishes exactly these subpaths", () => {
    const pkg = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { exports: Record<string, unknown> };

    expect(Object.keys(pkg.exports).sort()).toMatchSnapshot();
  });
});
