import { CommandError } from '../run-command.js';
import type { LogEntry } from './log.js';

/** The last problem of each repo, so the log reports it once and not on every poll. */
export type RepoProblems = Map<string, string>;

const FAILED = (repo: string) => `could not list PRs for ${repo}: `;
const WORKS = (repo: string) => `can list PRs for ${repo} again`;
export const POLL_FAILED = 'poll failed, will retry: ';
export const POLL_WORKS = 'polling again';
const NOT_FOUND = 'not found, or no access';

export function reportFailure(problems: RepoProblems, repo: string, e: unknown, log: (msg: string) => void): void {
  // GitHub gives the same 404 for a wrong name and for a private repo that this user cannot see.
  const reason = e instanceof CommandError && e.stderr.includes('HTTP 404')
    ? `${NOT_FOUND} → run prw and press r`
    : (e as Error).message;
  if (problems.get(repo) === reason) return;
  problems.set(repo, reason);
  log(FAILED(repo) + reason);
}

export function reportSuccess(problems: RepoProblems, repo: string, log: (msg: string) => void): void {
  if (problems.delete(repo)) log(WORKS(repo));
}

/** Each run reports its problems again, so older ones do not count. */
function newestOfRun(entries: LogEntry[]): LogEntry[] {
  const start = entries.map((e) => e.text).lastIndexOf('daemon started');
  return entries.slice(start + 1).reverse();
}

/** For the terminal app: why the running watcher cannot complete a check, such as an agent at its limit. */
export function pollProblem(entries: LogEntry[]): string | undefined {
  const last = newestOfRun(entries).find(({ text }) => text.startsWith(POLL_FAILED) || text === POLL_WORKS);
  return last?.text.startsWith(POLL_FAILED) ? last.text.slice(POLL_FAILED.length) : undefined;
}

/** For the terminal app: the first watched repo that the watcher cannot read, from its log. */
export function repoProblem(entries: LogEntry[], repos: string[]): string | undefined {
  const newest = newestOfRun(entries);
  for (const repo of repos) {
    const last = newest.find(({ text }) => text.startsWith(FAILED(repo)) || text === WORKS(repo));
    if (!last || last.text === WORKS(repo)) continue;
    const reason = last.text.slice(FAILED(repo).length);
    return `${repo}: ${reason.startsWith(NOT_FOUND) ? `${NOT_FOUND} → press r` : reason}`;
  }
  return undefined;
}
