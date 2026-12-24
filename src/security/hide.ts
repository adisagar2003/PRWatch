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

// A secret without a known format, next to a name that gives it away: DB_PASSWORD=…, "client_secret": "…", Bearer ….
const NAMED = /((?:passw(?:or)?d|passphrase|pwd|secret|token|credential|bearer|basic|_auth|(?:api|access|private|auth|encryption|signing)[ _-]?key)[\w-]{0,30}(?:[\s"'`*:=|>]{1,8}is)?[\s"'`*:=|>]{1,8})([^\s"'`<>|,;()[\]{}]{16,})/gi;

/** Random text changes between small letters, capitals and digits often. Words, paths and camelCase names do not. */
function looksRandom(value: string): boolean {
  const text = value.replace(/[^A-Za-z0-9]/g, '');
  const changes = text.match(/[a-z](?=[A-Z0-9])|[A-Z](?=[0-9])|[0-9](?=[A-Za-z])/g)?.length ?? 0;
  return /[0-9]/.test(text) && changes / value.length > 0.2;
}

export function hideSecrets(text: string): string {
  let count = 0;
  let out = text;
  for (const pattern of PATTERNS) {
    out = out.replace(pattern, () => { count++; return REMOVED; });
  }
  out = out.replace(NAMED, (all, name: string, value: string) => {
    if (!looksRandom(value)) return all;
    count++;
    return name + REMOVED;
  });
  if (count === 0) return text;
  // A one-click suggestion would now write "[secret removed]" into the code.
  out = out.replace(/^(`{3,})suggestion[ \t]*$/gm, '$1');
  return `${out}\n\n🔒 PRWatch removed ${count} possible secret${count === 1 ? '' : 's'}. Check this PR with care.`;
}
