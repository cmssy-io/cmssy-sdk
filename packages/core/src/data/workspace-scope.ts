import { typedOperation, type CmssyOperation } from "./document";

export interface ScopedRequest<Result, Variables> {
  document: CmssyOperation<
    Result,
    Omit<Variables, "workspaceId"> & { workspaceId?: string }
  >;
  variables: { workspaceId?: string };
  headers: Record<string, string>;
}

export function scopedRequest<
  Result,
  Variables extends { workspaceId: string },
>(
  workspaceId: string | undefined,
  named: CmssyOperation<Result, Variables>,
  unnamed: CmssyOperation<Result, Omit<Variables, "workspaceId">>,
): ScopedRequest<Result, Variables> {
  return workspaceId === undefined
    ? { document: typedOperation(unnamed), variables: {}, headers: {} }
    : {
        document: typedOperation(named),
        variables: { workspaceId },
        headers: { "x-workspace-id": workspaceId },
      };
}
