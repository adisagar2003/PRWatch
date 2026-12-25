import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { render } from 'ink-testing-library';
import { App } from './App.js';
import type { Server } from 'node:net';
import { DEFAULT_CONFIG } from '../config.js';
import { claimWatcher } from '../daemon/one-watcher.js';
import type { AgentAuth } from '../agents/index.js';

let tmp: string;
let auth: AgentAuth = 'ok';
let gh: string | undefined;

vi.mock('../forge/github.js', () => ({ ghProblem: async () => gh, listUserRepos: async () => [] }));
let installed = false;
const service = vi.fn();
vi.mock('../service.js', () => ({
  serviceInstalled: async () => installed,
  installService: async () => { service('install'); },
  uninstallService: async () => { service('uninstall'); },
}));
vi.mock('../agents/index.js', () => ({
  getAgent: (name: string) => ({ name, loginHint: `${name} login`, checkAuth: async () => auth }),
  detectInstalledAgents: async () => [],
}));

let size = { cols: 100, rows: 30 };
vi.mock('./btop.js', async (load) => ({ ...await load<object>(), useTerminalSize: () => size }));

const ESC = String.fromCharCode(27);
const ANSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g');
const plain = (s: string | undefined): string => (s ?? '').replace(ANSI, '');
const settle = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));
/** The app shows a change only after it saved the file. On a slow disk, that takes longer than a fixed wait. */
const shows = (lastFrame: () => string | undefined, text: string) =>
  vi.waitFor(() => expect(plain(lastFrame())).toContain(text), 3000);

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prwatch-test-'));
  process.env.PRWATCH_HOME = tmp;
  auth = 'ok';
  gh = undefined;
  size = { cols: 100, rows: 30 };
});

afterEach(async () => {
  delete process.env.PRWATCH_HOME;
  await fs.rm(tmp, { recursive: true, force: true });
});

const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();

async function seed(extra: Record<string, unknown> = {}) {
  await fs.writeFile(
    path.join(tmp, 'state.json'),
    JSON.stringify({
      lastTickAt: iso(0),
      repos: { 'a/b': { watchStartedAt: iso(9999), reviewed: [1, 2], failed: [], retries: {} } },
      history: [
        { repo: 'a/b', pr: 1, title: 'Add download route', author: 'mallory', kind: 'review', at: iso(30),
          durationMs: 90_000, outcome: 'posted', rereview: false },
        { repo: 'a/b', pr: 2, title: 'Bump lodash', author: 'bot', kind: 'conflict', at: iso(10),
          durationMs: 40_000, outcome: 'resolved', rereview: false },
      ],
      ...extra,
    }),
  );
}

const app = (over = {}, open = vi.fn()) => ({
  open,
  ...render(<App initialConfig={{ ...DEFAULT_CONFIG, repos: ['a/b'], ...over }} open={open} />),
});

describe('terminal size', () => {
  const SIZES = [[40, 16], [50, 16], [60, 24], [70, 16], [80, 24], [90, 20], [100, 30], [130, 40], [200, 60]];
  const lines = (frame: string | undefined) => plain(frame).split('\n');

  it.each(SIZES)('shows every key at %i x %i', async (cols, rows) => {
    size = { cols, rows };
    const { lastFrame, unmount } = app();
    await settle();
    const frame = lines(lastFrame());
    const keys = frame.slice(frame.map((l) => l[0]).lastIndexOf('╰') + 1).join('\n');
    for (const key of ['↑↓ move', '⏎ open PR', 'l log', 'r repos', 'a agent', 's security', 'c auto-fix', 'i service', 'q quit']) {
      expect(keys).toContain(key);
    }
    expect(frame.length).toBeLessThanOrEqual(rows);
    unmount();
  });

  it.each(SIZES)('shows the whole welcome text, and a whole logo or none, at %i x %i', async (cols, rows) => {
    size = { cols, rows };
    const { lastFrame, unmount } = app({ repos: [] });
    await settle();
    const frame = lines(lastFrame());
    expect(frame.length).toBeLessThanOrEqual(rows);
    const text = frame.map((l) => l.replace(/[│\u2800-\u28ff]/g, '')).join(' ').replace(/\s+/g, ' ');
    expect(text).toContain('code review for every new pull request · with the agent you already pay for');
    expect(text).toContain('nothing watched yet · press r to add a repo, then run prw daemon');
    expect([0, 10]).toContain(frame.filter((l) => /[\u2801-\u28ff]/.test(l)).length);
    expect([0, 10]).toContain(frame.filter((l) => /[@!:]{2}|:   : :/.test(l)).length);
    unmount();
  });

  it('shows the whole welcome text at every height', async () => {
    for (let rows = 14; rows < 46; rows++) {
      for (const cols of [50, 80, 120]) {
        size = { cols, rows };
        const { lastFrame, unmount } = app({ repos: [] });
        const text = lines(lastFrame()).map((l) => l.replace(/[│\u2800-\u28ff]/g, '')).join(' ').replace(/\s+/g, ' ');
        expect(text, `${cols} x ${rows}`).toContain('code review for every new pull request · with the agent you already pay for');
        expect(text, `${cols} x ${rows}`).toContain('nothing watched yet · press r to add a repo, then run prw daemon');
        unmount();
      }
    }
  });

  it('keeps a message readable in a narrow terminal', async () => {
    size = { cols: 50, rows: 16 };
    await seed();
    const { stdin, lastFrame, unmount } = app();
    await settle();
    stdin.write('s');
    await shows(lastFrame, 'security builtin');
    expect(lines(lastFrame())[0]).toContain('security builtin');
    unmount();
  });
});

