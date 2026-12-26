import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";

import { runAddBlock } from "./add-block";
import {
  doctorArgs,
  flagValue,
  hasFlag,
  routesArgs,
  templateArgs,
} from "./args";
import { runDoctor } from "./doctor";
import { runInit } from "./init";
import { runLink } from "./link";
import { runRoutes } from "./routes";
import { runSyncManifest, SYNC_MANIFEST_USAGE } from "./sync-manifest";
import { runTemplate } from "./template";
import { runTypes } from "./types-command";

const USAGE = [
  "usage: cmssy <command>",
  "  cmssy init [--dir <path>] [--force] [--move-root]",
  "  cmssy routes [--dir <path>] [--dry-run]",
  "  cmssy template [--dir <path>] [--since <commit>] [--files] [--check]",
  "  cmssy doctor [--dir <path>] [--offline] [--preview-url <url>]",
  "  cmssy add block <name> [--dir <path>]",
  "  cmssy link [--token <cs_...>] [--workspace <slug>] [--preview-url <url>] [--integration <key>]",
  "  cmssy types [--out <path>] [--operations-out <path>] [--no-operations]",
  "              [--check] [--org <slug>] [--workspace <slug>]",
  "              [--include-pages] [--token <cs_...>]",
  ...SYNC_MANIFEST_USAGE,
].join("\n");

async function runLinkCommand(args: string[]): Promise<number> {
  const rl = process.stdin.isTTY
    ? createInterface({ input: process.stdin, output: process.stdout })
    : null;
  try {
    return await runLink(
      {
        token: flagValue(args, "--token"),
        workspace: flagValue(args, "--workspace"),
        previewUrl: flagValue(args, "--preview-url"),
        integration: flagValue(args, "--integration"),
      },
      {
        cwd: process.cwd(),
        env: process.env,
        log: (line) => console.log(line),
        fetch: globalThis.fetch,
        isTty: rl !== null,
        ask: (question) => (rl ? rl.question(question) : Promise.resolve("")),
      },
    );
  } finally {
    rl?.close();
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "init") {
    process.exitCode = runInit(
      {
        dir: flagValue(args, "--dir"),
        force: hasFlag(args, "--force"),
        moveRoot: hasFlag(args, "--move-root"),
      },
      { cwd: process.cwd(), log: (line) => console.log(line) },
    );
    return;
  }
  if (command === "add") {
    const [kind, name, ...rest] = args;
    if (kind !== "block" || name === undefined || name.startsWith("--")) {
      console.error(USAGE);
      process.exitCode = 1;
      return;
    }
    process.exitCode = runAddBlock(
      { name, dir: flagValue(rest, "--dir") },
      { cwd: process.cwd(), log: (line) => console.log(line) },
    );
    return;
  }
  if (command === "link") {
    process.exitCode = await runLinkCommand(args);
    return;
  }
  if (
    (command === "routes" || command === "doctor" || command === "template") &&
    hasFlag(args, "--help")
  ) {
    console.log(USAGE);
    return;
  }
  if (command === "template") {
    process.exitCode = await runTemplate(templateArgs(args), {
      cwd: process.cwd(),
      log: (line) => console.log(line),
    });
    return;
  }
  if (command === "routes") {
    process.exitCode = runRoutes(routesArgs(args), {
      cwd: process.cwd(),
      log: (line) => console.log(line),
    });
    return;
  }
  if (command === "doctor") {
    const { dir, ...options } = doctorArgs(args);
    process.exitCode = await runDoctor(
      {
        cwd: resolve(process.cwd(), dir ?? "."),
        env: process.env,
        log: (line) => console.log(line),
        fetch: globalThis.fetch,
      },
      options,
    );
    return;
  }
  if (command === "types") {
    process.exitCode = await runTypes(
      {
        out: flagValue(args, "--out"),
        org: flagValue(args, "--org"),
        workspace: flagValue(args, "--workspace"),
        check: hasFlag(args, "--check"),
        includePages: hasFlag(args, "--include-pages"),
        token: flagValue(args, "--token"),
        operationsOut: flagValue(args, "--operations-out"),
        noOperations: hasFlag(args, "--no-operations"),
      },
      {
        cwd: process.cwd(),
        env: process.env,
        log: (line) => console.log(line),
        fetch: globalThis.fetch,
      },
    );
    return;
  }
  if (command === "sync-manifest") {
    process.exitCode = await runSyncManifest(
      {
        help: hasFlag(args, "--help"),
        blocks: flagValue(args, "--blocks"),
        config: flagValue(args, "--config"),
        token: flagValue(args, "--token"),
        org: flagValue(args, "--org"),
        workspace: flagValue(args, "--workspace"),
        dryRun: hasFlag(args, "--dry-run"),
        allowLossy: hasFlag(args, "--allow-lossy"),
        allowRemovals: hasFlag(args, "--allow-removals"),
        integration: flagValue(args, "--integration"),
      },
      {
        cwd: process.cwd(),
        env: process.env,
        log: (line) => console.log(line),
        fetch: globalThis.fetch,
      },
    );
    return;
  }
  console.error(USAGE);
  process.exitCode = command === undefined || command === "--help" ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(
    `cmssy: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
