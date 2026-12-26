import { statSync } from "node:fs";
import { join } from "node:path";

import type { PreflightResult } from "@cmssy/core/preflight";

import {
  CliError,
  createWebhook,
  fetchWebhooks,
  type AdminRequestOptions,
} from "./admin-client";
import { loadEnvFiles } from "./env-load";
import { writeEnvLocal } from "./env-write";
import { nextSrcPrefix } from "./framework";
import type { LinkDeps, PreviewUrlChoice } from "./link";

const EVENT = "content.changed";

function matchesTarget(url: string | null, target: string): boolean {
  if (!url) return false;
  try {
    const { origin, pathname } = new URL(url);
    return origin + pathname.replace(/\/+$/, "") === target;
  } catch {
    return false;
  }
}

export async function ensurePublishWebhook(
  previewUrl: PreviewUrlChoice,
  admin: AdminRequestOptions,
  { cwd, env }: Pick<LinkDeps, "cwd" | "env">,
): Promise<PreflightResult | null> {
  if (previewUrl.kind !== "deployed") return null;
  const url = `${previewUrl.origin}/api/revalidate`;
  let created = false;
  try {
    const route = join(cwd, nextSrcPrefix(cwd), "app/api/revalidate/route");
    if (
      !["ts", "tsx", "js", "jsx"].some((ext) =>
        statSync(`${route}.${ext}`, { throwIfNoEntry: false })?.isFile(),
      )
    ) {
      return null;
    }

    const stored: LinkDeps["env"] = {};
    loadEnvFiles(cwd, stored);
    const hasSecret = [env, stored].some((vars) =>
      vars.CMSSY_WEBHOOK_SECRET?.trim(),
    );
    const matches = (await fetchWebhooks(admin)).filter((endpoint) =>
      matchesTarget(endpoint.url, url),
    );
    const endpoint =
      matches.find((item) => item.enabled && item.events.includes(EVENT)) ??
      matches[0];
    if (endpoint) {
      if (!endpoint.enabled) {
        const reason = endpoint.disabledReason
          ? ` (${endpoint.disabledReason})`
          : "";
        return {
          status: "unknown",
          message: `the webhook for ${url} is disabled${reason} - enable it under Settings -> Webhooks`,
        };
      }
      if (!endpoint.events.includes(EVENT)) {
        return {
          status: "unknown",
          message: `the webhook for ${url} is missing ${EVENT} - add the event under Settings -> Webhooks`,
        };
      }
      if (hasSecret) {
        return {
          status: "ok",
          message: `the publish webhook for ${url} already exists`,
        };
      }
      return {
        status: "unknown",
        message: `the webhook for ${url} already exists - cmssy shows a signing secret only once. Copy CMSSY_WEBHOOK_SECRET from your host or rotate it under Settings -> Webhooks`,
      };
    }
    if (hasSecret) {
      return {
        status: "unknown",
        message: `no webhook created for ${url} - CMSSY_WEBHOOK_SECRET belongs to another webhook. Remove the variable and run cmssy link again to create one for this URL`,
      };
    }

    const secret = await createWebhook(
      {
        url,
        events: [EVENT],
        description: "Publish revalidation (cmssy link)",
      },
      admin,
    );
    created = true;
    writeEnvLocal(cwd, { CMSSY_WEBHOOK_SECRET: secret });
    env.CMSSY_WEBHOOK_SECRET = secret;
    return {
      status: "ok",
      message: `created the webhook for ${url}, wrote CMSSY_WEBHOOK_SECRET to .env.local - set the same value on your host and redeploy; until then a publish is refused by the site`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const fix = error instanceof CliError ? error.fix : undefined;
    if (created) {
      return {
        status: "unknown",
        message: `created the webhook for ${url}, but could not save its signing secret (${message}) - rotate the secret under Settings -> Webhooks and set it as CMSSY_WEBHOOK_SECRET`,
      };
    }
    return {
      status: "unknown",
      message: fix
        ? `${message} - ${fix}`
        : `could not set up the publish webhook: ${message}`,
    };
  }
}
