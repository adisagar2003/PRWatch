import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, saveConfig, settingProblems, updateConfig, DEFAULT_CONFIG } from './config.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prwatch-test-'));
  process.env.PRWATCH_HOME = tmp;
});

afterEach(async () => {
  vi.restoreAllMocks();
  delete process.env.PRWATCH_HOME;
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('config', () => {
  it('returns defaults when no file exists', async () => {
    expect(await loadConfig()).toEqual(DEFAULT_CONFIG);
  });

  it('round-trips save and load', async () => {
    const c = { ...DEFAULT_CONFIG, repos: ['adisagar2003/groundwork'], agent: 'codex' as const };
    await saveConfig(c);
    expect(await loadConfig()).toEqual(c);
  });

  it('fills missing keys with defaults (forward compat)', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ repos: ['a/b'] }));
    const c = await loadConfig();
    expect(c.repos).toEqual(['a/b']);
    expect(c.agent).toBe('claude');
    expect(c.pollIntervalMinutes).toBe(3);
  });

  it('enables notifications by default', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ repos: ['a/b'] }));
    expect((await loadConfig()).notifications).toBe(true);
  });

  it('re-reviews on push by default', async () => {
    expect((await loadConfig()).reReviewOnPush).toBe(true);
  });

  it('rejects a non-boolean reReviewOnPush', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ reReviewOnPush: 1 }));
    await expect(loadConfig()).rejects.toThrow(/reReviewOnPush must be a boolean/);
  });

  it('defaults the review profile to chill', async () => {
    expect((await loadConfig()).profile).toBe('chill');
  });

  it('rejects an unknown review profile', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ profile: 'loud' }));
    await expect(loadConfig()).rejects.toThrow(/profile must be one of/);
  });

  it('keeps line comments off by default', async () => {
    expect((await loadConfig()).lineComments).toBe(false);
  });

  it('rejects a non-boolean lineComments value', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ lineComments: 'yes' }));
    await expect(loadConfig()).rejects.toThrow(/lineComments must be a boolean/);
  });

  it('keeps chat off by default (it lets others trigger your agent)', async () => {
    expect((await loadConfig()).chat).toBe(false);
  });

  it('rejects a non-boolean chat value', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ chat: 'on' }));
    await expect(loadConfig()).rejects.toThrow(/chat must be a boolean/);
  });

  it('rejects a non-boolean notifications value', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ notifications: 'yes' }));
    await expect(loadConfig()).rejects.toThrow(/notifications must be a boolean/);
  });

  it('rejects corrupt JSON', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), '{invalid json}');
    await expect(loadConfig()).rejects.toThrow(/invalid config at.*config\.json/);
  });

  it('rejects invalid agent value', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ agent: 'gpt' }));
    await expect(loadConfig()).rejects.toThrow(/invalid config at.*agent/);
  });

  it('rejects repos when not an array', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ repos: 'a/b' }));
    await expect(loadConfig()).rejects.toThrow(/invalid config at.*repos/);
  });

  it('rejects invalid repos array (non-string elements)', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ repos: [123] }));
    await expect(loadConfig()).rejects.toThrow(/invalid config at.*repos/);
  });

  it('rejects non-positive pollIntervalMinutes', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ pollIntervalMinutes: 0 }));
    await expect(loadConfig()).rejects.toThrow(/invalid config at.*pollIntervalMinutes/);
  });

  it('rejects non-positive agentTimeoutMinutes', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ agentTimeoutMinutes: -1 }));
    await expect(loadConfig()).rejects.toThrow(/invalid config at.*agentTimeoutMinutes/);
  });

  it('defaults autoResolveConflicts to off and rejects a non-boolean', async () => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ repos: [] }));
    expect((await loadConfig()).autoResolveConflicts).toBe(false);
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ autoResolveConflicts: 'yes' }));
    await expect(loadConfig()).rejects.toThrow(/invalid config at.*autoResolveConflicts/);
  });

  it('writes atomically: no leftover .tmp file, content round-trips', async () => {
    const c = { ...DEFAULT_CONFIG, repos: ['a/b'] };
    await saveConfig(c);
    const entries = await fs.readdir(tmp);
    expect(entries).toContain('config.json');
    expect(entries.some((e) => e.endsWith('.tmp'))).toBe(false);
    expect(await loadConfig()).toEqual(c);
  });
});

