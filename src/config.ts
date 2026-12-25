import { SECURITY_MODES, type SecurityMode } from './security/types.js';
import { parseFlags, type Flags } from './flags.js';
import fs from 'node:fs/promises';
import { configPath, prwatchHome } from './paths.js';
import { randomUUID } from 'node:crypto';

export type AgentName = 'claude' | 'codex' | 'opencode';

/** How much the review reports: quiet = blockers only, chill = the rubric as written, assertive = everything. */
export type ReviewProfile = 'quiet' | 'chill' | 'assertive';
export const REVIEW_PROFILES: ReviewProfile[] = ['quiet', 'chill', 'assertive'];

export interface Config {
  repos: string[];
  agent: AgentName;
  pollIntervalMinutes: number;
  agentTimeoutMinutes: number;
  notifications: boolean;
  /** Let the agent merge the base branch and fix conflicts, then push to the PR branch. */
  autoResolveConflicts: boolean;
  /** Review a PR again, scoped to the new commits, when its author pushes. */
  reReviewOnPush: boolean;
  profile: ReviewProfile;
  /** Also post issues as comments on the changed lines, with one-click suggested fixes. */
  lineComments: boolean;
  /** Answer "@prwatch …" questions from repo collaborators in PR comments. */
  chat: boolean;
  security: SecurityMode;
  /** New features the user chose to try. See flags.ts. */
  flags: Flags;
}

export const DEFAULT_CONFIG: Config = {
  repos: [],
  agent: 'claude',
  pollIntervalMinutes: 3,
  agentTimeoutMinutes: 10,
  notifications: true,
  autoResolveConflicts: false,
  reReviewOnPush: true,
  profile: 'chill',
  lineComments: false,
  chat: false,
  security: 'off',
  flags: {},
};

function validateConfig(c: unknown): Config {
  if (typeof c !== 'object' || c === null) {
    throw new Error('config must be an object');
  }

  const obj = c as Record<string, unknown>;
  const merged = { ...DEFAULT_CONFIG, ...obj };

  // Validate agent
  if (!['claude', 'codex', 'opencode'].includes(merged.agent)) {
    throw new Error(`invalid agent: must be one of 'claude', 'codex', 'opencode'`);
  }

  // Validate repos
  if (!Array.isArray(merged.repos)) {
    throw new Error('repos must be an array');
  }
  if (!merged.repos.every((r) => typeof r === 'string')) {
    throw new Error('repos must be an array of strings');
  }

  // Validate pollIntervalMinutes
  if (typeof merged.pollIntervalMinutes !== 'number' || !Number.isFinite(merged.pollIntervalMinutes) || merged.pollIntervalMinutes <= 0) {
    throw new Error('pollIntervalMinutes must be a finite number > 0');
  }

  // Validate agentTimeoutMinutes
  if (typeof merged.agentTimeoutMinutes !== 'number' || !Number.isFinite(merged.agentTimeoutMinutes) || merged.agentTimeoutMinutes <= 0) {
    throw new Error('agentTimeoutMinutes must be a finite number > 0');
  }

  if (typeof merged.reReviewOnPush !== 'boolean') {
    throw new Error('reReviewOnPush must be a boolean');
  }

  // Validate profile
  if (!REVIEW_PROFILES.includes(merged.profile)) {
    throw new Error(`profile must be one of ${REVIEW_PROFILES.map((p) => `'${p}'`).join(', ')}`);
  }

  if (typeof merged.lineComments !== 'boolean') {
    throw new Error('lineComments must be a boolean');
  }

  if (!SECURITY_MODES.includes(merged.security)) {
    throw new Error('security must be off, builtin or full');
  }

  // Validate chat
  if (typeof merged.chat !== 'boolean') {
    throw new Error('chat must be a boolean');
  }

  // Validate notifications
  if (typeof merged.notifications !== 'boolean') {
    throw new Error('notifications must be a boolean');
  }

  // Validate autoResolveConflicts
  if (typeof merged.autoResolveConflicts !== 'boolean') {
    throw new Error('autoResolveConflicts must be a boolean');
  }

  merged.flags = parseFlags(merged.flags);
  return merged;
}

/** How many letters to add, remove or change to get from a to b. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/** The setting that the user probably meant. */
function closestSetting(name: string): string | undefined {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
  const wrong = plain(name);
  if (wrong.length < 3) return undefined;
  const known = Object.keys(DEFAULT_CONFIG);
  const near = known
    .map((k) => ({ k, d: distance(wrong, plain(k)) }))
    .sort((a, b) => a.d - b.d)[0];
  return near.d <= 2 ? near.k : known.find((k) => plain(k).includes(wrong));
}

const SETTING_PROBLEM = 'config.json: ';
export const isSettingProblem = (text: string) => text.startsWith(SETTING_PROBLEM);

/** Names in config.json that PRWatch does not know. Without this message, a typo looks like a setting that is on. */
export function settingProblems(config: Config): string[] {
  return Object.keys(config)
    .filter((name) => !Object.hasOwn(DEFAULT_CONFIG, name) && !/^[$_/#]/.test(name)) // $schema, and notes from the user
    .map((name) => {
      const meant = closestSetting(name);
      return `${SETTING_PROBLEM}${JSON.stringify(name)} is not a setting.${meant ? ` Did you mean "${meant}"?` : ''}`;
    });
}

export async function loadConfig(): Promise<Config> {
  try {
    const raw = JSON.parse(await fs.readFile(configPath(), 'utf8'));
    return validateConfig(raw);
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === 'ENOENT') {
      return { ...DEFAULT_CONFIG };
    }
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`invalid config at ${configPath()}: ${message}`);
  }
}

/** A save takes milliseconds. An older lock is from a save that stopped, such as at a power cut. */
const OLD_LOCK_MS = 10_000;

async function lockConfig(lock: string): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      return await (await fs.open(lock, 'wx', 0o600)).close();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      // An old clock can also give a time in the future.
      const age = await fs.stat(lock).then((s) => Math.abs(Date.now() - s.mtimeMs), () => undefined);
      if (tries === 2 || (age !== undefined && age < OLD_LOCK_MS)) {
        throw Object.assign(new Error('another save is in progress. Try again.'), { code: 'EEXIST' });
      }
      // No age: that save has just ended. A lock that is there now is from a new save, so keep it.
      if (age !== undefined) await fs.rm(lock, { force: true });
    }
  }
}

// Share the same exclusive write across the terminal and all local dashboards.
// Read inside the lock so editing a single field never replays a stale config.
export async function updateConfig(
  change: (current: Config) => Partial<Config> | null,
): Promise<Config | null> {
  await fs.mkdir(prwatchHome(), { recursive: true });
  const target = configPath();
  const lock = target + '.tmp';
  // Each save has its own file. So two saves can never mix, also if both remove the same old lock.
  const file = `${target}.${randomUUID()}.tmp`;
  await lockConfig(lock);
  try {
    const current = await loadConfig();
    const patch = change(current);
    if (patch === null) return null;
    const next = validateConfig({ ...current, ...patch });
    await fs.writeFile(file, JSON.stringify(next, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await fs.rename(file, target);
    return next;
  } finally {
    await fs.rm(file, { force: true });
    await fs.rm(lock, { force: true });
  }
}

export async function saveConfig(c: Config): Promise<void> {
  await updateConfig(() => c);
}
