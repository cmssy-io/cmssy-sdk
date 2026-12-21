import {
  checkDraftSecret,
  checkWorkspaceReachable,
  type PreflightConfig,
  type PreflightResult,
} from "@cmssy/core/preflight";

import { loadEnvFiles } from "./env-load";
import { formatResult } from "./format";
import { installedPackage, readPackageJson } from "./framework";
import type { TypesDeps } from "./types-command";

function checkVersions(cwd: string): PreflightResult {
  const pkg = readPackageJson(cwd);
  const declared = { ...pkg.dependencies, ...pkg.devDependencies };
  const names = ["core", "react", "next", "astro", "remix"]
    .map(name => `@cmssy/${name}`)
    .filter(name => declared[name] !== undefined);
  if (!names.length) {
    return { status: "fail", message: "no cmssy SDK packages in package.json", fix: "run cmssy init or install @cmssy/core" };
  }

  const versions = names.map(name => installedPackage(cwd, name)?.version);
  const details = names.map((name, i) => `${name}@${versions[i] || "missing"}`).join(", ");
  if (versions.some(version => !version) || new Set(versions).size !== 1) {
    return { status: "fail", message: details, fix: "install matching versions of all cmssy SDK packages" };
  }
  return { status: "ok", message: details };
}

export async function runDoctor(deps: TypesDeps): Promise<number> {
  const { cwd, env, log } = deps;
  loadEnvFiles(cwd, env);
  const packages = checkVersions(cwd);
  log(formatResult(packages));
  const org = env.CMSSY_ORG_SLUG?.trim();
  const workspaceSlug = env.CMSSY_WORKSPACE_SLUG?.trim();
  if (!org || !workspaceSlug) {
    log(formatResult({
      status: "fail",
      message: "set CMSSY_ORG_SLUG and CMSSY_WORKSPACE_SLUG",
      fix: "run cmssy link or configure both slugs in .env.local",
    }));
    return 1;
  }
  const config: PreflightConfig = {
    org,
    workspaceSlug,
    apiUrl: env.CMSSY_API_URL,
    apiToken: env.CMSSY_API_TOKEN?.trim(),
    draftSecret: env.CMSSY_DRAFT_SECRET?.trim(),
    fetch: deps.fetch,
  };
  const workspace = await checkWorkspaceReachable(config);
  log(formatResult(workspace));
  if (workspace.status !== "ok") return 1;

  if (config.draftSecret) {
    const draft = await checkDraftSecret(config);
    log(formatResult(draft));
    if (draft.status !== "ok") return 1;
  }
  return packages.status === "ok" ? 0 : 1;
}
