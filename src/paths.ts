import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

export function prwatchHome(): string {
  return process.env.PRWATCH_HOME ?? path.join(os.homedir(), '.prwatch');
}

export const configPath = (): string => path.join(prwatchHome(), 'config.json');
export const statePath = (): string => path.join(prwatchHome(), 'state.json');
export const rubricPath = (): string => path.join(prwatchHome(), 'rubric.md');
export const learningsPath = (): string => path.join(prwatchHome(), 'learnings.md');
export const cacheDir = (): string => path.join(prwatchHome(), 'cache');
export const logsDir = (): string => path.join(prwatchHome(), 'logs');

/** Only this user. The folders hold the code of private repos. */
const PRIVATE = 0o700;

export async function ensureDirs(): Promise<void> {
  for (const dir of [cacheDir(), logsDir()]) {
    await fs.mkdir(dir, { recursive: true, mode: PRIVATE });
    // An old version made them with open permissions. Some file systems have no permissions.
    await fs.chmod(dir, PRIVATE).catch(() => {});
  }
}
