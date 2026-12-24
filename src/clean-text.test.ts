import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createLogger, parseLog, tailLog } from './daemon/log.js';
import { loadState, saveState, type ReviewRecord } from './state.js';

// A PR author can put these in a file name, or make the agent print them.
const CODES = {
  clipboard: '\u001b]52;c;aGk=\u0007', title: '\u001b]0;hacked\u0007', clear: '\u001b[2J',
  oneByte: '\u009b2J', backspace: '\b\b\b', newLine: '\r', reversed: '\u202e',
};
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prw-clean-'));
  vi.stubEnv('PRWATCH_HOME', tmp);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(tmp, { recursive: true, force: true });
});
const logFile = () => path.join(tmp, 'logs', 'daemon.log');

it.each(Object.entries(CODES))('the log holds no terminal code: %s', async (_name, code) => {
  createLogger()(`FAILED a/b#1: bad${code}file é 👩‍💻`);
  const text = await fs.readFile(logFile(), 'utf8');
  expect(text.trimEnd()).not.toMatch(CONTROL);
  expect(text).toMatch(/bad.*file é 👩‍💻\n$/);
});

it.each(Object.entries(CODES))('an old log and an old state give no terminal code: %s', async (_name, code) => {
  await fs.mkdir(path.dirname(logFile()));
  await fs.writeFile(logFile(), `[2026-01-01T00:00:00.000Z] FAILED a/b#1: bad${code}file\n`);
  const [entry] = parseLog(await tailLog());
  expect(entry.text).toMatch(/^FAILED a\/b#1: bad.*file$/);
  expect(entry.text).not.toMatch(CONTROL);

  const title = `Add${code}login`;
  await saveState({ lastTickAt: null, repos: {}, history: [{ repo: 'a/b', pr: 1, title, author: 'dev' } as ReviewRecord],
    active: { repo: 'a/b', pr: 2, title, kind: 'review', startedAt: '2026-01-01T00:00:00Z', rereview: false } });
  const state = await loadState();
  for (const shown of [state.history![0].title, state.active!.title]) {
    expect(shown).toMatch(/^Add.*login$/);
    expect(shown).not.toMatch(CONTROL);
  }
});

it('agent text cannot add a false log entry', async () => {
  createLogger()('FAILED a/b#1: claude exited 1: oops\n[2026-01-01T00:00:00.000Z] posted review for a/b#1\nend');
  expect(parseLog(await tailLog()).map((e) => e.text)).toEqual(['FAILED a/b#1: claude exited 1: oops']);
  // The file still has the whole message.
  expect(await fs.readFile(logFile(), 'utf8')).toMatch(/oops\n.*posted review.*\n.*end\n$/);
});
