// The last check before text goes to GitHub. A PR can trick the agent into quoting a secret
// from the user's computer, and a posted comment is public at once. This finds known formats
// only: an encoded or unusual secret still gets through.
import { SECRET_RULES } from './builtin.js';

const REMOVED = '[secret removed]';

// The rule for keys matches only the first line. Take the lines of the key after it too.
const GAP = String.raw`(?:[\s>]|\\n|\\r)*`;
const KEY = new RegExp(
  String.raw`-----BEGIN (?:[A-Z]+ )?PRIVATE KEY(?: BLOCK)?-----`
  + `(?:${GAP}[A-Za-z0-9+/=]{16,})*`
  + String.raw`(?:${GAP}[A-Za-z0-9+/=]{0,15}${GAP}[+]?-----END (?:[A-Z]+ )?PRIVATE KEY(?: BLOCK)?-----)?`, 'g');

const PATTERNS = [KEY, ...SECRET_RULES.map((r) => new RegExp(r.re.source, r.re.flags + 'g'))];

export function hideSecrets(text: string): string {
  let count = 0;
  let out = text;
  for (const pattern of PATTERNS) {
    out = out.replace(pattern, () => { count++; return REMOVED; });
  }
  if (count === 0) return text;
  // A one-click suggestion would now write "[secret removed]" into the code.
  out = out.replace(/^(`{3,})suggestion[ \t]*$/gm, '$1');
  return `${out}\n\n🔒 PRWatch removed ${count} possible secret${count === 1 ? '' : 's'}. Check this PR with care.`;
}
