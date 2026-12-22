import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DEFAULT_CONFIG, loadConfig, saveConfig } from '../config.js';
import { prepareDashboard } from './options.js';

let home: string;
const original = { ...DEFAULT_CONFIG, repos: ['org/example'], security: 'builtin' as const, lineComments: true };
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'prw-options-'));
  vi.stubEnv('PRWATCH_HOME', home);
  await saveConfig(original);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
});

it('only changes coverage on an explicit valid dashboard option', async () => {
  expect(await prepareDashboard([])).toEqual({ open: true, security: undefined });
  expect(await prepareDashboard(['--no-open'])).toEqual({ open: false, security: undefined });
  expect(await loadConfig()).toEqual(original);
  for (const security of ['full', 'off', 'builtin']) {
    expect(await prepareDashboard(['--security', security, '--no-open'])).toEqual({ open: false, security });
    expect(await loadConfig()).toEqual({ ...original, security });
  }
});

it('fails before writing for invalid, missing or unrelated options', async () => {
  for (const args of [['--security'], ['--security', 'bad'], ['--security', 'full', '--oops']]) {
    await expect(prepareDashboard(args)).rejects.toThrow();
    expect(await loadConfig()).toEqual(original);
  }
});
