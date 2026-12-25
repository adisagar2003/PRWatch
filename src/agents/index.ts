import fs from 'node:fs/promises';
import path from 'node:path';
import { CommandError, runCommand } from '../run-command.js';
import type { AgentName } from '../config.js';

/** 'unknown' = the CLI is there but offers no way to ask whether it's logged in. */
export type AgentAuth = 'missing' | 'ok' | 'not-authed' | 'unknown';

/** How to ask a CLI whether it is logged in. `ok` inspects stdout when exit 0 isn't proof. */
export interface AuthCheck {
  args: string[];
  ok?: (stdout: string) => boolean;
  login?: string;
}

export interface AgentAdapter {
  name: AgentName;
  hasAuthCheck: boolean;
  /** The command that fixes a logged-out agent, shown in the TUI. */
  loginHint?: string;
  isInstalled(): Promise<boolean>;
  checkAuth(): Promise<AgentAuth>;
  /** `write: true` lets the agent edit files in cwd — needed to resolve conflicts, not to review. */
  review(opts: { cwd: string; prompt: string; timeoutMs: number; write?: boolean; security?: boolean }): Promise<string>;
}

const AUTH_TIMEOUT_MS = 10_000;

/** A PR can carry its own agent settings and hooks. Load only the user's, and allow only Read. */
const CLAUDE_READ_ONLY = ['-p', '--setting-sources=user', '--strict-mcp-config', '--permission-mode=dontAsk',
  '--tools=Read', '--allowedTools=Read', '--'];
const CODEX_READ_ONLY = ['exec', '--sandbox', 'read-only'];

/** Look on PATH the way spawn does, so "installed" means PRWatch can start it. */
async function isExecutable(bin: string): Promise<boolean> {
  const files = bin.includes('/')
    ? [bin]
    : (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, bin));
  for (const file of files) {
    try {
      await fs.access(file, fs.constants.X_OK);
      if ((await fs.stat(file)).isFile()) return true;
    } catch {
      // Not here. Try the next folder.
    }
  }
  return false;
}

const SIGN_IN: Partial<Record<AgentName, string>> = {
  claude: 'Run `claude`, then type /login',
  codex: 'Run `codex login`',
};

/** Keys that a CLI can use, but that PRWatch does not give to it. */
const KEYS: Partial<Record<AgentName, string[]>> = {
  claude: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'],
  codex: ['CODEX_API_KEY', 'OPENAI_API_KEY'],
};

/** The agent cannot work now. It is not the PR's fault, so the watcher waits and does not count a failure. */
export class AgentUnavailableError extends Error {}

export class SignedOutError extends AgentUnavailableError {
  constructor(name: AgentName) {
    const key = KEYS[name]?.find((k) => process.env[k]);
    super(`${name} is signed out. ${SIGN_IN[name] ?? 'Sign in to it'}${key ? `. PRWatch does not use ${key}` : ''}`);
  }
}

/**
 * Trust only the CLI's own message, not a check before the review: an API key or a free
 * opencode model works with no login. The match is strict, because a PR can steer agent text.
 */
function saysSignedOut(name: AgentName, stdout: string, stderr = ''): boolean {
  if (name === 'claude') {
    return /^(Not logged in|Login expired|OAuth token revoked)[^\n]{0,20}Please run \/login$/.test(stdout.trim());
  }
  return name === 'codex' && /(^|\n)Error: Not logged in\.[^\n]*$/.test(stderr.trim());
}

/** The CLI's own message about a usage limit, as strict as above. */
function limitMessage(name: AgentName, stdout: string, stderr = ''): string | undefined {
  if (name === 'claude') return /^You['’]ve hit your [^\n]{0,40}limit\b[^\n]{0,200}$/.exec(stdout.trim())?.[0];
  if (name !== 'codex') return undefined;
  return /(?:^|\n)ERROR: ((?:You[’']ve hit your usage limit|Your workspace is out of credits|You hit your spend cap)\b[^\n]*)$/
    .exec(stderr.trim())?.[1];
}

function limitError(name: AgentName, message: string): AgentUnavailableError {
  const until = /(?:try again at|resets(?: at)?) ([^\n.]{1,60})/.exec(message)?.[1];
  return new AgentUnavailableError(`${name} is at its usage limit${until ? ` until ${until}` : ''}`);
}

async function reviewOutput(name: AgentName, output: Promise<string>): Promise<string> {
  try {
    const text = await output;
    if (saysSignedOut(name, text)) throw new SignedOutError(name);
    // No error code, so a PR may have made the agent say this. It is not a review, but do not stop the others.
    if (limitMessage(name, text)) throw new Error(`${name} gave only a usage limit message`);
    return text;
  } catch (e) {
    if (e instanceof CommandError) {
      if (saysSignedOut(name, e.stdout, e.stderr)) throw new SignedOutError(name);
      const limit = limitMessage(name, e.stdout, e.stderr);
      if (limit) throw limitError(name, limit);
    }
    throw e;
  }
}

export function makeAgent(
  name: AgentName,
  bin: string,
  buildArgs: (prompt: string, write: boolean) => string[],
  auth?: AuthCheck,
): AgentAdapter {
  return {
    name,
    hasAuthCheck: auth !== undefined,
    loginHint: auth?.login,
    isInstalled: () => isExecutable(bin),
    async checkAuth() {
      if (!(await this.isInstalled())) return 'missing';
      if (auth === undefined) return 'unknown';
      try {
        const out = await runCommand(bin, auth.args, { timeoutMs: AUTH_TIMEOUT_MS });
        return auth.ok === undefined || auth.ok(out) ? 'ok' : 'not-authed';
      } catch {
        return 'not-authed';
      }
    },
    review({ cwd, prompt, timeoutMs, write = false, security = false }) {
      if (security) {
        if (write || name === 'opencode') throw new Error('security review requires read-only tools');
        const args = name === 'claude'
          ? [...CLAUDE_READ_ONLY, prompt]
          : [...CODEX_READ_ONLY, '--skip-git-repo-check', prompt];
        return reviewOutput(name, runCommand(bin, args, { cwd, timeoutMs, restricted: true }));
      }
      return reviewOutput(name, runCommand(bin, buildArgs(prompt, write), { cwd, timeoutMs, restricted: !write }));
    },
  };
}

export const agents: AgentAdapter[] = [
  // claude has no auth-status subcommand — installed is all we can honestly report.
  makeAgent('claude', 'claude', (p, w) =>
    w ? ['-p', '--permission-mode', 'acceptEdits', p] : [...CLAUDE_READ_ONLY, p]),
  // Always name the sandbox: the user's own codex config can change the default.
  makeAgent('codex', 'codex', (p, w) =>
    w ? ['exec', '--sandbox', 'workspace-write', p] : [...CODEX_READ_ONLY, p], {
    args: ['login', 'status'],
    login: 'codex login',
  }),
  // `opencode run` already edits files; there is no read-only mode to opt out of.
  makeAgent('opencode', 'opencode', (p) => ['run', p], {
    args: ['auth', 'list'],
    // `auth list` exits 0 even with nothing stored; the count is the real answer.
    ok: (out) => /[1-9]\d* credential/.test(out),
    login: 'opencode auth login',
  }),
];

export function getAgent(name: AgentName): AgentAdapter {
  const found = agents.find((a) => a.name === name);
  if (!found) throw new Error(`unknown agent: ${name}`);
  return found;
}

export async function detectInstalledAgents(): Promise<AgentAdapter[]> {
  const flags = await Promise.all(agents.map((a) => a.isInstalled()));
  return agents.filter((_, i) => flags[i]);
}