describe('status of the watcher', () => {
  const limit = `[${iso(0)}] daemon started\n[${iso(0)}] poll failed, will retry: claude is at its usage limit until 3pm\n`;
  const writeLog = async (text: string) => {
    await fs.mkdir(path.join(tmp, 'logs'));
    await fs.writeFile(path.join(tmp, 'logs', 'daemon.log'), text);
  };

  it('is up, with the reason, when the watcher waits for the agent', async () => {
    await writeLog(limit);
    const socket = await claimWatcher(); // As the running watcher does. It has not completed a check.
    const { lastFrame, unmount } = app();
    try {
      await settle();
      expect(plain(lastFrame())).toContain('● daemon up');
      expect(plain(lastFrame())).toContain('⚠ claude is at its usage limit until 3pm');
      expect(plain(lastFrame())).not.toContain('to start watching');
    } finally {
      unmount();
      (socket as Server).close();
    }
  });

  it('hides the reason after the watcher works again, or stops', async () => {
    await writeLog(limit);
    const { lastFrame, unmount } = app();
    await settle();
    expect(plain(lastFrame())).toContain('daemon not started');
    expect(plain(lastFrame())).not.toContain('usage limit');
    unmount();

    const socket = await claimWatcher();
    await fs.appendFile(path.join(tmp, 'logs', 'daemon.log'), `[${iso(0)}] polling again\n`);
    const again = app();
    try {
      await settle();
      expect(plain(again.lastFrame())).toContain('● daemon up');
      expect(plain(again.lastFrame())).not.toContain('usage limit');
    } finally {
      again.unmount();
      (socket as Server).close();
    }
  });

  it('does not show a review as running after the watcher stopped', async () => {
    await seed({ lastTickAt: iso(60), active: { repo: 'a/b', pr: 9, title: 'Old', kind: 'review', startedAt: iso(50), rereview: false } });
    const { lastFrame, unmount } = app();
    await settle();
    expect(plain(lastFrame())).toContain('daemon stopped');
    expect(plain(lastFrame())).not.toContain('reviewing a/b#9');
    unmount();
  });
});

it('shows a repo that prwatch cannot read', async () => {
  await seed();
  await fs.mkdir(path.join(tmp, 'logs'));
  await fs.writeFile(path.join(tmp, 'logs', 'daemon.log'),
    `[${iso(1)}] could not list PRs for a/b: not found, or no access → run prw and press r\n`);
  const { lastFrame, unmount } = app();
  await settle();
  expect(plain(lastFrame())).toContain('⚠ a/b: not found, or no access → press r');
  unmount();
});

it('says when the watcher still has the code from before an update', async () => {
  vi.stubEnv('HOME', tmp); // No service.
  await seed(); // A check one moment ago, and no socket: this is version 1.2.0.
  const { lastFrame, unmount } = app();
  await settle();
  expect(plain(lastFrame())).toContain('⚠ The watcher is an old version. Stop it, then run: prw daemon');
  unmount();
  vi.unstubAllEnvs();
});

