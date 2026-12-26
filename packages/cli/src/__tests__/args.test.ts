import { describe, expect, it } from "vitest";

import {
  flagValue,
  hasFlag,
  routesArgs,
  doctorArgs,
  templateArgs,
} from "../args";

describe("flagValue", () => {
  it("reads --flag value and --flag=value", () => {
    expect(flagValue(["--blocks", "lib/x.ts"], "--blocks")).toBe("lib/x.ts");
    expect(flagValue(["--blocks=lib/x.ts"], "--blocks")).toBe("lib/x.ts");
    expect(flagValue(["--dry-run"], "--blocks")).toBeUndefined();
  });

  it("refuses a trailing flag with no value instead of silently falling back", () => {
    expect(() => flagValue(["--dry-run", "--blocks"], "--blocks")).toThrow(
      "--blocks needs a value",
    );
  });

  it("refuses a flag whose value is the next flag", () => {
    expect(() => flagValue(["--blocks", "--dry-run"], "--blocks")).toThrow(
      "--blocks needs a value",
    );
  });

  it("hasFlag", () => {
    expect(hasFlag(["--dry-run"], "--dry-run")).toBe(true);
    expect(hasFlag([], "--dry-run")).toBe(false);
  });
});

describe("routes and doctor flags", () => {
  it("rejects misspelled safety flags before writes or network calls", () => {
    expect(() => routesArgs(["--dryrun"])).toThrow(/--dryrun/);
    expect(() => doctorArgs(["--off-line"])).toThrow(/--off-line/);
  });

  it("supports dry runs in a subdirectory and offline checks", () => {
    expect(routesArgs(["--dir=web", "--dry-run"])).toMatchObject({
      dir: "web",
      dryRun: true,
    });
    expect(doctorArgs(["--dir", "web", "--offline"])).toMatchObject({
      dir: "web",
      offline: true,
    });
  });
});

describe("template flags", () => {
  it("reads the directory, commit and report flags", () => {
    expect(
      templateArgs(["--dir", "web", "--since=abcdef0", "--files", "--check"]),
    ).toEqual({
      dir: "web",
      since: "abcdef0",
      files: true,
      check: true,
    });
  });

  it("rejects unknown flags and missing commits", () => {
    expect(() => templateArgs(["--chek"])).toThrow(/--chek/);
    expect(() => templateArgs(["--since"])).toThrow(/--since/);
  });
});
