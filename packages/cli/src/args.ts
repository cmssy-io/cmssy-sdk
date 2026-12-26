import { parseArgs } from "node:util";

import { CliError } from "./admin-client";

export function flagValue(args: string[], name: string): string | undefined {
  const index = args.findIndex((arg) => arg === name);
  if (index !== -1) {
    const value = args[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new CliError(
        `${name} needs a value`,
        `pass ${name} <value>, or ${name}=<value>`,
      );
    }
    return value;
  }
  return args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
}

export function hasFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

// Unknown flags must never turn a dry run into a write or an offline check
// into a request.
export function routesArgs(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      dir: { type: "string" },
      "dry-run": { type: "boolean" },
    },
  });
  return { dir: values.dir, dryRun: values["dry-run"] };
}

export function doctorArgs(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      dir: { type: "string" },
      offline: { type: "boolean" },
      "preview-url": { type: "string" },
    },
  });
  return {
    dir: values.dir,
    offline: values.offline,
    previewUrl: values["preview-url"],
  };
}

export function templateArgs(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      dir: { type: "string" },
      since: { type: "string" },
      files: { type: "boolean" },
      check: { type: "boolean" },
    },
  });
  return values;
}

export function typesArgs(args: string[]) {
  return {
    out: flagValue(args, "--out"),
    org: flagValue(args, "--org"),
    workspace: flagValue(args, "--workspace"),
    check: hasFlag(args, "--check"),
    includePages: hasFlag(args, "--include-pages"),
    token: flagValue(args, "--token"),
    operationsOut: flagValue(args, "--operations-out"),
    noRegister: hasFlag(args, "--no-register"),
    noOperations: hasFlag(args, "--no-operations"),
  };
}
