import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { poll } from './loop.js';

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prw-poll-'));
  process.env.PRWATCH_HOME = tmp;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  delete process.env.PRWATCH_HOME;
  await fs.rm(tmp, { recursive: true, force: true });
});
// No repos, so a poll never calls gh.
const config = (text: string) => fs.writeFile(path.join(tmp, 'config.json'), text);
const good = '{"repos": [], "pollIntervalMinutes": 2}';

it('survives a broken config, reports it once, and recovers', async () => {
  const log = vi.fn();
  await config(good);
  let last = await poll(log);
  expect(last).toEqual({ waitMs: 120_000 });

  await config('{"repos": [oops');
  last = await poll(log, last);
  expect(last.waitMs).toBe(120_000);
  expect(last.problem).toMatch(/invalid config/);
  last = await poll(log, last);
  expect(log).toHaveBeenCalledTimes(1);
  expect(console.error).toHaveBeenCalledTimes(1);

  await config(good);
  last = await poll(log, last);
  expect(last).toEqual({ waitMs: 120_000 });
  expect(log).toHaveBeenLastCalledWith('polling again');
});

it('survives a broken state file and never overwrites it', async () => {
  await config(good);
  const state = path.join(tmp, 'state.json');
  await fs.writeFile(state, '{broken');
  expect((await poll(vi.fn())).problem).toMatch(/invalid state/);
  expect(await fs.readFile(state, 'utf8')).toBe('{broken');
});

it('waits for a missing agent, and does not use up the attempts of a PR', async () => {
  const PATH = process.env.PATH;
  const bin = path.join(tmp, 'bin');
  await fs.mkdir(bin);
  process.env.PATH = bin; // No agent, and no gh: a poll that got further would log an error.
  try {
    const log = vi.fn();
    await config('{"repos": ["a/b"], "agent": "codex"}');
    let last = await poll(log);
    expect(last.problem).toBe('codex is not installed, or not on your PATH');
    await expect(fs.access(path.join(tmp, 'state.json'))).rejects.toThrow();

    await fs.writeFile(path.join(bin, 'codex'), '#!/bin/sh\n', { mode: 0o755 });
    last = await poll(log, last);
    expect(last.problem).toBeUndefined();
    expect(log).toHaveBeenLastCalledWith('polling again');
  } finally {
    process.env.PATH = PATH;
  }
});

it('reports a wrong setting name once, and keeps checking', async () => {
  const log = vi.fn();
  await config('{"repos": [], "agnet": "codex"}');
  let last = await poll(log);
  last = await poll(log, last);
  expect(last.problem).toBeUndefined();
  expect(log.mock.calls).toEqual([['config.json: "agnet" is not a setting. Did you mean "agent"?']]);

  await config('{"repos": [], "agent": "codex"}');
  last = await poll(log, last);
  await config('{"repos": [], "agnet": "codex"}');
  await poll(log, last);
  expect(log).toHaveBeenCalledTimes(2);
});