describe('App dashboard', () => {
  it('shows a status box and a reviews box', async () => {
    await seed();
    const { lastFrame } = app();
    await settle();
    const f = plain(lastFrame());
    expect(f).toMatch(/╭─ status ─+/);
    expect(f).toMatch(/╭─ reviews ─+/);
  });

  it('never draws past the terminal width', async () => {
    await seed();
    const { lastFrame } = app();
    await settle();
    for (const line of plain(lastFrame()).split('\n')) expect([...line].length).toBeLessThanOrEqual(100);
  });

  it('lists jobs newest first with what happened', async () => {
    await seed();
    const { lastFrame } = app();
    await settle();
    const f = plain(lastFrame());
    expect(f).toContain('REVIEW');
    expect(f).toContain('FIXED');
    expect(f.indexOf('a/b#2')).toBeLessThan(f.indexOf('a/b#1'));
  });

  it('summarises the last 24 hours', async () => {
    await seed();
    const { lastFrame } = app();
    await settle();
    expect(plain(lastFrame())).toContain('1 reviews · 0 re-reviews · 1 conflicts fixed');
  });

  it('shows the review running right now', async () => {
    await seed({ active: { repo: 'a/b', pr: 3, title: 'Refund endpoint', kind: 'conflict', startedAt: iso(1), rereview: false } });
    const { lastFrame } = app();
    await settle();
    expect(plain(lastFrame())).toMatch(/resolving conflicts in a\/b#3 · Refund endpoint/);
  });

  it('reports health and whether conflict auto-fix is on', async () => {
    await seed();
    const { lastFrame } = app({ agent: 'codex', autoResolveConflicts: false });
    await settle();
    const f = plain(lastFrame());
    expect(f).toContain('● daemon up');
    expect(f).toContain('● gh');
    expect(f).toContain('● codex');
    expect(f).toContain('conflict auto-fix off');
  });

  it('toggles conflict auto-fix with c and saves it', async () => {
    await seed();
    const { stdin, lastFrame } = app({ autoResolveConflicts: false });
    await settle();
    stdin.write('c');
    await shows(lastFrame, 'conflict auto-fix on');
    const saved = JSON.parse(await fs.readFile(path.join(tmp, 'config.json'), 'utf8'));
    expect(saved.autoResolveConflicts).toBe(true);
  });

  it('says how to fix a logged-out agent', async () => {
    auth = 'not-authed';
    await seed();
    const { lastFrame } = app({ agent: 'codex' });
    await settle();
    expect(plain(lastFrame())).toContain('codex is not logged in → codex login');
  });

  it('moves the cursor and opens the selected PR on enter', async () => {
    await seed();
    const { stdin, open } = app();
    await settle();
    stdin.write(`${ESC}[B`);
    await settle(50);
    stdin.write('\r');
    await settle(50);
    expect(open).toHaveBeenCalledWith('https://github.com/a/b/pull/1');
  });

  it('swaps the reviews for the log on l', async () => {
    await seed();
    await fs.mkdir(path.join(tmp, 'logs'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'logs', 'daemon.log'), `[${iso(1)}] posted review for a/b#2\n`);
    const { stdin, lastFrame } = app();
    await settle();
    stdin.write('l');
    await settle(50);
    const f = plain(lastFrame());
    expect(f).toMatch(/╭─ log ─/);
    expect(f).toContain('posted review for a/b#2');
  });

  it('does not remove a repo when you only press enter', async () => {
    const repos = ['a/b', 'c/d'];
    await fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify({ repos }));
    const saved = async () => JSON.parse(await fs.readFile(path.join(tmp, 'config.json'), 'utf8')).repos;
    const { stdin, lastFrame, unmount } = app({ repos });
    await settle();
    const press = async (...keys: string[]) => { for (const key of keys) { stdin.write(key); await settle(60); } };

    await press('r');
    expect(plain(lastFrame())).toContain('❯ add a repo');
    await press('\r');
    expect(plain(lastFrame())).toMatch(/─ add a repo ─/);
    expect(await saved()).toEqual(repos);

    // To remove a repo, move to it. The next enter must not remove another one.
    await press(ESC, 'r', `${ESC}[B`, '\r');
    await shows(lastFrame, 'stopped watching a/b');
    expect(await saved()).toEqual(['c/d']);
    await press('\r');
    expect(await saved()).toEqual(['c/d']);
    unmount();
  });

  it('asks before it installs the service, and can remove it', async () => {
    installed = false;
    service.mockClear();
    const { stdin, lastFrame, unmount } = app();
    await settle();
    const press = async (...keys: string[]) => { for (const key of keys) { stdin.write(key); await settle(60); } };
    await press('i');
    expect(plain(lastFrame())).toContain('❯ install');
    expect(service).not.toHaveBeenCalled();
    await press('\r');
    expect(service.mock.calls).toEqual([['install']]);
    expect(plain(lastFrame())).toContain('service installed');

    installed = true;
    await press('i');
    expect(plain(lastFrame())).toContain('❯ install again');
    await press(`${ESC}[B`, '\r');
    expect(service.mock.calls).toEqual([['install'], ['uninstall']]);
    expect(plain(lastFrame())).toContain('service stopped and removed');
    unmount();
  });

  it('scrolls a long list of repos', async () => {
    size = { cols: 80, rows: 14 };
    const repos = Array.from({ length: 30 }, (_, i) => `team/repo-${i + 1}`);
    const { stdin, lastFrame, unmount } = app({ repos });
    await settle();
    stdin.write('r');
    await settle(50);
    for (let i = 0; i < 30; i++) { stdin.write(`${ESC}[B`); await settle(10); }
    expect(plain(lastFrame())).toContain('❯ remove team/repo-30');
    expect(plain(lastFrame()).split('\n').length).toBeLessThanOrEqual(14);
    unmount();
  });

  it('opens the repos screen on r and returns on esc', async () => {
    await seed();
    const { stdin, lastFrame } = app();
    await settle();
    stdin.write('r');
    await settle(50);
    expect(plain(lastFrame())).toContain('add a repo');
    stdin.write(ESC);
    await settle(50);
    expect(plain(lastFrame())).toContain('─ reviews ─');
  });

  it('shows the splash when nothing is watched yet', async () => {
    const { lastFrame } = render(<App initialConfig={{ ...DEFAULT_CONFIG }} open={vi.fn()} />);
    await settle();
    const f = plain(lastFrame());
    expect(f).toContain('welcome');
    expect(f).toContain('⣿');
  });

  it('surfaces a corrupt state file instead of crashing', async () => {
    await fs.writeFile(path.join(tmp, 'state.json'), '{invalid json}');
    const { lastFrame } = app();
    await settle();
    expect(plain(lastFrame())).toMatch(/invalid state/);
  });
});

