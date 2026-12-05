import type { Module } from '@swc/core';

/**
 * Precomputed line-start byte offsets and UTF-8 <-> UTF-16 mapping
 * for accurate SWC span conversion.
 */
export interface LineMap {
  /** 0-based UTF-8 byte offset where each line starts */
  lineStarts: number[];
  /** Original source text */
  source: string;
  /** UTF-8 byte buffer of source */
  buffer: Buffer;
  /** Maps UTF-8 byte index -> 0-based UTF-16 string index */
  byteToChar: Int32Array;
}

/**
 * Build a line and byte-to-char map from source text.
 * SWC spans are 1-based UTF-8 byte offsets, whereas JS strings use 0-based UTF-16 code units.
 */
export function buildLineMap(source: string): LineMap {
  const buffer = Buffer.from(source, 'utf8');
  const byteToChar = new Int32Array(buffer.length + 1);
  const lineStarts: number[] = [0];

  let byteIdx = 0;
  for (let charIdx = 0; charIdx < source.length; ) {
    const codePoint = source.codePointAt(charIdx)!;
    const charLen = codePoint > 0xffff ? 2 : 1;
    const byteLen =
      codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;

    if (codePoint === 10 /* '\n' */) {
      lineStarts.push(byteIdx + 1);
    }

    for (let b = 0; b < byteLen && byteIdx + b <= buffer.length; b++) {
      byteToChar[byteIdx + b] = charIdx;
    }

    byteIdx += byteLen;
    charIdx += charLen;
  }
  byteToChar[buffer.length] = source.length;

  return { lineStarts, source, buffer, byteToChar };
}

/**
 * Convert an SWC 1-based byte offset to a 0-based UTF-16 character index.
 */
export function swcOffsetToCharIndex(lineMap: LineMap, swcOffset: number): number {
  const byteOffset = Math.max(0, Math.min(lineMap.buffer.length, swcOffset - 1));
  return lineMap.byteToChar[byteOffset] ?? lineMap.source.length;
}

/**
 * Convert an SWC span `{ start, end }` to 0-based UTF-16 `{ start, end }` character indices.
 */
export function swcSpanToCharRange(
  lineMap: LineMap,
  span: { start: number; end: number }
): { start: number; end: number } {
  return {
    start: swcOffsetToCharIndex(lineMap, span.start),
    end: swcOffsetToCharIndex(lineMap, span.end),
  };
}

/**
 * Compute a safe line-deletion range if the span is the only content on its line,
 * otherwise delete just the span itself.
 */
export function getStatementRemovalRange(
  lineMap: LineMap,
  span: { start: number; end: number }
): { start: number; end: number } {
  const { start, end } = swcSpanToCharRange(lineMap, span);
  const src = lineMap.source;

  // Include optional trailing semicolon if not already inside span
  let adjustedEnd = end;
  while (adjustedEnd < src.length && (src[adjustedEnd] === ' ' || src[adjustedEnd] === '\t')) {
    adjustedEnd++;
  }
  if (src[adjustedEnd] === ';') {
    adjustedEnd++;
  } else {
    adjustedEnd = end;
  }

  // Check if nothing else precedes on this line
  let lineStart = start;
  while (lineStart > 0 && src[lineStart - 1] !== '\n') {
    if (src[lineStart - 1] !== ' ' && src[lineStart - 1] !== '\t') {
      return { start, end: adjustedEnd };
    }
    lineStart--;
  }

  // Check if nothing else follows on this line (optional trailing whitespace / comment)
  let lineEnd = adjustedEnd;
  while (lineEnd < src.length && (src[lineEnd] === ' ' || src[lineEnd] === '\t')) {
    lineEnd++;
  }
  if (lineEnd === src.length || src[lineEnd] === '\n' || src[lineEnd] === '\r') {
    if (src[lineEnd] === '\r' && src[lineEnd + 1] === '\n') {
      lineEnd += 2;
    } else if (src[lineEnd] === '\n') {
      lineEnd += 1;
    }
    return { start: lineStart, end: lineEnd };
  }

  return { start, end: adjustedEnd };
}

/**
 * Convert an SWC 1-based byte offset to a 1-based line and 1-based column.
 */
export function offsetToLineColumn(
  lineMap: LineMap,
  swcOffset: number
): { line: number; column: number } {
  const { lineStarts } = lineMap;
  const byteOffset = Math.max(0, Math.min(lineMap.buffer.length, swcOffset - 1));

  // Binary search for the line containing this byte offset
  let low = 0;
  let high = lineStarts.length - 1;

  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (lineStarts[mid] <= byteOffset) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  const lineStartChar = lineMap.byteToChar[lineStarts[low]] ?? 0;
  const targetChar = lineMap.byteToChar[byteOffset] ?? lineMap.source.length;

  return {
    line: low + 1,
    column: targetChar - lineStartChar + 1,
  };
}

/**
 * Callback invoked for each AST node during traversal.
 */
export type VisitorCallback = (node: any, parent: any | null) => void;

/**
 * Recursively walk all nodes in an SWC AST Module.
 */
export function visitAst(ast: Module, callback: VisitorCallback): void {
  walkNode(ast, null, callback);
}

function walkNode(node: any, parent: any | null, callback: VisitorCallback): void {
  if (node === null || node === undefined || typeof node !== 'object') {
    return;
  }

  if (Array.isArray(node)) {
    for (const child of node) {
      walkNode(child, parent, callback);
    }
    return;
  }

  if ('type' in node) {
    callback(node, parent);
  }

  const keys = Object.keys(node);
  for (const key of keys) {
    if (key === 'span' || key === 'type') continue;

    const value = node[key];
    if (value && typeof value === 'object') {
      walkNode(value, node, callback);
    }
  }
}
