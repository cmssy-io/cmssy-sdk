import {
  adminGraphql,
  CliError,
  REPORT_INTEGRATION_MUTATION,
  type AdminRequestOptions,
} from "./admin-client";
import {
  installedPackage,
  readPackageJson,
  RUNTIME_SDK_PACKAGES,
} from "./framework";

export function integrationKey(input = "default"): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(input)) {
    throw new CliError(
      "invalid --integration key",
      "use a stable site label such as storefront, up to 64 lowercase letters, digits, underscores or hyphens, starting with a letter or digit",
    );
  }
  return input;
}

function releaseVersion(cwd: string, name: string) {
  const value = installedPackage(cwd, name)?.version;
  return typeof value === "string" &&
    value.length <= 64 &&
    /^\d{1,8}\.\d{1,8}\.\d{1,8}(?:-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?$/.test(
      value,
    )
    ? value
    : undefined;
}

const FRAMEWORKS = ["next", "astro", "react-router", "vite", "react"] as const;

export async function reportIntegration(
  deps: { cwd: string; log: (line: string) => void },
  scoped: AdminRequestOptions,
  key: string,
  manifestHash: string,
): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(manifestHash)) return;
  try {
    const pkg = readPackageJson(deps.cwd);
    const declared = { ...pkg.dependencies, ...pkg.devDependencies };
    const sdkVersion = RUNTIME_SDK_PACKAGES.filter((name) => declared[name])
      .map((name) => releaseVersion(deps.cwd, name))
      .find(Boolean);
    if (!sdkVersion) return;
    const framework = FRAMEWORKS.find((name) => declared[name]) ?? "other";
    const frameworkVersion =
      framework === "other" ? undefined : releaseVersion(deps.cwd, framework);
    const request = scoped.fetch ?? globalThis.fetch;
    const data = await adminGraphql<{
      blockManifest: { reportIntegration: boolean };
    }>(
      REPORT_INTEGRATION_MUTATION,
      { manifestHash, key, sdkVersion, framework, frameworkVersion },
      {
        ...scoped,
        fetch: (url, init) =>
          request(url, { ...init, signal: AbortSignal.timeout(3000) }),
      },
    );
    if (data.blockManifest.reportIntegration) {
      const frameworkLabel = frameworkVersion
        ? `${framework} ${frameworkVersion}`
        : framework;
      deps.log(
        `  reported integration ${key} - SDK ${sdkVersion}, ${frameworkLabel}`,
      );
    } else {
      deps.log("  integration report skipped - the active manifest changed");
    }
  } catch {
    // Older servers do not expose this mutation. Never replay a successful save.
    deps.log("  integration report unavailable - manifest sync unaffected");
  }
}
