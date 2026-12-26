import { isDevelopment } from "../config";

const sdkOperations = new Set([
  "PublicModelRecords",
  "PublicRecordsByIds",
  "BuyerPrices",
  "PublicPrices",
  "PublicCatalogPrices",
  "BuyerCatalogPrices",
  "PublicModelDefinitions",
]);

const commentOrString = /"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|#.*/g;
const declaration =
  /\b(?:query|mutation|subscription)\b\s*([_A-Za-z]\w*)?\s*\([^)]*\$workspaceId\s*:/;

const warned = new Set<string>();

export function warnWorkspaceIdDeclared(document: string): void {
  if (!isDevelopment()) return;
  const declared = declaration.exec(document.replace(commentOrString, ""));
  if (!declared) return;
  const name = declared[1];
  if (name && sdkOperations.has(name)) return;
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
