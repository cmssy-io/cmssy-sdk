import { isDevelopment } from "../config";
import { withoutCommentsAndStrings } from "./document";

export const SDK_OPERATIONS = new Set([
  "PublicModelRecords",
  "PublicRecordsByIds",
  "BuyerPrices",
  "PublicPrices",
  "PublicCatalogPrices",
  "BuyerCatalogPrices",
  "PublicModelDefinitions",
]);

const declaration =
  /\b(?:query|mutation|subscription)\b\s*([_A-Za-z]\w*)?\s*\((?:[^()]|\([^()]*\))*\$workspaceId\s*:/;

const warned = new Set<string>();

export function warnWorkspaceIdDeclared(document: string): void {
  if (!isDevelopment()) return;
  const name = declaration.exec(withoutCommentsAndStrings(document))?.[1];
  if (name && SDK_OPERATIONS.has(name)) return;
  const key = name ?? document;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(
    `cmssy: ${name ?? "an anonymous operation"} declares $workspaceId. The delivery route already names the workspace, so the variable and its workspaceId argument can be removed.`,
  );
}

export function resetWorkspaceIdWarnings(): void {
  warned.clear();
}
