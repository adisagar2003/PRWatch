import type { LogEntry } from '../daemon/log.js';
import type { ReviewRecord } from '../state.js';

const MAX = 200;
const PREFIX: Partial<Record<ReviewRecord['outcome'], string>> = { failed: 'FAILED', skipped: 'skip' };

/** Why a review job failed or was skipped. Only the watcher's log has this, so an old job can have no reason. */
export function jobReason(
  entries: LogEntry[], job: Pick<ReviewRecord, 'repo' | 'pr' | 'at' | 'durationMs' | 'outcome'>,
): string | undefined {
  const start = `${PREFIX[job.outcome]} ${job.repo}#${job.pr}: `;
  const end = Date.parse(job.at);
  const line = entries
    .filter(({ at, text }) => text.startsWith(start) && at.getTime() <= end && at.getTime() >= end - job.durationMs)
    .at(-1)?.text.slice(start.length);
  return line && line.length > MAX ? line.slice(0, MAX - 1) + '…' : line;
}