it('keeps security opt-in and rejects unknown modes', async () => {
  expect((await loadConfig()).security).toBe('off');
  await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ security: true }));
  await expect(loadConfig()).rejects.toThrow(/security/);
});

describe('settingProblems', () => {
  const problems = async (settings: object) => {
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify(settings));
    return settingProblems(await loadConfig());
  };

  it('is empty for every known setting', async () => {
    expect(await problems(DEFAULT_CONFIG)).toEqual([]);
    expect(await problems({ $schema: 'x', _note: 'my own note', '//': 'comment' })).toEqual([]);
  });

  it.each([
    ['agnet', 'agent'],
    ['securty', 'security'],
    ['Agent', 'agent'],
    ['line_comments', 'lineComments'],
    ['pollInterval', 'pollIntervalMinutes'],
    ['timeout', 'agentTimeoutMinutes'],
    ['repo', 'repos'],
  ])('names the setting that the user meant: %s', async (wrong, right) => {
    expect(await problems({ [wrong]: 1 })).toEqual([
      `config.json: "${wrong}" is not a setting. Did you mean "${right}"?`,
    ]);
  });

  it('makes no guess for a very different name', async () => {
    expect(await problems({ theme: 'dark' })).toEqual(['config.json: "theme" is not a setting.']);
  });
});

describe('saves at the same time', () => {
  const lock = () => path.join(tmp, 'config.json.tmp');
  const lockAt = async (ms: number) => {
    await fs.writeFile(lock(), '{"repos": [');
    await fs.utimes(lock(), new Date(ms), new Date(ms));
  };

  it.each([['before', -60_000], ['after the clock changed', 60_000]])(
    'continues when a save was stopped: %s', async (_name, ms) => {
      await saveConfig({ ...DEFAULT_CONFIG, repos: ['a/b'] });
      await lockAt(Date.now() + ms);
      await updateConfig(() => ({ security: 'full' }));
      expect(await loadConfig()).toMatchObject({ repos: ['a/b'], security: 'full' });
      expect(await fs.readdir(tmp)).toEqual(['config.json']);
    });

  it('waits for a save that runs now, with a clear message', async () => {
    await lockAt(Date.now() - 1000);
    await expect(updateConfig(() => ({ security: 'full' }))).rejects.toMatchObject({
      code: 'EEXIST', message: 'another save is in progress. Try again.',
    });
    expect(await fs.readdir(tmp)).toEqual(['config.json.tmp']);
  });

  it('never leaves a broken file when many saves find the same old lock', async () => {
    await saveConfig(DEFAULT_CONFIG);
    for (let round = 0; round < 20; round++) {
      await saveConfig(DEFAULT_CONFIG);
      await lockAt(Date.now() - 60_000);
      const results = await Promise.allSettled(['a/1', 'a/2', 'a/3', 'a/4'].map((repo) =>
        updateConfig((c) => ({ repos: [...c.repos, repo] }))));
      expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
      expect((await loadConfig()).repos.length).toBeGreaterThan(0);
      expect(await fs.readdir(tmp)).toEqual(['config.json']);
    }
  });

  it('does not remove the lock of a new save when the first save has just ended', async () => {
    await saveConfig(DEFAULT_CONFIG);
    await lockAt(Date.now());
    const stat = fs.stat;
    // The first save ends before the check of its age. Then a new save starts.
    vi.spyOn(fs, 'stat').mockImplementationOnce(async (file) => {
      await fs.rm(lock());
      return stat(file).finally(() => lockAt(Date.now()));
    });
    await expect(updateConfig(() => ({ security: 'full' }))).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await fs.readdir(tmp)).toContain('config.json.tmp');
  });

  it('removes its files when the new settings are not correct', async () => {
    await expect(updateConfig(() => ({ pollIntervalMinutes: -1 }))).rejects.toThrow('pollIntervalMinutes');
    expect(await fs.readdir(tmp)).toEqual([]);
  });
});
