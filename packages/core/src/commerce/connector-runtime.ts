import type {
  CmssyConnectorStream,
  CmssyRuntimeCommand,
  CmssyRuntimeView,
} from "./connector-contract";
import { counter, digest, list, matching, nullable, oneOf, shape } from "./wire-decoder";

const streams = ["PRODUCTS", "LISTINGS", "ORDERS", "PAYMENTS", "INVENTORY", "REFUNDS"] as const;
const decodeStreams = list(oneOf(...streams));
const command = shape<CmssyRuntimeCommand>({
  action: oneOf("PAUSE", "RESUME", "SYNC_NOW", "RECOVER"),
  requestId: matching(/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i),
  version: counter,
});

function enabled(value: unknown): CmssyConnectorStream[] | undefined {
  if (!Array.isArray(value) || value.length > streams.length) return undefined;
  const decoded = decodeStreams(value);
  return decoded && new Set(decoded).size === decoded.length ? decoded : undefined;
}

const workerView = shape<CmssyRuntimeView>({
  fingerprint: digest,
  generation: counter,
  version: counter,
  command: nullable(command),
  desired: oneOf("RUNNING", "PAUSED"),
  enabled,
  unknown: (value) => typeof value === "boolean" ? value : undefined,
});

/**
 * Decode one worker reply. Stop on null. A matching snapshot does not renew
 * the lease or check transitions from earlier replies. The worker owns both.
 */
export function decodeConnectorRuntimeView(
  value: unknown,
  expected: {
    fingerprint: string;
    generation: number;
    minimumVersion: number;
    approvedStreams: readonly CmssyConnectorStream[];
  },
): CmssyRuntimeView | null {
  const view = workerView(value);
  if (!view || view.fingerprint !== expected.fingerprint ||
      !view.generation || view.generation !== expected.generation ||
      counter(expected.minimumVersion) === undefined || view.version < expected.minimumVersion)
    return null;

  const { desired, command, enabled, unknown, version } = view;
  if (version === 0 && (command || enabled.length)) return null;
  if (desired === "RUNNING") {
    if (unknown || !enabled.length || !Array.isArray(expected.approvedStreams)) return null;
    if (enabled.some((stream) => !expected.approvedStreams.includes(stream))) return null;
  }
  if (command) {
    if (command.version !== version) return null;
    if ((command.action === "RECOVER") !== unknown) return null;
    const running = command.action === "RESUME" || command.action === "SYNC_NOW";
    if (running !== (desired === "RUNNING")) return null;
    Object.freeze(command);
  }
  Object.freeze(enabled);
  return Object.freeze(view);
}
