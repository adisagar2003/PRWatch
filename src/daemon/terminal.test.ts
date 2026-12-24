import { expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../config.js';
import { startMessage, withTerminal } from './terminal.js';

it('says what it watches and how to stop', () => {
  const text = startMessage({ ...DEFAULT_CONFIG, repos: ['a/b', 'a/c'], agent: 'codex', pollIntervalMinutes: 3 });
  expect(text).toContain('Watching 2 repos with codex');
  expect(text).toContain('every 3 min');
  expect(text).toContain('Ctrl+C');
});

it('uses the singular for one repo', () => {
  expect(startMessage({ ...DEFAULT_CONFIG, repos: ['a/b'] })).toContain('Watching 1 repo with');
});

it('tells a new user how to add a repo', () => {
  const text = startMessage(DEFAULT_CONFIG);
  expect(text).toContain('No repos yet');
  expect(text).toContain('prw');
  expect(text).not.toContain('Watching');
});

it('shows log lines in a terminal, and only in a terminal', () => {
  const log = vi.fn();
  const write = vi.fn();
  withTerminal(log, { isTTY: true, write })('posted review for a/b#1');
  expect(log).toHaveBeenLastCalledWith('posted review for a/b#1');
  expect(write.mock.calls[0][0]).toMatch(/^\d\d:\d\d  posted review for a\/b#1\n$/);
  withTerminal(log, { isTTY: false, write })('quiet');
  expect(log).toHaveBeenLastCalledWith('quiet');
  expect(write).toHaveBeenCalledTimes(1);
});

it('strips control codes, because log lines can hold a PR title', () => {
  const write = vi.fn();
  withTerminal(() => {}, { isTTY: true, write })('reviewing "\u001b[2Jhi\u0007\r"');
  expect(write.mock.calls[0][0]).toMatch(/"\[2Jhi"\n$/);
});
