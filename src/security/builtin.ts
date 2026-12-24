// Zero-dependency security checks over the lines a PR adds. They are fast, deterministic
// findings. A separate agent may add findings but cannot remove them.
import type { FileDiff, Finding, Severity } from './types.js';

type LineRule = {
  id: string;
  severity: Severity;
  re: RegExp;
  message: string;
  /** Only run on paths matching this. */
  only?: RegExp;
  /** Skip paths matching this. */
  skip?: RegExp;
};

/** Lock files, minified bundles, source maps, snapshots: generated, noisy, and not hand-written. */
export const GENERATED = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|Pipfile\.lock|composer\.lock|Gemfile\.lock|go\.sum|uv\.lock)$|\.min\.(js|css)$|\.map$|\.snap$|\.svg$/;
const TESTISH = /(^|\/)(tests?|__tests__|spec|fixtures?|testdata|examples?)\/|\.(test|spec)\.[a-z]+$|_test\.go$/i;

// ---------- secrets ----------

const PLACEHOLDER = /example|sample|dummy|placeholder|changeme|your[_-]?|xxx|\*\*\*|<[^>]+>|\$\{|\{\{|process\.env|os\.environ|getenv|env\(|redacted|fake|test/i;

export const SECRET_RULES: LineRule[] = [
  { id: 'secret/private-key', severity: 'critical', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY( BLOCK)?-----/, message: 'Private key committed' },
  { id: 'secret/aws-access-key', severity: 'high', re: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/, message: 'AWS access key id' },
  { id: 'secret/github-token', severity: 'high', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/, message: 'GitHub token' },
  { id: 'secret/slack-token', severity: 'high', re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/, message: 'Slack token' },
  { id: 'secret/slack-webhook', severity: 'medium', re: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+/, message: 'Slack webhook URL' },
  { id: 'secret/stripe-live-key', severity: 'critical', re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/, message: 'Stripe live secret key' },
  { id: 'secret/google-api-key', severity: 'medium', re: /\bAIza[0-9A-Za-z_-]{35}\b/, message: 'Google API key' },
  { id: 'secret/openai-key', severity: 'high', re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}\b/, message: 'OpenAI-style API key' },
  { id: 'secret/anthropic-key', severity: 'high', re: /\bsk-ant-[A-Za-z0-9_-]{32,}\b/, message: 'Anthropic API key' },
  { id: 'secret/npm-token', severity: 'high', re: /\bnpm_[A-Za-z0-9]{36}\b/, message: 'npm access token' },
  { id: 'secret/jwt', severity: 'medium', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, message: 'JSON Web Token' },
  { id: 'secret/gitlab-token', severity: 'high', re: /\bglpat-[A-Za-z0-9_-]{20,}/, message: 'GitLab token' },
  { id: 'secret/google-oauth-secret', severity: 'high', re: /\bGOCSPX-[A-Za-z0-9_-]{24,}/, message: 'Google OAuth client secret' },
  { id: 'secret/google-oauth-token', severity: 'high', re: /\bya29\.[A-Za-z0-9_-]{30,}|\b1\/\/0[A-Za-z0-9_-]{30,}/, message: 'Google OAuth token' },
  { id: 'secret/huggingface-token', severity: 'high', re: /\bhf_[A-Za-z0-9]{30,}\b/, message: 'Hugging Face token' },
  { id: 'secret/sendgrid-key', severity: 'high', re: /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{40,}/, message: 'SendGrid API key' },
  { id: 'secret/slack-app-token', severity: 'high', re: /\bxapp-\d-[A-Za-z0-9-]{20,}/, message: 'Slack app token' },
  { id: 'secret/stripe-webhook', severity: 'medium', re: /\bwhsec_[A-Za-z0-9+\/=]{24,}/, message: 'Stripe webhook secret' },
  { id: 'secret/pypi-token', severity: 'high', re: /\bpypi-AgE[A-Za-z0-9_-]{40,}/, message: 'PyPI token' },
  { id: 'secret/digitalocean-token', severity: 'high', re: /\bdo[opr]_v1_[a-f0-9]{64}\b/, message: 'DigitalOcean token' },
  { id: 'secret/docker-token', severity: 'high', re: /\bdckr_(?:pat|oat)_[A-Za-z0-9_-]{24,}/, message: 'Docker token' },
  { id: 'secret/groq-key', severity: 'high', re: /\bgsk_[A-Za-z0-9]{40,}\b/, message: 'Groq API key' },
  { id: 'secret/xai-key', severity: 'high', re: /\bxai-[A-Za-z0-9]{40,}\b/, message: 'xAI API key' },
  { id: 'secret/linear-key', severity: 'high', re: /\blin_api_[A-Za-z0-9]{32,}\b/, message: 'Linear API key' },
  { id: 'secret/url-credentials', severity: 'high', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]*:[^\s:/@'"]{3,}@[^\s'"]+/i, message: 'Credentials embedded in a URL' },
];

const GENERIC_SECRET = /\b([A-Za-z0-9_]*(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|client[_-]?secret|private[_-]?key)[A-Za-z0-9_]*)\b["']?\s*[:=]\s*["']([^"'\s]{8,})["']/i;

export const SECRET_FILE = /(^|\/)(\.env(\.[\w-]+)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|credentials(\.json)?|id_(rsa|dsa|ecdsa|ed25519)|[^/]+\.(pem|key|p12|pfx|jks|keystore|ovpn|kdbx))$/i;
const SECRET_FILE_OK = /\.(example|sample|template|dist|defaults?)$|(^|\/)\.env\.(example|sample|template)$/i;

// ---------- unicode tricks ----------

const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
const INVISIBLE = /[\u200B-\u200D\u2060\u00AD\u180E]|(?<!^)\uFEFF/;

// ---------- CI workflows ----------

const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$|^\.github\/actions\/.+\.ya?ml$|(^|\/)action\.ya?ml$/;
const UNTRUSTED_EXPR = /\$\{\{\s*(?:github\.event\.(?:issue|pull_request|comment|review|review_comment|discussion|discussion_comment|pages|head_commit|commits|workflow_run)\b[^}]*(?:title|body|message|name|label|ref|email|head_ref|default_branch|author)\b|github\.head_ref)[^}]*\}\}/;

const WORKFLOW_RULES: LineRule[] = [
  { id: 'ci/pull-request-target', severity: 'high', re: /\bpull_request_target\b/, message: '`pull_request_target` runs with secrets and a write token on PRs from forks. Never check out or run the PR\'s code in it' },
  { id: 'ci/workflow-run', severity: 'medium', re: /^\s*workflow_run\s*:/, message: '`workflow_run` runs privileged after an untrusted workflow. Treat its artifacts as untrusted' },
  { id: 'ci/script-injection', severity: 'high', re: UNTRUSTED_EXPR, message: 'Attacker-controlled `${{ github.event… }}` value expanded into the workflow. Inside `run:` this is shell injection: pass it through `env:` and quote it' },
  { id: 'ci/write-all', severity: 'high', re: /^\s*permissions\s*:\s*write-all\b/, message: '`permissions: write-all` gives every job a write token' },
  { id: 'ci/write-permission', severity: 'low', re: /^\s*(contents|packages|id-token|actions|deployments|pull-requests|security-events)\s*:\s*write\b/, message: 'Workflow token gains a write permission' },
  { id: 'ci/secrets-inherit', severity: 'medium', re: /^\s*secrets\s*:\s*inherit\b/, message: '`secrets: inherit` passes every secret to the called workflow' },
  { id: 'ci/self-hosted', severity: 'low', re: /runs-on\s*:.*self-hosted/, message: 'Self-hosted runner: dangerous if fork PRs can trigger it (runners persist between jobs)' },
  { id: 'ci/curl-pipe-shell', severity: 'medium', re: /\b(curl|wget)\b[^|\n]*\|\s*(sudo\s+)?(ba|z|da)?sh\b/, message: 'Pipes a downloaded script straight into a shell' },
];

const USES = /^\s*-?\s*uses\s*:\s*["']?([^"'\s#]+)/;

function checkUses(text: string): { severity: Severity; message: string; id: string } | null {
  const m = USES.exec(text);
  if (!m) return null;
  const ref = m[1];
  if (ref.startsWith('./')) return null;
  if (ref.startsWith('docker://')) {
    return ref.includes('@sha256:') ? null
      : { id: 'ci/unpinned-docker-action', severity: 'low', message: `Docker action \`${ref}\` is not pinned to a digest` };
  }
  const at = ref.lastIndexOf('@');
  if (at < 0) return { id: 'ci/unpinned-action', severity: 'medium', message: `Action \`${ref}\` has no version` };
  const owner = ref.slice(0, ref.indexOf('/'));
  const version = ref.slice(at + 1);
  if (/^[0-9a-f]{40}$/.test(version)) return null;
  // First-party actions are lower risk, but still mutable tags.
  if (owner === 'actions' || owner === 'github') return null;
  return { id: 'ci/unpinned-action', severity: 'medium', message: `Third-party action \`${ref}\` is pinned to a mutable tag, not a commit SHA. Whoever controls that repo controls this workflow` };
}

// ---------- dependencies / supply chain ----------

export const MANIFEST = /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|setup\.py|setup\.cfg|Pipfile|go\.mod|Cargo\.toml|Gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?|.+\.csproj|pubspec\.yaml|Package\.swift|Podfile)$/;
export const LOCKFILE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|Pipfile\.lock|composer\.lock|Gemfile\.lock|go\.sum|uv\.lock|Podfile\.lock|Package\.resolved)$/;
const REGISTRY_CONFIG = /(^|\/)(\.npmrc|\.yarnrc(\.yml)?|\.pypirc|pip\.conf|pip\.ini|\.pip\/pip\.conf|bunfig\.toml|\.cargo\/config(\.toml)?|nuget\.config|NuGet\.Config|settings\.xml)$/i;

const SUPPLY_RULES: LineRule[] = [
  { id: 'deps/install-script', severity: 'high', re: /"(preinstall|install|postinstall|prepare|prepublish)"\s*:/, only: /(^|\/)package\.json$/, message: 'npm lifecycle script runs automatically on `npm install`. A classic supply-chain payload spot' },
  { id: 'deps/non-registry-source', severity: 'medium', re: /"[^"]+"\s*:\s*"(git\+|git:|github:|gitlab:|bitbucket:|https?:\/\/|file:|link:)/, only: /(^|\/)package\.json$/, message: 'Dependency installed from git/URL/file instead of the registry: unreviewed, mutable code' },
  { id: 'deps/extra-index', severity: 'high', re: /^\s*--(extra-)?index-url\b|^\s*-i\s+https?:/, only: /requirements[^/]*\.txt$/, message: 'Custom package index. `--extra-index-url` enables dependency confusion' },
  { id: 'deps/vcs-requirement', severity: 'medium', re: /\b(git|hg|svn|bzr)\+https?:\/\//, only: /requirements[^/]*\.txt$|pyproject\.toml$|setup\.(py|cfg)$/, message: 'Python dependency installed from a VCS URL' },
  { id: 'deps/lockfile-host', severity: 'high', re: /"?resolved"?\s*[:=]?\s*"?(https?:\/\/(?!registry\.npmjs\.org\/|registry\.yarnpkg\.com\/|npm\.pkg\.github\.com\/)[^"\s]+)/, only: /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/, message: 'Lockfile resolves a package from a non-default registry host' },
  { id: 'deps/go-replace', severity: 'medium', re: /^\s*replace\s+\S+.*=>/, only: /(^|\/)go\.mod$/, message: '`replace` directive swaps a module for another source' },
  { id: 'deps/setup-py-exec', severity: 'high', re: /\b(os\.system|subprocess\.|urllib\.request|requests\.(get|post)|exec\(|eval\()/, only: /(^|\/)setup\.py$/, message: 'setup.py runs code at install time' },
];

// ---------- reviewer & tooling config ----------

/**
 * Files that steer AI agents or dev tools. A PR editing them can hijack the next agent run.
 * Case does not matter, because on most Macs claude.md is CLAUDE.md. A folder can also be a link, with no / at the end.
 */
export const AGENT_CONFIG = /(^|\/)(CLAUDE\.md|CLAUDE\.local\.md|AGENTS\.md|AGENT\.md|GEMINI\.md|\.cursorrules|\.windsurfrules|\.clinerules|\.goosehints|\.aider\.conf\.yml|opencode\.jsonc?|\.mcp\.json|copilot-instructions\.md)$|(^|\/)\.(claude|codex|opencode|cursor|gemini|continue|roo|kiro|windsurf|amazonq)(\/|$)|^\.github\/(copilot|instructions|prompts|chatmodes)(\/|$)/i;

/** Files that tell security scanners what to ignore. */
export const SCANNER_CONFIG = /(^|\/)(\.gitleaks\.toml|gitleaks\.toml|\.gitleaksignore|\.semgrepignore|\.semgrep\.ya?ml|\.semgrep(\/|$)|\.trivyignore|\.snyk|\.bandit|\.secrets\.baseline|osv-scanner\.toml|\.osv-scanner\.toml|\.trufflehogignore)/i;

const GOVERNANCE = /(^|\/)(CODEOWNERS|SECURITY\.md|\.github\/dependabot\.ya?ml|renovate\.json5?|\.github\/renovate\.json5?)$/;

const SUPPRESSION_RULES: LineRule[] = [
  { id: 'suppress/inline', severity: 'medium', re: /\bnosemgrep\b|gitleaks:allow|#\s*nosec\b|\bNOSONAR\b|\/\/\s*noqa:\s*S\d|#\s*noqa:\s*S\d|eslint-disable[^\n]*security|@SuppressWarnings\([^)]*(security|find-sec)/i, message: 'Inline suppression of a security scanner' },
];

// ---------- obfuscation / payloads ----------

const OBFUSCATION_RULES: LineRule[] = [
  { id: 'payload/eval-decoded', severity: 'high', re: /\b(eval|Function|exec|execSync)\s*\(\s*(atob|Buffer\.from|base64\.b64decode|decodeURIComponent|unescape|String\.fromCharCode|bytes\.fromhex|codecs\.decode|zlib\.)/, message: 'Evaluates decoded data. A common way to hide a payload' },
  { id: 'payload/base64-blob', severity: 'medium', re: /[A-Za-z0-9+/]{400,}={0,2}/, skip: GENERATED, message: 'Large base64 blob in source. Check what it decodes to' },
  { id: 'payload/hex-blob', severity: 'medium', re: /(?:\\x[0-9a-fA-F]{2}){60,}/, message: 'Long hex-escaped string. Possible obfuscated payload' },
];

// ---------- risky sinks (hints, language-agnostic regexes) ----------

const SINK_RULES: LineRule[] = [
  { id: 'sink/eval', severity: 'low', re: /(^|[^\w.])(eval|new Function)\s*\(/, skip: /\.(md|txt)$/, message: 'Dynamic code evaluation: is any input attacker-controlled?' },
  { id: 'sink/shell-exec', severity: 'low', re: /\b(child_process\.)?(exec|execSync)\s*\(\s*[`'"][^`'"]*(\$\{|['"]\s*\+)|\bshell\s*=\s*True\b|\bos\.system\s*\(|\bos\.popen\s*\(|Runtime\.getRuntime\(\)\.exec|\bsystem\s*\(\s*["'][^"']*#\{|\bexec\.Command\(\s*"(ba|z)?sh"\s*,\s*"-c"/, message: 'Shell command built from a string: command injection if input reaches it' },
  { id: 'sink/sql-concat', severity: 'low', re: /\b(SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*\b(FROM|INTO|SET|WHERE)\b[^\n]*(['"`]\s*\+\s*\w|\$\{|%s['"]\s*%|f["'][^"']*\{|\.format\()/i, message: 'SQL built by string concatenation/interpolation: use parameters' },
  { id: 'sink/html-injection', severity: 'low', re: /dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|document\.write\s*\(|v-html\s*=|\[innerHTML\]|bypassSecurityTrust\w+\(|\|\s*safe\b|mark_safe\s*\(|html_safe\b|\braw\s*\(/, message: 'Raw HTML sink: XSS if the value contains user input' },
  { id: 'sink/deserialize', severity: 'low', re: /\bpickle\.loads?\s*\(|\byaml\.load\s*\((?![^)]*SafeLoader)|\bmarshal\.loads\s*\(|\bunserialize\s*\(|ObjectInputStream|BinaryFormatter|\bMarshal\.load\b|node-serialize/, message: 'Unsafe deserialization: remote code execution on untrusted input' },
  { id: 'sink/tls-off', severity: 'medium', re: /rejectUnauthorized\s*:\s*false|verify\s*=\s*False|InsecureSkipVerify\s*:\s*true|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0|CURLOPT_SSL_VERIFYPEER\s*,\s*(false|0)|--insecure\b|\bcurl\s+-k\b|ssl\._create_unverified_context/, message: 'TLS certificate verification disabled' },
  { id: 'sink/weak-hash', severity: 'low', re: /\b(md5|sha1)\s*\(|createHash\(\s*['"](md5|sha1)['"]|hashlib\.(md5|sha1)\(|MessageDigest\.getInstance\(\s*"(MD5|SHA-?1)"/i, message: 'MD5/SHA-1: broken for passwords, signatures and integrity' },
  { id: 'sink/insecure-random', severity: 'low', re: /Math\.random\(\)[^\n]*(token|secret|password|nonce|salt|otp|session|key)|(token|secret|password|nonce|salt|otp|session)[^\n]*Math\.random\(\)|\brandom\.(random|randint|choice)\([^\n]*(token|secret|password|otp)/i, message: 'Non-cryptographic random used for a secret value' },
  { id: 'sink/cors-wildcard', severity: 'low', re: /Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*['"]|origin\s*:\s*['"]\*['"]|origin\s*:\s*true\b|CORS_ALLOW_ALL_ORIGINS\s*=\s*True|AllowAnyOrigin\(\)/, message: 'CORS allows any origin: dangerous with credentials or private data' },
  { id: 'sink/jwt-none', severity: 'medium', re: /algorithms?\s*[:=]\s*\[?\s*['"]none['"]|verify_signature['"]?\s*:\s*False|jwt\.decode\([^)]*verify\s*=\s*False|ignoreExpiration\s*:\s*true/i, message: 'JWT signature or expiry check disabled' },
  { id: 'sink/path-join-input', severity: 'low', re: /(path\.join|path\.resolve|os\.path\.join|filepath\.Join|send_file|sendFile|res\.download)\s*\([^)]*\b(req\.(params|query|body)|request\.(args|form|GET|POST)|params\[|query\[)/, message: 'File path built from request input: path traversal' },
  { id: 'sink/ssrf', severity: 'low', re: /\b(fetch|axios(\.\w+)?|got|request|http\.get|https\.get|requests\.(get|post|put)|urllib\.request\.urlopen|http\.Get|HttpClient\.\w+)\s*\(\s*(req\.(params|query|body)|request\.(args|form|GET|POST)|params\[|query\[|`\$\{req\.)/, message: 'Outbound request to a URL taken from request input: SSRF' },
  { id: 'sink/open-redirect', severity: 'low', re: /\b(res\.redirect|redirect|HttpResponseRedirect|RedirectResponse|http\.Redirect)\s*\([^)]*\b(req\.(params|query|body)|request\.(args|GET|form)|params\[|query\[)/, message: 'Redirect target taken from request input: open redirect' },
  { id: 'sink/chmod-world', severity: 'low', re: /\bchmod\s+(-R\s+)?(0?777|a\+w|o\+w)\b|chmod(Sync)?\([^)]*0o?777/, message: 'World-writable permissions' },
  { id: 'sink/privileged-container', severity: 'medium', re: /^\s*privileged\s*:\s*true|--privileged\b|hostNetwork\s*:\s*true|hostPID\s*:\s*true|allowPrivilegeEscalation\s*:\s*true/, message: 'Privileged container / host namespace access' },
  { id: 'sink/open-ingress', severity: 'low', re: /cidr_blocks\s*=\s*\[\s*"0\.0\.0\.0\/0"|CidrIp\s*:\s*['"]?0\.0\.0\.0\/0|source_ranges\s*=\s*\[\s*"0\.0\.0\.0\/0"/, message: 'Network rule open to the whole internet' },
  { id: 'sink/debug-on', severity: 'low', re: /^\s*DEBUG\s*=\s*True\b|app\.run\([^)]*debug\s*=\s*True|app\.debug\s*=\s*true/i, skip: TESTISH, message: 'Debug mode enabled: stack traces and debug consoles leak in production' },
];

// ---------- engine ----------

const MAX_PER_RULE_PER_FILE = 3;

/** First 4 characters then asterisks: enough to find it, not enough to reuse it. */
export function redact(secret: string): string {
  return secret.length <= 4 ? '****' : `${secret.slice(0, 4)}${'*'.repeat(Math.min(12, secret.length - 4))}`;
}

function applyRules(f: FileDiff, rules: LineRule[], out: Finding[]): void {
  for (const rule of rules) {
    if (rule.only && !rule.only.test(f.path)) continue;
    if (rule.skip && rule.skip.test(f.path)) continue;
    let hits = 0;
    for (const a of f.added) {
      if (!rule.re.test(a.text)) continue;
      out.push({ source: 'builtin', rule: rule.id, severity: rule.severity, path: f.path, line: a.line, message: rule.message });
      if (++hits >= MAX_PER_RULE_PER_FILE) break;
    }
  }
}

function secretFindings(f: FileDiff, out: Finding[]): void {
  if (GENERATED.test(f.path)) return;
  const inTests = TESTISH.test(f.path);
  for (const rule of SECRET_RULES) {
    let hits = 0;
    for (const a of f.added) {
      const m = rule.re.exec(a.text);
      if (!m) continue;
      const severity: Severity = inTests && rule.severity !== 'critical' ? 'low' : rule.severity;
      out.push({
        source: 'builtin', rule: rule.id, severity, path: f.path, line: a.line,
        message: `${rule.message} (\`${redact(m[0])}\`)${inTests ? ', in a test/fixture path, so maybe fake' : ''}. If real, rotate it now: deleting it in a later commit does not remove it from history`,
      });
      if (++hits >= MAX_PER_RULE_PER_FILE) break;
    }
  }
  let generic = 0;
  for (const a of f.added) {
    const m = GENERIC_SECRET.exec(a.text);
    if (!m || PLACEHOLDER.test(m[2]) || PLACEHOLDER.test(a.text)) continue;
    out.push({
      source: 'builtin', rule: 'secret/hardcoded-credential', severity: inTests ? 'low' : 'medium',
      path: f.path, line: a.line,
      message: `Hard-coded value for \`${m[1].slice(0, 40)}\` (\`${redact(m[2])}\`). Load it from the environment or a secret manager`,
    });
    if (++generic >= MAX_PER_RULE_PER_FILE) break;
  }
}

function fileLevelFindings(f: FileDiff, out: Finding[]): void {
  const add = (rule: string, severity: Severity, message: string, line?: number) =>
    out.push({ source: 'builtin', rule, severity, path: f.path, line, message });

  if (f.status !== 'deleted' && SECRET_FILE.test(f.path) && !SECRET_FILE_OK.test(f.path)) {
    add('secret/sensitive-file', f.path.endsWith('.npmrc') ? 'medium' : 'high', 'Commits a file that usually holds credentials or keys');
  }
  if (f.newMode === '120000') {
    add('repo/symlink', 'medium', 'Adds a symlink. Symlinks can point tools and agents at files outside the repo (PRWatch removes ones that escape the checkout before reviewing)');
  }
  if (f.binary && f.status !== 'deleted') {
    add('repo/binary', /\.(exe|dll|so|dylib|bin|jar|class|pyc|wasm|node|o|a)$/i.test(f.path) ? 'medium' : 'info',
      'Adds or changes a binary file the review cannot read. Make sure it is built from source in CI, not committed');
  }
  const paths = [f.path, ...(f.oldPath ? [f.oldPath] : [])];
  if (paths.some((p) => AGENT_CONFIG.test(p))) {
    add('tooling/agent-config', 'high', 'Changes AI-agent instructions or config. Text here steers coding agents (prompt injection into your dev tools). PRWatch reviewed with the default-branch version');
  }
  if (paths.some((p) => SCANNER_CONFIG.test(p))) {
    add('tooling/scanner-config', 'medium', 'Changes what security scanners ignore. PRWatch scanned with the default-branch version');
  }
  if (paths.some((p) => GOVERNANCE.test(p))) {
    add('repo/governance', 'medium', 'Changes code ownership, security policy or dependency-update config');
  }
  if (REGISTRY_CONFIG.test(f.path) && f.added.length > 0) {
    add('deps/registry-config', 'high', 'Changes package-registry config: can redirect installs to an attacker\'s registry');
  }
  if (MANIFEST.test(f.path) && f.added.length > 0) {
    add('deps/manifest-changed', 'info', `Dependency manifest changed (+${f.added.length} lines). Check each new package is the one intended (typosquats) and maintained`);
  }
  if (LOCKFILE.test(f.path) && f.added.length > 0 && !paths.some((p) => MANIFEST.test(p))) {
    add('deps/lockfile-changed', 'info', 'Lockfile changed');
  }
}

function unicodeFindings(f: FileDiff, out: Finding[]): void {
  let bidi = 0;
  let invisible = 0;
  for (const a of f.added) {
    if (bidi < 2 && BIDI.test(a.text)) {
      bidi++;
      out.push({ source: 'builtin', rule: 'unicode/bidi', severity: 'high', path: f.path, line: a.line, message: 'Bidirectional control character: code can display differently from how it runs (Trojan Source, CVE-2021-42574)' });
    }
    if (invisible < 2 && !/\.(md|txt|po|json|ya?ml)$/i.test(f.path) && INVISIBLE.test(a.text)) {
      invisible++;
      out.push({ source: 'builtin', rule: 'unicode/invisible', severity: 'low', path: f.path, line: a.line, message: 'Invisible Unicode character in code: can hide homoglyph identifiers or payloads' });
    }
  }
}

function workflowFindings(f: FileDiff, out: Finding[]): void {
  if (!WORKFLOW.test(f.path)) return;
  applyRules(f, WORKFLOW_RULES, out);
  let uses = 0;
  for (const a of f.added) {
    const hit = checkUses(a.text);
    if (!hit) continue;
    out.push({ source: 'builtin', rule: hit.id, severity: hit.severity, path: f.path, line: a.line, message: hit.message });
    if (++uses >= 5) break;
  }
  // The pwn-request: a privileged trigger that also checks out the PR's head.
  const text = f.added.map((a) => a.text).join('\n');
  if (/pull_request_target|workflow_run/.test(text)
    && /ref\s*:\s*\$\{\{\s*github\.event\.(pull_request\.head\.(sha|ref)|workflow_run\.head_(sha|branch))|github\.head_ref|refs\/pull\//.test(text)) {
    out.push({ source: 'builtin', rule: 'ci/pwn-request', severity: 'critical', path: f.path, message: 'Privileged trigger checks out untrusted PR code ("pwn request"): any fork PR can run code with this repo\'s secrets' });
  }
}

export function runBuiltinChecks(files: FileDiff[]): Finding[] {
  const out: Finding[] = [];
  for (const f of files) {
    fileLevelFindings(f, out);
    if (f.status === 'deleted' || f.binary) continue;
    secretFindings(f, out);
    unicodeFindings(f, out);
    workflowFindings(f, out);
    applyRules(f, SUPPLY_RULES, out);
    applyRules(f, SUPPRESSION_RULES, out);
    applyRules(f, OBFUSCATION_RULES, out);
    if (!GENERATED.test(f.path)) applyRules(f, SINK_RULES, out);
  }
  return out;
}
