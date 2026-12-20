import ts from "typescript";
import type { TransformResult } from "./v8";

const REACT = "@cmssy/react";
const CORE = "@cmssy/core";
const DELIVERY = new Set([
  "graphqlRequest",
  "createCmssyClient",
  "typedOperation",
]);

/** Use syntax nodes to identify imports. Keep all other source bytes untouched. */
export function transform(
  source: string,
  fileName = "source.tsx",
): TransformResult {
  if (!source.includes(REACT)) return { code: source, changed: false };
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const notes: string[] = [];
  const edits: { start: number; end: number; text: string }[] = [];

  function manual(node: ts.Node, reason: string) {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
    notes.push(
      `Line ${line + 1} - ${reason}. Move delivery imports to ${CORE} manually.`,
    );
  }

  function rewrite(
    node: ts.ImportDeclaration | ts.ExportDeclaration,
    specifier: ts.StringLiteralLike,
  ) {
    const isImport = ts.isImportDeclaration(node);
    if (isImport && !node.importClause) return;
    if (isImport && node.importClause?.name) {
      manual(node, "default import");
      return;
    }
    const names = isImport
      ? node.importClause?.namedBindings
      : node.exportClause;
    if (!names || ts.isNamespaceImport(names) || ts.isNamespaceExport(names)) {
      manual(node, isImport ? "namespace import" : "star export");
      return;
    }
    const stay: string[] = [];
    const move: string[] = [];
    for (const binding of names.elements) {
      const original = (binding.propertyName ?? binding.name).text;
      const group = DELIVERY.has(original) ? move : stay;
      group.push(binding.getText(file));
    }
    if (!move.length) return;
    if (node.attributes) {
      manual(node, "import attributes");
      return;
    }
    if (!stay.length) {
      edits.push({
        start: specifier.getStart(file) + 1,
        end: specifier.end - 1,
        text: CORE,
      });
      return;
    }
    if (/\/\/|\/\*/.test(node.getText(file))) {
      manual(node, "mixed declaration with comments");
      return;
    }
    const start = node.getStart(file);
    const prefix = source.slice(start, names.getStart(file));
    const suffix = source.slice(names.end, node.end);
    const declaration = (group: string[], tail: string) =>
      prefix + "{ " + group.join(", ") + " }" + tail;
    edits.push({
      start,
      end: node.end,
      text:
        declaration(stay, suffix) +
        newline +
        declaration(move, suffix.replace(REACT, CORE)),
    });
  }

  function visit(node: ts.Node) {
    if (ts.isStringLiteralLike(node) && node.text === REACT) {
      const parent = node.parent;
      if (
        (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
        parent.moduleSpecifier === node
      ) {
        rewrite(parent, node);
      } else if (
        ts.isExternalModuleReference(parent) ||
        (ts.isCallExpression(parent) &&
          parent.arguments[0] === node &&
          (parent.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(parent.expression) &&
              parent.expression.text === "require"))) ||
        (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent))
      ) {
        manual(node, "dynamic, type query or CommonJS import");
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);

  let code = source;
  for (const { start, end, text } of edits.reverse()) {
    code = code.slice(0, start) + text + code.slice(end);
  }
  return { code, changed: code !== source, ...(notes.length ? { notes } : {}) };
}
