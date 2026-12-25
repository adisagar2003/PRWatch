import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeAgent, agents, getAgent, AgentUnavailableError, SignedOutError } from './index.js';
import { killActiveProcessGroups } from '../run-command.js';

let tmp: string;

async function writeScript(name: string, body: string): Promise<string> {
  const p = path.join(tmp, name);
  await fs.writeFile(p, `#!/bin/sh\n${body}\n`);
  await fs.chmod(p, 0o755);
  return p;
}

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prwatch-test-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('agent adapters', () => {
  it('review returns stdout of the agent binary', async () => {
    const bin = await writeScript('fake-agent', 'echo "Verdict: APPROVE"');
    const agent = makeAgent('claude', bin, (p) => [p]);
    const out = await agent.review({ cwd: tmp, prompt: 'hi', timeoutMs: 5000 });
    expect(out.trim()).toBe('Verdict: APPROVE');
  });

  it('review passes the prompt through buildArgs', async () => {
    const bin = await writeScript('echo-args', 'echo "$2"');
    const agent = makeAgent('claude', bin, (p) => ['-p', p]);
    const out = await agent.review({ cwd: tmp, prompt: 'THE PROMPT', timeoutMs: 5000 });
    expect(out.trim()).toBe('THE PROMPT');
  });

  it('review tells buildArgs whether the agent may write, defaulting to no', async () => {
    const bin = await writeScript('echo-args', 'echo "$1"');
    const agent = makeAgent('claude', bin, (p, w) => [w ? 'WRITE' : 'READONLY', p]);
    expect((await agent.review({ cwd: tmp, prompt: 'x', timeoutMs: 5000 })).trim()).toBe('READONLY');
    const out = await agent.review({ cwd: tmp, prompt: 'x', timeoutMs: 5000, write: true });
    expect(out.trim()).toBe('WRITE');
  });

  it('review rejects on non-zero exit', async () => {
    const bin = await writeScript('crasher', 'echo boom >&2; exit 1');
    const agent = makeAgent('codex', bin, (p) => [p]);
    await expect(agent.review({ cwd: tmp, prompt: 'x', timeoutMs: 5000 })).rejects.toThrow(/exited 1/);
  });

  it('review kills a hanging agent at the timeout', async () => {
    const bin = await writeScript('hanger', 'sleep 30');
    const agent = makeAgent('opencode', bin, (p) => [p]);
    await expect(agent.review({ cwd: tmp, prompt: 'x', timeoutMs: 300 })).rejects.toThrow(/timeout/);
  }, 10_000);

  it('kills the whole process tree on timeout', async () => {
    const pidFile = path.join(tmp, 'grandchild.pid');
    const bin = await writeScript('forker', `sleep 30 &\necho $! > ${pidFile}\nwait`);
    const agent = makeAgent('claude', bin, (p) => [p]);
    // Long enough for the script to start: macOS can take over 500ms to first run a new executable.
    await expect(agent.review({ cwd: tmp, prompt: 'x', timeoutMs: 2_500 })).rejects.toThrow(/timeout/);
    await new Promise((r) => setTimeout(r, 200)); // let SIGKILL land
    const pid = Number((await fs.readFile(pidFile, 'utf8')).trim());
    expect(() => process.kill(pid, 0)).toThrow(); // ESRCH: grandchild is gone
  }, 10_000);

  it('isInstalled is false for a missing binary', async () => {
    const agent = makeAgent('claude', 'definitely-not-a-real-binary-xyz', (p) => [p]);
    expect(await agent.isInstalled()).toBe(false);
  });

  it('isInstalled finds only an executable file on PATH', async () => {
    const agent = makeAgent('claude', 'my-agent', (p) => [p]);
    vi.stubEnv('PATH', tmp); // No `which` here: the check must not need other programs.
    try {
      expect(await agent.isInstalled()).toBe(false);
      await fs.writeFile(path.join(tmp, 'my-agent'), '', { mode: 0o644 });
      expect(await agent.isInstalled()).toBe(false);
      await fs.chmod(path.join(tmp, 'my-agent'), 0o755);
      expect(await agent.isInstalled()).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('review says how to sign in when the CLI reports that it is signed out', async () => {
    const run = async (name: 'claude' | 'codex' | 'opencode', script: string) => {
      const agent = makeAgent(name, await writeScript(`out-${name}`, script), (p) => [p]);
      return agent.review({ cwd: tmp, prompt: 'x', timeoutMs: 5000 }).then((out) => out.trim(), (e: Error) => e);
    };
    const codex = 'echo "Error: Not logged in. Run codex login or set CODEX_API_KEY." >&2; exit 1';
    const claude = 'echo "Not logged in · Please run /login"';
    for (const result of [
      await run('codex', `head -c 2000 /dev/zero | tr "\\0" w >&2; echo >&2; ${codex}`),
      await run('claude', `${claude}; exit 1`),
      await run('claude', claude), // Must not become a chat reply on GitHub.
    ]) {
      expect(result).toBeInstanceOf(SignedOutError);
    }
    expect(String(await run('codex', codex))).toContain('codex is signed out. Run `codex login`');

    // A PR can make an agent say these words. Only the CLI's own message counts.
    const review = 'Summary: this change prints "Not logged in · Please run /login" too often.';
    expect(await run('claude', `echo '${review}'`)).toBe(review);
    expect(await run('codex', `${codex.replace('; exit 1', '')}; echo "timed out" >&2; exit 1`)).not.toBeInstanceOf(SignedOutError);
  });

  it('waits when the CLI reports a usage limit, and never takes that message as a review', async () => {
    const run = async (name: 'claude' | 'codex', script: string) => {
      const agent = makeAgent(name, await writeScript(`limit-${name}`, script), (p) => [p]);
      return agent.review({ cwd: tmp, prompt: 'x', timeoutMs: 5000 }).then((out) => out.trim(), (e: Error) => e);
    };
    // Printed by the real codex 0.180.0.
    const codex = 'ERROR: You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 9:12 PM.';
    const claude = "You've hit your session limit · resets 3pm (America/New_York)";
    const stopped = [
      [await run('codex', `echo "a warning" >&2; echo "${codex}" >&2; exit 1`), 'codex is at its usage limit until 9:12 PM'],
      [await run('codex', 'echo "ERROR: Your workspace is out of credits. Add credits to continue." >&2; exit 1'), 'codex is at its usage limit'],
      [await run('claude', `echo "${claude}"; exit 1`), 'claude is at its usage limit until 3pm (America/New_York)'],
    ] as const;
    for (const [error, message] of stopped) {
      expect(error).toBeInstanceOf(AgentUnavailableError);
      expect((error as Error).message).toBe(message);
    }

    // With no error code, a PR may have made the agent say it. Do not post it, but do not stop all reviews.
    const said = await run('claude', `echo "${claude}"`);
    expect(said).toBeInstanceOf(Error);
    expect(said).not.toBeInstanceOf(AgentUnavailableError);
    const review = `Summary: the new text "${claude.replace("'", '’')}" is not clear.`;
    expect(await run('claude', `echo '${review}'`)).toBe(review);
  });

  it('an error shows the end of the output, where the reason is', async () => {
    const agent = makeAgent('claude', await writeScript('long-error', 'head -c 2000 /dev/zero | tr "\\0" w >&2; echo "the reason" >&2; exit 1'), (p) => [p]);
    await expect(agent.review({ cwd: tmp, prompt: 'x', timeoutMs: 5000 })).rejects.toThrow(/the reason/);
  });

  it('checkAuth reports missing when the binary is not on PATH', async () => {
    const agent = makeAgent('claude', 'definitely-not-a-real-binary-xyz', (p) => [p], {
      args: ['login', 'status'],
    });
    expect(await agent.checkAuth()).toBe('missing');
  });

  it('checkAuth reports ok when the auth command exits zero', async () => {
    const bin = await writeScript('authed', 'echo "Logged in using ChatGPT"');
    const agent = makeAgent('codex', bin, (p) => [p], { args: ['login', 'status'] });
    expect(await agent.checkAuth()).toBe('ok');
  });

  it('checkAuth reports not-authed when the auth command fails', async () => {
    const bin = await writeScript('logged-out', 'echo "not logged in" >&2; exit 1');
    const agent = makeAgent('codex', bin, (p) => [p], { args: ['login', 'status'] });
    expect(await agent.checkAuth()).toBe('not-authed');
  });

  it('checkAuth reports unknown for an agent with no auth command', async () => {
    const bin = await writeScript('no-auth-cmd', 'echo hi');
    const agent = makeAgent('claude', bin, (p) => [p]);
    expect(await agent.checkAuth()).toBe('unknown');
  });

  it('checkAuth honours an output predicate, so zero credentials is not "ok"', async () => {
    const bin = await writeScript('empty-creds', 'echo "0 credentials"');
    const agent = makeAgent('opencode', bin, (p) => [p], {
      args: ['auth', 'list'],
      ok: (out) => /[1-9]\d* credential/.test(out),
    });
    expect(await agent.checkAuth()).toBe('not-authed');
  });

  it('registry wires an auth check for codex and opencode', () => {
    expect(getAgent('codex').hasAuthCheck).toBe(true);
    expect(getAgent('opencode').hasAuthCheck).toBe(true);
    expect(getAgent('claude').hasAuthCheck).toBe(false);
  });

  it('registry exposes all three agents', () => {
    expect(agents.map((a) => a.name).sort()).toEqual(['claude', 'codex', 'opencode']);
    expect(getAgent('codex').name).toBe('codex');
  });

  it('killActiveProcessGroups kills a hanging in-flight review', async () => {
    const bin = await writeScript('hanger2', 'sleep 30');
    const agent = makeAgent('claude', bin, (p) => [p]);
    const pending = agent.review({ cwd: tmp, prompt: 'x', timeoutMs: 60_000 });
    await new Promise((r) => setTimeout(r, 150));
    killActiveProcessGroups();
    await expect(pending).rejects.toThrow(/exited|killed/);
  }, 10_000);
});

it('limits the dedicated security pass and filters unrelated credentials', async () => {
  const bin = await writeScript('check-options', 'echo "$@"; echo "$GH_TOKEN"');
  vi.stubEnv('GH_TOKEN', 'test-only-token');
  try {
    const opts = { cwd: tmp, timeoutMs: 2000, prompt: 'audit', security: true };
    for (const name of ['claude','codex'] as const) {
      const agent = makeAgent(name, bin, () => ['normal']);
      const out = await agent.review(opts);
      expect(out).toContain(name === 'claude' ? '--tools=Read' : '--sandbox read-only');
      expect(out).not.toContain('test-only-token');
      expect(() => agent.review({ ...opts, write: true })).toThrow(/read-only/);
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

describe('normal reviews and chat', () => {
  async function run(name: 'claude' | 'codex' | 'opencode', write = false) {
    // Put a fake CLI on PATH, so this tests the arguments the real registry builds.
    await writeScript(name, 'echo "ARGS $@"; echo "TOKEN [$GH_TOKEN]"');
    vi.stubEnv('PATH', tmp + path.delimiter + process.env.PATH);
    vi.stubEnv('GH_TOKEN', 'test-only-token');
    try {
      return await getAgent(name).review({ cwd: tmp, prompt: 'go', timeoutMs: 5000, write });
    } finally {
      vi.unstubAllEnvs();
    }
  }

  it('claude gets the Read tool only and ignores settings from the PR', async () => {
    const out = await run('claude');
    for (const arg of ['--setting-sources=user', '--strict-mcp-config', '--permission-mode=dontAsk', '--tools=Read']) {
      expect(out).toContain(arg);
    }
  });

  it('codex always asks for its read-only sandbox', async () => {
    expect(await run('codex')).toContain('--sandbox read-only');
  });

  it('no agent sees unrelated credentials', async () => {
    for (const name of ['claude', 'codex', 'opencode'] as const) {
      expect(await run(name)).toContain('TOKEN []');
    }
  });

  it('conflict jobs keep their write access', async () => {
    expect(await run('claude', true)).toContain('--permission-mode acceptEdits');
    expect(await run('codex', true)).toContain('--sandbox workspace-write');
  });
});

describe('the environment of a read-only agent', () => {
  const NEEDED = {
    HTTPS_PROXY: 'http://proxy.test:1', http_proxy: 'http://proxy.test:2', no_proxy: 'localhost',
    NODE_EXTRA_CA_CERTS: '/certs/company.pem', SSL_CERT_FILE: '/certs/all.pem',
    CLAUDE_CONFIG_DIR: '/custom/claude', CODEX_HOME: '/custom/codex', XDG_DATA_HOME: '/custom/data',
  };
  const PRIVATE = { GH_TOKEN: 't1', ANTHROPIC_API_KEY: 't2', OPENAI_API_KEY: 't3', AWS_SECRET_ACCESS_KEY: 't4', MY_SETTING: 't5' };
  afterEach(() => { vi.unstubAllEnvs(); });

  it('has the network and sign-in folders, and no keys', async () => {
    const bin = await writeScript('show-env', 'env');
    for (const [k, v] of Object.entries({ ...NEEDED, ...PRIVATE })) vi.stubEnv(k, v);
    const out = await makeAgent('claude', bin, () => []).review({ cwd: tmp, prompt: 'go', timeoutMs: 5000 });
    for (const [k, v] of Object.entries(NEEDED)) expect(out).toContain(`${k}=${v}\n`);
    for (const k of Object.keys(PRIVATE)) expect(out).not.toContain(`${k}=`);
  });

  it('says that an API key is not used when the agent is signed out', async () => {
    const bin = await writeScript('signed-out', 'echo "Not logged in · Please run /login"; exit 1');
    const message = () => makeAgent('claude', bin, () => []).review({ cwd: tmp, prompt: 'go', timeoutMs: 5000 })
      .then(() => 'no error', (e: Error) => e.message);
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', '');
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', '');
    expect(await message()).toBe('claude is signed out. Run `claude`, then type /login');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-only-key');
    expect(await message()).toBe('claude is signed out. Run `claude`, then type /login. PRWatch does not use ANTHROPIC_API_KEY');
  });
});
