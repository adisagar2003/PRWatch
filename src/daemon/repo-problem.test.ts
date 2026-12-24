import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { poll } from './loop.js';
import { parseLog } from './log.js';
import { repoProblem } from './repo-problem.js';

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prw-repo-problem-'));
  vi.stubEnv('PRWATCH_HOME', tmp);
  vi.stubEnv('PATH', tmp);
  await fs.writeFile(path.join(tmp, 'config.json'), '{"repos":["me/typo","me/good"],"notifications":false}');
  await fs.writeFile(path.join(tmp, 'claude'), '#!/bin/sh\n', { mode: 0o755 });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(tmp, { recursive: true, force: true });
});
/** What the real gh prints for me/typo; every other repo has no open PRs. */
const gh = (typo: string) => fs.writeFile(
  path.join(tmp, 'gh'), `#!/bin/sh\ncase "$*" in *me/typo*) ${typo};; *) echo '[]';; esac\n`, { mode: 0o755 },
);
const NOT_FOUND = `echo '{"message":"Not Found","status":"404"}'; echo 'gh: Not Found (HTTP 404)' >&2; exit 1`;

it('reports a wrong repo one time, says what to do, and says when it works again', async () => {
  const lines: string[] = [];
  const log = (m: string) => lines.push(m);
  await gh(NOT_FOUND);
  let last = await poll(log);
  last = await poll(log, last);
  expect(lines).toEqual(['could not list PRs for me/typo: not found, or no access → run prw and press r']);

  await gh("echo 'gh: Bad gateway (HTTP 502)' >&2; exit 1");
  last = await poll(log, last);
  expect(lines).toHaveLength(2); // A different problem is news.
  expect(lines[1]).toContain('HTTP 502');

  // A poll that fails for another reason must not forget the repo problem.
  await fs.rename(path.join(tmp, 'claude'), path.join(tmp, 'gone'));
  last = await poll(() => {}, last);
  await fs.rename(path.join(tmp, 'gone'), path.join(tmp, 'claude'));
  await gh("echo '[]'");
  last = await poll(log, last);
  expect(lines.at(-2)).toBe('can list PRs for me/typo again');
  await poll(log, last);
  expect(lines.filter((l) => l.includes('again'))).toHaveLength(2); // The repo, and the agent.
});

it('finds the open problem in the log', () => {
  const at = '[2026-08-18T00:26:00.000Z] ';
  const find = (repos: string[], ...texts: string[]) => repoProblem(parseLog(texts.map((t) => at + t)), repos);
  const bad = 'could not list PRs for me/typo: not found, or no access → run prw and press r';
  expect(find(['me/typo'], 'daemon started', bad)).toBe('me/typo: not found, or no access → press r');
  expect(find(['me/typo'], 'could not list PRs for me/typo: gh exited 1: HTTP 502')).toBe('me/typo: gh exited 1: HTTP 502');
  expect(find(['me/typo'], bad, 'can list PRs for me/typo again')).toBeUndefined();
  expect(find(['me/typo'], bad, 'daemon started')).toBeUndefined(); // The new run has not checked yet.
  expect(find(['me/other'], bad)).toBeUndefined(); // The user removed the repo.
  expect(find(['me/typo'], 'reviewing a/b#1 "could not list PRs for me/typo: x" with claude')).toBeUndefined();
});
