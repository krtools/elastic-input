import { Token, TokenType } from '../lexer/tokens';

/**
 * Normalize typographic/smart characters to their ASCII equivalents.
 * Handles smart quotes (from Outlook, Word, macOS auto-correct, etc.),
 * em/en dashes, ellipsis, non-breaking spaces, and other common substitutions.
 */
export function normalizeTypographicChars(text: string): string {
  return text
    // CRLF → LF (normalize Windows line endings)
    .replace(/\r\n/g, '\n')
    // Stray carriage returns → LF
    .replace(/\r/g, '\n')
    // Smart double quotes → standard double quote
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u2036\u00AB\u00BB]/g, '"')
    // Smart single quotes / apostrophes → standard single quote
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'")
    // Em dash, en dash → hyphen-minus
    .replace(/[\u2013\u2014]/g, '-')
    // Horizontal ellipsis → three dots
    .replace(/\u2026/g, '...')
    // Non-breaking space, narrow no-break space, figure space → regular space
    .replace(/[\u00A0\u202F\u2007]/g, ' ')
    // Fullwidth variants of ASCII chars (common in CJK input)
    .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
}

/** Bracket/quote pairs for selection wrapping. */
export const WRAP_PAIRS: Record<string, string> = { '(': ')', '[': ']', '"': '"', "'": "'" };

/**
 * Wrap a selection range with an open/close pair.
 * Returns the new text and cursor position (placed after the closing bracket).
 */
export function wrapSelection(
  text: string,
  selStart: number,
  selEnd: number,
  openChar: string,
  closeChar: string,
): { newValue: string; newCursorPos: number; newSelStart: number; newSelEnd: number } {
  const before = text.slice(0, selStart);
  const selected = text.slice(selStart, selEnd);
  const after = text.slice(selEnd);
  return {
    newValue: before + openChar + selected + closeChar + after,
    newCursorPos: selEnd + 2,
    newSelStart: selStart + 1,  // after opening char
    newSelEnd: selEnd + 1,      // before closing char
  };
}

/**
 * Get the plaintext content from a contenteditable element,
 * converting `<br>` elements to newline characters.
 *
 * When the element has no text content (only `<br>` elements), returns `''`.
 * Browsers leave a `<br>` artifact in empty contentEditable divs; this
 * check prevents that phantom newline from persisting through the
 * lex → highlight → innerHTML cycle.
 */
export function getPlainText(element: HTMLElement): string {
  // Browsers leave a <br> in empty contentEditable divs as an artifact.
  // textContent ignores <br> and returns '' when there's no real text.
  if (!element.textContent) {
    return '';
  }
  const parts: string[] = [];
  function walk(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent || '');
    } else if (node.nodeName === 'BR') {
      // Skip sentinel <br> appended by buildHighlightedHTML for trailing newlines
      if (!(node as HTMLElement).hasAttribute?.('data-sentinel')) {
        parts.push('\n');
      }
    } else {
      for (let i = 0; i < node.childNodes.length; i++) {
        walk(node.childNodes[i]);
      }
    }
  }
  walk(element);
  return parts.join('');
}

/**
 * Whether `domText` (from `getPlainText`) is what `value` renders to. They are
 * the same string except that a carriage return renders as a line break, and
 * a value of only line breaks leaves the editor without text.
 */
export function rendersAs(domText: string, value: string): boolean {
  if (domText === value) return true;
  const rendered = value.replace(/\r/g, '\n');
  return domText === rendered || (domText === '' && !/[^\n]/.test(rendered));
}

/**
 * Find which token index the cursor (character offset) falls within.
 */
export function findTokenAtOffset(tokens: Token[], offset: number): number {
  for (let i = 0; i < tokens.length; i++) {
    if (offset >= tokens[i].start && offset <= tokens[i].end) {
      return i;
    }
  }
  return -1;
}

/**
 * Find the token indices that a character range [start, end] spans.
 * Returns [startIdx, endIdx]. Both are -1 if no token is found.
 *
 * At token boundaries (where one token ends and the next begins),
 * startIdx resolves to the **later** token and endIdx to the **earlier**
 * one, so a selection exactly covering a single token always returns
 * matching indices.
 */
export function getTokenIndexRange(tokens: Token[], start: number, end: number): [number, number] {
  let startIdx = -1;
  let endIdx = -1;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    // Last match for start — resolves boundary to the later token
    if (start >= t.start && start <= t.end) {
      startIdx = i;
    }
    // First match for end — resolves boundary to the earlier token
    if (endIdx === -1 && end >= t.start && end <= t.end) {
      endIdx = i;
    }
  }
  return [startIdx, endIdx];
}

/**
 * Find the previous non-whitespace token index.
 */
export function findPrevNonWsToken(tokens: Token[], fromIndex: number): number {
  for (let i = fromIndex - 1; i >= 0; i--) {
    if (tokens[i].type !== TokenType.WHITESPACE) return i;
  }
  return -1;
}

/**
 * Get the text range for a given token to be replaced by autocomplete.
 * For FIELD_NAME tokens followed by a COLON, extends the range to include the colon
 * so that inserting "field:" doesn't produce "field::".
 */
export function getReplacementRange(
  token: Token | undefined,
  cursorOffset: number,
  tokens?: Token[]
): { start: number; end: number } {
  if (token) {
    let end = token.end;

    // If the token is a FIELD_NAME and is followed by a COLON, extend to include it
    if (token.type === TokenType.FIELD_NAME && tokens) {
      const idx = tokens.indexOf(token);
      if (idx >= 0) {
        for (let i = idx + 1; i < tokens.length; i++) {
          if (tokens[i].type === TokenType.WHITESPACE) continue;
          if (tokens[i].type === TokenType.COLON) {
            end = tokens[i].end;
          }
          break;
        }
      }
    }

    return { start: token.start, end };
  }
  return { start: cursorOffset, end: cursorOffset };
}

/** Single-line form of `text`: every line break becomes one space. */
export function toSingleLine(text: string): string {
  return text.replace(/\r\n|\r|\n/g, ' ');
}

/**
 * True when nothing is being typed at `cursorPos`: the start of the text,
 * whitespace before the caret, or a closing delimiter (`)`, `]`, `}`) — a
 * term the caret touches the end of cannot be extended. Drives the
 * `dropdown.open: 'input'` momentum rule.
 */
export function atTermBoundary(text: string, cursorPos: number): boolean {
  if (cursorPos <= 0) return true;
  const before = text[cursorPos - 1];
  return before.trim() === '' || before === ')' || before === ']' || before === '}';
}

/**
 * True when `offset` is on or inside a boolean operator (`AND`/`OR`/`NOT`,
 * `&&`/`||`) or a fuzzy/boost suffix (`~N`/`^N`), including both edges —
 * `|AND`, `A|ND`, `AND|`. No completion makes sense there; the
 * `dropdown.open: 'always'` preset closes the dropdown. Prefix operators
 * (`+`/`-`/`!`) are not included: a term is expected right after them.
 */
export function isOnOperatorToken(tokens: Token[], offset: number): boolean {
  return tokens.some(t =>
    (t.type === TokenType.AND || t.type === TokenType.OR || t.type === TokenType.NOT
      || t.type === TokenType.TILDE || t.type === TokenType.BOOST)
    && offset >= t.start && offset <= t.end,
  );
}
