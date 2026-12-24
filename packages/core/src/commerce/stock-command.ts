import type { VerifyCmssyWebhookOptions } from "@cmssy/types";
import { verifyCmssyWebhook } from "../verify-webhook";

export interface CmssyStockCommandLine {
  /** The order line. In a test run it is the item of your own system. */
  itemId: string;
  quantity: number;
  /** The product to take. Absent only in a test run. */
  recordId?: string;
  variantId?: string | null;
}

export interface CmssyStockCommand {
  /** Report the result under this key. The same key means the same command. */
  key: string;
  action: "reserve" | "commit" | "release" | "restock";
  orderId: string;
  poolId: string;
  attemptId: string;
  epoch: number;
  /** True for a test run, which sells nothing. */
  qualification: boolean;
  /** The return that brings units back. Only for `restock`. */
  returnId: string | null;
  expiresAt: string | null;
  lines: CmssyStockCommandLine[];
}

/**
 * Verify the raw webhook body and read the stock command in it. Null for a
 * genuine webhook that carries another event. Throws `CmssyWebhookError` when
 * the signature does not match.
 */
export async function verifyStockCommand(
  options: VerifyCmssyWebhookOptions,
): Promise<CmssyStockCommand | null> {
  const { event, data } = (await verifyCmssyWebhook(options)) as unknown as {
    event: string;
    data: { command: CmssyStockCommand };
  };
  return event === "inventory.command" ? data.command : null;
}
