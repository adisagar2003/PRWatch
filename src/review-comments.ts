// Line comments: turns the agent's review output into comments pinned to
// specific lines of the PR diff, with GitHub "suggestion" blocks for fixes.
// runReviewJob calls it when `lineComments` is on: splitReview separates the
// markdown summary from the agent's ```prwatch-comments JSON block, and
// keepInDiff drops comments GitHub would reject (one bad line fails the whole
// batch). The agent's JSON is untrusted output, so everything is validated here.
import type { LineComment } from './forge/types.js';
import { unquotePath } from './git-path.js';

export interface AgentLineComment extends LineComment {
  /** Replacement text for lines startLine..line, posted as a one-click suggestion. */
  suggestion?: string;
  /** The text of startLine..line now, to check the numbers. */
  code?: string;
}

export const MAX_LINE_COMMENTS = 20;

const BLOCK = /\n*```prwatch-comments[^\n]*\n([\s\S]*?)(?:\n```[^\n]*|$)/g;

function isComment(v: unknown): v is AgentLineComment {
  if (typeof v !== 'object' || v === null) return false;
  const c = v as Record<string, unknown>;
  const lineOk = (n: unknown) => Number.isInteger(n) && (n as number) >= 1;
  return (
    typeof c.path === 'string' && c.path !== '' &&
    lineOk(c.line) &&
    typeof c.body === 'string' && c.body.trim() !== '' &&
    (c.startLine === undefined || (lineOk(c.startLine) && (c.startLine as number) <= (c.line as number))) &&
    (c.suggestion === undefined || typeof c.suggestion === 'string')
  );
}

/** Agents often write null for "not used", or "./" before a path. */
function tidy(v: unknown): unknown {
  if (typeof v !== 'object' || v === null) return v;
  const c = Object.fromEntries(Object.entries(v).filter(([, value]) => value !== null));
  return typeof c.path === 'string' ? { ...c, path: c.path.replace(/^\.\//, '') } : c;
}

/** Some agents put the whole answer in one ```markdown fence. GitHub would show it as code. */
export function unwrapMarkdown(text: string): string {
  const inner = /^(`{3,})(?:markdown|md)[ \t]*\n([\s\S]*)\n\1$/.exec(text.trim())?.[2];
  if (inner === undefined) return text;
  // If a fence closes that did not open inside, the first fence is not around the whole text.
  let open = false;
  for (const [, tag] of inner.matchAll(/^ {0,3}`{3,}(.*)$/gm)) {
    if (open) open = tag.trim() !== '';
    else if (tag.trim() === '') return text;
    else open = true;
  }
  return open ? text : inner.trim();
}

/** The markdown review without any prwatch-comments block, plus the valid comments from it. */
export function splitReview(output: string): {
  summary: string; comments: AgentLineComment[]; error: string | undefined;
  /** The agent gave a usable list. An empty list means "no issues". */
  listed?: boolean;
} {
  const blocks = [...output.matchAll(BLOCK)];
  const summary = unwrapMarkdown(output.replace(BLOCK, '').trim());
  if (blocks.length === 0) return { summary, comments: [], error: undefined };
  let parsed: unknown;
  try {
    parsed = JSON.parse(blocks[blocks.length - 1][1]);
  } catch (e) {
    return { summary, comments: [], error: `line comments are not valid JSON: ${(e as Error).message}` };
  }
  if (!Array.isArray(parsed)) return { summary, comments: [], error: 'line comments JSON is not an array' };
  const comments = parsed.map(tidy).filter(isComment).slice(0, MAX_LINE_COMMENTS);
  return { summary, comments, error: undefined, listed: parsed.length === 0 || comments.length > 0 };
}

/** The new-side path from a `+++ ` header; undefined for /dev/null. Undoes git's C-style quoting. */
function newPath(header: string): string | undefined {
  // Git appends a tab to names containing spaces, and quotes names with special or non-ASCII bytes.
  const p = unquotePath(header.slice(4).replace(/\t$/, ''));
  return p.startsWith('b/') ? p.slice(2) : undefined;
}

/** For each file in a unified diff: new-side line numbers GitHub accepts comments on, with their text. */
export function commentableLines(diff: string): Map<string, Map<number, string>> {
  const files = new Map<string, Map<number, string>>();
  let lines: Map<number, string> | undefined;
  let next = 0;
  let prev = '';
  // File headers only come before a file's first hunk; inside one, "--- x" / "+++ y" are content.
  let inHeader = false;
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      lines = undefined;
      inHeader = true;
    } else if (inHeader && raw.startsWith('+++ ') && prev.startsWith('--- ')) {
      // Deleted files have no new side to comment on.
      const target = newPath(raw);
      lines = undefined;
      if (target !== undefined) files.set(target, (lines = new Map()));
    } else if (raw.startsWith('@@')) {
      inHeader = false;
      if (lines) next = Number(/\+(\d+)/.exec(raw)?.[1] ?? 0);
    } else if (lines && next > 0 && (raw.startsWith(' ') || raw.startsWith('+'))) {
      lines.set(next++, raw.slice(1));
    }
    prev = raw;
  }
  return files;
}

/**
 * Agents often count lines wrong, and one click on a fix then replaces the wrong code. So move the
 * comment to the code that the agent named. If it is not clear which code that is, remove the fix.
 */
export function onTheRightLine(c: AgentLineComment, diff: Map<string, Map<number, string>>): AgentLineComment {
  const { code, ...comment } = c;
  const lines = diff.get(c.path);
  // Agents often change the spaces at the start.
  const wanted = typeof code === 'string' ? code.replace(/\r?\n$/, '').split('\n').map((l) => l.trim()) : [''];
  if (!lines || wanted.join('') === '') return comment;
  const start = c.startLine ?? c.line;
  const isAt = (n: number) => wanted.every((text, i) => lines.get(n + i)?.trim() === text);
  if (wanted.length !== c.line - start + 1) return { ...comment, suggestion: undefined };
  if (isAt(start)) return comment;
  const found = [...lines.keys()].filter(isAt);
  if (found.length !== 1) return { ...comment, suggestion: undefined };
  const move = found[0] - start;
  return { ...comment, line: c.line + move, ...(c.startLine !== undefined && { startLine: c.startLine + move }) };
}

/** Correct the line numbers, then keep comments whose every line is in the diff; ranges may not span a gap between hunks. */
export function keepInDiff(
  comments: AgentLineComment[], diff: Map<string, Map<number, string>>,
): { kept: AgentLineComment[]; dropped: number } {
  const kept = comments.map((c) => onTheRightLine(c, diff)).filter((c) => {
    const lines = diff.get(c.path);
    if (!lines) return false;
    for (let l = c.startLine ?? c.line; l <= c.line; l++) if (!lines.has(l)) return false;
    return true;
  });
  return { kept, dropped: comments.length - kept.length };
}

export function formatCommentBody(c: AgentLineComment): string {
  if (c.suggestion === undefined) return c.body;
  // A fence must be longer than any backtick run inside it, or replacement code like ``` closes it early.
  const longest = Math.max(0, ...(c.suggestion.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${c.body}\n\n${fence}suggestion\n${c.suggestion}\n${fence}`;
}
