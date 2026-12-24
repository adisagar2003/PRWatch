import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let home: string;
beforeAll(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'prw-cli-')); });
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

/** Run the real command line. */
function prw(...args: string[]) {
  const entry = fileURLToPath(new URL('./index.ts', import.meta.url));
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', 'tsx', entry, ...args], {
    env: { ...process.env, PRWATCH_HOME: home }, encoding: 'utf8', timeout: 15_000,
  });
  return { status, stdout, stderr };
}

it('prints help and lists every command', () => {
  for (const args of [['--help'], ['-h'], ['help'], ['dashboard', '--help'], ['daemon', '-h']]) {
    const { status, stdout } = prw(...args);
    expect(status).toBe(0);
    for (const command of ['prw daemon', 'prw dashboard', 'prw service install', 'prw service uninstall', 'prw --version']) {
      expect(stdout).toContain(command);
    }
  }
}, 60_000);

it('explains a typo, and does not open the app', () => {
  for (const args of [['daemom'], ['service'], ['service', 'remove'], ['--nope']]) {
    const { status, stdout, stderr } = prw(...args);
    expect(status).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain(`Unknown command: prw ${args.join(' ')}`);
    expect(stderr).toContain('prw daemon');
  }
}, 60_000);

it('still prints the version', () => {
  const { status, stdout } = prw('--version');
  expect(status).toBe(0);
  expect(stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
}, 20_000);

it('names the broken config file, without a stack trace', () => {
  const file = path.join(home, 'config.json');
  fs.writeFileSync(file, '{"agent": "claude",}');
  try {
    const { status, stderr } = prw();
    expect(status).toBe(1);
    expect(stderr).toContain(`prwatch: invalid config at ${file}`);
    expect(stderr.trim().split('\n')).toHaveLength(1);
  } finally {
    fs.rmSync(file);
  }
}, 20_000);
