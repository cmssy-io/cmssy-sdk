export interface CmssyTypedDocument<Result, Variables> {
  __apiType?: (variables: Variables) => Result;
}

export type CmssyOperation<Result, Variables> = string &
  CmssyTypedDocument<Result, Variables>;

export type CmssyOperationInput<Result, Variables> =
  | (string & { __apiType?: never })
  | CmssyTypedDocument<Result, Variables>;

export function typedOperation<Result, Variables>(
  text: string,
): CmssyOperation<Result, Variables> {
  return text as CmssyOperation<Result, Variables>;
}

export function withoutCommentsAndStrings(text: string): string {
  return text.replace(
    /"""(?:\\"""|[\s\S])*?"""|"(?:\\.|[^"\\\n])*"|#.*/g,
    "",
  );
}

export function declaresWorkspaceId(text: string): boolean {
  const variable = /\$workspaceId\b/;
  return variable.test(text) && variable.test(withoutCommentsAndStrings(text));
}

export function withoutWorkspaceId(text: string): string {
  const result = text
    .replace(
      /^[ \t]*\$workspaceId\s*:\s*(?:String|ID)!?,?[ \t]*\r?\n|\$workspaceId\s*:\s*(?:String|ID)!?\s*,[ \t]*/gm,
      "",
    )
    .replace(
      /^[ \t]*workspaceId\s*:\s*\$workspaceId,?[ \t]*\r?\n|\bworkspaceId\s*:\s*\$workspaceId\s*,[ \t]*/gm,
      "",
    );
  if (/\$workspaceId\b|\(\s*\)/.test(result))
    throw new TypeError(
      "cmssy: cannot take $workspaceId out of this document",
    );
  return result;
}

interface AstNode {
  kind: string;
  [key: string]: unknown;
}

function isNode(value: unknown): value is AstNode {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as AstNode).kind === "string"
  );
}

function name(node: unknown): string {
  return isNode(node) ? String((node as { value?: unknown }).value ?? "") : "";
}

function printValue(node: unknown): string {
  if (!isNode(node)) return "null";
  const value = (node as { value?: unknown }).value;
  switch (node.kind) {
    case "Variable":
      return `$${name((node as { name?: unknown }).name)}`;
    case "IntValue":
    case "FloatValue":
    case "BooleanValue":
      return String(value);
    case "StringValue":
      return (node as { block?: boolean }).block
        ? `"""\n${String(value)}\n"""`
        : JSON.stringify(String(value));
    case "EnumValue":
      return String(value);
    case "NullValue":
      return "null";
    case "ListValue":
      return `[${((node as { values?: unknown[] }).values ?? [])
        .map(printValue)
        .join(", ")}]`;
    case "ObjectValue":
      return `{${((node as { fields?: AstNode[] }).fields ?? [])
        .map(
          (field) =>
            `${name((field as { name?: unknown }).name)}: ${printValue(
              (field as { value?: unknown }).value,
            )}`,
        )
        .join(", ")}}`;
    default:
      return "null";
  }
}

function printType(node: unknown): string {
  if (!isNode(node)) return "";
  switch (node.kind) {
    case "NonNullType":
      return `${printType((node as { type?: unknown }).type)}!`;
    case "ListType":
      return `[${printType((node as { type?: unknown }).type)}]`;
    default:
      return name((node as { name?: unknown }).name);
  }
}

function printArguments(node: AstNode): string {
  const args = (node as { arguments?: AstNode[] }).arguments ?? [];
  if (args.length === 0) return "";
  return `(${args
    .map(
      (arg) =>
        `${name((arg as { name?: unknown }).name)}: ${printValue(
          (arg as { value?: unknown }).value,
        )}`,
    )
    .join(", ")})`;
}

function printDirectives(node: AstNode): string {
  const directives = (node as { directives?: AstNode[] }).directives ?? [];
  if (directives.length === 0) return "";
  return ` ${directives
    .map(
      (directive) =>
        `@${name((directive as { name?: unknown }).name)}${printArguments(directive)}`,
    )
    .join(" ")}`;
}

function printSelectionSet(node: unknown, depth: number): string {
  if (!isNode(node)) return "";
  const selections = (node as { selections?: AstNode[] }).selections ?? [];
  if (selections.length === 0) return "";
  const pad = "  ".repeat(depth + 1);
  const body = selections
    .map((selection) => `${pad}${printSelection(selection, depth + 1)}`)
    .join("\n");
  return ` {\n${body}\n${"  ".repeat(depth)}}`;
}

function printSelection(node: AstNode, depth: number): string {
  if (node.kind === "FragmentSpread") {
    return `...${name((node as { name?: unknown }).name)}${printDirectives(node)}`;
  }
  if (node.kind === "InlineFragment") {
    const condition = (node as { typeCondition?: unknown }).typeCondition;
    const on = isNode(condition)
      ? ` on ${name((condition as { name?: unknown }).name)}`
      : "";
    return `...${on}${printDirectives(node)}${printSelectionSet(
      (node as { selectionSet?: unknown }).selectionSet,
      depth,
    )}`;
  }
  const alias = (node as { alias?: unknown }).alias;
  const prefix = isNode(alias) ? `${name(alias)}: ` : "";
  return `${prefix}${name((node as { name?: unknown }).name)}${printArguments(
    node,
  )}${printDirectives(node)}${printSelectionSet(
    (node as { selectionSet?: unknown }).selectionSet,
    depth,
  )}`;
}

function printVariableDefinitions(node: AstNode): string {
  const definitions =
    (node as { variableDefinitions?: AstNode[] }).variableDefinitions ?? [];
  if (definitions.length === 0) return "";
  return `(${definitions
    .map((definition) => {
      const variable = (definition as { variable?: unknown }).variable;
      const declared = `$${name(
        isNode(variable) ? (variable as { name?: unknown }).name : undefined,
      )}: ${printType((definition as { type?: unknown }).type)}`;
      const defaultValue = (definition as { defaultValue?: unknown })
        .defaultValue;
      return isNode(defaultValue)
        ? `${declared} = ${printValue(defaultValue)}`
        : declared;
    })
    .join(", ")})`;
}

function printDefinition(node: AstNode): string {
  if (node.kind === "FragmentDefinition") {
    const condition = (node as { typeCondition?: unknown }).typeCondition;
    const on = isNode(condition)
      ? name((condition as { name?: unknown }).name)
      : "";
    return `fragment ${name((node as { name?: unknown }).name)} on ${on}${printDirectives(
      node,
    )}${printSelectionSet((node as { selectionSet?: unknown }).selectionSet, 0)}`;
  }
  const operation = String(
    (node as { operation?: unknown }).operation ?? "query",
  );
  const operationName = name((node as { name?: unknown }).name);
  const head = operationName ? `${operation} ${operationName}` : operation;
  return `${head}${printVariableDefinitions(node)}${printDirectives(
    node,
  )}${printSelectionSet((node as { selectionSet?: unknown }).selectionSet, 0)}`;
}

function printDocumentNode(node: AstNode): string {
  const definitions = (node as { definitions?: AstNode[] }).definitions ?? [];
  return definitions.map(printDefinition).join("\n\n");
}

// Inspect definition starts, not names inside a selection, argument, comment
// or string. A caller can select any operation in a document by operationName.
export function isGraphqlRead(text: string): boolean {
  const tokens = /#[^\r\n]*|"""|"(?:\\[^\r\n]|[^"\\\r\n])*"|[_A-Za-z]\w*|[^\s,]/g;
  let start = true;
  let depth = 0;
  let read = false;
  let match;
  while ((match = tokens.exec(text))) {
    const token = match[0];
    if (token.startsWith("#")) continue;
    if (start) {
      if (token === "query" || token === "{") read = true;
      else if (token !== "fragment") return false;
      start = false;
    }
    if (token === '"""') {
      // Only an unescaped triple quote ends a GraphQL block string.
      const quotes = /\\"""|"""/g;
      quotes.lastIndex = tokens.lastIndex;
      while (quotes.exec(text)?.[0] === '\\"""') continue;
      if (!quotes.lastIndex) return false;
      tokens.lastIndex = quotes.lastIndex;
    } else if (token === '"') {
      return false;
    } else if (token === "{" || token === "(") {
      depth++;
    } else if (token === "}" || token === ")") {
      if (--depth < 0) return false;
      if (token === "}" && depth === 0) start = true;
    }
  }
  return read && start;
}

export function documentText(document: unknown): string {
  if (typeof document === "string") return document;
  if (!document || typeof document !== "object") {
    throw new TypeError(
      "cmssy: expected a GraphQL document - a query string, a TypedDocumentString, or a TypedDocumentNode",
    );
  }

  const loc = (document as { loc?: { source?: { body?: unknown } } }).loc;
  if (typeof loc?.source?.body === "string") return loc.source.body;

  if ((document as AstNode).kind === "Document") {
    const printed = printDocumentNode(document as AstNode);
    if (printed.trim()) return printed;
  }

  const asString = String(document);
  if (asString && asString !== "[object Object]") return asString;

  throw new TypeError(
    "cmssy: could not read the query text off the given document",
  );
}