it('cycles security modes and shows a security block in the review history', async () => {
  await seed({ history: [{ repo: 'a/b', pr: 7, title: 'Example', author: 'adi', kind: 'review',
    at: iso(1), durationMs: 20, outcome: 'posted', security: { verdict: 'block' } }] });
  const { stdin, lastFrame } = app();
  await settle();
  expect(plain(lastFrame())).toContain('BLOCK');
  for (const mode of ['builtin', 'full', 'off']) {
    stdin.write('s');
    await shows(lastFrame, 'security ' + mode);
    expect(JSON.parse(await fs.readFile(path.join(tmp, 'config.json'), 'utf8')).security).toBe(mode);
  }
});

it('keeps dashboard security changes when the terminal updates another setting', async () => {
  await seed();
  const { stdin, lastFrame, unmount } = app();
  await settle();
  const file = path.join(tmp, 'config.json');
  await fs.writeFile(file, JSON.stringify({ ...DEFAULT_CONFIG, security: 'builtin', repos: ['a/b'] }));
  stdin.write('c');
  await shows(lastFrame, 'conflict auto-fix on');
  expect(JSON.parse(await fs.readFile(file, 'utf8'))).toMatchObject({ security: 'builtin', autoResolveConflicts: true });
  stdin.write('s');
  await shows(lastFrame, 'security full');
  expect(JSON.parse(await fs.readFile(file, 'utf8')).security).toBe('full');
  unmount();
});

describe('a new user', () => {
  it('sees what to fix first, and then how to add a repo', async () => {
    gh = 'gh is not installed → https://cli.github.com';
    auth = 'missing';
    const { lastFrame } = app({ repos: [] });
    await settle();
    expect(plain(lastFrame())).toContain('gh is not installed → https://cli.github.com');
    expect(plain(lastFrame())).not.toContain('press r');

    gh = undefined; // Fixed in another terminal: no restart is necessary.
    await settle(3300);
    expect(plain(lastFrame())).toContain('claude is not installed → press a to choose another');

    auth = 'ok';
    await settle(3300);
    expect(plain(lastFrame())).toContain('press r to add a repo');
  }, 12_000);

  it('does not ask for a login that opencode does not need', async () => {
    auth = 'not-authed';
    const { lastFrame } = app({ repos: [], agent: 'opencode' });
    await settle();
    expect(plain(lastFrame())).toContain('press r to add a repo');
  });
});

it('shows a wrong setting name', async () => {
  await seed();
  const { lastFrame, unmount } = app({ agnet: 'codex' });
  await shows(lastFrame, '⚠ config.json: "agnet" is not a setting. Did you mean "agent"?');
  unmount();
});
