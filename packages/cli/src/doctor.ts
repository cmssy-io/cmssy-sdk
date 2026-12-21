import {
  checkDraftSecret,
  checkPreviewUrl,
  checkWorkspaceReachable,
  type PreflightConfig,
  type PreflightResult,
} from "@cmssy/core/preflight";

import { CliError } from "./admin-client";
import { loadEnvFiles } from "./env-load";
import { formatResult } from "./format";
import {
  FRAMEWORKS,
  RUNTIME_SDK_PACKAGES,
  installedPackage,
  readPackageJson,
  type PackageManifest,
} from "./framework";
import { cliVersion } from "./init";
import { checkDraftRouteMounted } from "./link";
import { planRoutes } from "./routes";
import type { TypesDeps } from "./types-command";

interface DoctorOptions {
  offline?: boolean;
  previewUrl?: string;
}

function checkVersions(cwd: string, pkg: PackageManifest): PreflightResult[] {
  const declared = { ...pkg.dependencies, ...pkg.devDependencies };
  const runtime = RUNTIME_SDK_PACKAGES.filter(
    (name) => declared[name] !== undefined,
  );
  const tools = ["@cmssy/cli", "@cmssy/eslint-plugin", "@cmssy/codemod"];
  const names = [
    ...runtime,
    ...tools.filter((name) => declared[name] !== undefined),
  ];
  if (runtime.length === 0) {
    return [
      {
        status: "fail",
        message: "no cmssy SDK packages in package.json",
        fix: "run cmssy init or install @cmssy/core",
      },
    ];
  }

  const versions = names.map((name) => installedPackage(cwd, name)?.version);
  const details = names
    .map((name, i) => name + "@" + (versions[i] || "missing"))
    .join(", ");
  const aligned = versions.every(Boolean) && new Set(versions).size === 1;
  const results: PreflightResult[] = [
    aligned
      ? { status: "ok", message: details }
      : {
          status: "fail",
          message: details,
          fix: "install matching versions of all cmssy SDK packages",
        },
  ];
  const cli = cliVersion();
  // Compare to the CLI in hand. A local version is not a registry's latest tag.
  if (
    versions.some((version) => version && Number(version.split(".")[0]) < 20)
  ) {
    results.push({
      status: "unknown",
      message: `before upgrading to v20, move delivery imports to @cmssy/core. Preview changes with npx @cmssy/codemod@${cli} v20 . --dry`,
    });
  } else if (aligned && versions[0] !== cli) {
    results.push({
      status: "unknown",
      message: `running CLI ${cli} differs from SDK ${versions[0]}. Use matching releases when upgrading.`,
    });
  }
  return results;
}

function checkRoutes(
  cwd: string,
  pkg: PackageManifest,
  env: TypesDeps["env"],
): PreflightResult[] {
  const declared = { ...pkg.dependencies, ...pkg.devDependencies };
  const framework = FRAMEWORKS.find(
    (item) =>
      declared["@cmssy/" + item.name] &&
      item.detect.some((name) => declared[name]),
  );
  if (!framework) return [];
  try {
    const plan = planRoutes(cwd, pkg, framework);
    const results: PreflightResult[] = [];
    const missing = plan.files
      .filter((file) => !file.existing)
      .map((file) => file.target);
    if (missing.length || plan.missingInputs.length) {
      const paths = [...plan.missingInputs, ...missing];
      const message =
        framework.label + " conventional paths not found: " + paths.join(", ");
      const fix = "review custom routes or run cmssy routes --dry-run";
      // File conventions cannot prove a custom or static integration is broken.
      results.push(
        plan.managed
          ? { status: "fail", message, fix }
          : { status: "unknown", message: message + ". " + fix },
      );
    } else {
      results.push({
        status: "ok",
        message: framework.label + " route files found",
      });
    }
    for (const note of plan.notes)
      results.push({ status: "unknown", message: note });
    if (framework.name === "next" && !env.CMSSY_WEBHOOK_SECRET?.trim()) {
      results.push({
        status: "unknown",
        message:
          "set CMSSY_WEBHOOK_SECRET to enable publish revalidation at /api/revalidate",
      });
    }
    return results;
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    return [{ status: "unknown", message: error.message + ". " + error.fix }];
  }
}

function previewOrigin(value: string | undefined): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:")
      return url.origin;
  } catch {}
}

export async function runDoctor(
  deps: TypesDeps,
  options: DoctorOptions = {},
): Promise<number> {
  const { cwd, env, log } = deps;
  loadEnvFiles(cwd, env);
  const pkg = readPackageJson(cwd);
  let failed = false;
  function report(result: PreflightResult) {
    log(formatResult(result));
    if (result.status === "fail") failed = true;
  }
  for (const check of [
    ...checkVersions(cwd, pkg),
    ...checkRoutes(cwd, pkg, env),
  ])
    report(check);

  const org = env.CMSSY_ORG_SLUG?.trim();
  const workspaceSlug = env.CMSSY_WORKSPACE_SLUG?.trim();
  const draftSecret = env.CMSSY_DRAFT_SECRET?.trim();
  if (!draftSecret) {
    report({
      status: "unknown",
      message: "preview is optional. Set CMSSY_DRAFT_SECRET to verify it.",
    });
  }
  if (!org || !workspaceSlug) {
    report({
      status: options.offline ? "unknown" : "fail",
      message: "set CMSSY_ORG_SLUG and CMSSY_WORKSPACE_SLUG",
      fix: "run cmssy link or configure both slugs in .env.local",
    });
  }
  const expected = previewOrigin(options.previewUrl);
  if (options.previewUrl !== undefined && !expected) {
    report({
      status: "fail",
      message: "--preview-url needs an HTTP or HTTPS origin",
    });
    return 1;
  }
  if (options.offline) {
    report({
      status: "unknown",
      message: "offline - skipped workspace and preview requests",
    });
    return failed ? 1 : 0;
  }
  if (!org || !workspaceSlug) return 1;
  const config: PreflightConfig = {
    org,
    workspaceSlug,
    apiUrl: env.CMSSY_API_URL,
    apiToken: env.CMSSY_API_TOKEN?.trim(),
    draftSecret,
    fetch: deps.fetch,
  };
  const workspace = await checkWorkspaceReachable(config);
  report(workspace);
  if (workspace.status !== "ok") return 1;

  if (draftSecret) {
    const draft = await checkDraftSecret(config);
    report(draft);
    if (draft.status !== "ok") failed = true;
  }
  const configured = previewOrigin(workspace.previewUrl);
  if (expected) {
    const preview = checkPreviewUrl(configured, expected);
    report(preview);
    const declared = { ...pkg.dependencies, ...pkg.devDependencies };
    if (preview.status === "ok" && declared["@cmssy/next"]) {
      report(await checkDraftRouteMounted(expected, deps.fetch, cwd));
    }
  } else if (draftSecret && !configured) {
    report({
      status: "unknown",
      message:
        "no valid preview URL is configured. Check Settings → Headless or use editor dev mode.",
    });
  }
  return failed ? 1 : 0;
}
