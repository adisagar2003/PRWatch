import { spawn } from 'node:child_process';

const activeChildren = new Set<number>();

export function killActiveProcessGroups(): void {
  for (const pid of activeChildren) {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
  activeChildren.clear();
}

/** A command that ran and failed. Keeps the whole output, because the message has only the end of it. */
export class CommandError extends Error {
  constructor(bin: string, code: number | null, readonly stdout: string, readonly stderr: string) {
    // The reason is usually the last line. Some CLIs, such as claude, print it on stdout.
    super(`${bin} exited ${code}: ${(stderr.trim() || stdout.trim()).slice(-500)}`);
  }
}

export function runCommand(
  bin: string,
  args: string[],
  opts: { cwd?: string; timeoutMs: number; okCodes?: number[]; restricted?: boolean },
): Promise<string> {
  const okCodes = opts.okCodes ?? [0];
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: opts.cwd,
      env: opts.restricted ? restrictedEnv() : undefined,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    if (child.pid !== undefined) {
      activeChildren.add(child.pid);
    }
    let out = '';
    let err = '';
    let settled = false;

    const timer = setTimeout(() => {
      settled = true;
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
      reject(new Error(`${bin} timeout after ${opts.timeoutMs}ms`));
    }, opts.timeoutMs);

    // A pipe can cut é or an emoji in two. This waits for the second part.
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      if (child.pid !== undefined) activeChildren.delete(child.pid);
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      if (child.pid !== undefined) activeChildren.delete(child.pid);
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== null && okCodes.includes(code)) resolve(out);
      else reject(new CommandError(bin, code, out, err));
    });
  });
}

// Do not forward GitHub, cloud or other unrelated environment credentials to security tools.
// The CLI still has its normal OS user permissions. This is not an OS sandbox.
const ALLOWED = [
  'PATH', 'HOME', 'USER', 'TMPDIR', 'LANG', 'LC_ALL', 'TERM', 'XDG_CONFIG_HOME',
  // Without these, an agent behind a company proxy cannot reach its service.
  ...['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY'].flatMap((name) => [name, name.toLowerCase()]),
  'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
  // The folder with the sign-in, when it is not the default one.
  'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_DATA_HOME',
];

function restrictedEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ALLOWED) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}
