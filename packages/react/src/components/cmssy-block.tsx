import { createElement, type ReactNode } from "react";
import type { FieldDefinition } from "@cmssy/types";
import type { BlockMap } from "../registry";
import { asBucket, normalizeBlockContent } from "@cmssy/core/internal";
import type { RawBlock } from "@cmssy/core";
import type { CmssyBlockContext } from "@cmssy/core";
import { BlockErrorBoundary } from "@cmssy/react/block-error-boundary";
import { readBlockError, unregisteredBlockError } from "./block-error";
import { BlockErrorCard } from "./block-error-card";
import { foldBlockContent } from "./fold-block-content";
import { UnknownBlock } from "./unknown-block";

export interface CmssyBlockProps {
  block: RawBlock;
  locale: string;
  defaultLocale: string;
  enabledLocales?: string[];
  blockMap: BlockMap;
  patchedContent?: Record<string, unknown>;
  patchedStyle?: Record<string, unknown>;
  patchedAdvanced?: Record<string, unknown>;
  resolvedContent?: Record<string, unknown>;
  schema?: Record<string, FieldDefinition>;
  editable?: boolean;
  editMode?: boolean;
  layoutRegion?: string;
  context?: CmssyBlockContext;
  data?: unknown;
}

export function CmssyBlock({
  block,
  locale,
  defaultLocale,
  enabledLocales,
  blockMap,
  patchedContent,
  patchedStyle,
  patchedAdvanced,
  resolvedContent,
  schema,
  editable,
  editMode,
  layoutRegion,
  context,
  data,
}: CmssyBlockProps) {
  const inEditMode = editMode ?? editable ?? false;
  const Component = Object.hasOwn(blockMap, block.type)
    ? blockMap[block.type]
    : undefined;
  const blockError = readBlockError(data);

  const wrap = (children: ReactNode, hidden = false) => (
    <div
      data-block-id={block.id}
      data-block-type={block.type}
      data-layout-region={layoutRegion}
      draggable={editable || undefined}
      style={hidden ? { display: "none" } : undefined}
    >
      {children}
    </div>
  );

  if (!Component) {
    return inEditMode
      ? wrap(
          <BlockErrorCard
            blockType={block.type}
            blockId={block.id}
            error={unregisteredBlockError(block.type)}
          />,
        )
      : wrap(<UnknownBlock type={block.type} />, true);
  }

  if (blockError) {
    if (!inEditMode) return null;
    return wrap(
      <BlockErrorCard
        blockType={block.type}
        blockId={block.id}
        error={blockError}
      />,
    );
  }

  const content = foldBlockContent(
    block,
    locale,
    defaultLocale,
    patchedContent,
    resolvedContent,
    enabledLocales,
  );
  if (schema) normalizeBlockContent(content, schema, resolvedContent);
  const style = patchedStyle
    ? { ...asBucket(block.style), ...patchedStyle }
    : asBucket(block.style);
  const advanced = patchedAdvanced
    ? { ...asBucket(block.advanced), ...patchedAdvanced }
    : asBucket(block.advanced);
  return wrap(
    <BlockErrorBoundary
      blockType={block.type}
      blockId={block.id}
      editMode={inEditMode}
    >
      {createElement(Component, {
        content,
        style,
        advanced,
        context,
        data,
      })}
    </BlockErrorBoundary>,
  );
}
