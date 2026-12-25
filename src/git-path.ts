const ESCAPES: Record<string, string> = { a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r' };

/** The real name of a path in a diff. Git puts quotes around a name with special characters, and writes é as \303\251. */
export function unquotePath(path: string): string {
  if (!/^".*"$/s.test(path)) return path;
  return Buffer.concat(path.slice(1, -1).split(/(\\[0-7]{3}|\\.)/).map((part) =>
    /^\\[0-7]{3}$/.test(part) ? Buffer.from([parseInt(part.slice(1), 8)])
      : Buffer.from(part.startsWith('\\') ? ESCAPES[part[1]] ?? part[1] : part))).toString('utf8');
}
