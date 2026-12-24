import fs from 'node:fs/promises';
import path from 'node:path';
import { runCommand } from '../run-command.js';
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
        return runCommand(bin, args, { cwd, timeoutMs, restricted: true });
      }
      return runCommand(bin, buildArgs(prompt, write), { cwd, timeoutMs, restricted: !write });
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
